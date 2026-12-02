/**
 * Walky's GPS walk engine. Shared by the browser recorder and the API, so it
 * stays pure: no DOM, no network, no clocks of its own.
 *
 * Pipeline: raw fixes -> accuracy gate -> spike rejection -> Kalman smoothing
 * -> minimum step -> trail (distance, moving time) -> loop and lap detection.
 */

export type LatLng = { lat: number; lng: number };
export type Fix = LatLng & {
  accuracy: number;
  time: number;
  /** Ground speed from the GPS chip, when the device reports it (m/s). */
  speed?: number | null;
};
export type TrackPoint = LatLng & { t: number; acc: number };
/** A manual pause, as epoch milliseconds. */
export type Pause = [start: number, end: number];
export type RecordedTrack = {
  id: string;
  startedAt: number;
  endedAt: number;
  pauses: Pause[];
  segments: TrackPoint[][];
};
/** A position along the trail: between point `idx` and `idx + 1`. */
export type LapMark = {
  idx: number;
  frac: number;
  t: number;
  d: number;
  lat: number;
  lng: number;
};
export type Lap = {
  n: number;
  start: LapMark;
  end: LapMark;
  ms: number;
  meters: number;
};

export const GPS = {
  /** Fixes less precise than this (metres) are ignored. */
  maxAccuracy: 40,
  /** Faster than a brisk run means a GPS jump, not a walk (m/s). */
  maxSpeed: 8,
  /** Consecutive jumps after which we believe the new position. */
  spikeReset: 5,
  /** A new point must be this far from the last (scaled by accuracy). */
  minStep: 4,
  maxStep: 12,
  stepFactor: 0.6,
  /** Kalman process noise (m/s): low enough to calm jitter at walking pace. */
  processNoise: 1.5,
  /** Slower progress than this counts as standing around (m/s). */
  slowest: 0.6,
};

export const LAP_RULES = {
  /** Shortest loop that counts as a lap (metres). */
  minLap: 150,
  /** Gate radius bounds: how close you must pass to close a loop (metres). */
  radius: 20,
  maxRadius: 32,
  /** You must wander this far from the gate before the next lap can close. */
  away: 45,
  /** A loop must enclose real area and be roughly round, which tells a loop
   *  from an out-and-back that simply retraces the street. */
  minArea: 900,
  minRoundness: 0.1,
  /** Metres past the closest approach before a lap is confirmed. */
  settle: 6,
};

export const TRACK_LIMITS = {
  maxPoints: 20000,
  maxSegments: 200,
  maxPauses: 500,
  maxDurationMs: 24 * 3600_000,
  earliest: Date.UTC(2020, 0, 1),
};

