import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeMs,
  analyzeTrack,
  decodeTrack,
  encodeTrack,
  newTrackId,
  TrackRecorder,
  type EncodedTrack,
  type Fix,
  type Lap,
  type Pause,
  type RecordedTrack,
  type TrackAnalysis,
} from '@/lib/walky/track';
import { formatDistance, type Units } from '@/lib/walky/track-format';
import { parseNativeFixes } from '@/lib/walky/native-fixes';

const LIVE_KEY = 'walky-track-live';
const UNITS_KEY = 'walky-units';

export type TrackPhase = 'idle' | 'recording' | 'paused' | 'review';
export type LiveTrack = {
  startedAt: number;
  segments: [number, number][][];
  version: number;
  distance: number;
  movingMs: number;
  laps: Lap[];
  gate: [number, number] | null;
  lapStart: { t: number; d: number } | null;
  pauses: Pause[];
  pausedAt: number | null;
  lastPointAt: number | null;
  pace: number | null;
};
export type TrackReview = {
  encoded: EncodedTrack | null;
  track: RecordedTrack | null;
  analysis: TrackAnalysis | null;
};
export type GpsState = {
  accuracy: number | null;
  at: number | null;
  error: string;
  denied: boolean;
};

type Saved = {
  v: 1;
  phase: TrackPhase;
  savedAt: number;
  track: EncodedTrack;
};

type AndroidBridge = {
  keepAwake?: (on: boolean) => void;
  startTracking?: () => void;
  stopTracking?: () => void;
  isTracking?: () => boolean;
  drainFixes?: () => string;
  trackStatus?: (distance: string, elapsedMs: number, paused: boolean) => void;
};
const android = () =>
  (window as Window & { WalkyAndroid?: AndroidBridge }).WalkyAndroid;
/**
 * The Android app (0.6+) records GPS itself, so a walk keeps mapping with the
 * screen off or another app in front. Browsers cannot do that.
 */
const nativeTracker = () => {
  if (typeof window === 'undefined') return null;
  const a = android();
  return a?.startTracking && a.stopTracking && a.drainFixes
    ? (a as Required<AndroidBridge>)
    : null;
};
/** True when walks keep recording in the background on this device. */
export const tracksInBackground = () => !!nativeTracker();

export function elapsedNow(live: LiveTrack, now: number) {
  return activeMs(live.startedAt, live.pausedAt ?? now, live.pauses);
}

function toLive(rec: TrackRecorder, version: number, now: number): LiveTrack {
  const T = rec.trail;
  const lapStart = rec.lapDetector.currentLapStart;
  const gate = rec.lapDetector.gate;
  return {
    startedAt: rec.startedAt,
    segments: T.segStart.map((start, s) =>
      Array.from(
        { length: (T.segStart[s + 1] ?? T.length) - start },
        (_, k): [number, number] => [T.lng[start + k], T.lat[start + k]],
      ),
    ),
    version,
    distance: rec.distance,
    movingMs: rec.movingMs,
    laps: [...rec.laps],
    gate: gate ? [gate.lng, gate.lat] : null,
    lapStart: lapStart ? { t: lapStart.t, d: lapStart.d } : null,
    pauses: rec.pauses.map((p) => [...p] as Pause),
    pausedAt: rec.pausedAt,
    lastPointAt: T.length ? T.t[T.length - 1] : null,
    pace: rec.recentPace(now),
  };
}

function review(track: RecordedTrack): TrackReview {
  const encoded = encodeTrack(track);
  try {
    const decoded = decodeTrack(encoded);
    return { encoded, track: decoded, analysis: analyzeTrack(decoded) };
  } catch {
    // Too few GPS points to map; the walk can still be logged.
    return { encoded: null, track: null, analysis: null };
  }
}

/** Rebuilds a walk in progress (or awaiting review) after a reload. */
function restore(saved: Saved) {
  const enc = saved.track;
  let rec = new TrackRecorder(enc.startedAt);
  try {
    rec = TrackRecorder.replay(decodeTrack(enc));
  } catch {
    rec.pauses = enc.pauses;
  }
  return rec;
}

