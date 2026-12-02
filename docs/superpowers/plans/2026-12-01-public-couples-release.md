# Public Couples Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn single-household Walky into a hosted app where any couple creates a private space from the home page and the partner joins by link.

**Architecture:** A new `server/couples.ts` owns couple records, code/key verification, and a prefixing `scopedStore`. One `resolve()` call replaces `config()` + `authenticate()` and hands existing walk/challenge code a per-couple `Store` and `Config`. Clark and Angie's space is a built-in "legacy" couple on the unprefixed root store, selected when the presented code matches env `WALKY_TOKEN`. The SPA gains a landing/sign-up view, a `/join` route, an invite card, legal pages, and a reworked Settings. Android follows the WebView cookie instead of overwriting it.

**Tech Stack:** Vite + React 19 SPA, Netlify Functions + Blobs, `node:test` via `tsx`, Java Android app (WebView, WorkManager, Robolectric).

**Spec:** `docs/superpowers/specs/2026-12-01-public-couples-release-design.md`

## Global Constraints

- No new vendors, no external database. One small QR dependency is allowed.
- Work on branch `public-couples`. Do not commit unless Clark asks (overrides the "Commit" step convention; tasks end at green tests).
- Do not touch `integrations/trmnl/` or `server/roasts.ts`.
- No UI string may contain "Netlify", "WALKY_TOKEN", "token", "Clark", or "Angie" (legacy couple names come from data, not copy).
- Names: trimmed, 1–24 chars, no control characters. Time zone must be a valid IANA zone.
- Code format `<id>.<secret>`: id = 16 random bytes base64url, secret = 32 random bytes base64url. Scoped keys `r_<id>.<hash>`, `l_<id>.<hash>`, `rw_<id>.<hash>` where hash = sha256 hex of `code + ':read' | ':log' | ':reward'`.
- Storage: couple record at `couple/<id>`; couple data under `c/<id>/`.
- Sign-up limits: 5 per hour per IP; `WALKY_MAX_SIGNUPS_PER_DAY` default 500; `WALKY_SIGNUPS=off` closes sign-up. Implemented with Blobs counters (testable, no plan dependency) rather than platform rate limiting.
- Reminders stay legacy-only and unchanged.

## Review Focus

1. A scoped key from couple A presented with couple B's id, or a `log` key used on a read route: must be 403, never another couple's data. (Task 1 test)
2. A code whose id contains `/` or `..` or is empty: must be 401/403 and never touch storage outside `couple/`. (Task 1 test)
3. A device holding a cookie for a deleted or rotated space: the app must fall back to the landing page, not an error loop. (Task 3 browser check; Task 2 test for 401)
4. Names with emoji, HTML, or only whitespace: stored and rendered as text, whitespace-only rejected. (Task 1 test)
5. Opening `/join` with no fragment or a garbage fragment: friendly message with a way to the home page. (Task 3 browser check)

---

### Task 1: Couples module

**Files:**
- Create: `server/couples.ts`
- Modify: `server/core.ts` (export `hash`, `equal`; keep `keys`, `getToken`, `Config`)
- Test: `tests/couples.test.ts` (reuse the `MemoryStore` pattern from `tests/core.test.ts`)

**Interfaces — Produces:**

```ts
export type Scope = 'owner' | 'read' | 'log' | 'reward';
export type Couple = { id: string; names: [string, string]; timezone: string;
  createdAt: string; joinedDevices: number; legacy?: true };
export type Session = { role: Scope; cfg: Config; store: Store; couple: Couple;
  keys?: { read: string; log: string; reward: string } }; // keys only for owner
export type Env = Record<string, string | undefined>;
export function scopedStore(store: Store, prefix: string): Store;
export function coupleKeys(code: string): { read: string; log: string; reward: string };
export async function createCouple(root: Store, input: unknown, now?: Date): Promise<{ couple: Couple; code: string }>;
export async function resolveCode(token: string, root: Store, scope: Scope, env: Env): Promise<Session>;
export async function resolve(request: Request, root: Store, scope: Scope, env: Env): Promise<Session>;
export async function updateCouple(root: Store, couple: Couple, input: unknown): Promise<Couple>;
export async function rotateCouple(root: Store, couple: Couple): Promise<{ couple: Couple; code: string }>;
export async function deleteCouple(root: Store, couple: Couple): Promise<void>;
export async function noteJoin(root: Store, couple: Couple): Promise<void>;
export async function signupGate(root: Store, ip: string, env: Env, now?: Date): Promise<void>; // throws ApiError 429/503
```

