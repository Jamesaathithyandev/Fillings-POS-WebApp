export type DietaryType = 'veg' | 'egg' | 'non_veg';
export type PairRole = 'main' | 'drink' | 'side' | 'dessert' | 'shareable' | 'other';
export type ItemBadge = 'New' | 'Special' | 'Popular';
export type OrderChannel = 'qr_table' | 'qr_takeaway' | 'qr_campaign';
export type QrEntryType = 'general' | 'table' | 'campaign';

export interface QrVisitAttribution {
  entryType: QrEntryType;
  tableCode: string | null;
  campaignCode: string | null;
  orderChannel: OrderChannel;
  discoveryState: 'unanswered' | 'answered' | 'skipped';
  discoverySource: string | null;
  discoveryLabelSnapshot: string | null;
  discoveryOtherText: string | null;
  firstVisit: 'yes' | 'no' | 'skip' | null;
}

export interface DemoSizeOption {
  id: string;
  label: string;
  deltaPaise: number;
}

export interface DemoAddonOption {
  id: string;
  name: string;
  pricePaise: number;
}

export interface DemoComboChoice {
  itemId: string;
  name: string;
  dietary: DietaryType;
  regularPricePaise: number;
  deltaPaise: number;
  isAvailable?: boolean;
  isDefault?: boolean;
}

export interface DemoComboSlot {
  id: string;
  title: string;
  choices: DemoComboChoice[];
}

export interface DemoMenuItem {
  id: string;
  kind: 'item' | 'combo';
  categoryId: string;
  name: string;
  description: string;
  photo: string;
  dietary: DietaryType;
  allergens?: string[];
  pairRole?: PairRole;
  badge?: ItemBadge;
  isSpecial?: boolean;
  pricePaise: number;
  regularPricePaise?: number | null;
  isAvailable?: boolean;
  unavailableReason?: string | null;
  moodTags: Array<'light' | 'coffee_sweet' | 'meal'>;
  sizes?: DemoSizeOption[];
  addons?: DemoAddonOption[];
  comboSlots?: DemoComboSlot[];
  fixedComponentsSummary?: string[];
  /** Item IDs whose standalone cart line can be upgraded into this combo without duplication */
  upgradeFromItemIds?: string[];
  upgradePitchTemplate?: string;
}

export interface DemoCategory {
  id: string;
  name: string;
  subtitle: string;
  sortOrder: number;
}

export interface DemoOffer {
  id: string;
  headline: string;
  subtitle: string;
  deadlineLabel: string;
  photo: string;
  badge: string;
  isSpecial: boolean;
  regularPricePaise: number;
  dealPricePaise: number;
  linkedItemId: string;
}

export const DEMO_OFFERS: DemoOffer[] = [
  {
    id: 'offer-cafe-duo',
    headline: 'Coffee & Sandwich Combo',
    subtitle: 'Pick your toasted sandwich or sourdough pizza with a chilled brew.',
    deadlineLabel: 'Today until 5 PM',
    photo: '/design/coffee-sandwich-combo.png',
    badge: 'Save ₹81',
    isSpecial: true,
    regularPricePaise: 38_000,
    dealPricePaise: 29_900,
    linkedItemId: 'combo-coffee-sandwich',
  },
  {
    id: 'offer-pizza-fries',
    headline: 'Match-Day Pizza + Fries',
    subtitle: 'Stone-baked Margherita Pizza paired with crispy Peri-Peri Fries.',
    deadlineLabel: 'Weekdays 3 PM – 7 PM',
    photo: '/design/margherita-pizza.webp',
    badge: 'Save ₹61',
    isSpecial: true,
    regularPricePaise: 38_000,
    dealPricePaise: 31_900,
    linkedItemId: 'combo-pizza-fries',
  },
  {
    id: 'offer-sweet-break',
    headline: 'Brownie & Iced Brew Break',
    subtitle: 'Warm dark chocolate brownie with Iced Vietnamese Coffee.',
    deadlineLabel: 'All Day Special',
    photo: '/design/chocolate-brownie.webp',
    badge: 'Save ₹51',
    isSpecial: false,
    regularPricePaise: 30_000,
    dealPricePaise: 24_900,
    linkedItemId: 'combo-sweet-break',
  },
];

