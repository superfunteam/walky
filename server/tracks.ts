import { dayInZone, offsetDay } from '../lib/walky/dates';
import {
  analyzeTrack,
  decodeTrack,
  encodeTrack,
  summarizeTrack,
  TrackError,
  validTrackId,
  type EncodedTrack,
  type TrackSummary,
} from '../lib/walky/track';
import { ApiError, logWalk, type Config } from './core';
import type { Store } from './store';

/** A three-hour walk is roughly 60 KB; this leaves generous headroom. */
export const TRACK_BODY_LIMIT = 768 * 1024;
const LIST_LIMIT = 60;

export type TrackRecord = {
  track: EncodedTrack;
  summary: TrackSummary;
  savedAt: string;
};
export type TrackTotals = {
  count: number;
  distance: number;
  elapsedMs: number;
  week: { count: number; distance: number };
  month: { count: number; distance: number };
};

const recordKey = (id: string) => `track/${id}`;
// Each walk's headline numbers also live in a key name, so totals come from
// one list call instead of opening every saved walk.
const statPrefix = (id: string) => `trackstat/${id}.`;
const statKey = (s: TrackSummary) =>
  `${statPrefix(s.id)}${Math.round(s.distance)}.${Math.round(s.elapsedMs / 1000)}`;

export async function saveTrack(
  store: Store,
  cfg: Config,
  input: unknown,
  now = new Date(),
) {
  let track;
  try {
    track = decodeTrack(input);
  } catch (e) {
    if (e instanceof TrackError) throw new ApiError(400, e.message);
    throw e;
  }
  if (track.startedAt > now.getTime() + 10 * 60_000)
    throw new ApiError(400, 'That walk starts in the future.');
  const today = dayInZone(cfg.timezone, now);
  const started = dayInZone(cfg.timezone, new Date(track.startedAt));
  const date = started > today ? today : started;
  const summary = summarizeTrack(track, analyzeTrack(track), date);
  const created = await store.set(
    recordKey(track.id),
    {
      track: encodeTrack(track),
      summary,
      savedAt: now.toISOString(),
    } satisfies TrackRecord,
    true,
  );
  const saved = created
    ? summary
    : ((await store.get<TrackRecord>(recordKey(track.id)))?.summary ?? summary);
  await store.set(statKey(saved), { at: now.toISOString() }, true);
  // A mapped walk is a walk: it checks off that day on the shared calendar.
  const walkStatus = await logWalk(store, cfg, saved.date, now);
  return { created, body: { track: saved, status: walkStatus } };
}

export async function listTracks(store: Store, cfg: Config, now = new Date()) {
  const ids = (await store.list('track/'))
    .map((key) => key.slice(6))
    .filter(validTrackId)
    .sort()
    .reverse();
  const records = await Promise.all(
    ids.slice(0, LIST_LIMIT).map((id) => store.get<TrackRecord>(recordKey(id))),
  );
  return {
    tracks: records
      .filter((r): r is TrackRecord => !!r?.summary)
      .map((r) => r.summary),
    totals: await totals(store, cfg, now),
  };
}

async function totals(
  store: Store,
  cfg: Config,
  now: Date,
): Promise<TrackTotals> {
  const today = dayInZone(cfg.timezone, now);
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = offsetDay(today, -weekday);
  const result: TrackTotals = {
    count: 0,
    distance: 0,
    elapsedMs: 0,
    week: { count: 0, distance: 0 },
    month: { count: 0, distance: 0 },
  };
  for (const key of await store.list('trackstat/')) {
    const match = /^trackstat\/(\d{13})-[a-z0-9]+\.(\d+)\.(\d+)$/.exec(key);
    if (!match) continue;
    const meters = Number(match[2]),
      day = dayInZone(cfg.timezone, new Date(Number(match[1])));
    result.count++;
    result.distance += meters;
    result.elapsedMs += Number(match[3]) * 1000;
    if (day >= monday && day <= today) {
      result.week.count++;
      result.week.distance += meters;
    }
    if (day.slice(0, 7) === today.slice(0, 7)) {
      result.month.count++;
      result.month.distance += meters;
    }
  }
  return result;
}

export async function getTrack(store: Store, id: string) {
  if (!validTrackId(id)) throw new ApiError(404, 'That walk is not here.');
  const record = await store.get<TrackRecord>(recordKey(id));
  if (!record) throw new ApiError(404, 'That walk is not here.');
  return { track: record.track, summary: record.summary };
}

/** Removes a mapped walk. The day stays checked on the calendar. */
export async function deleteTrack(
  store: Store,
  cfg: Config,
  id: string,
  now = new Date(),
) {
  if (!validTrackId(id)) throw new ApiError(404, 'That walk is not here.');
  await store.remove(recordKey(id));
  for (const key of await store.list(statPrefix(id))) await store.remove(key);
  return { deleted: id, totals: await totals(store, cfg, now) };
}

/** Every mapped walk with its full route, for "Download our data". */
export async function exportTracks(store: Store) {
  const ids = (await store.list('track/'))
    .map((key) => key.slice(6))
    .filter(validTrackId)
    .sort();
  const records: TrackRecord[] = [];
  for (let i = 0; i < ids.length; i += 20)
    for (const record of await Promise.all(
      ids.slice(i, i + 20).map((id) => store.get<TrackRecord>(recordKey(id))),
    ))
      if (record) records.push(record);
  return records;
}
