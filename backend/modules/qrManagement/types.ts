export type QrCodeKind = 'general' | 'table' | 'campaign';
export type QrCodeStatus = 'active' | 'disabled' | 'replaced';

export interface WeekdayHours {
  day: number; // 0 = Sun .. 6 = Sat
  label: string;
  isOpen: boolean;
  openTime: string; // HH:MM (24h Asia/Kolkata)
  closeTime: string;
}

export interface SpecialClosure {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  label: string;
  fullDay: boolean;
  openTime?: string;
  closeTime?: string;
}

export interface QrOrderingSettings {
  publicBaseUrl: string;
  publicUrlConfirmed: boolean;
  pauseNewOrders: boolean;
  pauseReason: string;
  allowAdditionsWhenPaused: boolean;
  weeklyHours: WeekdayHours[];
  specialClosures: SpecialClosure[];
  trackingStartedAt: string;
}

export interface QrCodeRecord {
  id: string;
  kind: QrCodeKind;
  code: string;
  name: string;
  tableLabel: string | null;
  linkedCampaignId: string | null;
  linkedCampaignLabel?: string | null;
  status: QrCodeStatus;
  replacedById: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderingAvailabilityStatus {
  isOpenForNewOrders: boolean;
  isOpenForAdditions: boolean;
  mode: 'open' | 'paused' | 'special_closed' | 'outside_hours';
  reason: string | null;
  nextOpenLabel: string | null;
  currentIstDate: string;
  currentIstTime: string;
}

export interface QrScanValidationResult {
  valid: boolean;
  status: 'active' | 'disabled' | 'replaced' | 'invalid';
  reason: string | null;
  record: QrCodeRecord | null;
}

export type MascotSuggestionKind =
  | 'combo_upgrade'
  | 'pairing_add'
  | 'cat_guide'
  | 'cat_whats_new'
  | 'cat_offer';

export interface MascotSuggestionMeta {
  telemetryEventId: string;
  suggestionKind: MascotSuggestionKind;
  suggestionKey: string;
  label: string;
  targetItemId: string;
  originalUnitPricePaise: number;
  extraPaidPerUnitPaise: number;
}

export type QrTelemetryEventType =
  | 'menu_visit'
  | 'suggestion_shown'
  | 'suggestion_accepted'
  | 'suggestion_dismissed'
  | 'suggestion_undone';

export interface QrTelemetryEventInput {
  sessionId: string;
  eventType: QrTelemetryEventType;
  dedupKey: string;
  entryType?: QrCodeKind;
  codeValue?: string | null;
  suggestionKind?: MascotSuggestionKind | null;
  suggestionKey?: string | null;
  targetItemId?: string | null;
  targetItemName?: string | null;
  originalUnitPricePaise?: number;
  extraPaidPerUnitPaise?: number;
  isDemoPreview?: boolean;
  metadata?: Record<string, unknown>;
}