export const DEMO_CATEGORIES: DemoCategory[] = [
  {
    id: 'sandwiches',
    name: 'Sandwiches',
    subtitle: 'Grilled sourdough & cafe toasties',
    sortOrder: 1,
  },
  {
    id: 'pizza',
    name: 'Pizza & Warm Plates',
    subtitle: 'Fresh-baked sourdough pies & warm bites',
    sortOrder: 2,
  },
  {
    id: 'drinks',
    name: 'Coffee & Drinks',
    subtitle: 'Iced brews, shakes & house coolers',
    sortOrder: 3,
  },
  {
    id: 'sides',
    name: 'Sides & Fries',
    subtitle: 'Crisp shareables & dips',
    sortOrder: 4,
  },
  {
    id: 'desserts',
    name: 'Desserts',
    subtitle: 'Warm bakes & sweet finishes',
    sortOrder: 5,
  },
];

export const COMMON_DRINK_ADDONS: DemoAddonOption[] = [
  { id: 'oat-milk', name: 'Oat Milk', pricePaise: 4_000 },
  { id: 'extra-shot', name: 'Double Espresso Shot', pricePaise: 4_500 },
  { id: 'whipped-cream', name: 'Vanilla Whip', pricePaise: 3_000 },
];

export const COMMON_SAVORY_ADDONS: DemoAddonOption[] = [
  { id: 'extra-cheese', name: 'Extra Mozzarella', pricePaise: 3_500 },
  { id: 'chipotle-dip', name: 'Smoked Chipotle Dip', pricePaise: 2_500 },
  { id: 'jalapenos', name: 'Pickled Jalapeños', pricePaise: 2_000 },
];

