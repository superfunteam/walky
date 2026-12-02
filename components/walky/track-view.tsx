import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  CloudOff,
  Flag,
  MapPinned,
  Play,
  Trash2,
} from 'lucide-react';
import {
  analyzeTrack,
  decodeTrack,
  type RecordedTrack,
  type TrackAnalysis,
} from '@/lib/walky/track';
import {
  formatClock,
  formatDay,
  formatDistance,
  formatDuration,
  lapCount,
  walkTitle,
  type Units,
} from '@/lib/walky/track-format';
import RouteThumb from './route-thumb';
import {
  tracksInBackground,
  type TrackRecorderModel,
} from './use-track-recorder';
import type { TracksModel } from './use-tracks';
import WalkSummary, { loadTrackMap } from './walk-summary';

/** A loop around the block on a very simple map. Purely decorative. */
function RouteDoodle() {
  const loop =
    'M64 78 V54 Q64 42 76 42 H158 Q170 42 170 54 V102 Q170 114 158 114 H76 Q64 114 64 102 Z';
  return (
    <svg
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      className="route-doodle"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id="doodle-dots"
          width="16"
          height="16"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r="1.1" fill="#d3dbc8" />
        </pattern>
      </defs>
      <rect x="-200" width="720" height="180" fill="url(#doodle-dots)" />
      <rect x="196" y="58" width="120" height="74" rx="14" fill="#dce7cb" />
      <path
        d="M-200 42H520M-200 114H520M64 -20V200M170 -20V200M268 -20V200"
        className="doodle-street"
      />
      <path
        d="M196 150 Q240 132 300 150"
        fill="none"
        stroke="#cfe1e3"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path d={loop} className="doodle-route-casing" />
      <path d={loop} className="doodle-route" pathLength={100} />
      <g transform="translate(64 48)">
        <g className="doodle-flag">
          <path
            d="M0 30V0h22l-5 7 5 7H0"
            fill="#fff"
            stroke="#173e32"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </g>
      </g>
      <circle
        cx="64"
        cy="78"
        r="7"
        fill="#215741"
        stroke="#fff"
        strokeWidth="3"
      />
    </svg>
  );
}

