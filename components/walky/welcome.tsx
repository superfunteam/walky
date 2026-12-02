'use client';
import { useMemo, useRef, useState } from 'react';
import { Check, Flame, Gift } from 'lucide-react';
import WalkButtonIcon from '@/components/walky/walk-button-icon';
import { codeFromInput } from '@/lib/walky/invite';

/** Set while this browser is in a Walky, so the right screen shows first. */
export const SIGNED_IN_HINT = 'walky-signed-in';
export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};
export const zones = (current: string) => {
  let all: string[] = [];
  try {
    all = Intl.supportedValuesOf('timeZone');
  } catch {
    /* Older browsers: the detected zone is still offered. */
  }
  return [...new Set([current, ...all, 'UTC'])].filter(Boolean).sort();
};
export const post = async (path: string, data: unknown, method = 'POST') => {
  const r = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
  return d;
};

/** Six small looping scenes, one per thing Walky does. Decorative only. */
function Features() {
  return (
    <div className="lp-tiles" aria-hidden="true">
      <div className="lp-tile lp-tap">
        <div className="lp-btn">
          <span className="lp-btn-walk">
            <WalkButtonIcon done={false} />
          </span>
          <Check className="lp-btn-check" size={44} strokeWidth={3} />
        </div>
        <div className="lp-pair">
          <span>
            S<i />
          </span>
          <span>
            R<i />
          </span>
        </div>
        <p>One tap counts for you both</p>
      </div>
      <div className="lp-tile lp-week">
        <div className="lp-days">
          {[...'MTWTFSS'].map((d, i) => (
            <span key={i} style={{ '--i': i } as React.CSSProperties}>
              {d}
              <b>
                <Check size={14} strokeWidth={3} />
              </b>
            </span>
          ))}
        </div>
        <p>Every walk on one shared calendar</p>
      </div>
      <div className="lp-tile lp-streak">
        <div className="lp-streak-row">
          <Flame className="lp-flame" size={34} />
          <span className="lp-reel">
            <span>
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <b key={n}>{n}</b>
              ))}
            </span>
          </span>
        </div>
        <p>Days in a row</p>
      </div>
      <div className="lp-tile lp-route">
        <svg viewBox="0 0 200 84" className="lp-route-map">
          <path
            className="lp-route-ghost"
            d="M14 70 C40 70 44 46 66 44 C96 41 92 14 124 14 C160 14 186 30 176 52 C168 70 132 72 118 56 C108 44 112 26 124 14"
          />
          <path
            className="lp-route-line"
            pathLength="100"
            d="M14 70 C40 70 44 46 66 44 C96 41 92 14 124 14 C160 14 186 30 176 52 C168 70 132 72 118 56 C108 44 112 26 124 14"
          />
          <circle className="lp-route-dot" r="6" />
        </svg>
        <span className="lp-lap">Lap 1</span>
        <p>Map a walk. Laps count themselves.</p>
      </div>
      <div className="lp-tile lp-chain">
        <div className="lp-links">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <i key={i} />
          ))}
        </div>
        <p>A paper chain that grows a link each walk</p>
      </div>
      <div className="lp-tile lp-deal">
        <div className="lp-deal-top">
          <Gift className="lp-gift" size={26} />
          <span className="lp-deal-state">
            <b>5 of 7</b>
            <b>Unlocked</b>
          </span>
        </div>
        <div className="lp-bar">
          <i />
        </div>
        <p>Rewards you set together</p>
      </div>
    </div>
  );
}

/** The signed-out home page: what Walky is, and one form to start. */
export default function Welcome({ onStarted }: { onStarted: () => void }) {
  const detected = useMemo(() => browserZone(), []);
  const [you, setYou] = useState(''),
    [them, setThem] = useState(''),
    [timezone, setTimezone] = useState(detected),
    [pickZone, setPickZone] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [haveLink, setHaveLink] = useState(false),
    [link, setLink] = useState(''),
    [linkError, setLinkError] = useState('');
  const options = useMemo(() => zones(detected), [detected]);
  const linkInput = useRef<HTMLInputElement>(null);
  const openLink = () => {
    setHaveLink(true);
    setTimeout(() => {
      linkInput.current?.scrollIntoView({ block: 'center' });
      linkInput.current?.focus();
    }, 50);
  };
  return (
    <main className="walky-app welcome">
      <header className="masthead">
        <a className="wordmark" href="/" aria-label="Walky home">
          walky<span>✳</span>
        </a>
        <button className="text-link" onClick={openLink}>
          I have a link
        </button>
      </header>
      <section className="lp">
        <div className="lp-head">
          <h1>
            One couple.
            <br />
            One daily yes.
          </h1>
          <p>Walk together. Tap once. Watch it add up.</p>
        </div>
        <form
          className="lp-card"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              await post('/api/couples', { names: [you, them], timezone });
              try {
                localStorage.setItem(SIGNED_IN_HINT, '1');
              } catch {
                /* Storage is optional. */
              }
              onStarted();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not start.');
              setBusy(false);
            }
          }}
        >
          <h2>Start walking together</h2>
          <p className="lp-card-sub">No email. No password.</p>
          <div className="name-row">
            <div>
              <label className="field-label" htmlFor="your-name">
                Your name
              </label>
              <input
                id="your-name"
                className="text-input"
                value={you}
                onChange={(e) => setYou(e.target.value)}
                maxLength={24}
                autoComplete="given-name"
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="their-name">
                Their name
              </label>
              <input
                id="their-name"
                className="text-input"
                value={them}
                onChange={(e) => setThem(e.target.value)}
                maxLength={24}
                autoComplete="off"
                required
              />
            </div>
          </div>
          {pickZone ? (
            <div className="zone-row">
              <label className="field-label" htmlFor="time-zone">
                Time zone
              </label>
              <select
                id="time-zone"
                className="text-input"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {options.map((z) => (
                  <option key={z} value={z}>
                    {z.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="zone-line">
              Time zone: <b>{timezone.replaceAll('_', ' ')}</b>{' '}
              <button
                type="button"
                className="text-link"
                onClick={() => setPickZone(true)}
              >
                Change
              </button>
            </p>
          )}
          <button className="primary-button" disabled={busy}>
            {busy ? 'Starting…' : 'Start our Walky'}
          </button>
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          <p className="welcome-legal">
            By starting you agree to the <a href="/terms">Terms</a> and{' '}
            <a href="/privacy">Privacy</a> notes.
          </p>
        </form>
        <Features />
      </section>
      <section className="lp-join">
        {haveLink ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const code = codeFromInput(link);
              if (!code) {
                setLinkError(
                  'That doesn’t look like a Walky link. Paste the whole thing.',
                );
                return;
              }
              window.location.assign(`/join#${code}`);
            }}
          >
            <input
              ref={linkInput}
              className="text-input"
              aria-label="Your Walky link"
              placeholder="Paste the link your partner sent"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              autoComplete="off"
              required
            />
            <button className="ghost-button">Join</button>
            {linkError && (
              <p role="alert" className="error-text">
                {linkError}
              </p>
            )}
          </form>
        ) : (
          <p>
            Partner already started one?{' '}
            <button className="text-link" onClick={openLink}>
              Paste your link
            </button>
          </p>
        )}
      </section>
      <footer className="bottomline">
        <span>
          <i /> Small steps, together.
        </span>
        <span>
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
        </span>
      </footer>
    </main>
  );
}
