'use client';
import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Check, Copy, QrCode, Share2, X } from 'lucide-react';
import { inviteUrl } from '@/lib/walky/invite';

function QR({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { size: n + 4, path: d };
  }, [text]);
  return (
    <svg
      className="invite-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code for your Walky link"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#173e32" />
    </svg>
  );
}

/** Share, copy or scan the link that lets a partner (or another device) in. */
export default function InviteCard({
  code,
  partner,
  onDismiss,
  compact = false,
}: {
  code: string;
  partner?: string;
  onDismiss?: () => void;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false),
    [qr, setQr] = useState(false),
    [note, setNote] = useState('');
  const link = inviteUrl(window.location.origin, code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNote('Copy is unavailable here. Show the QR code instead.');
    }
  };
  const share = async () => {
    try {
      await navigator.share({
        title: 'Walky',
        text: 'Walk with me? Open this to join our Walky.',
        url: link,
      });
    } catch (e) {
      // Closing the share sheet is not an error worth showing.
      if (!(e instanceof DOMException && e.name === 'AbortError')) void copy();
    }
  };
  return (
    <div className={`invite-card ${compact ? 'is-compact' : ''}`}>
      {onDismiss && (
        <button
          className="invite-dismiss"
          aria-label="Hide invite"
          onClick={onDismiss}
        >
          <X size={16} />
        </button>
      )}
      {!compact && (
        <>
          <strong>
            {partner ? `Send ${partner} their link` : 'Add another phone'}
          </strong>
          <p>
            They open it, tap once, and you’re sharing one calendar. No sign-up
            on their side.
          </p>
        </>
      )}
      <div className="invite-actions">
        {'share' in navigator && (
          <button className="primary-button" onClick={share}>
            <Share2 size={16} /> Share link
          </button>
        )}
        <button
          className={'share' in navigator ? 'ghost-button' : 'primary-button'}
          onClick={copy}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}{' '}
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button
          className="ghost-button"
          onClick={() => setQr((v) => !v)}
          aria-expanded={qr}
        >
          <QrCode size={16} /> {qr ? 'Hide QR' : 'Show QR'}
        </button>
      </div>
      {qr && <QR text={link} />}
      <p className="invite-note">
        Keep this link private. It is the key to your Walky.
      </p>
      {note && (
        <p role="alert" className="error-text">
          {note}
        </p>
      )}
    </div>
  );
}
