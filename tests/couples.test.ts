import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keys, logWalk, status } from '../server/core';
import {
  coupleKeys,
  createCouple,
  deleteCouple,
  joinedDevices,
  noteJoin,
  resolveCode,
  rotateCouple,
  scopedStore,
  signupGate,
  updateCouple,
} from '../server/couples';
import type { Store } from '../server/store';
export class MemoryStore implements Store {
  data = new Map<string, unknown>();
  async get<T>(k: string) {
    return (this.data.get(k) ?? null) as T | null;
  }
  async set(k: string, v: unknown, only = false) {
    if (only && this.data.has(k)) return false;
    this.data.set(k, v);
    return true;
  }
  async remove(k: string) {
    this.data.delete(k);
  }
  async list(p: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
}
const input = (a = 'Sam', b = 'Riley', timezone = 'America/Denver') => ({
  names: [a, b],
  timezone,
});
const LEGACY = 'legacy-household-connection-code-1234567890';
const status4 = (p: Promise<unknown>, code: number) =>
  assert.rejects(p, (e: { status?: number }) => e.status === code);

void test('creating a couple mints a link code and stores no plaintext secret', async () => {
  const store = new MemoryStore();
  const { couple, code } = await createCouple(store, input());
  assert.match(code, /^[\w-]{22}\.[\w-]{43}$/);
  assert.deepEqual(couple.names, ['Sam', 'Riley']);
  assert.equal(couple.timezone, 'America/Denver');
  assert.equal('secretHash' in couple, false);
  const secret = code.split('.')[1];
  assert.equal(JSON.stringify([...store.data]).includes(secret), false);
  const session = await resolveCode(code, store, 'owner', {});
  assert.equal(session.role, 'owner');
  assert.equal(session.cfg.timezone, 'America/Denver');
  assert.deepEqual(session.keys, coupleKeys(code));
});

void test('couple names and time zones are validated and kept as plain text', async () => {
  const store = new MemoryStore();
  for (const bad of [
    input(''),
    input('   '),
    input('x'.repeat(25)),
    input('a\u0000b'),
    { names: 'Sam', timezone: 'America/Denver' },
    { names: ['Sam'], timezone: 'America/Denver' },
    input('Sam', 'Riley', 'Mars/Olympus'),
    null,
  ])
    await status4(createCouple(store, bad), 400);
  assert.equal(store.data.size, 0);
  const { couple } = await createCouple(
    store,
    input('  Sam 🥾 ', '<b>Riley</b>'),
  );
  assert.deepEqual(couple.names, ['Sam 🥾', '<b>Riley</b>']);
});

void test('two couples never see each other’s walks', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const b = await createCouple(store, input('Ana', 'Bo'));
  const sa = await resolveCode(a.code, store, 'owner', {});
  const sb = await resolveCode(b.code, store, 'owner', {});
  await logWalk(sa.store, sa.cfg);
  assert.equal((await status(sa.store, sa.cfg)).total, 1);
  assert.equal((await status(sb.store, sb.cfg)).total, 0);
  assert.deepEqual(
    (await sa.store.list('walk/')).map((k) => k.slice(0, 5)),
    ['walk/'],
  );
});

void test('scoped stores prefix writes and strip the prefix from listings', async () => {
  const root = new MemoryStore();
  const s = scopedStore(root, 'c/x/');
  await s.set('walk/2026-01-01', { ok: 1 });
  assert.deepEqual([...root.data.keys()], ['c/x/walk/2026-01-01']);
  assert.deepEqual(await s.list('walk/'), ['walk/2026-01-01']);
  assert.deepEqual(await s.get('walk/2026-01-01'), { ok: 1 });
  await s.remove('walk/2026-01-01');
  assert.equal(root.data.size, 0);
});

void test('scoped keys cannot cross scopes or couples', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const b = await createCouple(store, input('Ana', 'Bo'));
  const ka = coupleKeys(a.code),
    kb = coupleKeys(b.code);
  assert.match(ka.read, /^r_[\w-]{22}\.[0-9a-f]{64}$/);
  assert.equal((await resolveCode(ka.read, store, 'read', {})).role, 'read');
  assert.equal((await resolveCode(ka.log, store, 'log', {})).role, 'log');
  assert.equal(
    (await resolveCode(ka.reward, store, 'reward', {})).role,
    'reward',
  );
  assert.equal((await resolveCode(a.code, store, 'read', {})).role, 'owner');
  assert.equal(
    (await resolveCode(ka.read, store, 'read', {})).keys,
    undefined,
  );
  await status4(resolveCode(ka.read, store, 'log', {}), 403);
  await status4(resolveCode(ka.read, store, 'owner', {}), 403);
  await status4(resolveCode(ka.log, store, 'read', {}), 403);
  // A's read hash glued to B's id.
  const forged = 'r_' + b.couple.id + '.' + ka.read.split('.')[1];
  await status4(resolveCode(forged, store, 'read', {}), 403);
  // B's read key relabelled as a log key.
  await status4(resolveCode('l_' + kb.read.slice(2), store, 'log', {}), 403);
  // A's secret with B's id.
  await status4(
    resolveCode(b.couple.id + '.' + a.code.split('.')[1], store, 'owner', {}),
    403,
  );
});

