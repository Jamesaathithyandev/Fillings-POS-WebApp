'use client';

import Link from 'next/link';
import { useState, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import QrOrderAlertCenter, { type QrAudioIndicatorState } from '@/components/QrOrderAlertCenter';
import { APP_NAV, type NavGroup } from '@/lib/nav';

export const NAV_ICONS: Record<string, string> = {
  '/': 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  '/sales': 'M3 5h18v11H3z M9 20h6 M12 16v4',
  '/menu': 'M4 17a8 8 0 0 1 16 0 M2 18h20 M12 6V4',
  '/delivery':
    'M2 6h12v10H2z M14 9h4l4 5v2h-8 M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  '/customers': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21a8 8 0 0 1 16 0',
  '/expenses': 'M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h6',
  '/growth': 'M3 18l7-7 4 3 7-9 M15 5h6v6',
  '/inventory': 'M3 7l9-4 9 4-9 4z M3 7v10l9 4 9-4V7 M12 11v10',
  '/reports': 'M4 4v16h17 M8 16v-5 M13 16V7 M18 16V9',
  '/settings': 'M3 6h8m4 0h6 M3 12h2m4 0h12 M3 18h11m4 0h3 M11 3v6 M7 9v6 M16 15v6',
};

const GROUPS: NavGroup[] = ['Operations', 'Finance & Stock', 'System'];

export function formatInr(paise: number | null): string {
  if (paise === null) return '—';
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function AppShell({
  activePath,
  title,
  subtitle,
  controls,
  children,
}: {
  activePath: string;
  title: string;
  subtitle: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [qrAlertState, setQrAlertState] = useState<QrAudioIndicatorState>({
    unlocked: false,
    blocked: false,
    pendingCount: 0,
    demoMode: false,
  });

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.replace('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const drawer = useRef<HTMLDialogElement>(null);
  const sidebar = (
    <aside className="left-rail" aria-label="Workspace navigation">
      <button
        className="drawer-close"
        type="button"
        aria-label="Close navigation"
        onClick={() => drawer.current?.close()}
      >
        ×
      </button>
      <Link className="brand-mark" href="/" onClick={() => drawer.current?.close()}>
        <img
          src="/design/fillings-mascot.png"
          alt=""
          width={38}
          height={35}
          style={{ flexShrink: 0, objectFit: 'contain' }}
        />
        <div>
          <div className="brand-title">Fillings Cafe</div>
          <div className="brand-sub">Owner POS</div>
        </div>
      </Link>

      <nav className="nav-sections" aria-label="Primary">
        {GROUPS.map((group) => {
          const items = APP_NAV.filter((entry) => entry.group === group);
          return (
            <div key={group}>
              <div className="nav-group-label">{group}</div>
              <ul className="nav-list">
                {items.map((item) => {
                  const isCurrent = item.href === activePath;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => drawer.current?.close()}
                        className={`nav-item${isCurrent ? ' active' : ''}`}
                        aria-current={isCurrent ? 'page' : undefined}
                      >
                        <svg
                          aria-hidden="true"
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d={NAV_ICONS[item.href]} />
                        </svg>
                        <span>{item.name}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="rail-footer">
        <div className="owner-badge">
          <span className="owner-avatar" aria-hidden="true">
            FC
          </span>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '0.9rem',
                fontWeight: 900,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Cafe Owner
            </div>
            <div style={{ fontSize: '0.78rem' }}>INR · IST</div>
          </div>
        </div>
        <button
          type="button"
          className="link-btn"
          style={{ minHeight: 32, padding: '4px 9px', fontSize: '0.75rem' }}
          disabled={signingOut}
          onClick={handleLogout}
        >
          {signingOut ? '…' : 'Sign out'}
        </button>
      </div>
    </aside>
  );
  return (
    <div className="app-shell">
      {sidebar}
      <dialog
        ref={drawer}
        id="workspace-nav"
        aria-label="Workspace navigation"
        className="drawer no-print"
        onPointerDown={(event) => {
          if (event.target === drawer.current) drawer.current?.close();
        }}
      >
        {sidebar}
      </dialog>

      <div className="main-column">
        <header className="topbar">
          <button
            className="drawer-open"
            type="button"
            aria-label="Open navigation"
            aria-controls="workspace-nav"
            aria-haspopup="dialog"
            onClick={() => drawer.current?.showModal()}
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
              <path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="topbar-title">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="topbar-controls">
            {qrAlertState.demoMode && (
              <span
                className="status-pill pill-warn"
                style={{ fontSize: '0.72rem', fontWeight: 800 }}
                title="Running with sample cafe data (DEMO_MODE=true in .env)"
              >
                DEMO MODE
              </span>
            )}
            <button
              type="button"
              className={qrAlertState.blocked ? 'btn-danger' : qrAlertState.unlocked ? 'status-pill pill-ok' : 'link-btn'}
              style={{
                minHeight: 30,
                padding: '3px 10px',
                fontSize: '0.74rem',
                borderRadius: 999,
                cursor: 'pointer',
              }}
              onClick={() => window.dispatchEvent(new Event('fillings:unlock-qr-audio'))}
              title={
                qrAlertState.unlocked
                  ? 'Radar alarm audio ready for incoming QR orders'
                  : 'Click once to arm continuous Radar sound for incoming QR orders'
              }
            >
              {qrAlertState.blocked
                ? 'Enable QR Alarm Sound'
                : qrAlertState.unlocked
                  ? 'QR Alarm Ready'
                  : 'Arm QR Sound'}
            </button>
            {controls}
          </div>
        </header>
        <main className="page-content">
          {children}
          <QrOrderAlertCenter activePath={activePath} onAudioStateChange={setQrAlertState} />
        </main>
      </div>

      <nav className="mobile-bottom-bar no-print" aria-label="Quick navigation">
        {APP_NAV.filter((i) => i.mobileTab).map((item) => {
          const isCurrent = item.href === activePath;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`mobile-tab${isCurrent ? ' active' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
            >
              {item.shortName}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