export function useUnits() {
  const [units, setUnits] = useState<Units>('mi');
  useEffect(() => {
    try {
      if (localStorage.getItem(UNITS_KEY) === 'km') setUnits('km');
    } catch {
      /* Storage can be blocked; miles it is. */
    }
  }, []);
  const toggle = useCallback(() => {
    setUnits((u) => {
      const next = u === 'mi' ? 'km' : 'mi';
      try {
        localStorage.setItem(UNITS_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  return [units, toggle] as const;
}

export function useTrackRecorder() {
  const rec = useRef<TrackRecorder | null>(null);
  const id = useRef('');
  const watchId = useRef<number | null>(null);
  const version = useRef(0);
  const lastSave = useRef(0);
  const hiddenAt = useRef<number | null>(null);
  const nativeOn = useRef(false);
  const shown = useRef('');
  const [phase, setPhase] = useState<TrackPhase>('idle');
  const [live, setLive] = useState<LiveTrack | null>(null);
  const [position, setPosition] = useState<{
    lng: number;
    lat: number;
    accuracy: number;
  } | null>(null);
  const [gps, setGps] = useState<GpsState>({
    accuracy: null,
    at: null,
    error: '',
    denied: false,
  });
  const [lapToast, setLapToast] = useState<Lap | null>(null);
  const [result, setResult] = useState<TrackReview | null>(null);
  const [notice, setNotice] = useState('');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const persist = useCallback((nextPhase: TrackPhase, force = false) => {
    const r = rec.current;
    if (!r) return;
    const now = Date.now();
    if (!force && now - lastSave.current < 4000) return;
    lastSave.current = now;
    try {
      localStorage.setItem(
        LIVE_KEY,
        JSON.stringify({
          v: 1,
          phase: nextPhase,
          savedAt: now,
          track: encodeTrack(r.snapshot(id.current, now)),
        } satisfies Saved),
      );
    } catch {
      /* Storage full or blocked: the walk still records in memory. */
    }
  }, []);

  const publish = useCallback(() => {
    if (!rec.current) return;
    version.current++;
    setLive(toLive(rec.current, version.current, Date.now()));
  }, []);

  const takeFix = useCallback((fix: Fix, now: number) => {
    const r = rec.current;
    if (!r || phaseRef.current !== 'recording') return false;
    const outcome = r.addFix(fix);
    if (!outcome.accepted) return false;
    // A lap found while catching up on an old batch is not news any more.
    if (outcome.lap && now - fix.time < 15_000) {
      setLapToast(outcome.lap);
      navigator.vibrate?.([70, 60, 70, 60, 160]);
    }
    return true;
  }, []);

  /** Collects what the Android app recorded since we last asked. */
  const drain = useCallback(() => {
    const native = nativeTracker();
    if (!native) return;
    const now = Date.now();
    let fixes: Fix[] = [];
    try {
      fixes = parseNativeFixes(native.drainFixes(), now);
    } catch {
      return;
    }
    const last = fixes[fixes.length - 1];
    if (!last) return;
    let changed = false;
    for (const fix of fixes) changed = takeFix(fix, now) || changed;
    setPosition({ lat: last.lat, lng: last.lng, accuracy: last.accuracy });
    setGps({
      accuracy: last.accuracy,
      at: last.time,
      error: '',
      denied: false,
    });
    if (!changed) return;
    publish();
    persist('recording');
  }, [persist, publish, takeFix]);

  const stopWatch = useCallback(() => {
    // Always, not only when we started it: a restored walk may find it running.
    nativeTracker()?.stopTracking();
    nativeOn.current = false;
    if (watchId.current !== null)
      navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  const startWatch = useCallback(() => {
    const native = nativeTracker();
    if (native) {
      nativeOn.current = true;
      native.startTracking();
      return;
    }
    if (watchId.current !== null) return;
    if (!('geolocation' in navigator)) {
      setGps((g) => ({
        ...g,
        error: 'This browser can’t share its location.',
      }));
      return;
    }
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        // Cached positions from before this walk are no use for the route.
        if (now - pos.timestamp > 30_000) return;
        const fix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          time: Math.min(pos.timestamp, now),
          speed: pos.coords.speed,
        };
        setPosition({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
        setGps({ accuracy: fix.accuracy, at: now, error: '', denied: false });
        if (!takeFix(fix, now)) return;
        publish();
        persist('recording');
      },
      (error) => {
        const denied = error.code === error.PERMISSION_DENIED;
        setGps((g) => ({
          ...g,
          denied,
          error: denied
            ? 'Location is turned off for Walky. Allow it in your phone or browser settings, then try again.'
            : 'Still looking for a GPS signal. Open sky helps.',
        }));
        if (denied) stopWatch();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }, [persist, publish, stopWatch, takeFix]);

  const start = useCallback(() => {
    const now = Date.now();
    rec.current = new TrackRecorder(now);
    id.current = newTrackId(now, crypto.randomUUID());
    version.current = 0;
    setResult(null);
    setLapToast(null);
    setNotice('');
    setGps({ accuracy: null, at: null, error: '', denied: false });
    setPhase('recording');
    phaseRef.current = 'recording';
    shown.current = '';
    publish();
    persist('recording', true);
    startWatch();
  }, [persist, publish, startWatch]);

  const pause = useCallback(() => {
    drain();
    rec.current?.pause(Date.now());
    setPhase('paused');
    publish();
    persist('paused', true);
  }, [drain, persist, publish]);

  const resume = useCallback(() => {
    // Whatever arrived during the pause is not part of the walk.
    drain();
    rec.current?.resume(Date.now());
    setNotice('');
    setPhase('recording');
    phaseRef.current = 'recording';
    publish();
    persist('recording', true);
    startWatch();
  }, [drain, persist, publish, startWatch]);

  const finish = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    drain();
    const now = Date.now();
    stopWatch();
    const track = r.finish(id.current, now);
    setResult(review(track));
    setPhase('review');
    publish();
    try {
      localStorage.setItem(
        LIVE_KEY,
        JSON.stringify({
          v: 1,
          phase: 'review',
          savedAt: now,
          track: encodeTrack(track),
        } satisfies Saved),
      );
    } catch {
      /* ignore */
    }
  }, [drain, publish, stopWatch]);

  /** Back from the review screen: the time in between counts as a pause. */
  const keepGoing = useCallback(() => {
    const r = rec.current;
    if (!r || !result) return;
    const ended = r.pausedAt ?? result.track?.endedAt ?? Date.now();
    const again = result.track
      ? TrackRecorder.replay(result.track)
      : new TrackRecorder(r.startedAt);
    if (!result.track) again.pauses = r.pauses;
    again.pausedAt = ended;
    rec.current = again;
    setResult(null);
    again.resume(Date.now());
    setPhase('recording');
    phaseRef.current = 'recording';
    publish();
    persist('recording', true);
    startWatch();
  }, [persist, publish, result, startWatch]);

  const clear = useCallback(() => {
    stopWatch();
    rec.current = null;
    setLive(null);
    setResult(null);
    setLapToast(null);
    setPosition(null);
    setNotice('');
    setPhase('idle');
    try {
      localStorage.removeItem(LIVE_KEY);
    } catch {
      /* ignore */
    }
  }, [stopWatch]);

  // Pick up a walk that was cut short by a reload or a closed app.
  useEffect(() => {
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null');
    } catch {
      saved = null;
    }
    if (!saved || saved.v !== 1 || !saved.track) return;
    if (Date.now() - saved.savedAt > 18 * 3600_000) {
      localStorage.removeItem(LIVE_KEY);
      return;
    }
    const r = restore(saved);
    rec.current = r;
    id.current = saved.track.id;
    if (saved.phase === 'review') {
      setResult(review(r.finish(saved.track.id, saved.track.endedAt)));
      setPhase('review');
    } else if (saved.phase === 'recording' && nativeTracker()?.isTracking?.()) {
      // The Android app kept recording while the page was gone: carry on.
      nativeOn.current = true;
      setPhase('recording');
      phaseRef.current = 'recording';
      version.current = 1;
      setLive(toLive(r, 1, Date.now()));
      drain();
      return;
    } else {
      r.pausedAt =
        saved.phase === 'paused' ? saved.track.endedAt : saved.savedAt;
      setPhase('paused');
      setNotice(
        'We kept your walk while Walky was closed. Resume when you’re ready.',
      );
    }
    version.current = 1;
    setLive(toLive(r, 1, Date.now()));
  }, [drain]);

  // The Android app says when it has new fixes, and we catch up on return.
  useEffect(() => {
    if (!nativeTracker()) return;
    const onLocation = (event: Event) => {
      const what = (event as CustomEvent<string>).detail;
      const denied = what === 'denied';
      if (denied || what === 'failed') {
        nativeOn.current = false;
      }
      setGps((g) => ({
        ...g,
        denied,
        error: denied
          ? 'Walky needs precise location to map a walk. Allow it in Settings › Apps › Walky › Permissions, then try again.'
          : what === 'off'
            ? 'Location is switched off on this phone. Turn it on to map your walk.'
            : 'Could not start GPS. Open Walky and try again.',
      }));
    };
    const onVisible = () => {
      if (!document.hidden) drain();
    };
    window.addEventListener('walky-fixes', drain);
    window.addEventListener('walky-location', onLocation);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('walky-fixes', drain);
      window.removeEventListener('walky-location', onLocation);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [drain]);

  // Keep the screen awake while recording: phones pause GPS for sleeping pages.
  // The Android app records in the background instead, so the screen can sleep.
  useEffect(() => {
    if (phase !== 'recording' || nativeTracker()) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const next = await navigator.wakeLock?.request('screen');
        if (cancelled) void next?.release();
        else lock = next ?? null;
      } catch {
        /* Not supported or not allowed; the Android app handles it natively. */
      }
    };
    void acquire();
    android()?.keepAwake?.(true);
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt.current = Date.now();
        return;
      }
      void acquire();
      if (hiddenAt.current && Date.now() - hiddenAt.current > 20_000)
        setNotice(
          'GPS naps while Walky is in the background, so part of this walk is a straight line. Keep Walky open for the full route.',
        );
      hiddenAt.current = null;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void lock?.release().catch(() => {});
      android()?.keepAwake?.(false);
    };
  }, [phase]);

  // Live distance and time for the Android walk-in-progress notification.
  useEffect(() => {
    const native = nativeTracker();
    if (!native?.trackStatus || !live) return;
    if (phase !== 'recording' && phase !== 'paused') return;
    let units: Units = 'mi';
    try {
      if (localStorage.getItem(UNITS_KEY) === 'km') units = 'km';
    } catch {
      /* miles */
    }
    const d = formatDistance(live.distance, units);
    const text = `${d.value} ${d.unit}`;
    const key = `${text}|${phase}|${live.pauses.length}`;
    if (key === shown.current) return;
    shown.current = key;
    native.trackStatus(text, elapsedNow(live, Date.now()), phase === 'paused');
  }, [live, phase]);

  // Refresh pace and "last point" age even when standing still.
  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => {
      if (rec.current)
        setLive((l) =>
          l ? { ...l, pace: rec.current!.recentPace(Date.now()) } : l,
        );
    }, 5000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (!lapToast) return;
    const t = setTimeout(() => setLapToast(null), 5200);
    return () => clearTimeout(t);
  }, [lapToast]);

  useEffect(() => stopWatch, [stopWatch]);

  return {
    phase,
    live,
    position,
    gps,
    lapToast,
    result,
    notice,
    dismissNotice: () => setNotice(''),
    retryGps: () => {
      setGps({ accuracy: null, at: null, error: '', denied: false });
      stopWatch();
      startWatch();
    },
    start,
    pause,
    resume,
    finish,
    keepGoing,
    clear,
  };
}

export type TrackRecorderModel = ReturnType<typeof useTrackRecorder>;
