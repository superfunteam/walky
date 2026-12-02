'use client';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Footprints,
  CalendarDays,
  Link2,
  Settings2,
  Check,
  Heart,
  RotateCcw,
  Sparkles,
  Flame,
  Route,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { dayInZone, summarize, type WalkStatus } from '@/lib/walky/dates';
import CalendarView from '@/components/walky/calendar-view';
import Settings, { type SettingsData } from '@/components/walky/settings';
import Welcome, {
  browserZone,
  SIGNED_IN_HINT,
} from '@/components/walky/welcome';
import InviteCard from '@/components/walky/invite';
import WalkButtonIcon from '@/components/walky/walk-button-icon';
import Streaker, { RewardCelebration } from '@/components/walky/streaker';
import { useStreaker } from '@/components/walky/use-streaker';
import { loadPhysics } from '@/lib/walky/physics';
import TrackView from '@/components/walky/track-view';
import {
  LivePill,
  LiveSession,
  ReviewSession,
} from '@/components/walky/track-session';
import {
  useTrackRecorder,
  useUnits,
} from '@/components/walky/use-track-recorder';
import { useTracks } from '@/components/walky/use-tracks';
const loadPaperChain = () => import('@/components/walky/paper-chain');
const PaperChain = lazy(loadPaperChain);
const STARTER_LINKS = 3;
const EMPTY = () => {
  const zone = browserZone();
  return summarize([], dayInZone(zone), zone);
};
const INVITE_HIDDEN = 'walky-invite-dismissed';
// Walks recorded on this device but not yet synced belong to one Walky. These
// keys remember whose they are so they never upload into a different one.
const TRACK_OWNER = 'walky-track-owner';
const LOCAL_TRACK_KEYS = ['walky-tracks-pending', 'walky-track-live'];
function forgetLocalTracks() {
  try {
    for (const key of [...LOCAL_TRACK_KEYS, TRACK_OWNER])
      localStorage.removeItem(key);
  } catch {
    /* Storage is optional. */
  }
}
export default function Home() {
  const [status, setStatus] = useState<WalkStatus>(EMPTY),
    [connected, setConnected] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [settings, setSettings] = useState(false),
    [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [view, setView] = useState('button'),
    [chainVisited, setChainVisited] = useState(false),
    [pulse, setPulse] = useState(0),
    [demo, setDemo] = useState(0),
    [account, setAccount] = useState<SettingsData | null>(null),
    [inviteHidden, setInviteHidden] = useState('');
  // Whether this browser was in a Walky last time: decides what to show
  // while the first check is in flight, so nothing flashes.
  const [expectApp] = useState(() => {
    try {
      return localStorage.getItem(SIGNED_IN_HINT) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (loading) return;
    try {
      if (connected) localStorage.setItem(SIGNED_IN_HINT, '1');
      else if (!error) localStorage.removeItem(SIGNED_IN_HINT);
    } catch {
      /* Storage is optional. */
    }
  }, [loading, connected, error]);
  const streaker = useStreaker(connected, status, setStatus, setConnected);
  const recorder = useTrackRecorder();
  const disconnect = useCallback(() => setConnected(false), []);
  // Unsynced walks wait until we know this device is still in the same Walky.
  const owner = account?.couple.id;
  const [tracksOwner, setTracksOwner] = useState('');
  useEffect(() => {
    if (!owner) return;
    try {
      const previous = localStorage.getItem(TRACK_OWNER);
      if (previous && previous !== owner) {
        // A different Walky on this device: its walks stay out of this one.
        forgetLocalTracks();
        localStorage.setItem(TRACK_OWNER, owner);
        window.location.reload();
        return;
      }
      localStorage.setItem(TRACK_OWNER, owner);
    } catch {
      /* Storage is optional. */
    }
    setTracksOwner(owner);
  }, [owner]);
  const tracks = useTracks(
    connected && !!owner && tracksOwner === owner,
    setStatus,
    disconnect,
  );
  const [units, toggleUnits] = useUnits();
  const [sessionOpen, setSessionOpen] = useState(true),
    [savingTrack, setSavingTrack] = useState(false);
  const live = useRef({ status, connected });
  live.current = { status, connected };
  const locked = useRef(false);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/status');
      const data = await r.json();
      if (r.status === 401 || r.status === 403) {
        // Signed out is not an error: clear any earlier one so the start
        // screen can show.
        setConnected(false);
        setError('');
        return;
      }
      if (!r.ok) throw new Error(data.error);
      setStatus(data);
      setConnected(true);
      setError('');
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Cannot reach Walky. Check your connection.',
      );
    } finally {
      setLoading(false);
    }
  }, []);
  const loadAccount = useCallback(async () => {
    try {
      const r = await fetch('/api/settings', { cache: 'no-store' });
      if (r.ok) setAccount(await r.json());
    } catch {
      /* The names and invite are extras; the calendar works without them. */
    }
  }, []);
  useEffect(() => {
    if (connected) void loadAccount();
    else setAccount(null);
  }, [connected, loadAccount]);
  useEffect(() => {
    if (settings && connected) void loadAccount();
  }, [settings, connected, loadAccount]);
  useEffect(() => {
    refresh();
    setInviteHidden(localStorage.getItem(INVITE_HIDDEN) || '');
    const saved = localStorage.getItem('walky-view');
    if (
      ['button', 'track', 'calendar', 'chain', 'streaker'].includes(saved || '')
    ) {
      setView(saved!);
      setChainVisited(saved === 'chain');
    }
    const t = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  useEffect(() => {
    // Warm the large scene modules after the first screen can paint.
    const warm = () => {
      void Promise.allSettled([loadPaperChain(), loadPhysics()]);
    };
    if ('requestIdleCallback' in window) {
      const idle = window.requestIdleCallback(warm, { timeout: 2000 });
      return () => window.cancelIdleCallback(idle);
    }
    const timer = setTimeout(warm, 1200);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  const sessionVisible =
    recorder.phase === 'review' ||
    (sessionOpen &&
      (recorder.phase === 'recording' || recorder.phase === 'paused'));
  useEffect(() => {
    if (!sessionVisible) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [sessionVisible]);
  const showView = useCallback((v: string) => {
    setView(v);
    localStorage.setItem('walky-view', v);
    if (v === 'chain') setChainVisited(true);
  }, []);
  const startWalk = () => {
    setSessionOpen(true);
    recorder.start();
  };
  const change = useCallback(async (date: string, remove = false) => {
    if (!live.current.connected) throw new Error('Start or join a Walky first.');
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/walks', {
        method: remove ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setStatus(data);
      setPulse((n) => n + 1);
      if (!remove) {
        setDemo(0);
        navigator.vibrate?.([35, 40, 35]);
      }
      setToast(
        remove ? 'Walk removed. Easy fix.' : 'One walk. Two happy humans.',
      );
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
      throw e;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, []);
  const log = () => {
    if (!connected) return;
    if (!status.walkedToday) void change(status.today).catch(() => {});
  };
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options: { signal: AbortSignal },
          ) => unknown;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    for (const tool of [
      {
        name: 'next_reward',
        description:
          'Read the next private team reward and progress, or null if none exists. Requires a connected browser.',
        annotations: { readOnlyHint: true },
        execute: async () => {
          const response = await fetch('/api/rewards/next', {
            cache: 'no-store',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error);
          return data;
        },
      },
      {
        name: 'walk_status',
        description: 'Read the shared walking status.',
        annotations: { readOnlyHint: true },
        execute: async () => {
          const r = await fetch('/api/status');
          const data = await r.json();
          if (!r.ok) throw new Error(data.error);
          setStatus(data);
          return data;
        },
      },
      {
        name: 'log_walk',
        description: 'Record our walk today. Repeated calls count once.',
        annotations: { readOnlyHint: false },
        execute: async (input: unknown) => {
          if (input && Object.keys(input as object).length)
            throw new Error('This tool takes no arguments.');
          return change(live.current.status.today);
        },
      },
    ]) {
      try {
        Promise.resolve(
          context.registerTool(
            {
              ...tool,
              inputSchema: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
            { signal: lifecycle.signal },
          ),
        ).catch(() => {});
      } catch {
        /* Unsupported experimental browser API. */
      }
    }
    return () => lifecycle.abort();
  }, [change]);
  const dateText = new Date(status.today + 'T12:00:00').toLocaleDateString(
    'en-US',
    { weekday: 'long', month: 'long', day: 'numeric' },
  );
  const chainLinks = STARTER_LINKS + status.total;
  const couple = account?.couple;
  const showInvite =
    !!account &&
    !!couple &&
    !couple.legacy &&
    couple.joinedDevices < 2 &&
    inviteHidden !== couple.id;
  if (loading && !expectApp)
    return (
      <main className="walky-app" aria-busy="true">
        <header className="masthead">
          <a className="wordmark" href="/" aria-label="Walky home">
            walky<span>✳</span>
          </a>
        </header>
      </main>
    );
  if (!loading && !connected && !error)
    return (
      <Welcome
        onStarted={() => {
          setLoading(true);
          void refresh();
        }}
      />
    );
  return (
    <main className="walky-app">
      <header className="masthead">
        <a className="wordmark" href="/" aria-label="Walky home">
          walky<span>✳</span>
        </a>
        <span className="household">
          <Heart size={15} />{' '}
          {couple ? `${couple.names[0]} & ${couple.names[1]}` : 'Just the two of us'}
        </span>
        <button
          className="icon-button"
          aria-label="Settings and connections"
          onClick={() => setSettings(true)}
        >
          <Settings2 size={22} />
        </button>
      </header>
      <Tabs
        value={!connected && view === 'streaker' ? 'button' : view}
        onValueChange={(v) => showView(String(v))}
        className="home-tabs"
      >
        <div className="topline">
          <span className="eyebrow">{dateText.toUpperCase()}</span>
          <TabsList
            className={`view-switch has-track ${connected ? 'has-streaker' : ''}`}
            aria-label="Home view"
          >
            <TabsTrigger value="button">
              <Footprints size={16} /> Button
            </TabsTrigger>
            <TabsTrigger value="track">
              <Route size={16} /> Track
            </TabsTrigger>
            <TabsTrigger value="calendar">
              <CalendarDays size={16} /> Calendar
            </TabsTrigger>
            <TabsTrigger value="chain">
              <Link2 size={16} /> Chain
            </TabsTrigger>
            {connected && (
              <TabsTrigger value="streaker">
                <Flame size={16} /> Streaker
              </TabsTrigger>
            )}
          </TabsList>
        </div>
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button onClick={refresh}>Try again</button>
          </div>
        )}
        <TabsContent value="button" keepMounted>
          <section className="button-view">
            <div className="daily-heading">
              <span className="date-label">OUR DAILY DOSE OF OUTSIDE</span>
              <h1>
                {status.walkedToday ? 'Look at us go.' : 'Did we walk today?'}
              </h1>
              <p>A little fresh air. A little time together.</p>
            </div>
            <button
              className={'walk-button ' + (status.walkedToday ? 'is-done' : '')}
              onClick={log}
              disabled={busy || loading || status.walkedToday}
              aria-busy={busy}
              aria-label={
                busy
                  ? 'Saving our walk'
                  : status.walkedToday
                    ? 'Walk logged for today'
                    : 'Log our walk today'
              }
            >
              <WalkButtonIcon done={status.walkedToday} />
            </button>
            <div className="under-button">
              {status.walkedToday ? (
                <button
                  className="undo-button"
                  disabled={busy}
                  onClick={() =>
                    void change(status.today, true).catch(() => {})
                  }
                >
                  <RotateCcw size={13} /> Oops, undo that
                </button>
              ) : (
                'Around the block counts, too.'
              )}
            </div>
            <div className="week-strip">
              {status.week.map((day, i) => (
                <div key={day.date}>
                  <span>{'MTWTFSS'[i]}</span>
                  <b
                    title={day.date}
                    className={`${day.today ? 'today' : ''} ${day.walked ? 'complete' : ''}`}
                  >
                    {day.walked ? <Check size={17} /> : day.today ? '•' : ''}
                  </b>
                </div>
              ))}
            </div>
            <p className="streak-caption">
              {status.streak > 0 ? (
                <>
                  <b>
                    {status.streak} {status.streak === 1 ? 'day' : 'days'}
                  </b>{' '}
                  in a row. Keep your little thing going.
                </>
              ) : (
                'Your next little tradition starts here.'
              )}
            </p>
            {recorder.phase === 'idle' && (
              <button
                className="track-link"
                onClick={() => {
                  showView('track');
                  startWalk();
                }}
              >
                <Route size={15} /> Or map this walk with GPS
              </button>
            )}
            {showInvite && (
              <InviteCard
                code={account.connectionCode}
                partner={couple.names[1]}
                onDismiss={() => {
                  localStorage.setItem(INVITE_HIDDEN, couple.id);
                  setInviteHidden(couple.id);
                }}
              />
            )}
          </section>
        </TabsContent>
        <TabsContent value="track" keepMounted>
          <TrackView
            active={view === 'track'}
            recorder={recorder}
            tracks={tracks}
            units={units}
            onUnits={toggleUnits}
            onStart={startWalk}
            onOpenSession={() => setSessionOpen(true)}
            connected={connected}
            onConnect={() => setSettings(true)}
          />
        </TabsContent>
        <TabsContent value="calendar" keepMounted>
          <CalendarView
            status={status}
            busy={busy}
            onChange={async (d, r) => {
              try {
                return await change(d, r);
              } catch {
                return undefined;
              }
            }}
          />
        </TabsContent>
        <TabsContent value="chain" keepMounted>
          <section className="chain-view">
            <div className="chain-heading">
              <div>
                <span className="date-label">ONE WALK. ONE MORE LINK.</span>
                <h1>Good days add up.</h1>
                <p>
                  {demo
                    ? 'A sample chain to play with. Your calendar stays unchanged.'
                    : status.total
                      ? 'Three to start. One more for every walk together.'
                      : 'Three links on us. The next one’s yours.'}
                </p>
              </div>
              <div className="chain-count">
                <strong>{demo || status.total}</strong>
                <span>{demo ? 'sample links' : 'walks together'}</span>
              </div>
            </div>
            <div className="chain-canvas-wrap">
              <Suspense
                fallback={
                  <div className="paper-stage canvas-fallback">
                    Folding the paper…
                  </div>
                }
              >
                {(chainVisited || view === 'chain') && (
                  <PaperChain
                    count={demo || chainLinks}
                    pulse={pulse}
                    active={view === 'chain'}
                  />
                )}
              </Suspense>
              <span className="paper-label">
                {demo
                  ? 'PLAYGROUND · SAMPLE LINKS'
                  : chainLinks > 16
                    ? 'YOUR LATEST 16 LINKS'
                    : 'THE THINGS WE DO TOGETHER'}
              </span>
            </div>
            <div className="chain-bottom">
              <p>
                No perfect streak required.
                <br />
                <strong>Every walk stays part of the chain.</strong>
              </p>
              <div className="chain-actions">
                {demo > 0 ? (
                  <>
                    <button
                      className="text-link"
                      onClick={() => {
                        setDemo((n) => Math.min(16, n + 1));
                        setPulse((n) => n + 1);
                      }}
                      disabled={demo >= 16}
                    >
                      + Fold a sample link
                    </button>
                    <button className="text-link" onClick={() => setDemo(0)}>
                      Back to our walks
                    </button>
                  </>
                ) : (
                  <button className="text-link" onClick={() => setDemo(10)}>
                    <Sparkles size={15} /> Try a sample chain
                  </button>
                )}
                <button
                  className="primary-button"
                  disabled={busy || status.walkedToday || loading}
                  onClick={log}
                >
                  {status.walkedToday ? (
                    <Check size={19} />
                  ) : (
                    <Footprints size={19} />
                  )}{' '}
                  {status.walkedToday
                    ? 'Today’s link is in'
                    : 'We walked today'}
                </button>
              </div>
            </div>
          </section>
        </TabsContent>
        {connected && (
          <TabsContent value="streaker" keepMounted>
            <Streaker
              model={streaker}
              status={status}
              onLog={log}
              logging={busy || loading}
            />
          </TabsContent>
        )}
      </Tabs>
      {connected && (
        <RewardCelebration
          challenge={streaker.celebration}
          onClose={streaker.dismissCelebration}
        />
      )}
      {(recorder.phase === 'recording' || recorder.phase === 'paused') &&
        (sessionOpen ? (
          <LiveSession
            model={recorder}
            units={units}
            onUnits={toggleUnits}
            onMinimize={() => setSessionOpen(false)}
          />
        ) : (
          <LivePill
            model={recorder}
            units={units}
            onOpen={() => setSessionOpen(true)}
          />
        ))}
      {recorder.phase === 'review' && (
        <ReviewSession
          model={recorder}
          units={units}
          onUnits={toggleUnits}
          connected={connected}
          saving={savingTrack}
          onSave={() => {
            const encoded = recorder.result?.encoded;
            if (!encoded || savingTrack) return;
            setSavingTrack(true);
            void tracks
              .save(encoded)
              .then(({ shared }) => {
                recorder.clear();
                setPulse((n) => n + 1);
                showView('track');
                navigator.vibrate?.([35, 40, 35]);
                setToast(
                  shared
                    ? 'Walk saved. Today’s link is in.'
                    : connected
                      ? 'Saved on this phone. It’ll sync soon.'
                      : 'Saved on this phone. Connect to share it.',
                );
              })
              .catch((e: unknown) =>
                setError(
                  e instanceof Error ? e.message : 'Could not save this walk.',
                ),
              )
              .finally(() => setSavingTrack(false));
          }}
          onLogOnly={() => {
            recorder.clear();
            if (!status.walkedToday) void change(status.today).catch(() => {});
          }}
        />
      )}
      <footer className="bottomline">
        <span>
          <i />{' '}
          {connected
            ? 'One walk. One shared count.'
            : 'Your shared daily walk tracker.'}
        </span>
        <span>
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> ·
          Small steps, together. <Heart size={14} />
        </span>
      </footer>
      <Settings
        open={settings}
        onOpenChange={setSettings}
        data={account}
        onChanged={async () => {
          await Promise.all([loadAccount(), refresh()]);
        }}
        onSignedOut={() => {
          // Signing out or deleting also clears walks waiting on this device,
          // and a fresh page drops any recording still in memory.
          forgetLocalTracks();
          try {
            localStorage.removeItem(SIGNED_IN_HINT);
          } catch {
            /* Storage is optional. */
          }
          window.location.assign('/');
        }}
      />
      {toast && (
        <div className="walky-toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </main>
  );
}
