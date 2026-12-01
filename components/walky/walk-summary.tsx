import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ArrowLeft, Flag, Timer, Trophy } from 'lucide-react';
import {
  activeMs,
  type Lap,
  type RecordedTrack,
  type TrackAnalysis,
} from '@/lib/walky/track';
import {
  formatClock,
  formatDistance,
  formatDuration,
  formatPace,
  lapCount,
  type Units,
} from '@/lib/walky/track-format';
import RouteThumb from './route-thumb';

export const loadTrackMap = () => import('./track-map');
const TrackMap = lazy(loadTrackMap);

type LngLat = [number, number];

export function lapPath(flat: LngLat[], lap: Lap): LngLat[] {
  return [
    [lap.start.lng, lap.start.lat],
    ...flat.slice(lap.start.idx + 1, lap.end.idx + 1),
    [lap.end.lng, lap.end.lat],
  ];
}

type Split = {
  key: string;
  label: string;
  ms: number;
  meters: number;
  lap?: Lap;
  best?: boolean;
};

export function splits(track: RecordedTrack, analysis: TrackAnalysis): Split[] {
  const { laps } = analysis;
  if (!laps.length) return [];
  const best = Math.min(...laps.map((l) => l.ms));
  const rows: Split[] = [];
  const first = laps[0],
    last = laps[laps.length - 1];
  if (first.start.d >= 30)
    rows.push({
      key: 'before',
      label: 'Before laps',
      meters: first.start.d,
      ms: activeMs(track.startedAt, first.start.t, track.pauses),
    });
  for (const lap of laps)
    rows.push({
      key: `lap-${lap.n}`,
      label: `Lap ${lap.n}`,
      meters: lap.meters,
      ms: lap.ms,
      lap,
      best: laps.length > 1 && lap.ms === best,
    });
  const tail = analysis.distance - last.end.d;
  if (tail >= 30)
    rows.push({
      key: 'after',
      label: 'After laps',
      meters: tail,
      ms: activeMs(last.end.t, track.endedAt, track.pauses),
    });
  return rows;
}

export default function WalkSummary({
  track,
  analysis,
  units,
  onUnits,
  eyebrow,
  title,
  subtitle,
  badge,
  actions,
  onBack,
  backLabel,
}: {
  track: RecordedTrack;
  analysis: TrackAnalysis;
  units: Units;
  onUnits: () => void;
  eyebrow: string;
  title: string;
  subtitle: string;
  badge?: ReactNode;
  actions: ReactNode;
  onBack?: () => void;
  backLabel?: string;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => back.current?.focus(), []);
  const segments = useMemo(
    () => track.segments.map((s) => s.map((p): LngLat => [p.lng, p.lat])),
    [track],
  );
  const flat = useMemo(() => segments.flat(), [segments]);
  const rows = useMemo(() => splits(track, analysis), [track, analysis]);
  const lap = selected ? analysis.laps[selected - 1] : null;
  const highlight = useMemo(
    () => (lap ? lapPath(flat, lap) : null),
    [flat, lap],
  );
  const dist = formatDistance(analysis.distance, units);
  const pace =
    analysis.distance > 20
      ? analysis.movingMs / 1000 / analysis.distance
      : null;
  const best = analysis.laps.length
    ? Math.min(...analysis.laps.map((l) => l.ms))
    : null;
  const thumb = <RouteThumb paths={segments} className="map-fallback-thumb" />;
  return (
    <div className="walk-page-body" ref={root}>
      <div className="walk-page-map">
        <Suspense
          fallback={<div className="track-map map-loading">{thumb}</div>}
        >
          <TrackMap
            segments={segments}
            version={1}
            fitKey={track.id}
            start={flat[0] ?? null}
            end={flat[flat.length - 1] ?? null}
            gate={analysis.gate ? [analysis.gate.lng, analysis.gate.lat] : null}
            highlight={highlight}
            label="Map of this walk"
            fallback={thumb}
          />
        </Suspense>
        {onBack && (
          <button
            ref={back}
            className="session-round walk-page-back"
            onClick={onBack}
            aria-label={backLabel ?? 'Back'}
          >
            <ArrowLeft size={20} />
          </button>
        )}
      </div>
      <div className="walk-page-content">
        <span className="date-label">{eyebrow}</span>
        <h2 className="walk-page-title">{title}</h2>
        <p className="walk-page-sub">
          {subtitle}
          {badge}
        </p>
        <dl className="walk-stats">
          <div className="walk-stat-hero">
            <dt>Distance</dt>
            <dd>
              <button
                className="units-tap"
                onClick={onUnits}
                aria-label={`Distance ${dist.value} ${dist.unit}. Switch units`}
              >
                {dist.value}
                <small>{dist.unit}</small>
              </button>
            </dd>
          </div>
          <div className="walk-stat-hero">
            <dt>Time</dt>
            <dd>{formatDuration(analysis.elapsedMs)}</dd>
          </div>
          <div>
            <dt>Avg pace</dt>
            <dd>
              {formatPace(pace, units)}
              <small>/{units}</small>
            </dd>
          </div>
          <div>
            <dt>Moving</dt>
            <dd>{formatDuration(analysis.movingMs)}</dd>
          </div>
          <div>
            <dt>{analysis.laps.length ? 'Laps' : 'Started'}</dt>
            <dd>{analysis.laps.length || formatClock(track.startedAt)}</dd>
          </div>
          <div>
            <dt>{best !== null ? 'Best lap' : 'Finished'}</dt>
            <dd>
              {best !== null
                ? formatDuration(best)
                : formatClock(track.endedAt)}
            </dd>
          </div>
        </dl>
        {rows.length > 0 && (
          <section className="lap-table" aria-label="Lap splits">
            <header>
              <h3>
                <Flag size={15} /> {lapCount(analysis.laps.length)}
              </h3>
              <span>Tap a lap to see it on the map</span>
            </header>
            <div className="lap-cols" aria-hidden="true">
              <span />
              <span>Time</span>
              <span>{units}</span>
              <span>Pace</span>
            </div>
            <ol>
              {rows.map((row) => {
                const active = row.lap && selected === row.lap.n;
                const content = (
                  <>
                    <span className="lap-name">
                      {row.label}
                      {row.best && (
                        <em>
                          <Trophy size={11} /> Best
                        </em>
                      )}
                    </span>
                    <span className="lap-time">
                      <Timer size={13} /> {formatDuration(row.ms)}
                    </span>
                    <span>{formatDistance(row.meters, units).value}</span>
                    <span>
                      {formatPace(
                        row.meters > 20 ? row.ms / 1000 / row.meters : null,
                        units,
                      )}
                    </span>
                  </>
                );
                return (
                  <li key={row.key} className={row.lap ? '' : 'is-extra'}>
                    {row.lap ? (
                      <button
                        className={active ? 'is-active' : ''}
                        aria-pressed={!!active}
                        onClick={() => {
                          setSelected(active ? null : (row.lap?.n ?? null));
                          // Show the highlighted lap on the map.
                          if (!active)
                            root.current
                              ?.closest('.track-session')
                              ?.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      >
                        {content}
                      </button>
                    ) : (
                      <div>{content}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        <div className="walk-page-actions">{actions}</div>
      </div>
    </div>
  );
}
