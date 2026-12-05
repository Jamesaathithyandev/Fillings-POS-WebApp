'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { APP_NAV } from '@/lib/nav';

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
      <aside className="left-rail" aria-label="Workspace navigation">
        <div className="brand-mark">
          <div className="brand-dot" aria-hidden="true">F</div>
          <div>
            <div className="brand-title">Fillings Cafe</div>
            <div className="brand-sub">Owner POS · INR</div>
          </div>
        </div>
        <ul className="nav-list">
          {APP_NAV.map((item) => {
            const isActive = item.href === activePath;
            return (
              <li key={item.name} className={`nav-item${isActive ? ' active' : ''}`}>
                <Link href={item.href} style={{ color: 'inherit', textDecoration: 'none', flex: 1 }}>
                  {item.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </aside>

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

      <nav className="mobile-bottom-bar" aria-label="Mobile Navigation">
        {APP_NAV.filter((i) => i.mobileTab).map((tab) => {
          const isActive = tab.href === activePath;
          return (
            <Link key={tab.href} href={tab.href} className={`mobile-tab${isActive ? ' active' : ''}`}>
              {tab.shortName}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
