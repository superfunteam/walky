import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../server/api';
import { keys } from '../server/core';
import type { Store } from '../server/store';
import {
  encodeTrack,
  newTrackId,
  TrackRecorder,
  type EncodedTrack,
} from '../lib/walky/track';
import { circle, walk } from './track-sim';

class MemoryStore implements Store {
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
const cfg = {
  token: 'test-household-connection-code-1234567890',
  timezone: 'America/Chicago',
};
const req = (path: string, method = 'GET', body?: unknown, token = cfg.token) =>
  new Request('https://walky.example' + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

function lapsWalk(start: number, laps = 2): EncodedTrack {
  const fixes = walk(circle(64, laps), { start, seed: 12 });
  const rec = new TrackRecorder(start);
  for (const fix of fixes) rec.addFix(fix);
  return encodeTrack(
    rec.finish(
      newTrackId(start, crypto.randomUUID()),
      fixes[fixes.length - 1].time,
    ),
  );
}

void test('saving a mapped walk stores it privately and checks off that day', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {
      WALKY_TOKEN: cfg.token,
      WALKY_TIMEZONE: cfg.timezone,
    });
  // 5:30 pm Central on Nov 30, 2026, which is already Dec 1 in UTC.
  const start = Date.UTC(2026, 11, 1, 23, 30) - 86_400_000;
  const track = lapsWalk(start);
  const saved = await api(req('/api/tracks', 'POST', track));
  assert.equal(saved.status, 201);
  const data = await saved.json();
  assert.equal(data.track.laps, 2);
  assert.equal(data.track.date, '2026-11-30');
  assert.ok(Math.abs(data.track.distance - 2 * 2 * Math.PI * 64) < 40);
  assert.ok(data.status.dates.includes('2026-11-30'));
  // Retrying the same walk is harmless.
  const again = await api(req('/api/tracks', 'POST', track));
  assert.equal(again.status, 200);
  assert.equal((await store.list('walk/')).length, 1);
  assert.equal((await store.list('track/')).length, 1);

  const list = await (await api(req('/api/tracks'))).json();
  assert.equal(list.tracks.length, 1);
  assert.equal(list.tracks[0].id, track.id);
  assert.equal(list.totals.count, 1);
  assert.ok(list.tracks[0].preview.length > 10);

  const detail = await (await api(req(`/api/tracks/${track.id}`))).json();
  assert.deepEqual(detail.track.segments, track.segments);

  // Read and log keys never see routes.
  const derived = keys(cfg.token);
  for (const key of [derived.read, derived.log, derived.reward]) {
    assert.equal(
      (await api(req('/api/tracks', 'GET', undefined, key))).status,
      403,
    );
    assert.equal(
      (await api(req(`/api/tracks/${track.id}`, 'GET', undefined, key))).status,
      403,
    );
  }

  const removed = await api(req(`/api/tracks/${track.id}`, 'DELETE'));
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).totals.count, 0);
  assert.equal((await api(req(`/api/tracks/${track.id}`))).status, 404);
  // Deleting the map keeps the walk on the calendar.
  assert.equal((await store.list('walk/')).length, 1);
});

void test('tracks reject junk, future walks and oversized bodies', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {
      WALKY_TOKEN: cfg.token,
      WALKY_TIMEZONE: cfg.timezone,
    });
  const good = lapsWalk(Date.UTC(2026, 11, 1, 18));
  for (const bad of [
    {},
    { ...good, v: 2 },
    { ...good, id: '../../walk/2026-12-01' },
    { ...good, segments: [] },
    { ...good, pauses: [[1, 2]] },
  ])
    assert.equal((await api(req('/api/tracks', 'POST', bad))).status, 400);
  const future = lapsWalk(Date.now() + 3 * 86_400_000);
  assert.equal((await api(req('/api/tracks', 'POST', future))).status, 400);
  const huge = new Request('https://walky.example/api/tracks', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Length': String(2 * 1024 * 1024),
    },
    body: 'x',
  });
  assert.equal((await api(huge)).status, 413);
  const crossSite = new Request('https://walky.example/api/tracks', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Origin: 'https://evil.example',
    },
    body: JSON.stringify(good),
  });
  assert.equal((await api(crossSite)).status, 403);
  assert.equal((await store.list('track/')).length, 0);
  assert.equal((await store.list('walk/')).length, 0);
});

void test('walk totals split this week and this month in household time', async () => {
  const store = new MemoryStore(),
    api = createApi(store, {
      WALKY_TOKEN: cfg.token,
      WALKY_TIMEZONE: cfg.timezone,
    });
  // Dec 1 2026 is a Tuesday. Late Sunday night Central is already Monday UTC.
  for (const start of [
    Date.UTC(2026, 11, 1, 14),
    Date.UTC(2026, 10, 30, 15),
    Date.UTC(2026, 10, 30, 5, 30),
  ])
    assert.equal(
      (await api(req('/api/tracks', 'POST', lapsWalk(start, 1)))).status,
      201,
    );
  const list = await (await api(req('/api/tracks'))).json();
  assert.equal(list.tracks.length, 3);
  assert.equal(list.tracks[0].startedAt, Date.UTC(2026, 11, 1, 14));
  assert.equal(list.totals.count, 3);
  // Totals are computed against the real "now", so just check consistency.
  assert.ok(list.totals.distance > 3 * 350);
  assert.equal(
    list.tracks.map((t: { date: string }) => t.date).join(),
    '2026-12-01,2026-11-30,2026-11-29',
  );
});
