'use client';
import { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { codeFromInput } from '@/lib/walky/invite';
import { post } from '@/components/walky/welcome';

/** /join#<code>: confirm before joining, so link previews never join anything. */
export default function Join() {
  const [code] = useState(() =>
    codeFromInput(window.location.origin + '/join' + window.location.hash),
  );
  const [names, setNames] = useState<string[] | null>(null),
    [error, setError] = useState(code ? '' : 'missing'),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!code) return;
    post('/api/household/preview', { token: code })
      .then((d) => setNames(d.names))
      .catch(() => setError('rejected'));
  }, [code]);
  return (
    <main className="walky-app join-page">
      <header className="masthead">
        <a className="wordmark" href="/" aria-label="Walky home">
          walky<span>✳</span>
        </a>
      </header>
      <section className="join-card">
        {error ? (
          <>
            <h1>This link doesn’t look right.</h1>
            <p>
              {error === 'missing'
                ? 'It seems to be missing its second half. '
                : 'It may have been replaced with a newer one. '}
              Ask your partner to send it again from Settings → Invite.
            </p>
            <a className="primary-button" href="/">
              Go to Walky
            </a>
          </>
        ) : names ? (
          <>
            <Heart size={30} className="join-heart" />
            <h1>
              Join {names[0]} &amp; {names[1]}’s Walky?
            </h1>
            <p>
              You’ll share one calendar, one streak and one paper chain on this
              device.
            </p>
            <button
              className="primary-button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await post('/api/household', { token: code });
                  try {
                    localStorage.setItem('walky-signed-in', '1');
                  } catch {
                    /* Storage is optional. */
                  }
                  // Drop the code from the address bar and history.
                  window.location.replace('/');
                } catch {
                  setError('rejected');
                }
              }}
            >
              {busy ? 'Joining…' : 'Join our Walky'}
            </button>
            <p className="invite-note">
              Using the Android app? Copy this page’s link and paste it under
              App options → Connection.
            </p>
          </>
        ) : (
          <p aria-busy="true">Finding your Walky…</p>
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
