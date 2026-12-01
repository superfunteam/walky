import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { offsetDay, type WalkStatus } from '@/lib/walky/dates';
import {
  analyzeTrack,
  decodeTrack,
  summarizeTrack,
  type EncodedTrack,
  type TrackSummary,
} from '@/lib/walky/track';
import type { TrackTotals } from '@/server/tracks';

const PENDING_KEY = 'walky-tracks-pending';
export type PendingTrack = { encoded: EncodedTrack; summary: TrackSummary };
export type ListedTrack = TrackSummary & { local?: boolean };

const localDay = (epoch: number) => new Date(epoch).toLocaleDateString('en-CA');

function readPending(): PendingTrack[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    return Array.isArray(list)
      ? list.filter((p): p is PendingTrack => !!p?.encoded?.id && !!p?.summary)
      : [];
  } catch {
    return [];
  }
}
function writePending(list: PendingTrack[]) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    /* Storage full or blocked. */
  }
}

function emptyTotals(): TrackTotals {
  return {
    count: 0,
    distance: 0,
    elapsedMs: 0,
    week: { count: 0, distance: 0 },
    month: { count: 0, distance: 0 },
  };
}

/** Adds walks that only live on this phone to the shared totals. */
function withLocal(base: TrackTotals, local: TrackSummary[]) {
  const today = localDay(Date.now());
  const monday = offsetDay(
    today,
    -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7),
  );
  const t = structuredClone(base);
  for (const s of local) {
    t.count++;
    t.distance += s.distance;
    t.elapsedMs += s.elapsedMs;
    if (s.date >= monday && s.date <= today) {
      t.week.count++;
      t.week.distance += s.distance;
    }
    if (s.date.slice(0, 7) === today.slice(0, 7)) {
      t.month.count++;
      t.month.distance += s.distance;
    }
  }
  return t;
}

export function useTracks(
  connected: boolean,
  onStatus: (status: WalkStatus) => void,
  onDisconnected: () => void,
) {
  const [server, setServer] = useState<TrackSummary[]>([]);
  const [serverTotals, setServerTotals] = useState<TrackTotals | null>(null);
  const [pending, setPending] = useState<PendingTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const syncing = useRef(false);

  useEffect(() => setPending(readPending()), []);

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    try {
      const r = await fetch('/api/tracks', { cache: 'no-store' });
      const data = await r.json();
      if (r.status === 401 || r.status === 403) {
        onDisconnected();
        return;
      }
      if (!r.ok) throw new Error(data.error);
      setServer(data.tracks);
      setServerTotals(data.totals);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your walks.');
    } finally {
      setLoading(false);
    }
  }, [connected, onDisconnected]);

  const upload = useCallback(
    async (item: PendingTrack) => {
      const r = await fetch('/api/tracks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item.encoded),
      });
      const data = await r.json();
      if (r.status === 401 || r.status === 403) onDisconnected();
      if (!r.ok) throw new Error(data.error || 'Could not save this walk.');
      const left = readPending().filter(
        (p) => p.encoded.id !== item.encoded.id,
      );
      writePending(left);
      setPending(left);
      setServer((list) =>
        [
          data.track as TrackSummary,
          ...list.filter((t) => t.id !== item.encoded.id),
        ].sort((a, b) => b.startedAt - a.startedAt),
      );
      onStatus(data.status);
      return data.track as TrackSummary;
    },
    [onDisconnected, onStatus],
  );

  /** Keeps the walk on this phone first, then shares it. */
  const save = useCallback(
    async (encoded: EncodedTrack) => {
      const track = decodeTrack(encoded);
      const summary = summarizeTrack(
        track,
        analyzeTrack(track),
        localDay(track.startedAt),
      );
      const item = { encoded, summary };
      const list = [
        item,
        ...readPending().filter((p) => p.encoded.id !== encoded.id),
      ];
      writePending(list);
      setPending(list);
      if (!connected) return { shared: false };
      try {
        await upload(item);
        void refresh();
        return { shared: true };
      } catch (e) {
        setError(
          e instanceof Error
            ? `${e.message} It’s safe on this phone and will sync later.`
            : 'Saved on this phone. It will sync later.',
        );
        return { shared: false };
      }
    },
    [connected, refresh, upload],
  );

  const sync = useCallback(async () => {
    if (!connected || syncing.current) return;
    const queue = readPending();
    if (!queue.length) return;
    syncing.current = true;
    try {
      for (const item of queue) await upload(item);
      void refresh();
    } catch {
      /* Try again on the next visit. */
    } finally {
      syncing.current = false;
    }
  }, [connected, refresh, upload]);

  useEffect(() => {
    if (!connected) return;
    void refresh();
    void sync();
  }, [connected, refresh, sync]);

  const remove = useCallback(async (id: string) => {
    const local = readPending();
    if (local.some((p) => p.encoded.id === id)) {
      const left = local.filter((p) => p.encoded.id !== id);
      writePending(left);
      setPending(left);
      return;
    }
    const r = await fetch(`/api/tracks/${id}`, { method: 'DELETE' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Could not remove this walk.');
    setServer((list) => list.filter((t) => t.id !== id));
    setServerTotals(data.totals);
  }, []);

  const open = useCallback(
    async (id: string): Promise<EncodedTrack> => {
      const local = readPending().find((p) => p.encoded.id === id);
      if (local) return local.encoded;
      // One quiet retry: a walk opened right after saving can race the store.
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(`/api/tracks/${id}`, { cache: 'no-store' });
        const data = await r.json().catch(() => ({}));
        if (r.ok) return data.track as EncodedTrack;
        if (r.status < 500 || attempt) {
          if (r.status === 401 || r.status === 403) onDisconnected();
          throw new Error(data.error || 'Could not open this walk.');
        }
        await new Promise((done) => setTimeout(done, 700));
      }
    },
    [onDisconnected],
  );

  const tracks: ListedTrack[] = useMemo(() => {
    const ids = new Set(server.map((t) => t.id));
    return [
      ...pending
        .filter((p) => !ids.has(p.summary.id))
        .map((p) => ({ ...p.summary, local: true })),
      ...server,
    ].sort((a, b) => b.startedAt - a.startedAt);
  }, [pending, server]);

  const totals = useMemo(() => {
    const ids = new Set(server.map((t) => t.id));
    return withLocal(
      serverTotals ?? emptyTotals(),
      pending.filter((p) => !ids.has(p.summary.id)).map((p) => p.summary),
    );
  }, [pending, server, serverTotals]);

  return { tracks, totals, loading, error, save, sync, remove, open, refresh };
}

export type TracksModel = ReturnType<typeof useTracks>;
