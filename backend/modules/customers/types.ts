import type { CustomerLoyaltySummary } from '../loyalty/types';
import type { SalesBillView } from '../sales/types';

export interface CustomerProfile {
  id: string;
  name: string;
  phoneDisplay: string;
  phoneNormalized: string;
  address?: string;
  notes: string;
  createdAt: string;
  loyaltyBalance?: number;
  lastVisitDate?: string | null;
}

export interface CustomerDirectoryRow extends CustomerProfile {
  visitDays: number;
  linkedBills: number;
  totalSpendPaise: number;
  avgBillPaise: number | null;
  lastVisitDate: string | null;
}

export interface CustomerDirectoryPayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  customers: CustomerDirectoryRow[];
  note?: string;
}

export interface CustomerHistoryPayload {
  customer: CustomerDirectoryRow;
  bills: SalesBillView[];
  loyalty: CustomerLoyaltySummary;
}