const EARTH = 6371008.8;
const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** Great-circle distance in metres. */
export function distance(a: LatLng, b: LatLng) {
  const dLat = (b.lat - a.lat) * RAD,
    dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Milliseconds between two instants, minus any manual pauses inside them. */
export function activeMs(from: number, to: number, pauses: Pause[]) {
  let ms = Math.max(0, to - from);
  for (const [s, e] of pauses)
    ms -= Math.max(0, Math.min(e, to) - Math.max(s, from));
  return Math.max(0, ms);
}

/** One-dimensional Kalman filter tuned for walking, in degrees with metre
 *  variance. Smooths jitter without lagging far behind the walker. */
export class Smoother {
  private lat = 0;
  private lng = 0;
  private variance = -1;
  private time = 0;
  reset() {
    this.variance = -1;
  }
  current() {
    return this.variance < 0
      ? null
      : { lat: this.lat, lng: this.lng, t: this.time };
  }
  process(lat: number, lng: number, accuracy: number, time: number) {
    const acc = Math.max(1, accuracy);
    if (this.variance < 0) {
      this.lat = lat;
      this.lng = lng;
      this.time = time;
      this.variance = acc * acc;
      return { lat, lng };
    }
    const dt = (time - this.time) / 1000;
    if (dt > 0) {
      this.variance += dt * GPS.processNoise ** 2;
      this.time = time;
    }
    const k = this.variance / (this.variance + acc * acc);
    this.lat += k * (lat - this.lat);
    this.lng += k * (lng - this.lng);
    this.variance *= 1 - k;
    return { lat: this.lat, lng: this.lng };
  }
}

/** All accepted points, flattened across pauses, with a local metric plane
 *  (metres east/north of the first point) for fast geometry. */
export class Trail {
  lat: number[] = [];
  lng: number[] = [];
  t: number[] = [];
  acc: number[] = [];
  x: number[] = [];
  y: number[] = [];
  /** Cumulative walked distance. Pause gaps add nothing. */
  d: number[] = [];
  segStart: number[] = [];
  private origin: LatLng | null = null;
  private kx = 0;
  get length() {
    return this.t.length;
  }
  push(p: TrackPoint, newSegment: boolean) {
    if (!this.origin) {
      this.origin = { lat: p.lat, lng: p.lng };
      this.kx = Math.cos(p.lat * RAD) * EARTH * RAD;
    }
    const i = this.length;
    const step =
      i && !newSegment
        ? distance({ lat: this.lat[i - 1], lng: this.lng[i - 1] }, p)
        : 0;
    if (!i || newSegment) this.segStart.push(i);
    this.lat.push(p.lat);
    this.lng.push(p.lng);
    this.t.push(p.t);
    this.acc.push(p.acc);
    this.x.push((p.lng - this.origin.lng) * this.kx);
    this.y.push((p.lat - this.origin.lat) * EARTH * RAD);
    this.d.push(i ? this.d[i - 1] + step : 0);
    return step;
  }
  point(i: number): TrackPoint {
    return {
      lat: this.lat[i],
      lng: this.lng[i],
      t: this.t[i],
      acc: this.acc[i],
    };
  }
  mark(idx: number, frac: number): LapMark {
    const j = Math.min(idx + 1, this.length - 1);
    const f = j === idx ? 0 : frac;
    const lerp = (a: number[]) => a[idx] + (a[j] - a[idx]) * f;
    return {
      idx,
      frac: f,
      t: lerp(this.t),
      d: lerp(this.d),
      lat: lerp(this.lat),
      lng: lerp(this.lng),
    };
  }
  segments(): TrackPoint[][] {
    return this.segStart.map((start, s) =>
      Array.from(
        { length: (this.segStart[s + 1] ?? this.length) - start },
        (_, k) => this.point(start + k),
      ),
    );
  }
}

type Closing = {
  ax: number;
  ay: number;
  anchor: LapMark;
  best: number;
  mark: LapMark;
  radius: number;
};

/**
 * Finds laps as they happen.
 *
 * Phase one looks for the first loop: the walker comes back within a few
 * metres of an earlier point after at least `minLap` metres, and the path in
 * between encloses a roundish area (so walking back down the same street is
 * not a lap). That earlier point becomes the lap gate. Phase two counts a lap
 * every time the walker wanders away from the gate and passes it again. Each
 * lap closes at the closest approach to the gate, interpolated between points.
 */
export class LapDetector {
  laps: Lap[] = [];
  private gatePoint: { x: number; y: number; lat: number; lng: number } | null =
    null;
  private armed = false;
  private closing: Closing | null = null;
  private lapStart: LapMark | null = null;
  private firstLap = 0;
  constructor(
    private trail: Trail,
    private pauses: () => Pause[],
  ) {}
  get gate(): LatLng | null {
    return this.gatePoint
      ? { lat: this.gatePoint.lat, lng: this.gatePoint.lng }
      : null;
  }
  /** Where the lap in progress started, once a gate exists. */
  get currentLapStart() {
    return this.lapStart;
  }
  update(i: number, slack = 1): Lap | null {
    const T = this.trail;
    const radius =
      clamp(T.acc[i] * 1.25, LAP_RULES.radius, LAP_RULES.maxRadius) * slack;
    if (this.closing) {
      const c = this.closing;
      const near = this.closest(i, c.ax, c.ay);
      if (near.dist < c.best) {
        c.best = near.dist;
        c.mark = near.mark;
      }
      const here = Math.hypot(T.x[i] - c.ax, T.y[i] - c.ay);
      if (
        here > c.best + Math.max(LAP_RULES.settle, c.radius * 0.35) ||
        here > c.radius + 10
      )
        return this.close();
      return null;
    }
    if (this.gatePoint && this.lapStart) {
      const g = this.gatePoint;
      if (Math.hypot(T.x[i] - g.x, T.y[i] - g.y) >= LAP_RULES.away)
        this.armed = true;
      const near = this.closest(i, g.x, g.y);
      if (
        this.armed &&
        near.dist <= radius &&
        T.d[i] - this.lapStart.d >=
          Math.max(LAP_RULES.minLap, this.firstLap * 0.5)
      )
        this.closing = {
          ax: g.x,
          ay: g.y,
          anchor: this.lapStart,
          best: near.dist,
          mark: near.mark,
          radius,
        };
      return null;
    }
    const reach = T.d[i] - LAP_RULES.minLap;
    if (reach < 0) return null;
    let lastChecked = Infinity,
      checks = 0;
    for (let j = lastAtMost(T.d, reach); j >= 0 && checks < 4; j--) {
      const dx = T.x[i] - T.x[j],
        dy = T.y[i] - T.y[j];
      if (dx * dx + dy * dy > radius * radius) continue;
      // Neighbours of a rejected candidate describe the same pass.
      if (lastChecked - T.d[j] < 25) continue;
      lastChecked = T.d[j];
      checks++;
      if (!this.isLoop(j, i)) continue;
      const near = this.closest(i, T.x[j], T.y[j]);
      this.closing = {
        ax: T.x[j],
        ay: T.y[j],
        anchor: T.mark(j, 0),
        best: near.dist,
        mark: near.mark,
        radius,
      };
      return null;
    }
    return null;
  }
  /** Settles the last lap when a walk ends at (or a few steps shy of) the
   *  gate, which is how most looping walks finish. */
  flush(): Lap | null {
    const last = this.trail.length - 1;
    if (!this.closing && last > 0) this.update(last, 1.6);
    return this.closing ? this.close() : null;
  }
  private close(): Lap {
    const c = this.closing!;
    this.closing = null;
    if (!this.gatePoint) {
      this.gatePoint = {
        x: c.ax,
        y: c.ay,
        lat: c.anchor.lat,
        lng: c.anchor.lng,
      };
      this.firstLap = c.mark.d - c.anchor.d;
    }
    const lap: Lap = {
      n: this.laps.length + 1,
      start: c.anchor,
      end: c.mark,
      meters: c.mark.d - c.anchor.d,
      ms: activeMs(c.anchor.t, c.mark.t, this.pauses()),
    };
    this.laps.push(lap);
    this.lapStart = c.mark;
    this.armed = false;
    return lap;
  }
  private closest(i: number, ax: number, ay: number) {
    const T = this.trail;
    if (i === 0)
      return { dist: Math.hypot(T.x[0] - ax, T.y[0] - ay), mark: T.mark(0, 0) };
    const h = i - 1,
      vx = T.x[i] - T.x[h],
      vy = T.y[i] - T.y[h],
      len = vx * vx + vy * vy;
    const f = len
      ? clamp(((ax - T.x[h]) * vx + (ay - T.y[h]) * vy) / len, 0, 1)
      : 1;
    return {
      dist: Math.hypot(T.x[h] + f * vx - ax, T.y[h] + f * vy - ay),
      mark: f >= 1 ? T.mark(i, 0) : T.mark(h, f),
    };
  }
  private isLoop(j: number, i: number) {
    const T = this.trail,
      ox = T.x[j],
      oy = T.y[j];
    let far = 0,
      twiceArea = 0;
    for (let k = j; k <= i; k++) {
      const n = k === i ? j : k + 1;
      far = Math.max(far, Math.hypot(T.x[k] - ox, T.y[k] - oy));
      twiceArea +=
        (T.x[k] - ox) * (T.y[n] - oy) - (T.x[n] - ox) * (T.y[k] - oy);
    }
    const area = Math.abs(twiceArea) / 2;
    const perimeter =
      T.d[i] - T.d[j] + Math.hypot(T.x[i] - ox, T.y[i] - oy) || 1;
    return (
      far >= LAP_RULES.away &&
      area >= LAP_RULES.minArea &&
      (4 * Math.PI * area) / perimeter ** 2 >= LAP_RULES.minRoundness
    );
  }
}

function lastAtMost(sorted: number[], value: number) {
  let lo = 0,
    hi = sorted.length - 1,
    found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= value) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export type FixResult = {
  accepted: boolean;
  lap: Lap | null;
  reason?: 'paused' | 'accuracy' | 'stale' | 'spike' | 'still';
};

/** Turns a stream of GPS fixes into a clean walk. */
export class TrackRecorder {
  readonly trail = new Trail();
  readonly lapDetector: LapDetector;
  pauses: Pause[] = [];
  pausedAt: number | null = null;
  movingMs = 0;
  private smoother = new Smoother();
  private newSegment = true;
  private spikes = 0;
  constructor(readonly startedAt: number) {
    this.lapDetector = new LapDetector(this.trail, () => this.pauses);
  }
  get distance() {
    return this.trail.length ? this.trail.d[this.trail.length - 1] : 0;
  }
  get laps() {
    return this.lapDetector.laps;
  }
  addFix(fix: Fix): FixResult {
    if (this.pausedAt !== null)
      return { accepted: false, lap: null, reason: 'paused' };
    if (!(fix.accuracy <= GPS.maxAccuracy))
      return { accepted: false, lap: null, reason: 'accuracy' };
    if (fix.time < this.startedAt - 2000)
      return { accepted: false, lap: null, reason: 'stale' };
    const n = this.trail.length;
    const prev = n && !this.newSegment ? this.trail.point(n - 1) : null;
    if (prev) {
      if (fix.time <= prev.t)
        return { accepted: false, lap: null, reason: 'stale' };
      const jump = distance(prev, fix),
        dt = (fix.time - prev.t) / 1000;
      if (jump / dt > GPS.maxSpeed && jump > 2 * fix.accuracy + 10) {
        if (++this.spikes < GPS.spikeReset)
          return { accepted: false, lap: null, reason: 'spike' };
        // The jump persisted, so it is real: follow the new position.
        this.smoother.reset();
      }
    }
    this.spikes = 0;
    const s = this.smoother.process(fix.lat, fix.lng, fix.accuracy, fix.time);
    const point = { lat: s.lat, lng: s.lng, t: fix.time, acc: fix.accuracy };
    if (prev) {
      const min = clamp(
        fix.accuracy * GPS.stepFactor,
        GPS.minStep,
        GPS.maxStep,
      );
      // The chip's Doppler speed is the best tell for standing still.
      const resting = fix.speed != null && fix.speed < 0.3;
      const step = distance(prev, point);
      if (step < min || (resting && step < min * 2))
        return { accepted: false, lap: null, reason: 'still' };
    }
    return { accepted: true, lap: this.accept(point) };
  }
  /** Adds an already-clean point (used when replaying a saved walk). */
  accept(point: TrackPoint): Lap | null {
    const fresh = this.newSegment || !this.trail.length;
    const prev = this.trail.length
      ? this.trail.point(this.trail.length - 1)
      : null;
    const step = this.trail.push(
      { ...point, acc: Math.round(point.acc) },
      fresh,
    );
    this.newSegment = false;
    if (!fresh && prev)
      this.movingMs += Math.min(point.t - prev.t, (step / GPS.slowest) * 1000);
    return this.lapDetector.update(this.trail.length - 1);
  }
  pause(now: number) {
    if (this.pausedAt === null) this.pausedAt = now;
  }
  resume(now: number) {
    if (this.pausedAt === null) return;
    if (now > this.pausedAt) this.pauses.push([this.pausedAt, now]);
    this.pausedAt = null;
    this.newSegment = true;
    this.smoother.reset();
  }
  /** Pace over the last minute or so, in seconds per metre, or null when
   *  standing still. */
  recentPace(now: number) {
    const T = this.trail,
      n = T.length;
    if (n < 2 || this.pausedAt !== null || now - T.t[n - 1] > 15000)
      return null;
    let k = n - 1;
    while (
      k > 0 &&
      T.t[n - 1] - T.t[k - 1] <= 60000 &&
      T.segStart.indexOf(k) < 0
    )
      k--;
    const meters = T.d[n - 1] - T.d[k],
      secs = (now - T.t[k]) / 1000;
    return meters >= 20 ? secs / meters : null;
  }
  /** The walk so far, without ending it (for saving progress). */
  snapshot(id: string, now: number): RecordedTrack {
    return {
      id,
      startedAt: this.startedAt,
      endedAt: Math.max(this.pausedAt ?? now, this.startedAt),
      pauses: this.pauses.map((p) => [...p] as Pause),
      segments: this.trail.segments(),
    };
  }
  /** Ends the walk. A walk that ends while paused ends when it was paused. */
  finish(id: string, now: number): RecordedTrack {
    const endedAt = this.pausedAt ?? now;
    // Points trail the walker by a few metres (minimum step and smoothing),
    // so finish where the walker actually stopped.
    const here = this.smoother.current();
    const n = this.trail.length;
    if (here && n && this.pausedAt === null && !this.newSegment) {
      const prev = this.trail.point(n - 1);
      if (here.t > prev.t && distance(prev, here) >= 1)
        this.accept({ ...here, acc: prev.acc });
    }
    this.lapDetector.flush();
    return {
      id,
      startedAt: this.startedAt,
      endedAt: Math.max(endedAt, this.startedAt),
      pauses: this.pauses.map((p) => [...p] as Pause),
      segments: this.trail.segments(),
    };
  }
  static replay(
    track: Pick<RecordedTrack, 'startedAt' | 'pauses' | 'segments'>,
  ) {
    const rec = new TrackRecorder(track.startedAt);
    rec.pauses = track.pauses.map((p) => [...p] as Pause);
    for (const segment of track.segments) {
      rec.newSegment = true;
      for (const point of segment) rec.accept(point);
    }
    return rec;
  }
}

export type TrackAnalysis = {
  distance: number;
  elapsedMs: number;
  movingMs: number;
  pausedMs: number;
  laps: Lap[];
  gate: LatLng | null;
  bounds: [west: number, south: number, east: number, north: number] | null;
  start: LatLng | null;
  end: LatLng | null;
  points: number;
};

export function analyzeTrack(track: RecordedTrack): TrackAnalysis {
  const rec = TrackRecorder.replay(track);
  rec.lapDetector.flush();
  const pausedMs =
    track.endedAt -
    track.startedAt -
    activeMs(track.startedAt, track.endedAt, track.pauses);
  const elapsedMs = Math.max(0, track.endedAt - track.startedAt - pausedMs);
  const T = rec.trail,
    n = T.length;
  let bounds: TrackAnalysis['bounds'] = null;
  if (n)
    bounds = [
      Math.min(...T.lng),
      Math.min(...T.lat),
      Math.max(...T.lng),
      Math.max(...T.lat),
    ];
  return {
    distance: rec.distance,
    elapsedMs,
    movingMs: Math.min(rec.movingMs, elapsedMs),
    pausedMs,
    laps: rec.laps,
    gate: rec.lapDetector.gate,
    bounds,
    start: n ? { lat: T.lat[0], lng: T.lng[0] } : null,
    end: n ? { lat: T.lat[n - 1], lng: T.lng[n - 1] } : null,
    points: n,
  };
}

/* ---------- Compact storage: Google polyline-style signed varints ---------- */

export type EncodedSegment = { p: string; t: string; a: string };
export type EncodedTrack = {
  v: 1;
  id: string;
  startedAt: number;
  endedAt: number;
  pauses: Pause[];
  segments: EncodedSegment[];
};

export class TrackError extends Error {}

export function encodeInts(values: number[]) {
  let out = '';
  for (const v of values) {
    let n = v < 0 ? -2 * v - 1 : 2 * v;
    while (n >= 32) {
      out += String.fromCharCode((32 | (n % 32)) + 63);
      n = Math.floor(n / 32);
    }
    out += String.fromCharCode(n + 63);
  }
  return out;
}

export function decodeInts(text: string) {
  const values: number[] = [];
  let n = 0,
    scale = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i) - 63;
    if (c < 0 || c > 63) throw new TrackError('Corrupt route data.');
    n += (c % 32) * scale;
    if (c >= 32) {
      scale *= 32;
      if (scale > 2 ** 45) throw new TrackError('Corrupt route data.');
      continue;
    }
    values.push(n % 2 ? -(n + 1) / 2 : n / 2);
    n = 0;
    scale = 1;
  }
  if (scale !== 1) throw new TrackError('Corrupt route data.');
  return values;
}

