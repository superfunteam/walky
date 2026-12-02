export type Units = 'mi' | 'km';
const METERS: Record<Units, number> = { mi: 1609.344, km: 1000 };

export function formatDistance(meters: number, units: Units) {
  const value = meters / METERS[units];
  return {
    value: value < 10 ? value.toFixed(2) : value.toFixed(1),
    unit: units,
  };
}

/** 4:05, 38:12 or 1:02:33. */
export function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600),
    m = Math.floor((total % 3600) / 60),
    s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Minutes per mile/km from seconds per metre, e.g. 18:32. */
export function formatPace(secondsPerMeter: number | null, units: Units) {
  if (!secondsPerMeter || !Number.isFinite(secondsPerMeter)) return '–:––';
  const perUnit = secondsPerMeter * METERS[units];
  if (perUnit >= 100 * 60) return '–:––';
  return formatDuration(perUnit * 1000);
}

export function formatClock(epoch: number) {
  return new Date(epoch)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .toLowerCase()
    .replace(' ', ' ');
}

export function formatDay(epoch: number) {
  return new Date(epoch).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function walkTitle(epoch: number) {
  const date = new Date(epoch);
  const hour = date.getHours();
  const part =
    hour < 5
      ? 'late-night'
      : hour < 12
        ? 'morning'
        : hour < 17
          ? 'afternoon'
          : hour < 21
            ? 'evening'
            : 'night';
  return `${date.toLocaleDateString('en-US', { weekday: 'long' })} ${part} walk`;
}

export function lapCount(n: number) {
  return `${n} ${n === 1 ? 'lap' : 'laps'}`;
}