function TrackDetail({
  id,
  tracks,
  units,
  onUnits,
  onClose,
}: {
  id: string;
  tracks: TracksModel;
  units: Units;
  onUnits: () => void;
  onClose: () => void;
}) {
  const [data, setData] = useState<{
    track: RecordedTrack;
    analysis: TrackAnalysis;
  } | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const local = tracks.tracks.find((t) => t.id === id)?.local;
  useEffect(() => {
    let live = true;
    tracks
      .open(id)
      .then((encoded) => {
        const track = decodeTrack(encoded);
        if (live) setData({ track, analysis: analyzeTrack(track) });
      })
      .catch((e: unknown) => {
        if (live)
          setError(
            e instanceof Error ? e.message : 'Could not open this walk.',
          );
      });
    return () => {
      live = false;
    };
  }, [id, tracks.open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const remove = async () => {
    if (!confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    try {
      await tracks.remove(id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove this walk.');
      setBusy(false);
    }
  };
  return (
    <div
      className="track-session is-review is-detail"
      role="dialog"
      aria-modal="true"
      aria-label="Saved walk"
    >
      {data ? (
        <WalkSummary
          track={data.track}
          analysis={data.analysis}
          units={units}
          onUnits={onUnits}
          onBack={onClose}
          backLabel="Back to your walks"
          eyebrow={formatDay(data.track.startedAt).toUpperCase()}
          title={walkTitle(data.track.startedAt)}
          subtitle={`${formatClock(data.track.startedAt)}–${formatClock(data.track.endedAt)}`}
          badge={
            local ? (
              <span className="local-badge">
                <CloudOff size={13} /> Only on this phone
              </span>
            ) : undefined
          }
          actions={
            <>
              {error && <p className="error-text">{error}</p>}
              <button
                className={`text-link discard-link ${confirm ? 'is-armed' : ''}`}
                onClick={() => void remove()}
                disabled={busy}
              >
                <Trash2 size={14} />
                {confirm
                  ? 'Tap again to delete the map (the day stays checked)'
                  : 'Delete this map'}
              </button>
            </>
          }
        />
      ) : (
        <div className="review-empty">
          {error ? (
            <>
              <h2>Hmm.</h2>
              <p>{error}</p>
            </>
          ) : (
            <p>Unfolding the map…</p>
          )}
          <button className="secondary-button" onClick={onClose}>
            Back to your walks
          </button>
        </div>
      )}
    </div>
  );
}

export default function TrackView({
  active,
  recorder,
  tracks,
  units,
  onUnits,
  onStart,
  onOpenSession,
  connected,
  onConnect,
}: {
  active: boolean;
  recorder: TrackRecorderModel;
  tracks: TracksModel;
  units: Units;
  onUnits: () => void;
  onStart: () => void;
  onOpenSession: () => void;
  connected: boolean;
  onConnect: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (active) void loadTrackMap();
  }, [active]);
  const inProgress = recorder.phase !== 'idle';
  const totals = tracks.totals;
  const cells = useMemo(
    () => [
      { label: 'This week', ...totals.week },
      { label: 'This month', ...totals.month },
      { label: 'All mapped', count: totals.count, distance: totals.distance },
    ],
    [totals],
  );
  return (
    <section className="track-view">
      <div className="track-heading">
        <span className="date-label">GPS WALKS</span>
        <h1>Take the long way.</h1>
        <p>
          Map the route, keep the time, and if you happen to loop, we’ll count
          the laps.
        </p>
      </div>
      <div className="track-layout">
        <div className="track-main">
          <div className="track-start-card">
            <RouteDoodle />
            <div className="track-start-copy">
              {inProgress ? (
                <button
                  className="track-start-button is-live"
                  onClick={onOpenSession}
                >
                  <i /> Back to our walk
                </button>
              ) : (
                <button className="track-start-button" onClick={onStart}>
                  <Play size={22} fill="currentColor" /> Start a walk
                </button>
              )}
              <p>
                {tracksInBackground()
                  ? 'Keeps mapping with your phone in your pocket.'
                  : 'Keeps the screen awake while you walk.'}{' '}
                Saving it checks off today, too.
              </p>
            </div>
          </div>
          <div className="track-totals">
            {cells.map((c) => {
              const d = formatDistance(c.distance, units);
              return (
                <div key={c.label}>
                  <span>{c.label}</span>
                  <b>
                    {d.value}
                    <button
                      className="units-tap"
                      onClick={onUnits}
                      aria-label="Switch units"
                    >
                      {d.unit}
                    </button>
                  </b>
                  <em>
                    {c.count} {c.count === 1 ? 'walk' : 'walks'}
                  </em>
                </div>
              );
            })}
          </div>
        </div>
        <div className="track-history">
          <header>
            <h2>Recent walks</h2>
            {!connected && (
              <button className="text-link" onClick={onConnect}>
                Connect to share ↗
              </button>
            )}
          </header>
          {tracks.error && <p className="error-text">{tracks.error}</p>}
          {tracks.tracks.length ? (
            <ul>
              {tracks.tracks.map((t) => {
                const d = formatDistance(t.distance, units);
                return (
                  <li key={t.id}>
                    <button
                      className="track-row"
                      onClick={() => setOpenId(t.id)}
                    >
                      <RouteThumb
                        preview={t.preview}
                        label={`Route of ${walkTitle(t.startedAt)}`}
                      />
                      <span className="track-row-text">
                        <strong>{walkTitle(t.startedAt)}</strong>
                        <span>
                          {formatDay(t.startedAt)} · {formatClock(t.startedAt)}
                          {t.local && (
                            <em>
                              <CloudOff size={12} /> On this phone
                            </em>
                          )}
                        </span>
                        <span className="track-row-stats">
                          <b>
                            {d.value} {d.unit}
                          </b>
                          <span>{formatDuration(t.elapsedMs)}</span>
                          {t.laps > 0 && (
                            <span className="lap-chip">
                              <Flag size={11} /> {lapCount(t.laps)}
                            </span>
                          )}
                        </span>
                      </span>
                      <ChevronRight size={18} className="track-row-go" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="track-empty">
              <MapPinned size={28} />
              <p>
                {tracks.loading
                  ? 'Gathering your routes…'
                  : 'No mapped walks yet. Your first route will land right here.'}
              </p>
            </div>
          )}
        </div>
      </div>
      {openId && (
        <TrackDetail
          id={openId}
          tracks={tracks}
          units={units}
          onUnits={onUnits}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
