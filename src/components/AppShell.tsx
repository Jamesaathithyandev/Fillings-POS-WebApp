'use client';

import WorkspaceNav from './WorkspaceNav';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';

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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="app-shell">
      <WorkspaceNav activePath={activePath} />

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="topbar-controls">
            {controls}
            <button type="button" className="link-btn" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>
        <main style={{ padding: '20px 24px 80px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {children}
        </main>
      </div>


    </div>
  );
}
