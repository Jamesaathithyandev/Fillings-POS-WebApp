export type AvailabilityMode = 'in_stock' | 'sold_out_indefinite' | 'sold_out_until';
export type MenuItemType = 'standard' | 'combo';

export interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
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
}

export interface MenuPayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  storageConfigured: boolean;
  categories: MenuCategory[];
  addons: MenuAddon[];
  items: MenuItemView[];
  note?: string;
}
