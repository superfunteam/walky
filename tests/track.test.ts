import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTrack,
  decodeInts,
  decodePath,
  decodeTrack,
  distance,
  encodeInts,
  encodePath,
  encodeTrack,
  newTrackId,
  TrackError,
  TrackRecorder,
  type Fix,
} from '../lib/walky/track';
import {
  formatDistance,
  formatDuration,
  formatPace,
} from '../lib/walky/track-format';
import { circle, densify, walk } from './track-sim';

const record = (
  fixes: Fix[],
  hooks: Record<number, (r: TrackRecorder) => void> = {},
) => {
  const rec = new TrackRecorder(fixes[0].time);
  const live: number[] = [];
  fixes.forEach((fix, i) => {
    hooks[i]?.(rec);
    const result = rec.addFix(fix);
    if (result.lap) live.push(result.lap.n);
  });
  const track = rec.finish(
    newTrackId(fixes[0].time, 'a1b2c3d4e5f6'),
    fixes[fixes.length - 1].time,
  );
  return { rec, track, live, analysis: analyzeTrack(track) };
};

void test('polyline integers round-trip, including large and negative values', () => {
  const values = [0, 1, -1, 31, -32, 1e5, -17_999_999, 3_456_789, 864_000];
  assert.deepEqual(decodeInts(encodeInts(values)), values);
  // Matches Google's reference polyline example.
  assert.equal(
    encodePath([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]),
    '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
  );
  assert.deepEqual(
    decodePath('_p~iF~ps|U_ulLnnqC_mqNvxq`@')[2],
    [-126.453, 43.252],
  );
  assert.throws(() => decodeInts('_p~iF~ps|U_ulLnnqC_mqNvxq'), TrackError);
});

void test('three laps around a 400 m track count three laps with honest times', () => {
  const fixes = walk(circle(400 / (2 * Math.PI), 3), { seed: 3 });
  const { analysis, live } = record(fixes);
  assert.equal(analysis.laps.length, 3, 'three laps');
  // The walk ends right on the start line, so the last lap settles at finish.
  assert.deepEqual(live, [1, 2]);
  for (const lap of analysis.laps) {
    assert.ok(Math.abs(lap.meters - 400) < 25, `lap ${lap.n}: ${lap.meters} m`);
    assert.ok(
      Math.abs(lap.ms / 1000 - 400 / 1.35) < 20,
      `lap ${lap.n}: ${lap.ms} ms`,
    );
  }
  assert.ok(Math.abs(analysis.distance - 1200) < 60, `${analysis.distance}`);
  assert.ok(analysis.gate && distance(analysis.gate, analysis.start!) < 15);
});

void test('an out-and-back down one street is not a lap', () => {
  const path = densify([
    [0, 0],
    [0, 600],
    [4, 600],
    [4, 0],
  ]);
  const { analysis } = record(walk(path, { seed: 11, noise: 4 }));
  assert.equal(analysis.laps.length, 0);
  assert.ok(Math.abs(analysis.distance - 1204) < 60, `${analysis.distance}`);
});

void test('a lollipop walk counts the loops but not the walk there and back', () => {
  const loop: [number, number][] = [
    [0, 200],
    [75, 200],
    [75, 300],
    [-75, 300],
    [-75, 200],
    [0, 200],
  ];
  const path = densify([[0, 0], ...loop, ...loop.slice(1), [0, 0]]);
  const { analysis } = record(walk(path, { seed: 5 }));
  assert.equal(analysis.laps.length, 2);
  const [first, second] = analysis.laps;
  assert.ok(Math.abs(first.start.d - 200) < 30, `lead-in ${first.start.d}`);
  for (const lap of [first, second])
    assert.ok(Math.abs(lap.meters - 500) < 30, `lap ${lap.n}: ${lap.meters}`);
  assert.ok(analysis.distance - second.end.d > 150, 'walk home stays extra');
});