/** Standard 1e5 polyline of [lng, lat] pairs (for previews and thumbnails). */
export function encodePath(path: [number, number][]) {
  const out: number[] = [];
  let pl = 0,
    pn = 0;
  for (const [lng, lat] of path) {
    const la = Math.round(lat * 1e5),
      ln = Math.round(lng * 1e5);
    out.push(la - pl, ln - pn);
    pl = la;
    pn = ln;
  }
  return encodeInts(out);
}

export function decodePath(text: string): [number, number][] {
  const values = decodeInts(text);
  const path: [number, number][] = [];
  let la = 0,
    ln = 0;
  for (let i = 0; i + 1 < values.length; i += 2) {
    la += values[i];
    ln += values[i + 1];
    path.push([ln / 1e5, la / 1e5]);
  }
  return path;
}

export function encodeTrack(track: RecordedTrack): EncodedTrack {
  return {
    v: 1,
    id: track.id,
    startedAt: Math.round(track.startedAt),
    endedAt: Math.round(track.endedAt),
    pauses: track.pauses.map(([s, e]) => [Math.round(s), Math.round(e)]),
    segments: track.segments
      .filter((seg) => seg.length)
      .map((seg) => {
        const ll: number[] = [],
          ts: number[] = [],
          as: number[] = [];
        let pl = 0,
          pn = 0,
          pt = 0;
        for (const p of seg) {
          const la = Math.round(p.lat * 1e5),
            ln = Math.round(p.lng * 1e5),
            t = Math.max(pt, Math.round((p.t - track.startedAt) / 100));
          ll.push(la - pl, ln - pn);
          ts.push(t - pt);
          as.push(clamp(Math.round(p.acc), 0, 255));
          pl = la;
          pn = ln;
          pt = t;
        }
        return { p: encodeInts(ll), t: encodeInts(ts), a: encodeInts(as) };
      }),
  };
}

