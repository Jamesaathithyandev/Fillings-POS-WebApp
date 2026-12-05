import type { LoyaltySettings } from '../loyalty/types';
import type { MenuAddon, MenuCategory, MenuItemView } from '../menu/types';

export type PaymentTender = 'cash' | 'upi';
export type BillStatus = 'paid' | 'refunded';
export type WalkInDayStatus = 'open' | 'closed' | 'confirmed_zero';

export interface SalesAddonSnapshot {
  id: string;
  name: string;
  pricePaise: number;
}

export interface SalesComboSnapshot {
  componentItemId: string;
  componentName: string;
  quantity: number;
}

export interface SalesBillItemView {
  id: string;
  menuItemId: string;
  sizeId: string | null;
  itemName: string;
  sizeLabel: string | null;
  addons: SalesAddonSnapshot[];
  comboComponents: SalesComboSnapshot[];
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface SalesRefundView {
  id: string;
  billId: string;
  refundAmountPaise: number;
  refundTender: PaymentTender;
  reason: string;
  upiConfirmed: boolean;
  refundedAt: string;
}

export interface SalesBillView {
  id: string;
  billNumber: string;
  businessDate: string;
  channel: 'walk_in';
  customerId: string | null;
  paymentTender: PaymentTender;
  cashReceivedPaise: number | null;
  changePaise: number | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountPaise: number;
  totalPaise: number;
  status: BillStatus;
  paidAt: string;
  items: SalesBillItemView[];
  refund: SalesRefundView | null;
}

export interface CheckoutLineInput {
  itemId: string;
  sizeId: string | null;
  addonIds: string[];
  quantity: number;
  expectedUnitPricePaise?: number;
}

export interface CheckoutInput {
  idempotencyKey: string;
  businessDate?: string;
  customerId?: string | null;
  paymentTender: PaymentTender;
  cashReceivedPaise?: number | null;
  upiConfirmed?: boolean;
  expectedTotalPaise?: number;
  loyaltyPointsToRedeem?: number;
  items: CheckoutLineInput[];
}

export interface SalesWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  businessDate: string;
  dayStatus: WalkInDayStatus;
  customersAvailable: boolean;
  loyaltySettings: LoyaltySettings;
  categories: MenuCategory[];
  addons: MenuAddon[];
  menuItems: MenuItemView[];
  bills: SalesBillView[];
  note?: string;
}
