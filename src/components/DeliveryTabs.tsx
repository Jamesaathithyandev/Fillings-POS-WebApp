'use client';

import Link from 'next/link';
import type { DeliveryCellStatus } from '@/backend/modules/delivery/types';

export type DeliverySectionKey = 'overview' | 'zomato' | 'swiggy';

export function deliveryCellPill(status: DeliveryCellStatus): { label: string; className: string } {
  switch (status) {
    case 'recorded':
      return { label: 'Recorded', className: 'status-pill pill-ok' };
    case 'confirmed_zero':
      return { label: 'Confirmed ₹0', className: 'status-pill pill-warn' };
    case 'closed':
      return { label: 'Closed', className: 'status-pill pill-muted' };
    case 'missing':
      return { label: 'Missing', className: 'status-pill pill-danger' };
    case 'inactive':
      return { label: 'Inactive', className: 'status-pill pill-muted' };
    case 'before_start':
      return { label: 'Before start', className: 'status-pill pill-muted' };
  }
}

const TABS: Array<{ key: DeliverySectionKey; label: string; href: string }> = [
  { key: 'overview', label: 'Coverage Overview', href: '/delivery' },
  { key: 'zomato', label: 'Zomato Orders (.xlsx)', href: '/delivery/zomato' },
  { key: 'swiggy', label: 'Swiggy Orders', href: '/delivery/swiggy' },
];

export default function DeliveryTabs({ active }: { active: DeliverySectionKey }) {
  return (
    <nav
      aria-label="Delivery channels navigation"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 14,
      }}
    >
      {TABS.map((tab) => {
        const isCurrent = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={isCurrent ? 'page' : undefined}
            className={isCurrent ? 'btn-primary' : 'btn-secondary'}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
