import { randomBytes, randomUUID } from 'node:crypto';
import { ApiError, equal, getToken, hash, keys, type Config } from './core';
import type { Store } from './store';

export type Scope = 'owner' | 'read' | 'log' | 'reward';
export type ScopedKeys = { read: string; log: string; reward: string };
export type Couple = {
  id: string;
  names: [string, string];
  timezone: string;
  createdAt: string;
  legacy?: true;
};
/** Credentials live apart from the profile so edits can never rewrite them. */
type Credentials = { secretHash: string; keyHashes: ScopedKeys };
export type Session = {
  role: Scope;
  cfg: Config;
  store: Store;
  couple: Couple;
  /** Only present for the owner: scoped links are derived from the code. */
  keys?: ScopedKeys;
};
export type Env = Record<string, string | undefined>;

const CODE = /^(?:(r|l|rw)_)?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{1,128})$/;
const PREFIX: Record<string, Exclude<Scope, 'owner'>> = {
  r: 'read',
  l: 'log',
  rw: 'reward',
};
const UNSAFE = new Set([
  0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067,
  0x2068, 0x2069,
]);
const NOT_CONNECTED = 'Start or join a Walky first.';
const WRONG_LINK =
  'That link no longer opens this Walky. Ask your partner for the current one.';
const recordKey = (id: string) => `couple/${id}`;
const credentialKey = (id: string) => `couple-key/${id}`;
const goneKey = (id: string) => `couple-gone/${id}`;
const DEVICES = 'device/';
const dataPrefix = (id: string) => `c/${id}/`;

/** A view of the store in which every key lives under one couple's prefix. */
export function scopedStore(store: Store, prefix: string): Store {
  return {
    get: (key) => store.get(prefix + key),
    set: (key, data, onlyIfNew) => store.set(prefix + key, data, onlyIfNew),
    remove: (key) => store.remove(prefix + key),
    list: async (p) =>
      (await store.list(prefix + p)).map((key) => key.slice(prefix.length)),
  };
}

export function coupleKeys(code: string): ScopedKeys {
  const id = code.split('.')[0];
  return {
    read: `r_${id}.${hash(code + ':read')}`,
    log: `l_${id}.${hash(code + ':log')}`,
    reward: `rw_${id}.${hash(code + ':reward')}`,
  };
}

function validTimezone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

function details(input: unknown) {
  const data = (input ?? {}) as { names?: unknown; timezone?: unknown };
  if (!Array.isArray(data.names) || data.names.length !== 2)
    throw new ApiError(400, 'Tell us both of your names.');
  const names = data.names.map((name) =>
    typeof name === 'string' ? name.trim() : '',
  );
  for (const name of names)
    if (
      !name ||
      [...name].length > 24 ||
      // Control characters, bidi overrides and line separators.
      [...name].some(
        (ch) =>
          UNSAFE.has(ch.codePointAt(0)!) ||
          ch < ' ' ||
          (ch >= '\x7f' && ch <= '\x9f'),
      )
    )
      throw new ApiError(400, 'Names need 1 to 24 characters each.');
  if (!validTimezone(data.timezone))
    throw new ApiError(400, 'Choose a time zone from the list.');
  return { names: names as [string, string], timezone: data.timezone };
}

function mint(id: string) {
  const code = `${id}.${randomBytes(32).toString('base64url')}`;
  const derived = coupleKeys(code);
  return {
    code,
    secretHash: hash(code),
    keyHashes: {
      read: hash(derived.read),
      log: hash(derived.log),
      reward: hash(derived.reward),
    },
  };
}

export async function createCouple(
  root: Store,
  input: unknown,
  now = new Date(),
): Promise<{ couple: Couple; code: string }> {
  const { names, timezone } = details(input);
  const id = randomBytes(16).toString('base64url');
  const { code, ...credentials } = mint(id);
  const couple: Couple = { id, names, timezone, createdAt: now.toISOString() };
  if (!(await root.set(credentialKey(id), credentials, true)))
    throw new ApiError(500, 'Could not start your Walky. Please try again.');
  await root.set(recordKey(id), couple);
  return { couple, code };
}

