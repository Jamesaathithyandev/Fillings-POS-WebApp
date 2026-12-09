export type DeliveryPlatform = 'zomato' | 'swiggy';
export type DeliveryEntryStatus = 'recorded' | 'confirmed_zero' | 'closed';
export type DeliveryCellStatus = DeliveryEntryStatus | 'missing' | 'inactive' | 'before_start';

export interface DeliveryPlatformSetting {
  platform: DeliveryPlatform;
  label: string;
  isActive: boolean;
  startDate: string;
}

export interface DeliveryDailyRecord {
  id: string;
  businessDate: string;
  platform: DeliveryPlatform;
  status: DeliveryEntryStatus;
  reportedSalesPaise: number | null;
  orderCount: number | null;
  sourceLabel: string;
  notes: string;
  updatedAt: string;
}

export interface DeliveryDayMatrixRow {
  businessDate: string;
  zomato: {
    cellStatus: DeliveryCellStatus;
    record: DeliveryDailyRecord | null;
  };
  swiggy: {
    cellStatus: DeliveryCellStatus;
    record: DeliveryDailyRecord | null;
  };
}

export interface DeliveryWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  todayIst: string;
  month: string;
  platforms: DeliveryPlatformSetting[];
  matrix: DeliveryDayMatrixRow[];
  missingCount: number;
  note?: string;
}

export interface ZomatoOrderRecord {
  restaurantId: string;
  restaurantName: string;
  subzone: string;
  city: string;
  orderId: string;
  orderPlacedAtRaw: string;
  placedAtIso: string;
  businessDate: string;
  orderStatus: string;
  deliveryMode: string;
  distance: string;
  itemsInOrder: string;
  instructions: string;
  discountConstruct: string;
  billSubtotalPaise: number;
  packagingChargesPaise: number;
  restaurantDiscountPromoPaise: number;
  restaurantDiscountFlatPaise: number;
  goldDiscountPaise: number;
  brandPackDiscountPaise: number;
  totalPaise: number;
  rating: number | null;
  review: string;
  cancellationRejectionReason: string;
  restaurantCompensationPaise: number | null;
  restaurantPenaltyPaise: number | null;
  kptDurationMinutes: number | null;
  riderWaitTimeMinutes: number | null;
  orderReadyMarked: string;
  customerComplaintTag: string;
  customerId: string;
  customerPhone: string;
  updatedAt?: string;
}

export interface ZomatoImportReceipt {
  id: string;
  filename: string;
  sheetName: string;
  rowCount: number;
  insertedCount: number;
  updatedCount: number;
  dateMin: string | null;
  dateMax: string | null;
  totalPaise: number;
  createdAt: string;
}

export interface ZomatoWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  todayIst: string;
  month: string;
  availableMonths: string[];
  setting: DeliveryPlatformSetting;
  orders: ZomatoOrderRecord[];
  imports: ZomatoImportReceipt[];
  note?: string;
}