const ID = /^(\d{13})-[a-z0-9]{6,40}$/;
export const validTrackId = (id: unknown): id is string =>
  typeof id === 'string' && ID.test(id);
export const newTrackId = (startedAt: number, random: string) =>
  `${String(Math.round(startedAt)).padStart(13, '0')}-${random
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16)}`;

const isInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v);

/** Validates untrusted input and expands it to points. Throws TrackError. */
export function decodeTrack(input: unknown): RecordedTrack {
  const bad = (message: string): never => {
    throw new TrackError(message);
  };
  if (!input || typeof input !== 'object' || Array.isArray(input))
    bad('Expected a walk.');
  const data = input as Partial<EncodedTrack>;
  if (data.v !== 1) bad('Unsupported walk format.');
  if (!validTrackId(data.id)) bad('That walk needs a valid id.');
  const { startedAt, endedAt } = data;
  if (!isInt(startedAt) || !isInt(endedAt)) bad('Walk times are missing.');
  const start = startedAt as number,
    end = endedAt as number;
  if (Number(ID.exec(data.id as string)![1]) !== start)
    bad('Walk id and start time disagree.');
  if (start < TRACK_LIMITS.earliest || end < start)
    bad('Walk times are out of order.');
  if (end - start > TRACK_LIMITS.maxDurationMs)
    bad('Walks can be up to 24 hours long.');
  if (
    !Array.isArray(data.pauses) ||
    data.pauses.length > TRACK_LIMITS.maxPauses
  )
    bad('Walk pauses are malformed.');
  let last = start;
  const pauses: Pause[] = (data.pauses as unknown[]).map((p) => {
    if (!Array.isArray(p) || p.length !== 2 || !isInt(p[0]) || !isInt(p[1]))
      bad('Walk pauses are malformed.');
    const [s, e] = p as [number, number];
    if (s < last || e < s || e > end) bad('Walk pauses are out of order.');
    last = e;
    return [s, e];
  });
  if (
    !Array.isArray(data.segments) ||
    !data.segments.length ||
    data.segments.length > TRACK_LIMITS.maxSegments
  )
    bad('A walk needs at least one stretch of route.');
  let total = 0;
  const segments = (data.segments as unknown[]).map((raw) => {
    const seg = raw as Partial<EncodedSegment>;
    if (
      !seg ||
      typeof seg.p !== 'string' ||
      typeof seg.t !== 'string' ||
      typeof seg.a !== 'string' ||
      seg.p.length > 600_000
    )
      bad('Route data is malformed.');
    const ll = decodeInts(seg.p!),
      ts = decodeInts(seg.t!),
      as = decodeInts(seg.a!);
    const count = ts.length;
    if (!count || ll.length !== count * 2 || as.length !== count)
      bad('Route data is malformed.');
    total += count;
    if (total > TRACK_LIMITS.maxPoints) bad('That walk has too many points.');
    const points: TrackPoint[] = [];
    let la = 0,
      ln = 0,
      t = 0;
    for (let k = 0; k < count; k++) {
      la += ll[2 * k];
      ln += ll[2 * k + 1];
      t += ts[k];
      if (ts[k] < 0) bad('Route times must move forward.');
      const point = {
        lat: la / 1e5,
        lng: ln / 1e5,
        t: start + t * 100,
        acc: as[k],
      };
      if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180)
        bad('Route has an impossible position.');
      if (point.t > end + 60_000 || as[k] < 0 || as[k] > 255)
        bad('Route data is out of range.');
      points.push(point);
    }
    return points;
  });
  if (total < 2) bad('That walk is too short to map.');
  return { id: data.id!, startedAt: start, endedAt: end, pauses, segments };
}

