import type { LoyaltySettings } from '../loyalty/types';
import type { MenuAddon, MenuCategory, MenuItemView } from '../menu/types';
import type { GuestInsightAttribution } from '../qrCheckout/types';
import type { MascotSuggestionMeta } from '../qrManagement/types';
import type { ReceiptSettings } from '../receipt/types';
import type {
  ApprovedCustomerDiscount,
  EligibleDiscountEvaluation,
  KitchenStatus,
  KotDeltaResult,
  KotLineSnapshot,
  QrDiscountRule,
} from './qrIntegration';

export type PaymentTender = 'cash' | 'upi';
export type BillStatus = 'paid' | 'refunded';
export type WalkInDayStatus = 'open' | 'closed' | 'confirmed_zero';
export type OrderType = 'dine_in' | 'takeaway';
export type DiscountType = 'flat' | 'percent';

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
  prepNote: string;
  quantity: number;
  unitPricePaise: number;
  regularUnitPricePaise?: number;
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
  customerName: string | null;
  customerPhone: string | null;
  orderType: OrderType;
  subtotalPaise: number;
  discountType: DiscountType;
  discountInput: number;
  discountPaise: number;
  packagingChargePaise: number;
  paymentTender: PaymentTender;
  cashReceivedPaise: number | null;
  changePaise: number | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountPaise: number;
  totalPaise: number;
  status: BillStatus;
  paidAt: string;
  regularSubtotalPaise?: number;
  orderSource?: 'counter' | 'qr';
  guestInsight?: GuestInsightAttribution | null;
  approvedCustomerDiscount?: ApprovedCustomerDiscount | null;
  items: SalesBillItemView[];
  refund: SalesRefundView | null;
}

export interface CheckoutLineInput {
  itemName?: string;
  itemId: string;
  sizeId: string | null;
  sizeLabel?: string | null;
  addonIds: string[];
  addonsSnapshot?: SalesAddonSnapshot[];
  slotChoiceIds?: Record<string, string>;
  comboComponentsSnapshot?: SalesComboSnapshot[];
  quantity: number;
  prepNote?: string;
  expectedUnitPricePaise?: number;
  agreedUnitPricePaise?: number;
  regularUnitPricePaise?: number;
  summaryText?: string;
  offerId?: string | null;
  offerHeadline?: string | null;
  mascotMeta?: MascotSuggestionMeta | null;
}

export interface QrAlertBatchLine {
  itemName: string;
  sizeLabel?: string | null;
  summaryText?: string;
  prepNote?: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface CustomerDraftInput {
  phone?: string;
  name?: string;
  address?: string;
  notes?: string;
  qrAlertPending?: boolean;
  qrAlertKind?: 'new' | 'added';
  qrAlertEventId?: string;
  qrAlertCreatedAt?: string;
  qrAlertGuestName?: string | null;
  qrAlertTableLabel?: string;
  qrAlertBatchLines?: QrAlertBatchLine[];
}

export interface QrPendingAlertView {
  heldOrderId: string;
  heldVersion: string;
  orderNumber: string;
  ticketLabel: string;
  tableCode: string | null;
  orderType: OrderType;
  kitchenStatus: KitchenStatus;
  guestName: string;
  alertKind: 'new' | 'added';
  alertEventId: string;
  alertCreatedAt: string;
  batchItems: QrAlertBatchLine[];
  batchTotalPaise: number;
  fullItemsCount: number;
  estimatedTotalPaise: number;
  kotPrintCount: number;
  kotDelta: KotDeltaResult;
  currentKotLines: KotLineSnapshot[];
  lastGuestNote: string;
  billSnapshot: SalesBillView;
}

export interface CheckoutInput {
  idempotencyKey: string;
  businessDate?: string;
  heldVersion?: string;
  heldOrderId?: string | null;
  customerId?: string | null;
  customerDraft?: CustomerDraftInput;
  orderType?: OrderType;
  packagingChargePaise?: number;
  discountType?: DiscountType;
  discountInput?: number;
  paymentTender: PaymentTender;
  cashReceivedPaise?: number | null;
  upiConfirmed?: boolean;
  expectedTotalPaise?: number;
  loyaltyPointsToRedeem?: number;
  items: CheckoutLineInput[];
}

export interface HeldOrderView {
  id: string;
  ticketLabel: string;
  businessDate: string;
  orderType: OrderType;
  packagingChargePaise: number;
  discountType: DiscountType;
  discountInput: number;
  customerId: string | null;
  customerDraft: CustomerDraftInput;
  items: CheckoutLineInput[];
  estimatedTotalPaise: number;
  orderSource?: 'counter' | 'qr';
  orderNumber?: string | null;
  kitchenStatus?: KitchenStatus;
  cancelReason?: string;
  guestInsight?: GuestInsightAttribution | null;
  approvedCustomerDiscount?: ApprovedCustomerDiscount | null;
  kotPrintedLines?: KotLineSnapshot[];
  kotPrintCount?: number;
  hasUnprintedChanges?: boolean;
  lastGuestActivityAt?: string | null;
  lastGuestNote?: string;
  eligibleDiscounts?: EligibleDiscountEvaluation[];
  createdAt: string;
  updatedAt: string;
}

export interface SalesWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  v2MigrationApplied: boolean;
  stage5MigrationApplied?: boolean;
  businessDate: string;
  dayStatus: WalkInDayStatus;
  customersAvailable: boolean;
  loyaltySettings: LoyaltySettings;
  receiptSettings: ReceiptSettings;
  categories: MenuCategory[];
  addons: MenuAddon[];
  menuItems: MenuItemView[];
  bills: SalesBillView[];
  heldOrders: HeldOrderView[];
  qrDiscountRules?: QrDiscountRule[];
  note?: string;
}