void test('malformed codes are rejected without touching storage', async () => {
  const store = new MemoryStore();
  await createCouple(store, input());
  const before = JSON.stringify([...store.data]);
  for (const bad of [
    '',
    '../couple.x',
    'a/b.secret',
    '.secret',
    'nodot',
    'r_',
    'x'.repeat(22) + '.nope',
    'c/'.repeat(11) + '.x',
  ])
    await assert.rejects(
      resolveCode(bad, store, 'owner', {}),
      (e: { status?: number }) => e.status === 401 || e.status === 403,
      bad,
    );
  assert.equal(JSON.stringify([...store.data]), before);
});

void test('the legacy code keeps reading the original unprefixed data', async () => {
  const store = new MemoryStore();
  await store.set('walk/2026-01-01', { date: '2026-01-01' });
  const env = { WALKY_TOKEN: LEGACY, WALKY_TIMEZONE: 'America/Chicago' };
  const legacy = await resolveCode(LEGACY, store, 'owner', env);
  assert.equal(legacy.couple.legacy, true);
  assert.equal(legacy.role, 'owner');
  assert.equal((await status(legacy.store, legacy.cfg)).total, 1);
  assert.deepEqual(legacy.keys, keys(LEGACY));
  assert.equal(
    (await resolveCode(keys(LEGACY).read, store, 'read', env)).role,
    'read',
  );
  await status4(resolveCode(keys(LEGACY).read, store, 'log', env), 403);
  const pub = await createCouple(store, input());
  const session = await resolveCode(pub.code, store, 'owner', env);
  assert.equal((await status(session.store, session.cfg)).total, 0);
  assert.equal(session.couple.legacy, undefined);
  // Without the env var there is no legacy space.
  await status4(resolveCode(LEGACY, store, 'owner', {}), 403);
  // Legacy cannot be edited, rotated or deleted through the app.
  await status4(updateCouple(store, legacy.couple, input()), 400);
  await status4(rotateCouple(store, legacy.couple), 400);
  await status4(deleteCouple(store, legacy.couple), 400);
  assert.equal(store.data.has('walk/2026-01-01'), true);
});

void test('getting a new link invalidates the old code and keys but keeps walks', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const s = await resolveCode(a.code, store, 'owner', {});
  await logWalk(s.store, s.cfg);
  const next = await rotateCouple(store, s.couple);
  assert.notEqual(next.code, a.code);
  assert.equal(next.code.split('.')[0], a.couple.id);
  await status4(resolveCode(a.code, store, 'owner', {}), 403);
  await status4(resolveCode(coupleKeys(a.code).read, store, 'read', {}), 403);
  const s2 = await resolveCode(next.code, store, 'owner', {});
  assert.equal((await status(s2.store, s2.cfg)).total, 1);
});

void test('deleting a couple removes only their data', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const b = await createCouple(store, input('Ana', 'Bo'));
  const sa = await resolveCode(a.code, store, 'owner', {});
  const sb = await resolveCode(b.code, store, 'owner', {});
  await logWalk(sa.store, sa.cfg);
  await logWalk(sb.store, sb.cfg);
  await deleteCouple(store, sa.couple);
  // Only the empty tombstone remains.
  assert.deepEqual(
    [...store.data.keys()].filter((k) => k.includes(a.couple.id)),
    [`couple-gone/${a.couple.id}`],
  );
  await status4(resolveCode(a.code, store, 'owner', {}), 403);
  assert.equal((await status(sb.store, sb.cfg)).total, 1);
});

void test('editing a couple and counting joined devices', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const updated = await updateCouple(store, a.couple, {
    names: ['Sam', 'Ri'],
    timezone: 'Europe/Paris',
  });
  assert.deepEqual(updated.names, ['Sam', 'Ri']);
  await status4(updateCouple(store, a.couple, input('', 'x')), 400);
  await noteJoin(store, updated);
  const s = await resolveCode(a.code, store, 'owner', {});
  assert.equal(await joinedDevices(store, s.couple), 2);
  assert.equal(s.cfg.timezone, 'Europe/Paris');
});