/* ---------------------------- Summaries ---------------------------- */

export type TrackSummary = {
  id: string;
  startedAt: number;
  endedAt: number;
  date: string;
  distance: number;
  elapsedMs: number;
  movingMs: number;
  laps: number;
  bestLapMs: number | null;
  preview: string;
};

/** Douglas-Peucker in the local plane, loosened until it fits `max` points. */
export function simplify(points: LatLng[], max = 72): LatLng[] {
  if (points.length <= max) return points;
  const kx = Math.cos(points[0].lat * RAD);
  const xy = points.map((p) => [p.lng * kx * EARTH * RAD, p.lat * EARTH * RAD]);
  for (let tolerance = 2; ; tolerance *= 1.6) {
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack: [number, number][] = [[0, points.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const [ax, ay] = xy[a],
        [bx, by] = xy[b];
      const vx = bx - ax,
        vy = by - ay,
        len = Math.hypot(vx, vy) || 1;
      let worst = 0,
        at = -1;
      for (let k = a + 1; k < b; k++) {
        const off = Math.abs((xy[k][0] - ax) * vy - (xy[k][1] - ay) * vx) / len;
        if (off > worst) {
          worst = off;
          at = k;
        }
      }
      if (worst > tolerance && at > 0) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      }
    }
    const kept = points.filter((_, k) => keep[k]);
    if (kept.length <= max) return kept;
  }
}

export function summarizeTrack(
  track: RecordedTrack,
  analysis: TrackAnalysis,
  date: string,
): TrackSummary {
  const all = track.segments.flat();
  const best = analysis.laps.length
    ? Math.min(...analysis.laps.map((l) => l.ms))
    : null;
  return {
    id: track.id,
    startedAt: track.startedAt,
    endedAt: track.endedAt,
    date,
    distance: Math.round(analysis.distance * 10) / 10,
    elapsedMs: analysis.elapsedMs,
    movingMs: Math.round(analysis.movingMs),
    laps: analysis.laps.length,
    bestLapMs: best === null ? null : Math.round(best),
    preview: encodePath(simplify(all).map((p) => [p.lng, p.lat])),
  };
}
