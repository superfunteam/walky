import type { Fix } from '../lib/walky/track';

/** Deterministic pseudo-random numbers so simulated walks are repeatable. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ORIGIN = { lat: 30.2669, lng: -97.7729 };
const M_PER_DEG = 111_320;

/** Densifies a polyline (metres east/north of ORIGIN) to 1 m spacing. */
export function densify(points: [number, number][]) {
  const out: [number, number][] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1],
      [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay),
      steps = Math.max(1, Math.round(len));
    for (let s = 1; s <= steps; s++)
      out.push([ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps]);
  }
  return out;
}

export function circle(radius: number, laps: number, cx = 0, cy = radius) {
  const steps = Math.round((2 * Math.PI * radius * laps) / 1);
  return Array.from({ length: steps + 1 }, (_, i): [number, number] => {
    const a = -Math.PI / 2 + (i / steps) * laps * 2 * Math.PI;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
  });
}

/** Walks a metre path at `speed`, one fix per second, with GPS noise. */
export function walk(
  path: [number, number][],
  {
    speed = 1.35,
    noise = 3,
    accuracy = 6,
    seed = 7,
    start = Date.UTC(2026, 11, 1, 22, 0, 0),
    every = 1,
  } = {},
): Fix[] {
  const rand = random(seed);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  // Cumulative length along the dense path.
  const cum = [0];
  for (let i = 1; i < path.length; i++)
    cum.push(
      cum[i - 1] +
        Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]),
    );
  const total = cum[cum.length - 1];
  const fixes: Fix[] = [];
  let k = 0;
  for (let s = 0; s * speed * every <= total + 1e-9; s++) {
    const along = Math.min(total, s * speed * every);
    while (k < cum.length - 2 && cum[k + 1] < along) k++;
    const f = (along - cum[k]) / (cum[k + 1] - cum[k] || 1);
    const x = path[k][0] + (path[k + 1][0] - path[k][0]) * f + gauss() * noise;
    const y = path[k][1] + (path[k + 1][1] - path[k][1]) * f + gauss() * noise;
    fixes.push({
      lat: ORIGIN.lat + y / M_PER_DEG,
      lng:
        ORIGIN.lng + x / (M_PER_DEG * Math.cos((ORIGIN.lat * Math.PI) / 180)),
      accuracy: accuracy + Math.round(rand() * 4),
      time: start + s * every * 1000,
    });
  }
  return fixes;
}
