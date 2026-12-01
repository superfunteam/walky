import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  LocateFixed,
  Lock,
  LockOpen,
  Pause,
  Play,
  Square,
  Trash2,
  Footprints,
} from 'lucide-react';
import { activeMs } from '@/lib/walky/track';
import {
  formatClock,
  formatDistance,
  formatDuration,
  formatPace,
  walkTitle,
  type Units,
} from '@/lib/walky/track-format';
import { elapsedNow, type TrackRecorderModel } from './use-track-recorder';
import WalkSummary, { loadTrackMap } from './walk-summary';

const TrackMap = lazy(loadTrackMap);

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** Press and hold, so a pocket can't unlock it. */
function HoldToUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const begin = (e: PointerEvent) => {
    e.preventDefault();
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      navigator.vibrate?.(30);
      onUnlock();
    }, 900);
  };
  useEffect(() => stop, []);
  return (
    <button
      className={`hold-unlock ${holding ? 'is-holding' : ''}`}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onUnlock();
      }}
      aria-label="Hold to unlock"
    >
      <svg viewBox="0 0 80 80" className="unlock-ring" aria-hidden="true">
        <circle cx="40" cy="40" r="36" className="ring-track" />
        <circle cx="40" cy="40" r="36" className="ring-fill" />
      </svg>
      <LockOpen size={24} />
    </button>
  );
}

export function LivePill({
  model,
  units,
  onOpen,
}: {
  model: TrackRecorderModel;
  units: Units;
  onOpen: () => void;
}) {
  const live = model.live;
  const now = useNow(model.phase === 'recording');
  if (!live || (model.phase !== 'recording' && model.phase !== 'paused'))
    return null;
  const dist = formatDistance(live.distance, units);
  return (
    <button
      className="live-pill"
      onClick={onOpen}
      aria-label="Open walk in progress"
    >
      <i className={model.phase === 'paused' ? 'is-paused' : ''} />
      <b>{formatDuration(elapsedNow(live, now))}</b>
      <span>
        {dist.value} {dist.unit}
      </span>
      {live.laps.length > 0 && <span>Lap {live.laps.length + 1}</span>}
      <ChevronUp size={18} />
    </button>
  );
}