Behaviour the signatures do not pin:
- `resolveCode`: empty token → 401 "Start or join a Walky first." Legacy first: if `env.WALKY_TOKEN` (≥32 chars) equals the token → owner; equals one of `keys(env.WALKY_TOKEN)` → that role if it matches `scope`, else 403. Legacy session uses the root store, `env.WALKY_TIMEZONE || 'America/Chicago'`, couple `{ id: 'legacy', names: ['Clark', 'Angie'], legacy: true }`.
- Otherwise strip a leading `r_`/`l_`/`rw_`, split once on `.`, require id to match `/^[A-Za-z0-9_-]{22}$/`, load `couple/<id>`; missing → 401 with the same message as a bad secret. Owner: `hash(token) === secretHash`. Scoped: `hash(token) === keyHashes[role]` and role must equal `scope`; owner satisfies every scope. Mismatch → 403.
- `updateCouple`, `rotateCouple`, `deleteCouple` throw 400 for the legacy couple.
- `deleteCouple` removes every key from `root.list('c/<id>/')` then `couple/<id>`.
- `signupGate`: `env.WALKY_SIGNUPS === 'off'` → 503 "Walky isn't taking new couples right now." Per-IP: claim the first free of `signup-ip/<YYYY-MM-DDTHH>/<sha256(ip)>/<0..4>` with `onlyIfNew`; none free → 429. Daily: `root.list('signup-day/<YYYY-MM-DD>/').length >= max` → 429 "Back tomorrow"; else write `signup-day/<day>/<uuid>`.

- [ ] **Step 1: Write failing tests** in `tests/couples.test.ts`:
  - `createCouple` returns a code matching `/^[\w-]{22}\.[\w-]{43}$/`, stores no plaintext secret (`JSON.stringify([...store.data]).includes(secret) === false`).
  - rejects names `''`, `'   '`, 25 chars, `'a\u0000b'`, non-array, and timezone `'Mars/Olympus'` with 400; accepts `'Sam 🥾'` and `'<b>Riley</b>'` verbatim.
  - two couples: `logWalk(sessionA.store, sessionA.cfg)` then `status(sessionB.store, sessionB.cfg).total === 0`.
  - `scopedStore.list('walk/')` returns unprefixed keys.
  - A's read key resolves with scope `read` → role `read`; with scope `log` → 403; A's read hash glued to B's id → 403.
  - ids `'../couple'`, `'a/b'`, `''` → 401/403 and `store.data` unchanged.
  - legacy: with `env.WALKY_TOKEN` set, a root `walk/2026-01-01` is visible to the legacy session and not to a public couple; legacy derived read key works; without env the same token → 401.
  - rotate: old code and old keys → 403; new code → owner; walks kept.
  - delete: A's keys gone, B's intact, A's code → 401.
  - `signupGate`: 6th call in the same hour from one IP → 429; `WALKY_MAX_SIGNUPS_PER_DAY=2` third call from fresh IPs → 429; `WALKY_SIGNUPS=off` → 503.
  - per-couple today: couple in `Pacific/Kiritimati` and one in `Pacific/Pago_Pago` at the same `now` get different `status().today`.
- [ ] **Step 2:** `npm test` → new file fails (module missing).
- [ ] **Step 3:** Implement `server/couples.ts`.
- [ ] **Step 4:** `npm test` → all pass.

### Task 2: API and function wiring

**Files:**
- Modify: `server/api.ts`, `netlify/functions/api.ts`, `netlify/functions/mcp.ts`, `server/core.ts` (remove `config`/`authenticate` once unused; keep `sameOrigin`, `body`, `json`, `handle`, `status`, `logWalk`)
- Test: `tests/core.test.ts` (adapt), `tests/challenges.test.ts` (adapt constructor only), `tests/api-couples.test.ts` (new)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `createApi(root: Store, env: Env, ip?: string): (request: Request) => Promise<Response>`.

Routes (all JSON, `no-store`; mutating routes call `sameOrigin`):

