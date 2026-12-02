import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../server/api';
import { coupleKeys } from '../server/couples';
import { MemoryStore } from './couples.test';
import { encodeTrack, newTrackId, TrackRecorder } from '../lib/walky/track';
import { circle, walk } from './track-sim';
function mappedWalk(start: number) {
  const fixes = walk(circle(64, 2), { start, seed: 12 });
  const rec = new TrackRecorder(start);
  for (const fix of fixes) rec.addFix(fix);
  return encodeTrack(
    rec.finish(newTrackId(start, crypto.randomUUID()), fixes[fixes.length - 1].time),
  );
}
const ORIGIN = 'https://walky.example';
const LEGACY = 'legacy-household-connection-code-1234567890';
const call = (
  path: string,
  method = 'GET',
  body?: unknown,
  auth: { cookie?: string; bearer?: string; origin?: string } = {},
) =>
  new Request(ORIGIN + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth.cookie ? { Cookie: `walky=${encodeURIComponent(auth.cookie)}` } : {}),
      ...(auth.bearer ? { Authorization: `Bearer ${auth.bearer}` } : {}),
      ...(auth.origin ? { Origin: auth.origin } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const signup = async (
  api: (r: Request) => Promise<Response>,
  names = ['Sam', 'Riley'],
) => {
  const response = await api(
    call('/api/couples', 'POST', { names, timezone: 'America/Denver' }),
  );
  assert.equal(response.status, 201);
  const data = (await response.json()) as {
    code: string;
    couple: { id: string; names: string[]; joinedDevices: number };
  };
  return { response, ...data };
};

void test('a couple signs up, logs a walk, and stays private from another couple', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.1');
  const a = await signup(api);
  const cookie = a.response.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly; SameSite=Lax; Path=\/; Max-Age=31536000; Secure/);
  assert.ok(cookie.includes(`walky=${encodeURIComponent(a.code)}`));
  assert.equal(a.response.headers.get('cache-control'), 'no-store');
  const logged = await api(
    call('/api/walks', 'POST', { date: '2026-01-05' }, { cookie: a.code }),
  );
  assert.equal(logged.status, 200);
  const mine = await (await api(call('/api/status', 'GET', undefined, { cookie: a.code }))).json();
  assert.equal(mine.total, 1);
  const b = await signup(api, ['Ana', 'Bo']);
  const theirs = await (await api(call('/api/status', 'GET', undefined, { cookie: b.code }))).json();
  assert.equal(theirs.total, 0);
  // Scoped links work for their own couple only.
  const ka = coupleKeys(a.code);
  assert.equal((await api(call(`/api/status?key=${ka.read}`))).status, 200);
  assert.equal((await api(call(`/api/log?key=${ka.read}`))).status, 403);
  assert.equal((await api(call(`/api/log?key=${ka.log}`))).status, 200);
  assert.equal((await api(call(`/api/rewards/next?key=${ka.reward}`))).status, 200);
  assert.equal((await api(call(`/api/challenges?key=${ka.reward}`))).status, 403);
  const settings = await (await api(call('/api/settings', 'GET', undefined, { cookie: a.code }))).json();
  assert.equal(settings.connectionCode, a.code);
  assert.equal(settings.read, ka.read);
  assert.equal(settings.timezone, 'America/Denver');
  assert.deepEqual(settings.couple.names, ['Sam', 'Riley']);
  assert.equal('reminders' in settings, false);
});

