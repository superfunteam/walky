import type { Fix } from './track';

/**
 * Reads the GPS fixes the Android app collected while the page was asleep:
 * `[[lat, lng, accuracyMetres, epochMs, speed | null], …]`, oldest first.
 * Anything malformed is skipped, and no fix may claim to be from the future.
 */
export function parseNativeFixes(json: unknown, now = Date.now()): Fix[] {
  let rows: unknown;
  try {
    rows = typeof json === 'string' ? JSON.parse(json) : null;
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const fixes: Fix[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [lat, lng, accuracy, time, speed] = row as unknown[];
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      typeof accuracy !== 'number' ||
      typeof time !== 'number' ||
      !Number.isFinite(lat + lng + accuracy + time) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      accuracy < 0
    )
      continue;
    fixes.push({
      lat,
      lng,
      accuracy,
      time: Math.min(time, now),
      speed: typeof speed === 'number' && Number.isFinite(speed) ? speed : null,
    });
  }
  return fixes;
}