function legacySession(
  token: string,
  root: Store,
  scope: Scope,
  env: Env,
): Session | null {
  const legacy = env.WALKY_TOKEN || '';
  if (legacy.length < 32) return null;
  const derived = keys(legacy);
  const role: Scope | null = equal(token, legacy)
    ? 'owner'
    : equal(token, derived.read)
      ? 'read'
      : equal(token, derived.log)
        ? 'log'
        : equal(token, derived.reward)
          ? 'reward'
          : null;
  if (!role) return null;
  if (role !== 'owner' && role !== scope) throw new ApiError(403, WRONG_SCOPE);
  let timezone = env.WALKY_TIMEZONE || 'America/Chicago';
  if (!validTimezone(timezone)) timezone = 'America/Chicago';
  return {
    role,
    cfg: { token: role === 'owner' ? legacy : '', timezone },
    store: root,
    couple: {
      id: 'legacy',
      names: ['Clark', 'Angie'],
      timezone,
      createdAt: '2026-09-08T00:00:00.000Z',
      legacy: true,
    },
    ...(role === 'owner' ? { keys: derived } : {}),
  };
}
const WRONG_SCOPE = 'That link cannot perform this action.';

export async function resolveCode(
  token: string,
  root: Store,
  scope: Scope,
  env: Env,
): Promise<Session> {
  if (!token) throw new ApiError(401, NOT_CONNECTED);
  const legacy = legacySession(token, root, scope, env);
  if (legacy) return legacy;
  const match = CODE.exec(token);
  if (!match) throw new ApiError(403, WRONG_LINK);
  const role: Scope = match[1] ? PREFIX[match[1]] : 'owner';
  const [couple, credentials, gone] = await Promise.all([
    root.get<Couple>(recordKey(match[2])),
    root.get<Credentials>(credentialKey(match[2])),
    root.get(goneKey(match[2])),
  ]);
  if (!couple || !credentials || gone) throw new ApiError(403, WRONG_LINK);
  const expected =
    role === 'owner' ? credentials.secretHash : credentials.keyHashes[role];
  if (!equal(hash(token), expected)) throw new ApiError(403, WRONG_LINK);
  if (role !== 'owner' && role !== scope) throw new ApiError(403, WRONG_SCOPE);
  return {
    role,
    cfg: { token: role === 'owner' ? token : '', timezone: couple.timezone },
    store: scopedStore(root, dataPrefix(couple.id)),
    couple,
    ...(role === 'owner' ? { keys: coupleKeys(token) } : {}),
  };
}

export const resolve = (
  request: Request,
  root: Store,
  scope: Scope,
  env: Env,
) => resolveCode(getToken(request), root, scope, env);

async function load(root: Store, couple: Couple) {
  if (couple.legacy)
    throw new ApiError(400, 'This Walky is managed by its host.');
  const record = await root.get<Couple>(recordKey(couple.id));
  if (!record) throw new ApiError(401, NOT_CONNECTED);
  return record;
}

// Blobs offer no compare-and-set, so each kind of change owns its own key:
// the profile (names, time zone), the credentials, and one marker per joined
// device. A slow request can then never write back another kind's old value,
// and a Walky needs both profile and credentials to open at all.

export async function updateCouple(
  root: Store,
  couple: Couple,
  input: unknown,
): Promise<Couple> {
  const record = await load(root, couple);
  const next: Couple = { ...record, ...details(input) };
  await root.set(recordKey(record.id), next);
  // Deleted while this request was in flight: do not leave the names behind.
  if (await root.get(goneKey(record.id)))
    await root.remove(recordKey(record.id));
  return next;
}