void test('pausing mid-lap starts a new stretch and leaves the pause off the lap', () => {
  const fixes = walk(circle(70, 2), { seed: 9 });
  const pauseAt = 400;
  // Shift every fix after the pause by two minutes of standing around.
  const shifted = fixes.map((f, i) =>
    i >= pauseAt ? { ...f, time: f.time + 120_000 } : f,
  );
  const { track, analysis } = record(shifted, {
    [pauseAt]: (r) => {
      r.pause(shifted[pauseAt - 1].time + 1000);
      r.resume(shifted[pauseAt].time - 1000);
    },
  });
  assert.equal(track.segments.length, 2);
  assert.equal(track.pauses.length, 1);
  assert.equal(analysis.laps.length, 2);
  const lapSeconds = analysis.laps.map((l) => l.ms / 1000);
  const expected = (2 * Math.PI * 70) / 1.35;
  for (const s of lapSeconds) assert.ok(Math.abs(s - expected) < 20, `${s}`);
  assert.ok(
    Math.abs(analysis.elapsedMs / 1000 - fixes.length + 1) < 5,
    `elapsed ${analysis.elapsedMs}`,
  );
});

void test('GPS spikes, poor fixes and standing still do not add distance', () => {
  const still = walk(
    densify([
      [0, 0],
      [0, 0.01],
    ]),
    {
      speed: 0.00001,
      noise: 2.5,
      seed: 2,
    },
  ).slice(0, 300);
  const spiky = still.map((f, i) =>
    i === 120
      ? { ...f, lat: f.lat + 0.005 }
      : i === 121
        ? { ...f, accuracy: 300 }
        : f,
  );
  const { analysis } = record(spiky);
  assert.ok(analysis.distance < 30, `jitter distance ${analysis.distance}`);
  assert.ok(analysis.movingMs < 60_000, `moving ${analysis.movingMs}`);
  assert.equal(analysis.laps.length, 0);
});

void test('a real relocation is believed after a few consistent fixes', () => {
  const a = walk(
    densify([
      [0, 0],
      [0, 60],
    ]),
    { seed: 4 },
  );
  const later = walk(
    densify([
      [900, 0],
      [900, 60],
    ]),
    {
      seed: 6,
      start: a[a.length - 1].time + 2000,
    },
  );
  const { analysis } = record([...a, ...later]);
  assert.ok(analysis.distance > 900, `${analysis.distance}`);
});

void test('encoded walks are compact, validated and analyse the same after a round-trip', () => {
  const { track, analysis } = record(walk(circle(64, 2), { seed: 8 }));
  const encoded = encodeTrack(track);
  const json = JSON.stringify(encoded);
  assert.ok(json.length / analysis.points < 14, `${json.length} bytes`);
  const back = decodeTrack(JSON.parse(json));
  assert.equal(back.segments.flat().length, analysis.points);
  for (const [i, p] of track.segments[0].entries()) {
    const q = back.segments[0][i];
    assert.ok(distance(p, q) < 1.2);
    assert.ok(Math.abs(p.t - q.t) <= 50);
  }
  const again = analyzeTrack(back);
  assert.equal(again.laps.length, analysis.laps.length);
  assert.ok(Math.abs(again.distance - analysis.distance) < 5);
  assert.throws(() => decodeTrack({ ...encoded, id: 'nope' }), TrackError);
  assert.throws(
    () => decodeTrack({ ...encoded, id: newTrackId(1, 'abcdef123') }),
    TrackError,
  );
  assert.throws(
    () => decodeTrack({ ...encoded, endedAt: encoded.startedAt - 1 }),
    TrackError,
  );
  assert.throws(
    () =>
      decodeTrack({
        ...encoded,
        segments: [{ p: encoded.segments[0].p, t: '?', a: '?' }],
      }),
    TrackError,
  );
});

void test('distance, duration and pace read naturally', () => {
  assert.deepEqual(formatDistance(1609.344 * 1.234, 'mi'), {
    value: '1.23',
    unit: 'mi',
  });
  assert.equal(formatDistance(12_345, 'km').value, '12.3');
  assert.equal(formatDuration(65_000), '1:05');
  assert.equal(formatDuration(3_753_000), '1:02:33');
  assert.equal(formatPace(1 / 1.35, 'mi'), '19:52');
  assert.equal(formatPace(null, 'mi'), '–:––');
});
