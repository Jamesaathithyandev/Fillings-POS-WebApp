import type { PublicQrCheckoutConfig } from '../qrCheckout/types';
import type {
  OrderingAvailabilityStatus,
  QrScanValidationResult,
} from '../qrManagement/types';

export type AvailabilityMode = 'in_stock' | 'sold_out_indefinite' | 'sold_out_until';
export type MenuItemType = 'standard' | 'combo';
export type DietaryType = 'veg' | 'egg' | 'non_veg';
export type PairRole = 'main' | 'drink' | 'side' | 'dessert' | 'shareable' | 'other';
export type OfferDiscountType = 'fixed_price' | 'percent' | 'flat';
export type DailyRuleDiscountType = 'none' | 'percent' | 'flat';
export type DailyPickStatus = 'pending' | 'published' | 'dismissed';

export interface MenuCategory {
  id: string;
  name: string;
  subtitle: string;
  sortOrder: number;
  isPublished: boolean;
  isArchived: boolean;
}

export interface MenuItemSize {
  id: string;
  itemId: string;
  label: string;
  walkInPricePaise: number;
  swiggyPricePaise: number | null;
  zomatoPricePaise: number | null;
  effectiveWalkInPaise: number;
  effectiveSwiggyPaise: number | null;
  effectiveZomatoPaise: number | null;
  sortOrder: number;
  isArchived: boolean;
}

export interface MenuAddon {
  id: string;
  name: string;
  pricePaise: number;
  isAvailable: boolean;
  isArchived: boolean;
}

export interface MenuComboComponent {
  comboItemId: string;
  componentItemId: string;
  componentName: string;
  quantity: number;
  componentAvailable: boolean;
  componentArchived: boolean;
}

export interface MenuComboSlotChoice {
  id: string;
  slotId: string;
  itemId: string;
  itemName: string;
  dietary: DietaryType;
  regularPricePaise: number;
  extraPaise: number;
  isDefault: boolean;
  sortOrder: number;
  isAvailable: boolean;
}

export interface MenuComboSlot {
  id: string;
  comboItemId: string;
  title: string;
  quantity: number;
  sortOrder: number;
  choices: MenuComboSlotChoice[];
}

export interface MenuOfferView {
  id: string;
  headline: string;
  description: string;
  photoStorageId: string | null;
  photoUrl: string;
  discountType: OfferDiscountType;
  discountValue: number;
  termsText: string;
  targetItemIds: string[];
  startDate: string | null;
  endDate: string | null;
  startTimeIst: string | null;
  endTimeIst: string | null;
  sortOrder: number;
  isPinned: boolean;
  isPaused: boolean;
  isArchived: boolean;
  isScheduledActiveNow: boolean;
  effectiveDealAvailable: boolean;
  regularPricePaise: number | null;
  dealPricePaise: number | null;
  savingsPaise: number | null;
  primaryTargetItemId: string | null;
}

export interface DailyRuleSlot {
  role: PairRole;
  label: string;
  quantity: number;
}

export interface DailyPairingRule {
  id: string;
  name: string;
  slotRoles: DailyRuleSlot[];
  discountType: DailyRuleDiscountType;
  discountValue: number;
  autoPublish: boolean;
  excludedItemIds: string[];
  isActive: boolean;
  sortOrder: number;
}

export interface DailyPickComponent {
  itemId: string;
  itemName: string;
  role: PairRole;
  quantity: number;
  isAvailable?: boolean;
}

export interface DailyPickView {
  id: string;
  ruleId: string | null;
  businessDate: string;
  name: string;
  description: string;
  components: DailyPickComponent[];
  sellingPricePaise: number;
  regularPricePaise: number;
  savingsPaise: number;
  status: DailyPickStatus;
  isManualEdited: boolean;
  isPinned: boolean;
  featuredInOffers: boolean;
  offerTerms: string;
  isAvailable: boolean;
  unavailableReason: string | null;
}

export interface FestiveEventView {
  id: string;
  title: string;
  bannerHeadline: string;
  bannerSubtitle: string;
  mascotGreeting: string;
  offerTerms: string;
  photoUrl: string;
  startDate: string;
  endDate: string;
  startTimeIst: string | null;
  endTimeIst: string | null;
  priority: number;
  featuredItemIds: string[];
  discountType: 'none' | OfferDiscountType;
  discountValue: number;
  isPaused: boolean;
  isActiveNow: boolean;
}