export async function rotateCouple(
  root: Store,
  couple: Couple,
): Promise<{ couple: Couple; code: string }> {
  const record = await load(root, couple);
  const { code, ...credentials } = mint(record.id);
  await root.set(credentialKey(record.id), credentials);
  if (await root.get(goneKey(record.id)))
    await root.remove(credentialKey(record.id));
  const devices = scopedStore(root, dataPrefix(record.id));
  for (const key of await devices.list(DEVICES)) await devices.remove(key);
  return { couple: record, code };
}

export async function deleteCouple(root: Store, couple: Couple) {
  const record = await load(root, couple);
  // Data first, link last: if storage fails midway the couple is still signed
  // in and can simply try again.
  const stored = await root.list(dataPrefix(record.id));
  for (let i = 0; i < stored.length; i += 20)
    await Promise.all(stored.slice(i, i + 20).map((key) => root.remove(key)));
  // The marker holds nothing but the random id. It keeps a request that was
  // already in flight from bringing the Walky back by writing after us.
  await root.set(goneKey(record.id), { at: new Date().toISOString() });
  await root.remove(recordKey(record.id));
  await root.remove(credentialKey(record.id));
}

/** Best-effort count of devices that have opened the link; only drives a hint. */
export async function noteJoin(root: Store, couple: Couple) {
  if (couple.legacy) return;
  const devices = scopedStore(root, dataPrefix(couple.id));
  if ((await devices.list(DEVICES)).length >= 8) return;
  await devices.set(DEVICES + randomUUID(), { at: new Date().toISOString() });
}

export async function joinedDevices(root: Store, couple: Couple) {
  if (couple.legacy) return 2;
  const devices = scopedStore(root, dataPrefix(couple.id));
  return 1 + (await devices.list(DEVICES)).length;
}

/** One home or mobile IPv6 network (/64) counts as a single visitor. */
function visitorNetwork(ip: string) {
  const address = (ip || 'unknown').trim().toLowerCase();
  if (!address.includes(':') || address.startsWith('::ffff:')) return address;
  const [head, tail = ''] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = address.includes('::')
    ? [
        ...left,
        ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'),
        ...right,
      ]
    : left;
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':');
}

const PER_VISITOR_PER_HOUR = 5;
export async function signupGate(
  root: Store,
  ip: string,
  env: Env,
  now = new Date(),
) {
  if ((env.WALKY_SIGNUPS || '').toLowerCase() === 'off')
    throw new ApiError(
      503,
      'Walky isn’t taking new couples right now. Please check back soon.',
    );
  const hour = now.toISOString().slice(0, 13),
    day = hour.slice(0, 10);
  const configured = Number(env.WALKY_MAX_SIGNUPS_PER_DAY);
  const max = Number.isFinite(configured) && configured > 0 ? configured : 500;
  if ((await root.list(`signup-day/${day}/`)).length >= max)
    throw new ApiError(
      429,
      'So many new couples today that we’re catching our breath. Back tomorrow!',
    );
  // Only a salted hash of the address is kept, and only to count this hour.
  const visitor = hash(`${hour}:${visitorNetwork(ip)}`).slice(0, 32);
  let claimed = false;
  for (let slot = 0; slot < PER_VISITOR_PER_HOUR && !claimed; slot++)
    claimed = await root.set(
      `signup-ip/${hour}/${visitor}/${slot}`,
      { at: now.toISOString() },
      true,
    );
  if (!claimed)
    throw new ApiError(
      429,
      'That’s a lot of new Walkys from one place. Try again in an hour.',
    );
  await root.set(`signup-day/${day}/${randomUUID()}`, {
    at: now.toISOString(),
  });
  // Counters are only useful today: clear a batch of yesterday's on the way.
  const yesterday = new Date(now.getTime() - 86400000)
    .toISOString()
    .slice(0, 10);
  const old = [
    ...(await root.list(`signup-ip/${yesterday}`)),
    ...(await root.list(`signup-day/${yesterday}/`)),
  ].slice(0, 100);
  await Promise.all(old.map((key) => root.remove(key)));
}