export function LiveSession({
  model,
  units,
  onUnits,
  onMinimize,
}: {
  model: TrackRecorderModel;
  units: Units;
  onUnits: () => void;
  onMinimize: () => void;
}) {
  const { live, phase, gps, position, lapToast } = model;
  const recording = phase === 'recording';
  const now = useNow(true);
  const [follow, setFollow] = useState(true);
  const [locked, setLocked] = useState(false);
  const [sheet, setSheet] = useState({ height: 300, width: 400, wide: false });
  const sheetRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const measure = () =>
      setSheet({
        height: el.offsetHeight,
        width: el.offsetWidth,
        wide: window.innerWidth >= 900,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  // On phones the sheet covers the bottom of the screen; on wide screens it
  // floats at the left. Either way, keep "you" centred in the open map.
  const mapBottom = sheet.wide ? 0 : Math.max(0, sheet.height - 26);
  const padding = useMemo(
    () =>
      sheet.wide
        ? { top: 80, bottom: 0, left: sheet.width + 24, right: 0 }
        : { top: 80, bottom: 26, left: 0, right: 0 },
    [sheet.wide, sheet.width],
  );
  if (!live) return null;
  const hasFix = live.lastPointAt !== null;
  const stale = recording && gps.at !== null && now - gps.at > 20_000;
  const state = gps.denied
    ? 'off'
    : !recording
      ? 'paused'
      : !hasFix
        ? 'finding'
        : stale
          ? 'weak'
          : 'live';
  const label = {
    off: 'Location off',
    paused: 'Paused',
    finding: 'Finding GPS…',
    weak: 'Weak GPS',
    live: 'Recording',
  }[state];
  const elapsed = elapsedNow(live, now);
  const dist = formatDistance(live.distance, units);
  const lapMs = live.lapStart
    ? activeMs(live.lapStart.t, live.pausedAt ?? now, live.pauses)
    : null;
  const lastLap = live.laps[live.laps.length - 1];
  const bestLap = live.laps.length
    ? Math.min(...live.laps.map((l) => l.ms))
    : null;
  const start = live.segments[0]?.[0] ?? null;
  return (
    <div
      className={`track-session is-${state}`}
      role="dialog"
      aria-modal="true"
      aria-label="Walk in progress"
    >
      <div className="session-map" style={{ bottom: mapBottom }}>
        <Suspense fallback={<div className="track-map map-loading" />}>
          <TrackMap
            segments={live.segments}
            version={live.version}
            position={position}
            follow={follow}
            onUserMove={() => setFollow(false)}
            start={start}
            gate={live.gate}
            padding={padding}
            label="Live map of your walk"
          />
        </Suspense>
      </div>
      <div className="session-top">
        <button
          className="session-round"
          onClick={onMinimize}
          aria-label="Minimize. Your walk keeps recording"
        >
          <ChevronDown size={22} />
        </button>
        <span className="session-status" role="status">
          <i />
          {label}
          {gps.accuracy !== null && state !== 'off' && (
            <small>±{Math.round(gps.accuracy)} m</small>
          )}
        </span>
        <button
          className="session-round"
          onClick={() => setLocked(true)}
          aria-label="Pocket lock"
        >
          <Lock size={19} />
        </button>
      </div>
      {lapToast && (
        <div className="lap-toast" role="status" key={lapToast.n}>
          <Flag size={18} />
          <div>
            <b>Lap {lapToast.n} done</b>
            <span>
              {formatDuration(lapToast.ms)} ·{' '}
              {formatDistance(lapToast.meters, units).value} {units}
              {bestLap === lapToast.ms && live.laps.length > 1
                ? ' · best yet!'
                : ''}
            </span>
          </div>
        </div>
      )}
      {!follow && (
        <button
          className="session-recenter"
          style={{ bottom: sheet.wide ? 24 : sheet.height + 14 }}
          onClick={() => setFollow(true)}
        >
          <LocateFixed size={17} /> Follow me
        </button>
      )}
      <section className="session-sheet" ref={sheetRef}>
        <div className="session-clock">
          <strong>{formatDuration(elapsed)}</strong>
          <span>
            {phase === 'paused' ? 'Paused at ' : 'Started '}
            {formatClock(live.pausedAt ?? live.startedAt)}
          </span>
        </div>
        <div className="session-stats">
          <button onClick={onUnits} aria-label="Switch units">
            <b>{dist.value}</b>
            <span>{units === 'mi' ? 'miles' : 'km'}</span>
          </button>
          <div>
            <b>{formatPace(recording ? live.pace : null, units)}</b>
            <span>pace /{units}</span>
          </div>
          <div>
            <b>{live.laps.length}</b>
            <span>{live.laps.length === 1 ? 'lap' : 'laps'}</span>
          </div>
        </div>
        {lapMs !== null && (
          <div className="session-lapline">
            <span>
              <Flag size={14} /> Lap {live.laps.length + 1}
            </span>
            <b>{formatDuration(lapMs)}</b>
            <small>
              Last {formatDuration(lastLap.ms)}
              {bestLap !== null && live.laps.length > 1
                ? ` · Best ${formatDuration(bestLap)}`
                : ''}
            </small>
          </div>
        )}
        {(gps.error || model.notice) && (
          <p className="session-note" role="alert">
            {gps.error || model.notice}
            {gps.denied && (
              <button className="text-link" onClick={model.retryGps}>
                Try again
              </button>
            )}
          </p>
        )}
        <div className="session-controls">
          {recording ? (
            <button className="control control-pause" onClick={model.pause}>
              <Pause size={22} fill="currentColor" /> Pause
            </button>
          ) : (
            <>
              <button className="control control-finish" onClick={model.finish}>
                <Square size={17} fill="currentColor" /> Finish
              </button>
              <button className="control control-resume" onClick={model.resume}>
                <Play size={20} fill="currentColor" /> Resume
              </button>
            </>
          )}
        </div>
        {recording && (
          <p className="session-hint">
            Screen stays on while you walk. Lock it for your pocket.
          </p>
        )}
      </section>
      {locked && (
        <div className="pocket-lock" role="dialog" aria-label="Pocket lock">
          <span className="date-label">
            {recording ? 'STILL RECORDING' : 'PAUSED'}
          </span>
          <strong>{formatDuration(elapsed)}</strong>
          <p>
            {dist.value} {units}
            {live.laps.length > 0 && ` · Lap ${live.laps.length + 1}`}
          </p>
          <HoldToUnlock onUnlock={() => setLocked(false)} />
          <small>Hold to unlock</small>
        </div>
      )}
    </div>
  );
}

export function ReviewSession({
  model,
  units,
  onUnits,
  connected,
  saving,
  onSave,
  onLogOnly,
}: {
  model: TrackRecorderModel;
  units: Units;
  onUnits: () => void;
  connected: boolean;
  saving: boolean;
  onSave: () => void;
  onLogOnly: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3500);
    return () => clearTimeout(t);
  }, [confirm]);
  const result = model.result;
  if (!result) return null;
  const discard = (
    <button
      className={`text-link discard-link ${confirm ? 'is-armed' : ''}`}
      onClick={() => (confirm ? model.clear() : setConfirm(true))}
    >
      <Trash2 size={14} /> {confirm ? 'Tap again to discard' : 'Discard'}
    </button>
  );
  const keepGoing = (
    <button className="secondary-button" onClick={model.keepGoing}>
      <Play size={16} fill="currentColor" /> Keep walking
    </button>
  );
  if (!result.track || !result.analysis)
    return (
      <div
        className="track-session is-review is-empty"
        role="dialog"
        aria-modal="true"
        aria-label="Walk summary"
      >
        <div className="review-empty">
          <Footprints size={40} />
          <h2>No route this time.</h2>
          <p>
            GPS never got a good fix, so there’s nothing to map. Your walk still
            counts.
          </p>
          <button className="primary-button" onClick={onLogOnly}>
            <Check size={18} /> Log today’s walk
          </button>
          {keepGoing}
          {discard}
        </div>
      </div>
    );
  const { track, analysis } = result;
  return (
    <div
      className="track-session is-review"
      role="dialog"
      aria-modal="true"
      aria-label="Walk summary"
    >
      <WalkSummary
        track={track}
        analysis={analysis}
        units={units}
        onUnits={onUnits}
        eyebrow="WALK COMPLETE"
        title={analysis.laps.length ? 'Nice loops.' : 'Nice walk.'}
        subtitle={`${walkTitle(track.startedAt)} · ${formatClock(track.startedAt)}–${formatClock(track.endedAt)}`}
        actions={
          <>
            <button
              className="primary-button save-walk"
              onClick={onSave}
              disabled={saving}
            >
              <Check size={19} />
              {saving ? 'Saving…' : 'Save our walk'}
            </button>
            <p className="save-note">
              {connected
                ? 'Saving shares the map with both phones and checks off today.'
                : 'Saves on this phone. Connect your calendar to share it.'}
            </p>
            <div className="review-secondary">
              {keepGoing}
              {discard}
            </div>
          </>
        }
      />
    </div>
  );
}
