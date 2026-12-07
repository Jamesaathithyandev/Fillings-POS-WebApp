/**
 * Seeds isolated local fillings_dev DB with Fillings Cafe categories, items,
 * choice combos, fixed combos, add-ons, and Today's Offers (Stage 2).
 * Safe & idempotent: uses fixed seed IDs so re-running updates in place.
 */
import { Pool } from 'pg';
import {
  getMenuData,
  upsertAddon,
  upsertCategory,
  upsertDailyRule,
  upsertFestiveEvent,
  upsertMenuItem,
  upsertOffer,
} from '../backend/modules/menu/service';

function istDateOffset(daysOffset: number): string {
  const target = new Date(Date.now() + daysOffset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(target);
}

async function main() {
  const conn = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!conn) throw new Error('Set DIRECT_URL or DATABASE_URL for local fillings_dev.');
  if (!conn.includes('localhost') && !conn.includes('127.0.0.1')) {
    throw new Error('Refusing to run dev seed against non-local database URL!');
  }

  const pool = new Pool({ connectionString: conn, ssl: false });
  try {
    await upsertCategory(pool, { id: 'cat-sandwiches', name: 'Sandwiches', subtitle: 'Grilled sourdough & cafe toasties', sortOrder: 1, isPublished: true });
    await upsertCategory(pool, { id: 'cat-pizza', name: 'Pizza & Warm Plates', subtitle: 'Fresh-baked sourdough pies & warm bites', sortOrder: 2, isPublished: true });
    await upsertCategory(pool, { id: 'cat-drinks', name: 'Coffee & Drinks', subtitle: 'Iced brews, shakes & house coolers', sortOrder: 3, isPublished: true });
    await upsertCategory(pool, { id: 'cat-sides', name: 'Sides & Fries', subtitle: 'Crisp shareables & dips', sortOrder: 4, isPublished: true });
    await upsertCategory(pool, { id: 'cat-desserts', name: 'Desserts', subtitle: 'Warm bakes & sweet finishes', sortOrder: 5, isPublished: true });

    const oatId = await upsertAddon(pool, { id: 'addon-oat-milk', name: 'Oat Milk', pricePaise: 4000 });
    const cheeseId = await upsertAddon(pool, { id: 'addon-extra-cheese', name: 'Extra Mozzarella', pricePaise: 3500 });
    const dipId = await upsertAddon(pool, { id: 'addon-chipotle', name: 'Smoked Chipotle Dip', pricePaise: 2500 });

    await upsertMenuItem(pool, {
      id: 'item-paneer-sandwich',
      categoryId: 'cat-sandwiches',
      name: 'Paneer Tikka Sandwich',
      description: 'Grilled sourdough stuffed with spiced paneer, mint mayo and pickled onions.',
      itemType: 'standard',
      walkInPricePaise: 22000,
      swiggyPricePaise: 26000,
      zomatoPricePaise: 26500,
      photoUrl: '/design/paneer-tikka-sandwich.webp',
      dietary: 'veg',
      pairRole: 'main',
      allergens: ['dairy', 'gluten'],
      showOnQr: true,
      isRecommended: true,
      isSpecial: true,
      addonIds: [cheeseId, dipId],
      sizes: [
        { id: 'sz-sw-reg', label: 'Regular Cut', walkInPricePaise: 22000, swiggyPricePaise: null, zomatoPricePaise: null },
        { id: 'sz-sw-dbl', label: 'Double Paneer', walkInPricePaise: 27000, swiggyPricePaise: null, zomatoPricePaise: null },
      ],
    });

    await upsertMenuItem(pool, {
      id: 'item-cheese-toastie',
      categoryId: 'cat-sandwiches',
      name: 'Three-Cheese Herb Toastie',
      description: 'Crispy buttered bread melted with cheddar, mozzarella and garlic chives.',
      itemType: 'standard',
      walkInPricePaise: 18000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/paneer-tikka-sandwich.webp',
      dietary: 'veg',
      pairRole: 'main',
      allergens: ['dairy', 'gluten'],
      showOnQr: true,
      addonIds: [cheeseId, dipId],
    });

    await upsertMenuItem(pool, {
      id: 'item-peri-club',
      categoryId: 'cat-sandwiches',
      name: 'Smoky Peri-Peri Club',
      description: 'Triple-decker toasted club with grilled paneer, slaw and smoked chipotle.',
      itemType: 'standard',
      walkInPricePaise: 24000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/coffee-sandwich-combo.png',
      dietary: 'veg',
      pairRole: 'main',
      allergens: ['dairy', 'gluten'],
      showOnQr: true,
      isNew: true,
      addonIds: [cheeseId, dipId],
    });

    await upsertMenuItem(pool, {
      id: 'item-margherita-pizza',
      categoryId: 'cat-pizza',
      name: 'Margherita Sourdough Pizza',
      description: 'Slow-fermented 9" crust with crushed tomato sauce, buffalo mozzarella and basil.',
      itemType: 'standard',
      walkInPricePaise: 26000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/margherita-pizza.webp',
      dietary: 'veg',
      pairRole: 'shareable',
      allergens: ['dairy', 'gluten'],
      showOnQr: true,
      isRecommended: true,
      isSpecial: true,
      addonIds: [cheeseId],
    });

    await upsertMenuItem(pool, {
      id: 'item-vietnamese-coffee',
      categoryId: 'cat-drinks',
      name: 'Iced Vietnamese Coffee',
      description: 'Bold double-drip Robusta cold brew swirled over velvety condensed milk.',
      itemType: 'standard',
      walkInPricePaise: 16000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/iced-vietnamese-coffee.webp',
      dietary: 'veg',
      pairRole: 'drink',
      allergens: ['dairy'],
      showOnQr: true,
      isRecommended: true,
      isSpecial: true,
      addonIds: [oatId],
    });

    await upsertMenuItem(pool, {
      id: 'item-strawberry-shake',
      categoryId: 'cat-drinks',
      name: 'Strawberry Vanilla Shake',
      description: 'Whipped strawberry compote blended thick with Madagascar vanilla bean ice cream.',
      itemType: 'standard',
      walkInPricePaise: 18000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/strawberry-shake.webp',
      dietary: 'veg',
      pairRole: 'drink',
      allergens: ['dairy'],
      showOnQr: true,
      isSpecial: true,
      addonIds: [oatId],
    });

    await upsertMenuItem(pool, {
      id: 'item-espresso-tonic',
      categoryId: 'cat-drinks',
      name: 'Citrus Espresso Tonic',
      description: 'Sparkling quinine tonic topped with single-origin espresso and orange peel.',
      itemType: 'standard',
      walkInPricePaise: 15000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/iced-vietnamese-coffee.webp',
      dietary: 'veg',
      pairRole: 'drink',
      allergens: [],
      showOnQr: true,
      isNew: true,
    });

    await upsertMenuItem(pool, {
      id: 'item-peri-fries',
      categoryId: 'cat-sides',
      name: 'Peri-Peri Crispy Fries',
      description: 'Hand-cut crisp potato fries tossed in our house chilli-garlic spice blend.',
      itemType: 'standard',
      walkInPricePaise: 12000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/peri-peri-fries.webp',
      dietary: 'veg',
      pairRole: 'side',
      allergens: [],
      showOnQr: true,
      isRecommended: true,
      addonIds: [cheeseId, dipId],
    });

    await upsertMenuItem(pool, {
      id: 'item-brownie',
      categoryId: 'cat-desserts',
      name: 'Belgian Chocolate Brownie',
      description: 'Warm, crackle-top dark chocolate brownie drizzled with cocoa ganache.',
      itemType: 'standard',
      walkInPricePaise: 14000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/chocolate-brownie.webp',
      dietary: 'egg',
      pairRole: 'dessert',
      allergens: ['egg', 'dairy', 'gluten'],
      showOnQr: true,
      isSpecial: true,
    });

    // Counter-only item (showOnQr = false) -> appears in Sales & Counter & Admin, hidden from /order!
    await upsertMenuItem(pool, {
      id: 'item-staff-water',
      categoryId: 'cat-drinks',
      name: 'Packaged Mineral Bottle (Counter Only)',
      description: 'Walk-in counter bottle not listed on QR menu.',
      itemType: 'standard',
      walkInPricePaise: 2000,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '',
      dietary: 'veg',
      showOnQr: false,
    });

    // Choice-based customisable combo
    await upsertMenuItem(pool, {
      id: 'combo-coffee-sandwich',
      categoryId: 'cat-sandwiches',
      name: 'Pick Your Sandwich & Brew Combo',
      description: 'Choose any grilled sandwich or pizza paired with a chilled coffee or shake.',
      itemType: 'combo',
      walkInPricePaise: 29900,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/coffee-sandwich-combo.png',
      dietary: 'veg',
      showOnQr: true,
      isSpecial: true,
      isComboPinned: true,
      addonIds: [cheeseId, dipId],
      comboSlots: [
        {
          title: '1. Choose your main',
          quantity: 1,
          choices: [
            { itemId: 'item-paneer-sandwich', extraPaise: 0, isDefault: true },
            { itemId: 'item-cheese-toastie', extraPaise: -2000, isDefault: false },
            { itemId: 'item-margherita-pizza', extraPaise: 3000, isDefault: false },
          ],
        },
        {
          title: '2. Choose your drink',
          quantity: 1,
          choices: [
            { itemId: 'item-vietnamese-coffee', extraPaise: 0, isDefault: true },
            { itemId: 'item-strawberry-shake', extraPaise: 1500, isDefault: false },
            { itemId: 'item-espresso-tonic', extraPaise: 0, isDefault: false },
          ],
        },
      ],
    });

    // Fixed bundle combo
    await upsertMenuItem(pool, {
      id: 'combo-pizza-fries',
      categoryId: 'cat-pizza',
      name: 'Match-Day Pizza & Fries Combo',
      description: 'Stone-baked Margherita Pizza paired with crisp Peri-Peri Fries.',
      itemType: 'combo',
      walkInPricePaise: 31900,
      swiggyPricePaise: null,
      zomatoPricePaise: null,
      photoUrl: '/design/margherita-pizza.webp',
      dietary: 'veg',
      pairRole: 'shareable',
      allergens: ['dairy', 'gluten'],
      showOnQr: true,
      isRecommended: true,
      addonIds: [cheeseId, dipId],
      comboComponents: [
        { componentItemId: 'item-margherita-pizza', quantity: 1 },
        { componentItemId: 'item-peri-fries', quantity: 1 },
      ],
    });

    // Today's Offers (scheduled active all day or IST hours)
    await upsertOffer(pool, {
      id: 'offer-coffee-sandwich',
      headline: 'Coffee & Sandwich Combo Deal',
      description: 'Pick your favourite grilled sandwich & chilled brew with instant savings.',
      photoUrl: '/design/coffee-sandwich-combo.png',
      discountType: 'fixed_price',
      discountValue: 26900,
      termsText: 'Today Special · Counter & Table QR',
      targetItemIds: ['combo-coffee-sandwich'],
      sortOrder: 1,
      isPinned: true,
    });

    await upsertOffer(pool, {
      id: 'offer-fries-20pct',
      headline: '20% Off Margherita Pizza',
      description: 'Stone-baked sourdough pizza fresh from the oven.',
      photoUrl: '/design/margherita-pizza.webp',
      discountType: 'percent',
      discountValue: 20,
      termsText: 'All Day Deal',
      targetItemIds: ['item-margherita-pizza'],
      sortOrder: 2,
    });

    // Stage 3: Daily Pairing Rules (one auto-publish, two manual-approval)
    await upsertDailyRule(pool, {
      id: 'rule-sandwich-drink',
      name: 'Sandwich + Drink Daily Pairing',
      slotRoles: [
        { role: 'main', label: 'Sandwich / Main', quantity: 1 },
        { role: 'drink', label: 'Drink', quantity: 1 },
      ],
      discountType: 'percent',
      discountValue: 10,
      autoPublish: true,
      excludedItemIds: [],
      isActive: true,
      sortOrder: 1,
    });

    await upsertDailyRule(pool, {
      id: 'rule-main-side-drink',
      name: 'Main + Side + Drink Trio',
      slotRoles: [
        { role: 'main', label: 'Sandwich / Main', quantity: 1 },
        { role: 'side', label: 'Side / Snack', quantity: 1 },
        { role: 'drink', label: 'Drink', quantity: 1 },
      ],
      discountType: 'percent',
      discountValue: 12,
      autoPublish: false,
      excludedItemIds: [],
      isActive: true,
      sortOrder: 2,
    });

    await upsertDailyRule(pool, {
      id: 'rule-meal-for-two',
      name: 'Meal for Two',
      slotRoles: [
        { role: 'main', label: 'Two Mains', quantity: 2 },
        { role: 'drink', label: 'Two Drinks', quantity: 2 },
      ],
      discountType: 'flat',
      discountValue: 5000,
      autoPublish: false,
      excludedItemIds: [],
      isActive: true,
      sortOrder: 3,
    });

    // Stage 3: Festive Calendar Event scheduled for Tomorrow..+2 (IST) so "Preview as of (IST)"
    // shows Festive banner & greeting cleanly while Today's regular greeting stays intact.
    const tomorrowIst = istDateOffset(1);
    const dayAfterIst = istDateOffset(2);
    await upsertFestiveEvent(pool, {
      id: 'fest-weekend-coffee-brew',
      title: 'Weekend Brew & Toast Fest',
      bannerHeadline: '15% Off Festive Brew & Grilled Toasties!',
      bannerSubtitle: 'Crafted specially for Weekend Fest in Asia/Kolkata hours.',
      mascotGreeting: 'Purr! Welcome to our Weekend Brew Fest — 15% off festive picks today!',
      offerTerms: 'Valid 09:00–22:00 IST during Weekend Brew Fest',
      photoUrl: '/design/coffee-sandwich-combo.png',
      startDate: tomorrowIst,
      endDate: dayAfterIst,
      startTimeIst: '09:00',
      endTimeIst: '22:00',
      priority: 20,
      featuredItemIds: ['item-vietnamese-coffee', 'item-paneer-sandwich'],
      discountType: 'percent',
      discountValue: 15,
      isPaused: false,
    });

    // Pre-generate Today & Tomorrow daily picks immediately
    await getMenuData(pool);

    console.log('Seeded isolated fillings_dev Stage 2 & Stage 3 catalogue, daily rules, and festive calendar.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