void test('sign-up limits: per visitor, per day, and the off switch', async () => {
  const now = new Date('2026-12-01T10:15:00Z');
  let store = new MemoryStore();
  for (let i = 0; i < 5; i++) await signupGate(store, '203.0.113.9', {}, now);
  await status4(signupGate(store, '203.0.113.9', {}, now), 429);
  await signupGate(store, '203.0.113.10', {}, now);
  // A new hour frees the visitor.
  await signupGate(store, '203.0.113.9', {}, new Date('2026-12-01T11:00:00Z'));
  assert.equal(JSON.stringify([...store.data]).includes('203.0.113'), false);
  store = new MemoryStore();
  const env = { WALKY_MAX_SIGNUPS_PER_DAY: '2' };
  await signupGate(store, '198.51.100.1', env, now);
  await signupGate(store, '198.51.100.2', env, now);
  await status4(signupGate(store, '198.51.100.3', env, now), 429);
  await status4(
    signupGate(new MemoryStore(), '198.51.100.4', { WALKY_SIGNUPS: 'off' }, now),
    503,
  );
});

void test('each couple’s today follows their own time zone', async () => {
  const store = new MemoryStore();
  const now = new Date('2026-12-01T10:30:00Z');
  const east = await createCouple(
    store,
    input('A', 'B', 'Pacific/Kiritimati'),
  );
  const west = await createCouple(store, input('C', 'D', 'Pacific/Pago_Pago'));
  const se = await resolveCode(east.code, store, 'owner', {});
  const sw = await resolveCode(west.code, store, 'owner', {});
  assert.equal((await status(se.store, se.cfg, now)).today, '2026-12-02');
  assert.equal((await status(sw.store, sw.cfg, now)).today, '2026-11-30');
});

/** Reads come from an old snapshot, writes go to the live store: a slow request. */
class StaleReads extends MemoryStore {
  constructor(
    private live: MemoryStore,
    private snapshot: Map<string, unknown>,
  ) {
    super();
  }
  async get<T>(k: string) {
    return (this.snapshot.get(k) ?? null) as T | null;
  }
  async set(k: string, v: unknown, only = false) {
    return this.live.set(k, v, only);
  }
  async remove(k: string) {
    return this.live.remove(k);
  }
  async list(p: string) {
    return this.live.list(p);
  }
}

void test('a slow join or edit cannot undo a new link', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const before = new Map(store.data);
  const next = await rotateCouple(store, a.couple);
  const slow = new StaleReads(store, before);
  await noteJoin(slow, a.couple);
  await updateCouple(slow, a.couple, input('Sam', 'Ri'));
  await status4(resolveCode(a.code, store, 'owner', {}), 403);
  const s = await resolveCode(next.code, store, 'owner', {});
  assert.deepEqual(s.couple.names, ['Sam', 'Ri']);
});

void test('a slow join, edit or new link cannot bring back a deleted Walky', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const before = new Map(store.data);
  await deleteCouple(store, a.couple);
  const slow = new StaleReads(store, before);
  await noteJoin(slow, a.couple);
  await updateCouple(slow, a.couple, input('Sam', 'Ri'));
  const rotated = await rotateCouple(slow, a.couple);
  await status4(resolveCode(a.code, store, 'owner', {}), 403);
  await status4(resolveCode(rotated.code, store, 'owner', {}), 403);
});

void test('a delete that fails midway can be retried', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  const s = await resolveCode(a.code, store, 'owner', {});
  await logWalk(s.store, s.cfg);
  const remove = store.remove.bind(store);
  let fail = true;
  store.remove = async (k: string) => {
    if (fail && k.includes('/walk/')) throw new Error('storage hiccup');
    return remove(k);
  };
  await assert.rejects(deleteCouple(store, a.couple));
  // Still signed in, so the couple can try again.
  const again = await resolveCode(a.code, store, 'owner', {});
  fail = false;
  await deleteCouple(store, again.couple);
  await status4(resolveCode(a.code, store, 'owner', {}), 403);
  assert.equal((await store.list(`c/${a.couple.id}/`)).length, 0);
});

void test('joined devices are counted without touching the couple record', async () => {
  const store = new MemoryStore();
  const a = await createCouple(store, input());
  assert.equal(await joinedDevices(store, a.couple), 1);
  await noteJoin(store, a.couple);
  assert.equal(await joinedDevices(store, a.couple), 2);
  const next = await rotateCouple(store, a.couple);
  assert.equal(await joinedDevices(store, next.couple), 1);
});

void test('one IPv6 network shares a sign-up allowance and old counters are cleared', async () => {
  const store = new MemoryStore();
  const now = new Date('2026-12-01T10:15:00Z');
  for (let i = 0; i < 5; i++)
    await signupGate(store, `2001:db8:1:2:${i}::1`, {}, now);
  await status4(signupGate(store, '2001:db8:1:2:ffff::9', {}, now), 429);
  await signupGate(store, '2001:db8:1:3::1', {}, now);
  await signupGate(store, '203.0.113.50', {}, new Date('2026-12-02T10:15:00Z'));
  assert.equal(
    [...store.data.keys()].some((k) => k.includes('2026-12-01')),
    false,
  );
});
