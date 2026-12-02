import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNativeFixes } from '../lib/walky/native-fixes';
import { TrackRecorder } from '../lib/walky/track';

void test('native fixes parse in order and junk is skipped', () => {
  const now = 1_800_000_000_000;
  const fixes = parseNativeFixes(
    JSON.stringify([
      [30.2672, -97.7431, 4.5, now - 2000, 1.4],
      [30.2673, -97.7431, 5, now - 1000, null],
      ['x', 1, 2, 3, 4],
      [91, 0, 5, now, 1],
      [30.2674, -97.7431, -1, now, 1],
      [30.2675, -97.7431, 6, now + 60_000, 1.2],
      'nope',
    ]),
    now,
  );
  assert.equal(fixes.length, 3);
  assert.deepEqual(fixes[0], {
    lat: 30.2672,
    lng: -97.7431,
    accuracy: 4.5,
    time: now - 2000,
    speed: 1.4,
  });
  assert.equal(fixes[1].speed, null);
  assert.equal(fixes[2].time, now, 'future timestamps are clamped');
});

void test('bad payloads give no fixes', () => {
  for (const bad of [undefined, null, '', '{', '{"a":1}', 42])
    assert.deepEqual(parseNativeFixes(bad), []);
});

void test('a walk collected in the background replays into a full route', () => {
  const start = 1_800_000_000_000;
  // Ten minutes north at walking pace, one fix a second, delivered in one batch.
  const rows = Array.from({ length: 600 }, (_, i) => [
    30.2672 + i * 0.0000126,
    -97.7431,
    5,
    start + (i + 1) * 1000,
    1.4,
  ]);
  const rec = new TrackRecorder(start);
  let accepted = 0;
  for (const fix of parseNativeFixes(JSON.stringify(rows), start + 601_000))
    if (rec.addFix(fix).accepted) accepted++;
  assert.ok(accepted > 50, `expected a dense route, got ${accepted} points`);
  assert.ok(
    rec.distance > 750 && rec.distance < 900,
    `expected about 840 m, got ${rec.distance}`,
  );
});
