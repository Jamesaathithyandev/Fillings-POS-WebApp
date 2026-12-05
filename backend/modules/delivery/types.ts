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