| Method | Route | Scope | Result |
| --- | --- | --- | --- |
| POST | `/api/couples` | none | `signupGate`, `createCouple`; 201 `{ couple, code }` + `Set-Cookie` |
| GET | `/api/couple` | owner | `{ couple }` |
| PATCH | `/api/couple` | owner | `{ couple }` |
| POST | `/api/couple/rotate` | owner | `{ couple, code }` + `Set-Cookie` |
| DELETE | `/api/couple` | owner | `{ deleted: true }` + clearing cookie |
| GET | `/api/couple/export` | owner | `{ couple, walks: string[], challenges }` with `Content-Disposition: attachment; filename="walky.json"` |
| POST | `/api/household/preview` | none | body `{ token }` → `{ names }` (owner code only) |
| POST | `/api/household` | none | body `{ token }` → `{ connected: true, names }` + cookie; `noteJoin` |
| POST | `/api/signout` | none | clearing cookie |
| GET | `/api/settings` | owner | `{ timezone, connectionCode, read, log, reward, couple, reminders? }` — `reminders` only when `couple.legacy` |

Existing walk/challenge/status/log/reward routes keep their paths and scopes, using `session.store` and `session.cfg`. Cookie helper: `walky=<code>; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000` plus `Secure` on https; clearing uses `Max-Age=0`.

`netlify/functions/api.ts` passes `process.env` and `context.ip`. `mcp.ts` uses `resolve(request, root, 'owner', process.env)`.

- [ ] **Step 1:** Write `tests/api-couples.test.ts`: sign-up returns 201 and a `Set-Cookie` containing the code; cookie-authenticated `POST /api/walks` then `GET /api/status` round-trips; second couple's status is empty; `/api/household/preview` with a read key → 403 and with garbage → 401; `/api/household` increments `joinedDevices`; PATCH changes names; rotate then old cookie → 401/403; DELETE then status → 401; export lists the logged date; cross-origin `POST /api/couples` → 403; `/api/settings` has no `reminders` for a public couple and has it for legacy.
- [ ] **Step 2:** Update `tests/core.test.ts` / `tests/challenges.test.ts` helpers to `createApi(store, { WALKY_TOKEN: cfg.token, WALKY_TIMEZONE: cfg.timezone })`; assertions unchanged.
- [ ] **Step 3:** `npm test` → new tests fail.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** `npm test` and `npm run build` pass.

### Task 3: Landing, sign-up, join, invite

**Files:**
- Create: `components/walky/welcome.tsx` (landing + start form), `components/walky/join.tsx` (`/join` route), `components/walky/invite.tsx` (share / copy / QR card, used on the button view and in Settings), `lib/walky/invite.ts`
- Modify: `app/page.tsx`, `main.tsx` (route on `location.pathname`), `app/globals.css`, `package.json` (add `qrcode-generator`)
- Test: `tests/invite.test.ts`

**Interfaces — Produces:**

```ts
// lib/walky/invite.ts
export const inviteUrl = (origin: string, code: string) => `${origin}/join#${code}`;
export function codeFromInput(input: string): string; // accepts a raw code or any URL whose fragment is a code; '' if neither
```

Behaviour:
- `page.tsx`: when `/api/status` is 401/403 and not loading, render `<Welcome>` instead of the tabs. Masthead shows `couple.names.join(' & ')` (from `GET /api/couple`). `EMPTY` uses `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- `Welcome`: headline "One couple. One daily yes.", primary "Start walking together", form fields "Your name", "Their name", detected time zone with a "change" select (`Intl.supportedValuesOf('timeZone')`), submit "Start our Walky", terms/privacy line. On 201, keep the code in memory, call `refresh`, show the invite card on the button view.
- Invite card: "Send {partner} their link", Share (`navigator.share` when present), Copy, QR toggle; note "Keep this link private. It is the key to your Walky." Dismissible (localStorage flag `walky-invite-dismissed`), auto-hidden when `couple.joinedDevices >= 2`. The link is built from `connectionCode` in `/api/settings`.
- `Join`: read `location.hash`, `codeFromInput`, call preview; show "Join {A} & {B}'s Walky?" and one button that posts `/api/household`, then `history.replaceState` to `/` and loads the app. Empty or rejected code: "This link doesn't look right. Ask your partner to send it again." with a link home. Note for Android users that the link can be pasted into the app.

- [ ] **Step 1:** `tests/invite.test.ts`: `codeFromInput` returns the code for a raw code, for `https://walky.wims.vc/join#<code>`, with surrounding whitespace; `''` for `https://walky.wims.vc/join`, `'hello'`, and a URL with `javascript:` scheme.
- [ ] **Step 2:** fail → implement → pass.
- [ ] **Step 3:** Build the components; `npm run build` passes.
- [ ] **Step 4:** Browser check on `npm run dev`: sign up, see invite card, open the link in a second isolated session, join, log a walk in one and see it in the other; `/join` with no fragment; delete the space in one session and confirm the other falls back to the landing page.

### Task 4: Settings, legal pages, metadata