void test('another website cannot log a walk through a signed-in browser', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.7');
  const a = await signup(api);
  const navigated = new Request(ORIGIN + '/api/log', {
    headers: {
      Cookie: `walky=${encodeURIComponent(a.code)}`,
      'Sec-Fetch-Site': 'cross-site',
    },
  });
  assert.equal((await api(navigated)).status, 403);
  const status = async () =>
    (await (await api(call('/api/status', 'GET', undefined, { cookie: a.code }))).json()).total;
  assert.equal(await status(), 0);
  // The private shortcut link still works from anywhere: that is its purpose.
  const shortcut = new Request(`${ORIGIN}/api/log?key=${coupleKeys(a.code).log}`, {
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal((await api(shortcut)).status, 200);
  assert.equal(await status(), 1);
});

void test('sign-up is same-origin, validated and rate limited', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.2');
  assert.equal(
    (await api(call('/api/couples', 'POST', { names: ['A', 'B'], timezone: 'UTC' }, { origin: 'https://evil.example' }))).status,
    403,
  );
  assert.equal(
    (await api(call('/api/couples', 'POST', { names: ['', 'B'], timezone: 'UTC' }))).status,
    400,
  );
  // Invalid attempts do not use up the visitor's allowance.
  for (let i = 0; i < 5; i++) await signup(api);
  assert.equal(
    (await api(call('/api/couples', 'POST', { names: ['A', 'B'], timezone: 'UTC' }))).status,
    429,
  );
  const closed = createApi(new MemoryStore(), { WALKY_SIGNUPS: 'off' }, '203.0.113.3');
  assert.equal(
    (await closed(call('/api/couples', 'POST', { names: ['A', 'B'], timezone: 'UTC' }))).status,
    503,
  );
});

void test('joining by link: preview shows names, joining sets the cookie and counts the device', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.4');
  const a = await signup(api);
  const preview = await api(call('/api/household/preview', 'POST', { token: a.code }));
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('set-cookie'), null);
  assert.deepEqual(await preview.json(), { names: ['Sam', 'Riley'] });
  assert.equal(
    (await api(call('/api/household/preview', 'POST', { token: coupleKeys(a.code).read }))).status,
    403,
  );
  assert.equal(
    (await api(call('/api/household/preview', 'POST', { token: 'garbage' }))).status,
    403,
  );
  assert.equal((await api(call('/api/household/preview', 'POST', {}))).status, 400);
  // A pasted link works as well as the raw code.
  const joined = await api(
    call('/api/household', 'POST', { token: `${ORIGIN}/join#${a.code}` }),
  );
  assert.equal(joined.status, 200);
  assert.ok(joined.headers.get('set-cookie')!.includes(encodeURIComponent(a.code)));
  assert.deepEqual((await joined.json()).names, ['Sam', 'Riley']);
  const couple = await (await api(call('/api/couple', 'GET', undefined, { cookie: a.code }))).json();
  assert.equal(couple.couple.joinedDevices, 2);
});

void test('editing, exporting, getting a new link, signing out and deleting', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.5');
  const a = await signup(api);
  const auth = { cookie: a.code };
  await api(call('/api/walks', 'POST', { date: '2026-01-05' }, auth));
  await api(call('/api/challenges', 'POST', { kind: 'streak', reward: 'Pie', target: 3 }, auth));
  const patched = await api(
    call('/api/couple', 'PATCH', { names: ['Sam', 'Ri'], timezone: 'Europe/Paris' }, auth),
  );
  assert.deepEqual((await patched.json()).couple.names, ['Sam', 'Ri']);
  assert.equal(
    (await api(call('/api/couple', 'PATCH', { names: ['Sam', 'Ri'], timezone: 'Nope' }, auth))).status,
    400,
  );
  const exported = await api(call('/api/couple/export', 'GET', undefined, auth));
  assert.match(exported.headers.get('content-disposition')!, /attachment; filename="walky.json"/);
  const dump = await exported.json();
  assert.deepEqual(dump.walks, ['2026-01-05']);
  assert.equal(dump.challenges[0].reward, 'Pie');
  assert.equal(JSON.stringify(dump).includes(a.code.split('.')[1]), false);
  assert.equal(JSON.stringify(dump).includes('secretHash'), false);
  // Scoped keys cannot manage the couple.
  for (const [method, path] of [
    ['GET', '/api/couple'],
    ['PATCH', '/api/couple'],
    ['DELETE', '/api/couple'],
    ['POST', '/api/couple/rotate'],
    ['GET', '/api/couple/export'],
  ])
    assert.equal(
      (await api(call(path, method, method === 'GET' ? undefined : {}, { bearer: coupleKeys(a.code).read }))).status,
      403,
      `${method} ${path}`,
    );
  const rotated = await api(call('/api/couple/rotate', 'POST', {}, auth));
  const next = (await rotated.json()).code as string;
  assert.ok(rotated.headers.get('set-cookie')!.includes(encodeURIComponent(next)));
  assert.equal((await api(call('/api/status', 'GET', undefined, auth))).status, 403);
  assert.equal(
    (await (await api(call('/api/status', 'GET', undefined, { cookie: next }))).json()).total,
    1,
  );
  const out = await api(call('/api/signout', 'POST', {}, { cookie: next }));
  assert.match(out.headers.get('set-cookie')!, /walky=; .*Max-Age=0/);
  assert.equal((await api(call('/api/status', 'GET', undefined, { cookie: next }))).status, 200);
  const cross = await api(call('/api/couple', 'DELETE', {}, { cookie: next, origin: 'https://evil.example' }));
  assert.equal(cross.status, 403);
  const gone = await api(call('/api/couple', 'DELETE', {}, { cookie: next }));
  assert.equal(gone.status, 200);
  assert.match(gone.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal((await api(call('/api/status', 'GET', undefined, { cookie: next }))).status, 403);
  assert.deepEqual(
    [...store.data.keys()].filter((k) => k.includes(a.couple.id)),
    [`couple-gone/${a.couple.id}`],
  );
});

