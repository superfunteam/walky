# Walky public release: a space for every couple

Date: 2026-12-01. Status: awaiting Clark's approval.

## Intent

Walky is built for one couple (Clark and Angie): a single `WALKY_TOKEN`, one
shared storage namespace, their names in the copy. Clark wants it released to
the general public as a hosted consumer app at `https://walky.wims.vc`, focused
on couples walking together. A couple neither of them has met should be able to
visit the site, sign up as a couple, and log their first walk in one pleasant
flow.

## Goals

- Any couple can create their own private space from the home page in under a
  minute, with no email, password, or setup knowledge.
- The second partner joins by opening a link.
- Every existing feature works per couple: button, calendar, paper chain,
  Streaker deals and rewards, log/status/reward links, MCP, Android widgets.
- Clark and Angie's existing data, devices, TRMNL, and 4 pm texts keep working
  with no action on their part.
- The site reads as a consumer product: no Netlify, env var, or "token" wording
  in anything a couple sees.
- Basic consumer hygiene: privacy and terms pages, delete-our-space, export,
  sign-up abuse limits.

## Non-goals (this release)

- Self-hosting support or docs for third parties. (Clark: maybe later "for real
  nerds".)
- Email, password, or passkey accounts; email recovery.
- SMS reminders for public couples. Texts cost money per send and need consent.
- Play Store listing, iOS app, Android App Links verification.
- Groups larger than two, friends, leaderboards, individual scores, GPS.
- Cleaning up abandoned spaces automatically.
- Payments.

## Anti-goals

- A sign-up that feels like account creation (verify your email, choose a
  password).
- One couple ever seeing or affecting another couple's data.
- Breaking Clark and Angie's current setup or moving their data riskily.
- Public strangers receiving texts, or Clark's Textbelt balance being spent by
  them.

## Constraints

- Stack stays as is: Vite + React SPA, Netlify Functions, Netlify Blobs
  (strong consistency), no external database, no new vendors.
- All server logic takes a `Store` and a `Config { token, timezone }`
  (`server/store.ts`, `server/core.ts`). Tests use an in-memory `Store`.
- Derived scoped keys (read / log / reward) must remain per couple and unable
  to exceed their scope.
- Commit only when Clark asks; work on a branch, not `main`.
- `integrations/trmnl/` has Clark's uncommitted work. Do not touch it.

## Approaches considered

1. **Invite link, no accounts (chosen by Clark: "I love joining by link").**
   Creating a space mints a secret; the secret, carried in a link, is the key.
   Matches how Walky already authenticates, so integrations keep working.
   Trade-off: lose both phones without having saved the link and the space is
   unrecoverable.
2. **Email sign-in links.** Recoverable, but needs an email vendor, stores
   personal data, and adds an inbox round trip to the first minute.
3. **Passwords / passkeys.** Heaviest to build; poor fit for two people
   sharing one thing.

## What Clark decided

- Hosted by Clark; no self-hosting story for now.
- Sign-up is: visit, sign up a couple, get started, in one flow.
- Partner joins by link. No accounts.
- "Simple consumer app stuff."

Everything below is Claude's proposal unless marked otherwise.

## Design

### The flow

Signed-out home page (replaces today's disconnected state):

```
walky ✳
One couple. One daily yes.
[ short pitch + a peek of the button / chain ]

[ Start walking together ]        Have a link from your partner? Open it.
```

Start (a dialog or inline step, one screen):

```
Your name    [Sam   ]
Their name   [Riley ]
Time zone    America/Denver (detected)  change
[ Start our Walky ]   By starting you agree to the Terms and Privacy.
```

On submit the couple is created, this browser is signed in, and the app shows
the main button with an invite card:

```
Send Riley their link
[ Share ]  [ Copy ]  [ QR ]
Keep this link private. It is the key to your Walky.
```

The invite card stays reachable in Settings ("Invite / add a device") and
shows on the button view until dismissed or until a second device has joined
(tracked with a simple `joinedDevices` counter on the couple record,
incremented on each successful join, capped display only).

Partner opens `https://walky.wims.vc/join#<code>`: the page shows
"Join Sam & Riley's Walky?" with one button. Confirming sets the cookie and
lands on the main button. The explicit button stops link previewers and
accidental opens from doing anything; the code lives in the URL fragment so it
never reaches server logs or referrers.

The masthead's "Just the two of us" becomes the couple's names
("Sam & Riley").

### Identity and keys

- Couple id: 16 random bytes, base64url.
- Connection code: `<id>.<secret>` where secret is 32 random bytes base64url.
  Total stays over 32 characters, so the Android length check still passes.
- Couple record at `couple/<id>`:
  `{ id, names: [a, b], timezone, createdAt, secretHash, joinedDevices }`.
  Only a SHA-256 of the secret is stored.
- Scoped keys keep their current shape and derivation
  (`r_`, `l_`, `rw_` + hash of code + scope) but gain the id:
  `r_<id>.<hash>`. The server looks up the couple by id, then recomputes and
  compares in constant time. To verify without the plaintext secret, the
  record also stores hashes of the three derived keys.
- Auth transport is unchanged: `walky` HttpOnly cookie, `Authorization:
  Bearer`, or `?key=`.
- "Get a new link" in Settings rotates the secret. All devices and scoped
  links stop working; walks and deals stay. Requires typing a confirmation.

### Storage

A `scopedStore(store, prefix)` wrapper prefixes every key with `c/<id>/`, so
`server/core.ts`, `server/challenges.ts`, and MCP run unchanged against a
couple's slice. `list` strips the prefix on the way out.

**Legacy space.** If the presented code equals env `WALKY_TOKEN` (or its
existing derived keys), the request resolves to a built-in legacy couple that
uses the root store unprefixed, `WALKY_TIMEZONE`, and names "Clark & Angie".
No data moves. `WALKY_TOKEN` becomes optional: without it there is simply no
legacy space. The root key prefixes `c/` and `couple/` cannot collide with
legacy keys (`walk/`, `challenge*/`, `reminder/`).

A single `resolve(request, rootStore, scope)` replaces the
`config()` + `authenticate()` pair and returns `{ role, cfg, store, couple }`.

### API changes

- `POST /api/couples` `{ names: [a, b], timezone }` → creates a couple, sets
  the cookie, returns `{ couple, code }`. Same-origin only. Names trimmed,
  1–24 chars each, control characters rejected. Time zone validated with
  `Intl`.
- `GET /api/couple` (owner) → names, timezone, joinedDevices.
- `PATCH /api/couple` (owner) → edit names / timezone.
- `POST /api/couple/rotate` (owner) → new code, sets cookie.
- `DELETE /api/couple` (owner) → deletes every key under the couple's prefix
  and the record, clears the cookie. Not offered for the legacy space.
- `GET /api/couple/export` (owner) → JSON of walks and deals, as a download.
- `POST /api/household` stays as the join/sign-in call (used by `/join` and
  the Android WebView); additionally returns couple names. A preview call
  `POST /api/household/preview` `{ token }` returns just the names for the
  join confirmation without setting a cookie.
- `POST /api/signout` clears the cookie on this device.
- `GET /api/settings` drops the reminder block for public couples; legacy
  keeps it.
- `/mcp` resolves the couple from the Bearer code.

### Abuse and cost limits

- Rate-limit `POST /api/couples` per IP using Netlify's function rate limiting
  (verify current config syntax against Netlify docs at build time), with a
  conservative default such as 5 per hour per IP. If platform rate limiting is
  unavailable on Clark's plan, fall back to a Blobs-backed per-IP-hash daily
  counter.
- A global daily sign-up ceiling (env `WALKY_MAX_SIGNUPS_PER_DAY`, default
  500) as a circuit breaker; over the limit, sign-up shows a friendly "back
  tomorrow" message.
- Existing per-couple caps (4 KB bodies, 20 open deals) stay.
- Env `WALKY_SIGNUPS=off` closes sign-up without a deploy of new code.

### Time zones

Per couple, detected from the browser at sign-up and editable in Settings.
The client's hard-coded `America/Chicago` empty state uses the browser zone.

### Reminders

Unchanged and legacy-only: the scheduled function keeps reading the root
store and the `CLARK` / `ANGIE` env vars. Public couples see no reminder
section. `server/roasts.ts` is untouched.

### Copy and pages

- Remove Netlify / `WALKY_TOKEN` / Clark / Angie wording from all UI.
  "Connection code" becomes "your link"; Settings shows the invite link, and
  the raw code only under "Android app".
- Settings sections for a public couple: Invite / add a device, Your Walky
  (names, time zone), Android app, Shortcuts & displays (log link, status
  feed, reward feed, MCP — kept, under an "Advanced" disclosure), Your data
  (export, get a new link, sign out, delete our Walky).
- Static pages `/privacy` and `/terms`, linked from the footer and sign-up.
  Plain-language drafts stating what is stored (two first names, a time zone,
  walk dates, deal text), that there is no tracking or advertising, how to
  delete, and a contact address. **Clark must review these and supply the
  contact address; they are drafts, not legal advice.**
- `index.html`: title, description, Open Graph tags, and a social image so
  shared links look right. `robots` allowed for `/`, `/privacy`, `/terms`.

### Android

- **The web session is the source of truth; the native side follows it.**
  Today `MainActivity.showApp()` overwrites the `walky` cookie from
  SharedPreferences on every launch, and `WalkSync` / widgets use that stored
  code as a Bearer. That would undo an in-app sign-up, new link, sign-out, or
  delete. Change: after each page load and when the app returns to the
  foreground, read the `walky` cookie back with `CookieManager` (it can read
  HttpOnly cookies). If it differs from the stored code, adopt it, clear the
  cached status, and refresh widgets and sync. If it is gone, clear the stored
  code and put widgets in their "open app to connect" state. The stored code
  is written into the cookie only when the cookie is absent on a cold start
  (upgrade path for existing installs). No JavaScript bridge.
- With that in place, a fresh install opens straight to the web landing page,
  so a couple can sign up or join inside the app. The native connection screen
  remains under App options → Connection for pasting a link or code by hand.
- Walks queued offline belong to the space they were tapped in: attempt to
  sync them before adopting a changed code; if the old code no longer works
  (rotated or deleted), discard them.
- Opening an invite link in the phone's browser does not open the app (no
  verified App Links this release). The join page tells Android users they can
  paste the link into the app.
- The connection screen accepts a pasted invite link as well as a raw code
  (extracts the fragment), and hides the service address behind "Advanced".
- Copy loses "connection code" in favour of "your Walky link".
- Version bump and release notes. Sideloaded APK from GitHub Releases remains
  the distribution; Settings links to it as today.
- Clark's installed app keeps working with the legacy code.

### README

Rewritten around the hosted product: what Walky is, how a couple starts, the
integrations, then operator notes (env vars, legacy space, limits). The
single-household setup instructions move under operator notes.

### Testing

Extend `tests/core.test.ts` with: couple creation and validation; join by
code; isolation between two couples for walks, deals, and every scoped key;
scoped keys cannot cross couples or scopes; rotation invalidates old code and
keys; delete removes only that couple's keys; export contents; legacy token
still reads root data and public couples cannot; sign-up limits; per-couple
time zone "today". Existing tests must keep passing. Android: unit test for
invite-link parsing; `./gradlew assembleDebug lintDebug testDebugUnitTest`.
Browser check of the full flow in two separate sessions against local dev.

## Hard to change after launch

These are Claude's calls and become expensive to reverse once real couples
exist. Clark's approval of this document covers them.

- Both partners are equal owners. The invite link is the full key: whoever
  holds it can log, edit, get a new link, or delete the space.
- Only a hash of the secret is stored, so nobody, including Clark as
  operator, can recover a space whose link is lost.
- Code format `<id>.<secret>`; scoped keys `r_<id>.<hash>` and so on.
- Clark and Angie's space stays where it is in storage, unprefixed.

## Left to the builder

- Exact component structure, visual design of the landing and invite card
  (stay within the existing Walky look), QR generation method (prefer a tiny
  dependency-free generator or a small well-known package), and copy polish.
- Whether the start step is a dialog or inline.
- Key naming inside the couple record.

## Open items for Clark (do not block the build)

- Contact email for privacy/terms.
- `public/walk.svg` licence: the README says attribution may be required for
  distribution. Clark needs to confirm its source.
- Netlify plan limits for Blobs and function invocations at public scale.
- Whether to open Android to the Play Store later.