**Files:**
- Modify: `components/walky/settings.tsx`, `index.html`, `main.tsx`, `app/globals.css`, `public/` (add `og.png` or an SVG social image, `robots.txt`)
- Create: `components/walky/legal.tsx` (`/privacy`, `/terms`)

Settings sections for a connected couple: **Invite / add a device** (invite card), **Your Walky** (names, time zone, Save → PATCH), **Android app** (download link, raw code row), **Advanced** (`<details>`: log link, status feed, reward feed, MCP endpoint), **Your data** (Export, Get a new link — confirm by typing `new link`, Sign out, Delete our Walky — confirm by typing `delete`; rotate and delete hidden when `couple.legacy`). The reminder note renders only when `reminders` is present and names come from `couple.names`. Signed-out Settings shows "Paste your Walky link" using `codeFromInput`.

Legal copy: what is stored (two first names, time zone, walk dates, deal and reward text), no ads, no tracking, no selling data, how to export and delete, sign-up abuse counters keep a hashed IP for up to a day, contact placeholder `CONTACT_EMAIL` constant set to `hello@walky.wims.vc` and flagged for Clark. Marked as drafts in a code comment, not in the UI.

- [ ] **Step 1:** Implement; `npm run build`, `npm run lint` pass.
- [ ] **Step 2:** `grep -rn "Netlify\|WALKY_TOKEN\|Clark\|Angie" app components` returns nothing.
- [ ] **Step 3:** Browser check: edit names, export downloads JSON, get a new link invalidates the second session, sign out, `/privacy`, `/terms`.

### Task 5: Android follows the web session

**Files:**
- Modify: `android/app/src/main/java/com/superfunteam/walky/MainActivity.java`, `WalkState.java` or `WalkSync.java` as needed, `android/app/build.gradle` (versionCode/versionName → 0.4.0)
- Create: `android/app/src/main/java/com/superfunteam/walky/Invite.java`
- Test: `android/app/src/test/java/com/superfunteam/walky/InviteTest.java`

**Interfaces — Produces:**

```java
final class Invite {
  static String code(String input);        // raw code or link fragment; "" if neither
  static String fromCookies(String header); // value of the walky cookie, URL-decoded; "" if absent
}
```

Behaviour:
- Cold start: if no stored code, open the WebView at the service address (landing page) instead of the native connection screen. If a code is stored and the WebView has no `walky` cookie, set it (today's behaviour); if a cookie exists, leave it.
- In `WebViewClient.onPageFinished` and `onResume`: `Invite.fromCookies(CookieManager.getCookie(url))`. Differs from stored → try `WalkSync` flush of pending walks with the old code, then adopt the new one, clear cached status keys (same list as the connection screen clears), `WalkWidget.updateAll`, `WalkSync.periodic` + `enqueue`. Empty while a code is stored → clear the code and cached status, update widgets.
- Connection screen: code field accepts a link (`Invite.code`), hint "Paste your Walky link"; service address behind an "Advanced" toggle; error "Paste the full link your partner sent."
- Pending walks that fail with 401/403 after a code change are dropped.

- [ ] **Step 1:** `InviteTest`: `code("https://walky.wims.vc/join#abc.def")` → `"abc.def"`; raw code passes through trimmed; `code("https://walky.wims.vc/join")` → `""`; `fromCookies("a=1; walky=abc.def; b=2")` → `"abc.def"`; `fromCookies("walkyx=1")` → `""`; URL-encoded value decoded.
- [ ] **Step 2:** `cd android && ./gradlew testDebugUnitTest` fails → implement → passes.
- [ ] **Step 3:** `./gradlew assembleDebug lintDebug testDebugUnitTest` passes. If JDK 17 / Android SDK are unavailable locally, record that and leave device verification to Clark.

### Task 6: Docs

**Files:** `README.md`, `docs/release-notes.md`, `.env.example`

- README leads with the hosted product and the start/join flow, then integrations per couple, then "Operator notes" (env vars incl. `WALKY_SIGNUPS`, `WALKY_MAX_SIGNUPS_PER_DAY`, legacy space, reminders being legacy-only, storage layout).
- Release notes for 0.4.0.
- `.env.example`: `WALKY_TOKEN` marked optional (legacy space), new vars added.

### Task 7: Final verification

- [ ] `npm test`, `npm run lint`, `npm run build` all pass; report counts.
- [ ] Android gradle check, or state plainly that it could not be run.
- [ ] Fresh-eyes review of the whole diff (code-review subagent), fix real findings.