export const DEMO_MENU_ITEMS: DemoMenuItem[] = [
  // COMBOS (3 customisable combos)
  {
    id: 'combo-coffee-sandwich',
    kind: 'combo',
    categoryId: 'combos',
    name: 'Pick Your Sandwich & Brew Combo',
    description: 'Choose any freshly grilled sandwich or pizza paired with a chilled coffee or shake.',
    photo: '/design/coffee-sandwich-combo.png',
    dietary: 'veg',
    badge: 'Special',
    isSpecial: true,
    pricePaise: 29_900,
    regularPricePaise: 38_000,
    moodTags: ['meal', 'coffee_sweet'],
    addons: COMMON_SAVORY_ADDONS,
    upgradeFromItemIds: ['item-paneer-sandwich', 'item-cheese-toastie', 'item-vietnamese-coffee'],
    comboSlots: [
      {
        id: 'slot-main',
        title: '1. Choose your main',
        choices: [
          {
            itemId: 'item-paneer-sandwich',
            name: 'Paneer Tikka Sandwich',
            dietary: 'veg',
            regularPricePaise: 22_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-cheese-toastie',
            name: 'Three-Cheese Herb Toastie',
            dietary: 'veg',
            regularPricePaise: 18_000,
            deltaPaise: -2_000,
          },
          {
            itemId: 'item-margherita-pizza',
            name: 'Margherita Sourdough Pizza',
            dietary: 'veg',
            regularPricePaise: 26_000,
            deltaPaise: 3_000,
          },
        ],
      },
      {
        id: 'slot-drink',
        title: '2. Choose your drink',
        choices: [
          {
            itemId: 'item-vietnamese-coffee',
            name: 'Iced Vietnamese Coffee',
            dietary: 'veg',
            regularPricePaise: 16_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-strawberry-shake',
            name: 'Strawberry Vanilla Shake',
            dietary: 'veg',
            regularPricePaise: 18_000,
            deltaPaise: 1_500,
          },
          {
            itemId: 'item-espresso-tonic',
            name: 'Citrus Espresso Tonic',
            dietary: 'veg',
            regularPricePaise: 15_000,
            deltaPaise: 0,
          },
        ],
      },
    ],
  },
  {
    id: 'combo-pizza-fries',
    kind: 'combo',
    categoryId: 'combos',
    name: 'Match-Day Pizza & Fries Combo',
    description: 'Stone-baked sourdough pizza paired with crisp seasoned fries or wedges.',
    photo: '/design/margherita-pizza.webp',
    dietary: 'veg',
    badge: 'Popular',
    isSpecial: true,
    pricePaise: 31_900,
    regularPricePaise: 38_000,
    moodTags: ['meal'],
    addons: COMMON_SAVORY_ADDONS,
    upgradeFromItemIds: ['item-margherita-pizza', 'item-pesto-pizza', 'item-peri-fries'],
    comboSlots: [
      {
        id: 'slot-pizza',
        title: '1. Pick your pizza',
        choices: [
          {
            itemId: 'item-margherita-pizza',
            name: 'Margherita Sourdough Pizza',
            dietary: 'veg',
            regularPricePaise: 26_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-pesto-pizza',
            name: 'Roasted Pepper & Pesto Pizza',
            dietary: 'veg',
            regularPricePaise: 29_000,
            deltaPaise: 2_500,
          },
        ],
      },
      {
        id: 'slot-side',
        title: '2. Pick your side',
        choices: [
          {
            itemId: 'item-peri-fries',
            name: 'Peri-Peri Crispy Fries',
            dietary: 'veg',
            regularPricePaise: 12_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-herb-wedges',
            name: 'Garlic Herb Wedges',
            dietary: 'veg',
            regularPricePaise: 13_000,
            deltaPaise: 1_000,
          },
        ],
      },
    ],
  },
  {
    id: 'combo-sweet-break',
    kind: 'combo',
    categoryId: 'combos',
    name: 'Brownie & Brew Sweet Duo',
    description: 'Fudgy dark chocolate brownie paired with your favourite chilled cafe drink.',
    photo: '/design/chocolate-brownie.webp',
    dietary: 'egg',
    badge: 'New',
    isSpecial: false,
    pricePaise: 24_900,
    regularPricePaise: 30_000,
    moodTags: ['coffee_sweet', 'light'],
    addons: [{ id: 'vanilla-scoop', name: 'Warm Ice Cream Scoop', pricePaise: 4_000 }],
    upgradeFromItemIds: ['item-chocolate-brownie', 'item-almond-brownie'],
    comboSlots: [
      {
        id: 'slot-bake',
        title: '1. Pick your bake',
        choices: [
          {
            itemId: 'item-chocolate-brownie',
            name: 'Belgian Chocolate Brownie',
            dietary: 'egg',
            regularPricePaise: 14_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-almond-brownie',
            name: 'Eggless Almond Fudge Brownie',
            dietary: 'veg',
            regularPricePaise: 15_000,
            deltaPaise: 1_000,
          },
        ],
      },
      {
        id: 'slot-sweet-drink',
        title: '2. Pick your drink',
        choices: [
          {
            itemId: 'item-vietnamese-coffee',
            name: 'Iced Vietnamese Coffee',
            dietary: 'veg',
            regularPricePaise: 16_000,
            deltaPaise: 0,
          },
          {
            itemId: 'item-strawberry-shake',
            name: 'Strawberry Vanilla Shake',
            dietary: 'veg',
            regularPricePaise: 18_000,
            deltaPaise: 1_500,
          },
        ],
      },
    ],
  },

  // SANDWICHES
  {
    id: 'item-paneer-sandwich',
    kind: 'item',
    categoryId: 'sandwiches',
    name: 'Paneer Tikka Sandwich',
    description: 'Grilled sourdough stuffed with spiced paneer, mint mayo and pickled onions.',
    photo: '/design/paneer-tikka-sandwich.webp',
    dietary: 'veg',
    badge: 'Popular',
    isSpecial: true,
    pricePaise: 22_000,
    moodTags: ['meal'],
    sizes: [
      { id: 'regular', label: 'Regular Cut', deltaPaise: 0 },
      { id: 'loaded', label: 'Double Paneer', deltaPaise: 5_000 },
    ],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-cheese-toastie',
    kind: 'item',
    categoryId: 'sandwiches',
    name: 'Three-Cheese Herb Toastie',
    description: 'Crispy buttered bread melted with cheddar, mozzarella and garlic chives.',
    photo: '/design/paneer-tikka-sandwich.webp',
    dietary: 'veg',
    pricePaise: 18_000,
    moodTags: ['light', 'meal'],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-peri-club',
    kind: 'item',
    categoryId: 'sandwiches',
    name: 'Smoky Peri-Peri Club',
    description: 'Triple-decker toasted club with grilled paneer, slaw and smoked chipotle.',
    photo: '/design/coffee-sandwich-combo.png',
    dietary: 'veg',
    badge: 'New',
    pricePaise: 24_000,
    moodTags: ['meal'],
    addons: COMMON_SAVORY_ADDONS,
  },

  // PIZZA & WARM PLATES
  {
    id: 'item-margherita-pizza',
    kind: 'item',
    categoryId: 'pizza',
    name: 'Margherita Sourdough Pizza',
    description: 'Slow-fermented 9" crust with crushed tomato sauce, buffalo mozzarella and fresh basil.',
    photo: '/design/margherita-pizza.webp',
    dietary: 'veg',
    badge: 'Popular',
    isSpecial: true,
    pricePaise: 26_000,
    moodTags: ['meal'],
    sizes: [
      { id: '9in', label: '9" Personal', deltaPaise: 0 },
      { id: '11in', label: '11" Shareable', deltaPaise: 8_000 },
    ],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-pesto-pizza',
    kind: 'item',
    categoryId: 'pizza',
    name: 'Roasted Pepper & Pesto Pizza',
    description: 'Charred bell peppers, house basil pesto, olives and creamy mozzarella.',
    photo: '/design/margherita-pizza.webp',
    dietary: 'veg',
    badge: 'New',
    pricePaise: 29_000,
    moodTags: ['meal'],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-garlic-melt',
    kind: 'item',
    categoryId: 'pizza',
    name: 'Pull-Apart Garlic Cheesy Bread',
    description: 'Warm sourdough strips brushed with roasted garlic herb butter and cheese.',
    photo: '/design/peri-peri-fries.webp',
    dietary: 'veg',
    pricePaise: 17_000,
    moodTags: ['light'],
    addons: COMMON_SAVORY_ADDONS,
  },

  // COFFEE & DRINKS
  {
    id: 'item-vietnamese-coffee',
    kind: 'item',
    categoryId: 'drinks',
    name: 'Iced Vietnamese Coffee',
    description: 'Bold double-drip Robusta cold brew swirled over velvety condensed milk and ice.',
    photo: '/design/iced-vietnamese-coffee.webp',
    dietary: 'veg',
    badge: 'Popular',
    isSpecial: true,
    pricePaise: 16_000,
    moodTags: ['coffee_sweet', 'light'],
    sizes: [
      { id: 'regular', label: 'Regular (300ml)', deltaPaise: 0 },
      { id: 'large', label: 'Large (420ml)', deltaPaise: 4_000 },
    ],
    addons: COMMON_DRINK_ADDONS,
  },
  {
    id: 'item-strawberry-shake',
    kind: 'item',
    categoryId: 'drinks',
    name: 'Strawberry Vanilla Shake',
    description: 'Whipped strawberry compote blended thick with Madagascar vanilla bean ice cream.',
    photo: '/design/strawberry-shake.webp',
    dietary: 'veg',
    badge: 'Special',
    pricePaise: 18_000,
    moodTags: ['coffee_sweet', 'light'],
    addons: COMMON_DRINK_ADDONS,
  },
  {
    id: 'item-espresso-tonic',
    kind: 'item',
    categoryId: 'drinks',
    name: 'Citrus Espresso Tonic',
    description: 'Sparkling quinine tonic topped with single-origin espresso and orange peel.',
    photo: '/design/iced-vietnamese-coffee.webp',
    dietary: 'veg',
    badge: 'New',
    pricePaise: 15_000,
    moodTags: ['coffee_sweet', 'light'],
    addons: COMMON_DRINK_ADDONS,
  },
  {
    id: 'item-berry-cooler',
    kind: 'item',
    categoryId: 'drinks',
    name: 'Crushed Berry Fizz',
    description: 'Chilled strawberry muddle with mint and crisp lemon sparkle.',
    photo: '/design/strawberry-shake.webp',
    dietary: 'veg',
    pricePaise: 14_000,
    moodTags: ['light', 'coffee_sweet'],
    addons: [{ id: 'mint-boost', name: 'Extra Mint & Lime', pricePaise: 1_500 }],
  },

  // SIDES & FRIES
  {
    id: 'item-peri-fries',
    kind: 'item',
    categoryId: 'sides',
    name: 'Peri-Peri Crispy Fries',
    description: 'Hand-cut crisp potato fries tossed in our house chilli-garlic spice blend.',
    photo: '/design/peri-peri-fries.webp',
    dietary: 'veg',
    badge: 'Popular',
    pricePaise: 12_000,
    moodTags: ['light', 'meal'],
    sizes: [
      { id: 'regular', label: 'Regular Bowl', deltaPaise: 0 },
      { id: 'loaded', label: 'Loaded Cheese Tray', deltaPaise: 5_000 },
    ],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-herb-wedges',
    kind: 'item',
    categoryId: 'sides',
    name: 'Garlic Herb Wedges',
    description: 'Skin-on golden wedges finished with oregano, sea salt and smoky dip.',
    photo: '/design/peri-peri-fries.webp',
    dietary: 'veg',
    pricePaise: 13_000,
    moodTags: ['light'],
    addons: COMMON_SAVORY_ADDONS,
  },
  {
    id: 'item-truffle-fries',
    kind: 'item',
    categoryId: 'sides',
    name: 'Salted Rosemary Fries',
    description: 'Crisp salted shoestring fries aromatic with toasted rosemary.',
    photo: '/design/peri-peri-fries.webp',
    dietary: 'veg',
    pricePaise: 11_000,
    moodTags: ['light'],
    addons: COMMON_SAVORY_ADDONS,
  },

  // DESSERTS
  {
    id: 'item-chocolate-brownie',
    kind: 'item',
    categoryId: 'desserts',
    name: 'Belgian Chocolate Brownie',
    description: 'Warm, crackle-top dark chocolate brownie drizzled with cocoa ganache.',
    photo: '/design/chocolate-brownie.webp',
    dietary: 'egg',
    badge: 'Popular',
    isSpecial: true,
    pricePaise: 14_000,
    moodTags: ['coffee_sweet', 'light'],
    addons: [{ id: 'vanilla-scoop', name: 'Warm Ice Cream Scoop', pricePaise: 4_000 }],
  },
  {
    id: 'item-almond-brownie',
    kind: 'item',
    categoryId: 'desserts',
    name: 'Eggless Almond Fudge Brownie',
    description: 'Rich eggless dark cocoa square topped with toasted roasted almonds.',
    photo: '/design/chocolate-brownie.webp',
    dietary: 'veg',
    badge: 'New',
    pricePaise: 15_000,
    moodTags: ['coffee_sweet', 'light'],
    addons: [{ id: 'vanilla-scoop', name: 'Warm Ice Cream Scoop', pricePaise: 4_000 }],
  },
  {
    id: 'item-choco-affogato',
    kind: 'item',
    categoryId: 'desserts',
    name: 'Espresso Brownie Sundae',
    description: 'Brownie chunks layered with cold vanilla bean ice cream and hot espresso pour.',
    photo: '/design/chocolate-brownie.webp',
    dietary: 'egg',
    pricePaise: 19_000,
    moodTags: ['coffee_sweet'],
  },
];

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