void test('the original household keeps its reminders note and cannot be deleted', async () => {
  const store = new MemoryStore(),
    api = createApi(store, { WALKY_TOKEN: LEGACY, CLARK: '+15125550100', ANGIE: '+15125550101', TEXTBELT: 'k' });
  const settings = await (await api(call('/api/settings', 'GET', undefined, { cookie: LEGACY }))).json();
  assert.equal(settings.reminders.configured, true);
  assert.equal(settings.couple.legacy, true);
  assert.equal((await api(call('/api/couple', 'DELETE', {}, { cookie: LEGACY }))).status, 400);
  assert.equal((await api(call('/api/couple/rotate', 'POST', {}, { cookie: LEGACY }))).status, 400);
});

void test('mapped walks are private to the couple, exported, and erased on delete', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {}, '203.0.113.8');
  const a = await signup(api);
  const b = await signup(api, ['Ana', 'Bo']);
  const track = mappedWalk(Date.now() - 3600_000);
  const saved = await api(call('/api/tracks', 'POST', track, { cookie: a.code }));
  assert.equal(saved.status, 201);
  const mine = await (await api(call('/api/tracks', 'GET', undefined, { cookie: a.code }))).json();
  assert.equal(mine.tracks.length, 1);
  assert.equal(mine.totals.count, 1);
  // The other couple sees nothing, even when they know the walk's id.
  const theirs = await (await api(call('/api/tracks', 'GET', undefined, { cookie: b.code }))).json();
  assert.equal(theirs.tracks.length, 0);
  assert.equal(theirs.totals.count, 0);
  assert.equal(
    (await api(call(`/api/tracks/${track.id}`, 'GET', undefined, { cookie: b.code }))).status,
    404,
  );
  assert.equal(
    (await api(call(`/api/tracks/${track.id}`, 'DELETE', {}, { cookie: b.code }))).status,
    200,
  );
  assert.equal(
    (await api(call(`/api/tracks/${track.id}`, 'GET', undefined, { cookie: a.code }))).status,
    200,
  );
  // Scoped shortcut keys never see routes.
  const ka = coupleKeys(a.code);
  for (const key of [ka.read, ka.log, ka.reward])
    assert.equal(
      (await api(call('/api/tracks', 'GET', undefined, { bearer: key }))).status,
      403,
    );
  // Every stored piece of the walk lives inside the couple's own space.
  for (const key of store.data.keys())
    if (key.includes('track')) assert.ok(key.startsWith(`c/${a.couple.id}/`), key);
  const dump = await (await api(call('/api/couple/export', 'GET', undefined, { cookie: a.code }))).json();
  assert.equal(dump.mappedWalks.length, 1);
  assert.deepEqual(dump.mappedWalks[0].track.segments, track.segments);
  assert.equal(
    (await (await api(call('/api/couple/export', 'GET', undefined, { cookie: b.code }))).json())
      .mappedWalks.length,
    0,
  );
  await api(call('/api/couple', 'DELETE', {}, { cookie: a.code }));
  assert.equal([...store.data.keys()].some((k) => k.includes('track')), false);
});