export interface MenuItemView {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string;
  itemType: MenuItemType;
  walkInPricePaise: number;
  swiggyPricePaise: number | null;
  zomatoPricePaise: number | null;
  swiggyAlias: string;
  zomatoAlias: string;
  photoStorageId: string | null;
  photoUrl: string;
  dietary: DietaryType;
  allergens: string[];
  pairRole: PairRole;
  showOnQr: boolean;
  isNew: boolean;
  isSpecial: boolean;
  isRecommended: boolean;
  isComboPaused: boolean;
  isComboPinned: boolean;
  sortOrder: number;
  availabilityMode: AvailabilityMode;
  soldOutAt: string | null;
  soldOutUntil: string | null;
  isEffectivelyAvailable: boolean;
  unavailableReason: string | null;
  listedPartnerChannels: Array<'Swiggy' | 'Zomato'>;
  manualPartnerReminder: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  sizes: MenuItemSize[];
  addonIds: string[];
  comboComponents: MenuComboComponent[];
  comboSlots: MenuComboSlot[];
  regularTotalPaise: number | null;
}

export interface MenuPayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  stage2Applied?: boolean;
  stage3Applied?: boolean;
  storageConfigured: boolean;
  categories: MenuCategory[];
  addons: MenuAddon[];
  items: MenuItemView[];
  offers: MenuOfferView[];
  dailyRules: DailyPairingRule[];
  todayDailyPicks: DailyPickView[];
  tomorrowDailyPicks: DailyPickView[];
  festiveEvents: FestiveEventView[];
  note?: string;
}

export interface PublicQrCategory {
  id: string;
  name: string;
  subtitle: string;
  sortOrder: number;
}

export interface PublicQrOffer {
  id: string;
  headline: string;
  description: string;
  deadlineLabel: string;
  photo: string;
  discountType: OfferDiscountType;
  discountValue: number;
  regularPricePaise: number | null;
  dealPricePaise: number | null;
  savingsPaise: number | null;
  isPinned: boolean;
  isAvailable: boolean;
  unavailableReason: string | null;
  targetItemIds: string[];
  primaryTargetItemId: string | null;
  isFestive?: boolean;
}

export interface PublicQrFestival {
  id: string;
  title: string;
  bannerHeadline: string;
  bannerSubtitle: string;
  mascotGreeting: string;
  offerTerms: string;
  photo: string;
  featuredItemIds: string[];
  discountType: 'none' | OfferDiscountType;
  discountValue: number;
}

export interface PublicQrComboChoice {
  itemId: string;
  name: string;
  dietary: DietaryType;
  regularPricePaise: number;
  deltaPaise: number;
  isAvailable: boolean;
  isDefault: boolean;
}

export interface PublicQrComboSlot {
  id: string;
  title: string;
  quantity: number;
  choices: PublicQrComboChoice[];
}

export interface PublicQrMenuItem {
  id: string;
  kind: 'item' | 'combo';
  categoryId: string;
  name: string;
  description: string;
  photo: string;
  dietary: DietaryType;
  allergens: string[];
  pairRole: PairRole;
  badge?: 'New' | 'Special' | 'Popular';
  isNew: boolean;
  isSpecial: boolean;
  isRecommended: boolean;
  isPinned: boolean;
  pricePaise: number;
  regularPricePaise: number | null;
  isAvailable: boolean;
  unavailableReason: string | null;
  sizes: Array<{ id: string; label: string; deltaPaise: number }>;
  addons: Array<{ id: string; name: string; pricePaise: number }>;
  comboSlots?: PublicQrComboSlot[];
  fixedComponentsSummary?: string[];
  fixedComponents?: Array<{ itemId: string; itemName: string; quantity: number }>;
  upgradeFromItemIds?: string[];
  isDailyPick?: boolean;
}

export interface PublicQrCatalog {
  source: 'database' | 'demo_fallback';
  demoMode?: boolean;
  generatedAt: string;
  previewAsOfIst?: string | null;
  activeFestival: PublicQrFestival | null;
  offers: PublicQrOffer[];
  categories: PublicQrCategory[];
  items: PublicQrMenuItem[];
  checkoutQuestions?: PublicQrCheckoutConfig;
  orderingAvailability?: OrderingAvailabilityStatus;
  qrValidation?: QrScanValidationResult;
}
