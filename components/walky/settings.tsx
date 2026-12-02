'use client';
import { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  Smartphone,
  Radio,
  Link2,
  Heart,
  Pencil,
  Shield,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import InviteCard from '@/components/walky/invite';
import { post, zones } from '@/components/walky/welcome';
export type CoupleInfo = {
  id: string;
  names: [string, string];
  timezone: string;
  joinedDevices: number;
  legacy?: true;
};
export type SettingsData = {
  timezone: string;
  connectionCode: string;
  read: string;
  log: string;
  reward: string;
  couple: CoupleInfo;
  reminders?: { hour: number; timezone: string; configured: boolean };
};
export default function Settings({
  open,
  onOpenChange,
  data,
  onChanged,
  onSignedOut,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  data: SettingsData | null;
  /** Names, time zone or link changed: reload the account and status. */
  onChanged: () => Promise<void> | void;
  onSignedOut: () => void;
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [copied, setCopied] = useState(''),
    [names, setNames] = useState<[string, string]>(['', '']),
    [timezone, setTimezone] = useState(''),
    [saved, setSaved] = useState(false),
    [confirm, setConfirm] = useState<'' | 'rotate' | 'delete'>(''),
    [typed, setTyped] = useState('');
  const couple = data?.couple;
  useEffect(() => {
    if (!open || !couple) return;
    setNames(couple.names);
    setTimezone(couple.timezone);
    setError('');
    setConfirm('');
    setTyped('');
    // Reset the form only when the dialog opens or the saved values change.
  }, [open, couple?.names[0], couple?.names[1], couple?.timezone]); // eslint-disable-line
  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setError(
        'Copy is unavailable in this browser. Select the text to copy it.',
      );
    }
  };
  const row = (label: string, value: string) => (
    <div className="copy-row">
      <label>{label}</label>
      <div>
        <input value={value} readOnly aria-label={label} />
        <button
          className="icon-button"
          onClick={() => copy(label, value)}
          aria-label={'Copy ' + label}
        >
          {copied === label ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
    </div>
  );
  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy('');
    }
  };
  const origin = window.location.origin;
  const word = confirm === 'delete' ? 'delete' : 'new link';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="walky-dialog settings-dialog">
        <DialogTitle>
          <Heart size={20} />{' '}
          {couple ? `${couple.names[0]} & ${couple.names[1]}` : 'Your Walky'}
        </DialogTitle>
        <DialogDescription>One calendar on both your phones.</DialogDescription>
        {data && couple ? (
          <>
            <div className="settings-section">
              <h3>
                <Link2 size={17} /> Invite / add a device
              </h3>
              <p>
                Open this link on your partner’s phone, or on any other device
                of yours. Keep it between you two.
              </p>
              <InviteCard code={data.connectionCode} compact />
            </div>
            {!couple.legacy && (
              <form
                className="settings-section"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run('save', async () => {
                    await post('/api/couple', { names, timezone }, 'PATCH');
                    await onChanged();
                    setSaved(true);
                    setTimeout(() => setSaved(false), 2000);
                  });
                }}
              >
                <h3>
                  <Pencil size={16} /> Your Walky
                </h3>
                <div className="name-row">
                  {[0, 1].map((i) => (
                    <div key={i}>
                      <label className="field-label" htmlFor={`name-${i}`}>
                        {i ? 'Second name' : 'First name'}
                      </label>
                      <input
                        id={`name-${i}`}
                        className="text-input"
                        value={names[i]}
                        maxLength={24}
                        required
                        onChange={(e) =>
                          setNames(
                            i
                              ? [names[0], e.target.value]
                              : [e.target.value, names[1]],
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
                <label className="field-label" htmlFor="settings-zone">
                  Time zone
                </label>
                <select
                  id="settings-zone"
                  className="text-input"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  {zones(timezone).map((z) => (
                    <option key={z} value={z}>
                      {z.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
                <button className="ghost-button" disabled={busy === 'save'}>
                  {saved ? (
                    <>
                      <Check size={15} /> Saved
                    </>
                  ) : busy === 'save' ? (
                    'Saving…'
                  ) : (
                    'Save changes'
                  )}
                </button>
              </form>
            )}
            <div className="settings-section">
              <h3>
                <Smartphone size={17} /> Android app
              </h3>
              <p>
                Get one-tap home screen widgets. Install the app, then start or
                join right inside it, or paste your link under App options →
                Connection.
              </p>
              <a
                className="text-link"
                href="https://github.com/superfunteam/walky/releases"
                target="_blank"
                rel="noreferrer"
              >
                Get the Android app ↗
              </a>
            </div>
            <details className="settings-section">
              <summary>
                <Radio size={17} /> Advanced: shortcuts &amp; displays
              </summary>
              {row('Log today’s walk', `${origin}/api/log?key=${data.log}`)}
              {row('Status feed', `${origin}/api/status?key=${data.read}`)}
              <p>
                The log link records a walk when opened, which suits NFC tags
                and voice shortcuts. The status feed only reads your calendar,
                for displays such as TRMNL.
              </p>
              {row(
                'Next reward feed',
                `${origin}/api/rewards/next?key=${data.reward}`,
              )}
              <p>
                The reward link privately reads your next prize and progress.
                Share it only with integrations you trust.
              </p>
              {row('MCP endpoint', `${origin}/mcp`)}
              {row('Connection code', data.connectionCode)}
              <p>
                MCP clients send the connection code as a Bearer credential. It
                is the same secret as your link.
              </p>
            </details>
            {data.reminders && (
              <div className="settings-section reminder-note">
                <strong>4 p.m. reality check</strong>
                <p>
                  {data.reminders.configured
                    ? `No walk logged? ${couple.names[0]} and ${couple.names[1]} both get a lovingly rude text.`
                    : 'Daily roast texts are not switched on for this Walky.'}{' '}
                  Central time, every day.
                </p>
                <span>Calendar time zone: {data.timezone}</span>
              </div>
            )}
            <div className="settings-section">
              <h3>
                <Shield size={17} /> Your data
              </h3>
              <div className="data-actions">
                <a
                  className="ghost-button"
                  href="/api/couple/export"
                  download="walky.json"
                >
                  Download our data
                </a>
                <button
                  className="ghost-button"
                  onClick={() =>
                    void run('signout', async () => {
                      await post('/api/signout', {});
                      onOpenChange(false);
                      onSignedOut();
                    })
                  }
                >
                  Sign out on this device
                </button>
                {!couple.legacy && (
                  <>
                    <button
                      className="ghost-button"
                      onClick={() => {
                        setConfirm('rotate');
                        setTyped('');
                      }}
                    >
                      Get a new link
                    </button>
                    <button
                      className="ghost-button is-danger"
                      onClick={() => {
                        setConfirm('delete');
                        setTyped('');
                      }}
                    >
                      Delete our Walky
                    </button>
                  </>
                )}
              </div>
              {confirm && (
                <form
                  className="confirm-box"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (typed.trim().toLowerCase() !== word) return;
                    void run(confirm, async () => {
                      if (confirm === 'delete') {
                        await post('/api/couple', {}, 'DELETE');
                        onOpenChange(false);
                        onSignedOut();
                      } else {
                        await post('/api/couple/rotate', {});
                        await onChanged();
                        setConfirm('');
                      }
                    });
                  }}
                >
                  <p>
                    {confirm === 'delete'
                      ? 'This erases your names, every walk and every deal for both of you. It cannot be undone.'
                      : 'Every other device, widget and shortcut link stops working until it gets the new link. Your walks and deals stay.'}
                  </p>
                  <label className="field-label" htmlFor="confirm-word">
                    Type <b>{word}</b> to confirm
                  </label>
                  <input
                    id="confirm-word"
                    className="text-input"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="none"
                  />
                  <div className="data-actions">
                    <button
                      className={`primary-button ${confirm === 'delete' ? 'is-danger' : ''}`}
                      disabled={
                        typed.trim().toLowerCase() !== word || busy === confirm
                      }
                    >
                      {confirm === 'delete'
                        ? 'Delete everything'
                        : 'Make a new link'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => setConfirm('')}
                    >
                      Never mind
                    </button>
                  </div>
                </form>
              )}
              <p className="legal-links">
                <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
              </p>
            </div>
          </>
        ) : (
          <p aria-busy="true">Loading your Walky…</p>
        )}
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
