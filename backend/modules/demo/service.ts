import type { Pool } from 'pg';
import { ensurePromoMetadataSchema, ensurePromoMetadataSchemaInTx } from '../sales/qrDiscountService';

const DEMO_DATA_VERSION = '2026-12-07-v2';
const DEMO_FLAG_KEY = 'demo_mode_state';
const DEMO_LOCK_KEY = 73491825;

interface DemoModeFlagValue {
  active: boolean;
  version: string;
  priorLoyaltyEnabled?: boolean;
  priorSwiggyActive?: boolean;
  priorZomatoActive?: boolean;
}

let cachedSyncTarget: 'on' | 'off' | null = null;
let inFlightSync: Promise<void> | null = null;

export function isDemoModeEnabled(): boolean {
  const raw = (process.env.DEMO_MODE ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function clearDemoSyncCache(): void {
  cachedSyncTarget = null;
}

function getIstDateString(daysOffset = 0): string {
  const target = new Date(Date.now() + daysOffset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

async function flagTableAvailable(pool: Pool): Promise<boolean> {
  const res = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'app_runtime_flags'
     ) AS exists`,
  );
  return Boolean(res.rows[0]?.exists);
}

async function seedComprehensiveDemoData(tx: import('pg').PoolClient): Promise<void> {
  const today = getIstDateString(0);
  const currentMonth = today.slice(0, 7);

  // 1. Menu Categories, Add-ons, Standard Items, Sizes, Combo Slots & Offers
  await tx.query(`
    INSERT INTO menu_categories (id, name, subtitle, sort_order, is_published, is_archived)
    VALUES
      ('demo-cat-sandwiches', 'Sandwiches', 'Grilled sourdough & cafe toasties', 1, TRUE, FALSE),
      ('demo-cat-pizza', 'Pizza & Warm Plates', 'Slow-fermented sourdough pies & warm plates', 2, TRUE, FALSE),
      ('demo-cat-coffee', 'Coffee & Cold Brews', 'Specialty espresso, Vietnamese brew & shakes', 3, TRUE, FALSE),
      ('demo-cat-sides', 'Sides & Fries', 'Crisp shareables & house dips', 4, TRUE, FALSE),
      ('demo-cat-desserts', 'Desserts', 'Warm bakes & sweet finishes', 5, TRUE, FALSE),
      ('demo-cat-combos', 'Cafe Combos', 'Curated pairings with automatic combo savings', 6, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_addons (id, name, price_paise, is_available, is_archived)
    VALUES
      ('demo-addon-oat', 'Oat Milk', 4000, TRUE, FALSE),
      ('demo-addon-cheese', 'Extra Mozzarella', 3500, TRUE, FALSE),
      ('demo-addon-chipotle', 'Smoked Chipotle Dip', 2500, TRUE, FALSE),
      ('demo-addon-espresso', 'Extra Espresso Shot', 4500, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_items (
      id, category_id, name, description, item_type,
      walk_in_price_paise, swiggy_price_paise, zomato_price_paise,
      swiggy_alias, zomato_alias, photo_url, dietary, allergens, pair_role,
      show_on_qr, is_new, is_special, is_recommended, is_combo_pinned, sort_order,
      availability_mode, is_archived
    )
    VALUES
      ('demo-item-paneer-sandwich', 'demo-cat-sandwiches', 'Paneer Tikka Sandwich', 'Grilled sourdough stuffed with spiced paneer, mint mayo & pickled onions.', 'standard', 22000, 26000, 26500, 'Paneer Tikka Grilled Sandwich', 'Paneer Tikka Sourdough Sandwich', '/design/paneer-tikka-sandwich.webp', 'veg', '["dairy","gluten"]'::jsonb, 'main', TRUE, FALSE, TRUE, TRUE, FALSE, 1, 'in_stock', FALSE),
      ('demo-item-cheese-toastie', 'demo-cat-sandwiches', 'Three-Cheese Herb Toastie', 'Crisp buttered sourdough melted with cheddar, mozzarella & garlic chives.', 'standard', 18000, 21000, 21000, 'Three Cheese Herb Toastie', 'Three Cheese Toastie', '/design/paneer-tikka-sandwich.webp', 'veg', '["dairy","gluten"]'::jsonb, 'main', TRUE, FALSE, FALSE, FALSE, FALSE, 2, 'in_stock', FALSE),
      ('demo-item-margherita-pizza', 'demo-cat-pizza', 'Margherita Sourdough Pizza', 'Slow-fermented 9" sourdough crust topped with San Marzano sauce, mozzarella & basil.', 'standard', 26000, 29500, 29500, 'Margherita Sourdough Pizza', 'Classic Margherita Pizza', '/design/margherita-pizza.webp', 'veg', '["dairy","gluten"]'::jsonb, 'shareable', TRUE, FALSE, TRUE, TRUE, FALSE, 3, 'in_stock', FALSE),
      ('demo-item-vietnamese-coffee', 'demo-cat-coffee', 'Iced Vietnamese Coffee', 'Bold double-drip Robusta cold brew swirled over velvety condensed milk.', 'standard', 16000, 19000, 19000, 'Vietnamese Iced Coffee', 'Iced Vietnamese Brew', '/design/iced-vietnamese-coffee.webp', 'veg', '["dairy"]'::jsonb, 'drink', TRUE, FALSE, TRUE, TRUE, FALSE, 4, 'in_stock', FALSE),
      ('demo-item-strawberry-shake', 'demo-cat-coffee', 'Strawberry Vanilla Shake', 'Whipped strawberry compote blended thick with Madagascar vanilla bean ice cream.', 'standard', 18000, 21500, 21500, 'Strawberry Vanilla Shake', 'Strawberry Shake', '/design/strawberry-shake.webp', 'veg', '["dairy"]'::jsonb, 'drink', TRUE, TRUE, FALSE, FALSE, FALSE, 5, 'in_stock', FALSE),
      ('demo-item-espresso-tonic', 'demo-cat-coffee', 'Citrus Espresso Tonic', 'Sparkling quinine tonic layered with single-origin espresso and orange peel.', 'standard', 15000, NULL, NULL, '', '', '/design/iced-vietnamese-coffee.webp', 'veg', '[]'::jsonb, 'drink', TRUE, TRUE, FALSE, FALSE, FALSE, 6, 'in_stock', FALSE),
      ('demo-item-peri-fries', 'demo-cat-sides', 'Peri-Peri Crispy Fries', 'Hand-cut crispy potato fries tossed in smoky chilli-garlic seasoning.', 'standard', 12000, 14500, 14500, 'Peri Peri Fries', 'Crispy Peri Peri Fries', '/design/peri-peri-fries.webp', 'veg', '[]'::jsonb, 'side', TRUE, FALSE, FALSE, TRUE, FALSE, 7, 'in_stock', FALSE),
      ('demo-item-brownie', 'demo-cat-desserts', 'Belgian Chocolate Brownie', 'Warm crackle-top dark chocolate brownie finished with cocoa ganache.', 'standard', 14000, 16500, 16500, 'Belgian Choco Brownie', 'Warm Chocolate Brownie', '/design/chocolate-brownie.webp', 'egg', '["egg","dairy","gluten"]'::jsonb, 'dessert', TRUE, FALSE, TRUE, FALSE, FALSE, 8, 'in_stock', FALSE),
      ('demo-item-water', 'demo-cat-coffee', 'Packaged Water Bottle (Counter)', 'Chilled still mineral water served at counter.', 'standard', 2000, NULL, NULL, '', '', '', 'veg', '[]'::jsonb, 'drink', FALSE, FALSE, FALSE, FALSE, FALSE, 9, 'in_stock', FALSE),
      ('demo-combo-sandwich-brew', 'demo-cat-combos', 'Pick Your Sandwich & Brew Combo', 'Choose any grilled sandwich or pizza paired with a chilled coffee or shake.', 'combo', 29900, 34900, 34900, 'Sandwich & Brew Combo', 'Cafe Sandwich Brew Combo', '/design/coffee-sandwich-combo.png', 'veg', '["dairy","gluten"]'::jsonb, 'main', TRUE, FALSE, TRUE, TRUE, TRUE, 10, 'in_stock', FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_item_sizes (id, item_id, label, walk_in_price_paise, swiggy_price_paise, zomato_price_paise, sort_order, is_archived)
    VALUES
      ('demo-sz-sw-reg', 'demo-item-paneer-sandwich', 'Regular', 22000, 26000, 26500, 1, FALSE),
      ('demo-sz-sw-dbl', 'demo-item-paneer-sandwich', 'Double Paneer', 27000, 31500, 32000, 2, FALSE),
      ('demo-sz-cof-reg', 'demo-item-vietnamese-coffee', 'Regular (300ml)', 16000, 19000, 19000, 1, FALSE),
      ('demo-sz-cof-lg', 'demo-item-vietnamese-coffee', 'Large (450ml)', 20000, 23500, 23500, 2, FALSE)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_item_addons (item_id, addon_id)
    VALUES
      ('demo-item-paneer-sandwich', 'demo-addon-cheese'),
      ('demo-item-paneer-sandwich', 'demo-addon-chipotle'),
      ('demo-item-cheese-toastie', 'demo-addon-cheese'),
      ('demo-item-margherita-pizza', 'demo-addon-cheese'),
      ('demo-item-peri-fries', 'demo-addon-cheese'),
      ('demo-item-peri-fries', 'demo-addon-chipotle'),
      ('demo-item-vietnamese-coffee', 'demo-addon-oat'),
      ('demo-item-vietnamese-coffee', 'demo-addon-espresso'),
      ('demo-item-strawberry-shake', 'demo-addon-oat'),
      ('demo-combo-sandwich-brew', 'demo-addon-cheese'),
      ('demo-combo-sandwich-brew', 'demo-addon-oat')
    ON CONFLICT DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_combo_slots (id, combo_item_id, title, quantity, sort_order)
    VALUES
      ('demo-slot-main', 'demo-combo-sandwich-brew', '1. Choose your main', 1, 1),
      ('demo-slot-drink', 'demo-combo-sandwich-brew', '2. Choose your brew', 1, 2)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_combo_slot_choices (id, slot_id, item_id, extra_paise, is_default, sort_order)
    VALUES
      ('demo-ch-paneer', 'demo-slot-main', 'demo-item-paneer-sandwich', 0, TRUE, 1),
      ('demo-ch-toastie', 'demo-slot-main', 'demo-item-cheese-toastie', -2000, FALSE, 2),
      ('demo-ch-pizza', 'demo-slot-main', 'demo-item-margherita-pizza', 3000, FALSE, 3),
      ('demo-ch-viet', 'demo-slot-drink', 'demo-item-vietnamese-coffee', 0, TRUE, 1),
      ('demo-ch-tonic', 'demo-slot-drink', 'demo-item-espresso-tonic', 0, FALSE, 2),
      ('demo-ch-shake', 'demo-slot-drink', 'demo-item-strawberry-shake', 2000, FALSE, 3)
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_combo_components (combo_item_id, component_item_id, quantity)
    VALUES
      ('demo-combo-sandwich-brew', 'demo-item-paneer-sandwich', 1),
      ('demo-combo-sandwich-brew', 'demo-item-vietnamese-coffee', 1)
    ON CONFLICT DO NOTHING;
  `);

  // 2. Today's Offers, Digital Waiter Daily Rules/Picks & Festive Event
  await tx.query(
    `INSERT INTO menu_offers (
       id, headline, description, photo_url, discount_type, discount_value,
       terms_text, start_date, end_date, sort_order, is_pinned, is_paused, is_archived
     ) VALUES
       ('demo-offer-duo', 'Cafe Break Duo · ₹299', 'Pick your sourdough sandwich or pizza paired with a chilled coffee or shake.', '/design/coffee-sandwich-combo.png', 'fixed_price', 29900, 'Dine-in & QR Takeaway · Save up to ₹81', $1::date, $2::date, 1, TRUE, FALSE, FALSE),
       ('demo-offer-sides', '15% OFF Fries & Brownies', 'Crisp peri-peri fries and warm dark chocolate brownies freshly baked today.', '/design/peri-peri-fries.webp', 'percent', 15, 'Valid all day today', $1::date, $2::date, 2, FALSE, FALSE, FALSE)
     ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(-1), getIstDateString(14)],
  );

  await tx.query(`
    INSERT INTO menu_offer_targets (offer_id, item_id)
    VALUES
      ('demo-offer-duo', 'demo-combo-sandwich-brew'),
      ('demo-offer-sides', 'demo-item-peri-fries'),
      ('demo-offer-sides', 'demo-item-brownie')
    ON CONFLICT DO NOTHING;
  `);

  await tx.query(`
    INSERT INTO menu_daily_rules (
      id, name, slot_roles, discount_type, discount_value, auto_publish, is_active, sort_order
    ) VALUES
      (
        'demo-daily-rule-pair',
        'Afternoon Refresh Pairing',
        '[{"role":"main","label":"Sandwich / Main","quantity":1},{"role":"drink","label":"Cold Brew / Drink","quantity":1}]'::jsonb,
        'percent',
        12,
        TRUE,
        TRUE,
        1
      )
    ON CONFLICT (id) DO NOTHING;
  `);

  await tx.query(
    `INSERT INTO menu_daily_picks (
       id, rule_id, business_date, name, description, components_json,
       selling_price_paise, status, is_manual_edited, is_pinned, featured_in_offers, offer_terms
     ) VALUES (
       'demo-daily-pick-today',
       'demo-daily-rule-pair',
       $1::date,
       'Sourdough & Cold Brew Daily Pick',
       'Paneer Tikka Sandwich + Iced Vietnamese Coffee bundled with 12% Today Only savings.',
       '[{"itemId":"demo-item-paneer-sandwich","itemName":"Paneer Tikka Sandwich","role":"main","quantity":1},{"itemId":"demo-item-vietnamese-coffee","itemName":"Iced Vietnamese Coffee","role":"drink","quantity":1}]'::jsonb,
       33400,
       'published',
       FALSE,
       TRUE,
       TRUE,
       'Today Only · Daily Pick'
     ) ON CONFLICT (id) DO NOTHING`,
    [today],
  );

  await tx.query(
    `INSERT INTO menu_festive_events (
       id, title, banner_headline, banner_subtitle, mascot_greeting, offer_terms,
       photo_url, start_date, end_date, priority, featured_item_ids, discount_type, discount_value, is_paused
     ) VALUES (
       'demo-festive-week',
       'Cozy Cafe Week',
       'Cozy Cafe Week Specials',
       'Fresh sourdough melts & chilled brews sent straight from your table to the kitchen.',
       'Meow! Welcome to Fillings Demo Mode — place a QR order to test the live POS Radar alert & KOT!',
       'Demo showcase · All items customizable',
       '/design/coffee-sandwich-combo.png',
       $1::date,
       $2::date,
       20,
       '["demo-item-margherita-pizza","demo-item-brownie","demo-combo-sandwich-brew"]'::jsonb,
       'none',
       0,
       FALSE
     ) ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(-2), getIstDateString(14)],
  );

  // 3. Ad Campaigns, QR Codes & QR Discount Rules
  await tx.query(
    `INSERT INTO ad_campaigns (id, channel, start_date, end_date, spend_paise, notes)
     VALUES
       ('demo-camp-meta', 'meta', $1::date, $2::date, 120000, '[Demo] Meta Instagram Weekend Reel Push'),
       ('demo-camp-google', 'google', $3::date, $4::date, 80000, '[Demo] Google Maps Local Cafe Search')
     ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(-7), getIstDateString(7), getIstDateString(-21), getIstDateString(-8)],
  );

  await tx.query(`
    INSERT INTO qr_codes (id, kind, code, name, table_label, linked_campaign_id, status, notes)
    VALUES
      ('demo-qr-table-5', 'table', '5', 'Table 5 (Window)', 'Table 5', NULL, 'active', 'Demo window booth'),
      ('demo-qr-table-6', 'table', '6', 'Table 6 (Patio)', 'Table 6', NULL, 'active', 'Demo garden table'),
      ('demo-qr-camp-weekend', 'campaign', 'weekend-walkin', 'Weekend Walk-in Campaign QR', NULL, 'demo-camp-meta', 'active', 'Linked to Meta Instagram campaign'),
      ('demo-qr-disabled', 'table', 'disabled-patio', 'Disabled Sample Table', 'Patio Old', NULL, 'disabled', 'Demonstrates blocked scan guard')
    ON CONFLICT DO NOTHING;
  `);

  const hasPromoCols = await ensurePromoMetadataSchemaInTx(tx);

  await tx.query(
    `INSERT INTO qr_discount_rules (
       id, name, trigger_type, trigger_value, discount_type, discount_value,
       min_spend_paise, max_saving_paise, expires_date, allow_with_menu_deals, is_active, sort_order
     ) VALUES (
       'demo-disc-weekend',
       'Weekend QR Poster ₹50 OFF',
       'campaign',
       'weekend-walkin',
       'flat',
       5000,
       25000,
       5000,
       $1::date,
       TRUE,
       TRUE,
       3
     ) ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(30)],
  );

  if (hasPromoCols) {
    await tx.query(
      `INSERT INTO qr_discount_rules (
         id, name, trigger_type, trigger_value, attribution_channel, linked_campaign_id,
         discount_type, discount_value, min_spend_paise, max_saving_paise,
         expires_date, allow_with_menu_deals, is_active, sort_order
       ) VALUES
         (
           'demo-promo-meta50',
           'Meta Reel ₹50 OFF',
           'promo_code',
           'META50',
           'meta',
           'demo-camp-meta',
           'flat',
           5000,
           20000,
           5000,
           $1::date,
           TRUE,
           TRUE,
           4
         ),
         (
           'demo-promo-insta15',
           'Instagram Story 15% OFF',
           'promo_code',
           'INSTA15',
           'meta',
           'demo-camp-meta',
           'percent',
           15,
           15000,
           10000,
           $1::date,
           TRUE,
           TRUE,
           5
         )
       ON CONFLICT (id) DO NOTHING`,
      [getIstDateString(30)],
    );
  }

  // 4. Customers & Loyalty
  await tx.query(`
    INSERT INTO customers (id, name, phone_display, phone_normalized, address, notes)
    VALUES
      ('cust-demo-aarav', 'Aarav Sharma', '+91 90000 11001', '9000011001', 'Indiranagar 12th Main', 'Loves Iced Vietnamese Coffee with extra shot'),
      ('cust-demo-meera', 'Meera Nair', '+91 90000 11002', '9000011002', 'Koramangala 4th Block', 'Usually orders Paneer Tikka Sandwich'),
      ('cust-demo-rohan', 'Rohan Kulkarni', '+91 90000 11003', '9000011003', 'HAL 2nd Stage', 'Weekend sourdough pizza regular'),
      ('cust-demo-kavya', 'Kavya Iyer', '+91 90000 11004', '9000011004', 'Domlur Layout', 'Prefers oat milk drinks'),
      ('cust-demo-dev', 'Dev Patel', '+91 90000 11005', '9000011005', '', 'Walk-in brownie & espresso fan')
    ON CONFLICT (id) DO NOTHING;
  `);

  // 5. Historical + Today Sales Bills (across counter & QR, Cash & UPI, with guest insights & mascot upsells)
  const sampleBills: Array<{
    id: string;
    num: string;
    dateOffset: number;
    timeSuffix: string;
    custId: string | null;
    tender: 'cash' | 'upi';
    orderType: 'dine_in' | 'takeaway';
    source: 'counter' | 'qr';
    pkg: number;
    disc: number;
    insight: Record<string, unknown> | null;
    approvedDiscount?: Record<string, unknown> | null;
    items: Array<{
      id: string;
      menuId: string;
      name: string;
      qty: number;
      unit: number;
      reg: number;
      mascot?: Record<string, unknown> | null;
    }>;
  }> = [
    {
      id: 'bill-demo-t01',
      num: 'FC-DEMO-0001',
      dateOffset: 0,
      timeSuffix: '09:40:00+05:30',
      custId: 'cust-demo-aarav',
      tender: 'upi',
      orderType: 'dine_in',
      source: 'qr',
      pkg: 0,
      disc: 0,
      insight: {
        qrEntryPoint: 'table',
        tableCode: '3',
        trackedCampaignCode: null,
        discovery: { state: 'answered', optionId: 'src-google-maps', labelSnapshot: 'Google Maps', otherText: null },
        firstVisit: { status: 'returning', responseState: 'answered', labelSnapshot: "No, I've been here before" },
      },
      items: [
        { id: 'demo-bi-t01a', menuId: 'demo-item-paneer-sandwich', name: 'Paneer Tikka Sandwich', qty: 1, unit: 22000, reg: 22000 },
        {
          id: 'demo-bi-t01b',
          menuId: 'demo-item-peri-fries',
          name: 'Peri-Peri Crispy Fries',
          qty: 1,
          unit: 12000,
          reg: 12000,
          mascot: {
            telemetryEventId: 'demo-tel-ev-1',
            suggestionKind: 'pairing_add',
            suggestionKey: 'pairing_add:demo-item-paneer-sandwich:demo-item-peri-fries',
            label: 'Pairs well with Paneer Tikka Sandwich',
            targetItemId: 'demo-item-peri-fries',
            originalUnitPricePaise: 0,
            extraPaidPerUnitPaise: 12000,
          },
        },
      ],
    },
    {
      id: 'bill-demo-t02',
      num: 'FC-DEMO-0002',
      dateOffset: 0,
      timeSuffix: '11:15:00+05:30',
      custId: 'cust-demo-rohan',
      tender: 'cash',
      orderType: 'dine_in',
      source: 'counter',
      pkg: 0,
      disc: 0,
      insight: null,
      items: [
        { id: 'demo-bi-t02a', menuId: 'demo-item-margherita-pizza', name: 'Margherita Sourdough Pizza', qty: 1, unit: 26000, reg: 26000 },
        { id: 'demo-bi-t02b', menuId: 'demo-item-vietnamese-coffee', name: 'Iced Vietnamese Coffee', qty: 2, unit: 16000, reg: 16000 },
      ],
    },
    {
      id: 'bill-demo-t03',
      num: 'FC-DEMO-0003',
      dateOffset: 0,
      timeSuffix: '12:50:00+05:30',
      custId: 'cust-demo-kavya',
      tender: 'upi',
      orderType: 'takeaway',
      source: 'qr',
      pkg: 1500,
      disc: 5000,
      insight: {
        qrEntryPoint: 'campaign',
        tableCode: null,
        trackedCampaignCode: 'weekend-walkin',
        promoCode: 'META50',
        promoRuleId: 'demo-promo-meta50',
        promoRuleName: 'Meta Reel ₹50 OFF',
        promoChannel: 'meta',
        promoLinkedCampaignId: 'demo-camp-meta',
        discovery: { state: 'answered', optionId: 'src-meta-ad', labelSnapshot: 'Instagram or Facebook ad', otherText: 'Promo: META50' },
        firstVisit: { status: 'first_visit', responseState: 'answered', labelSnapshot: "Yes, it's my first visit" },
      },
      approvedDiscount: {
        ruleId: 'demo-promo-meta50',
        ruleName: 'Meta Reel ₹50 OFF',
        triggerType: 'promo_code',
        promoCode: 'META50',
        attributionChannel: 'meta',
        linkedCampaignId: 'demo-camp-meta',
        discountType: 'flat',
        discountValue: 5000,
        discountPaise: 5000,
        approvedBy: 'owner',
        approvedReason: 'Promo code META50 (Meta Campaign)',
        approvedAt: `${getIstDateString(0)}T12:48:00+05:30`,
        selfReported: false,
      },
      items: [
        { id: 'demo-bi-t03a', menuId: 'demo-combo-sandwich-brew', name: 'Pick Your Sandwich & Brew Combo', qty: 1, unit: 29900, reg: 38000 },
        { id: 'demo-bi-t03b', menuId: 'demo-item-brownie', name: 'Belgian Chocolate Brownie', qty: 1, unit: 14000, reg: 14000 },
      ],
    },
    {
      id: 'bill-demo-h01',
      num: 'FC-DEMO-0004',
      dateOffset: -1,
      timeSuffix: '13:20:00+05:30',
      custId: 'cust-demo-meera',
      tender: 'upi',
      orderType: 'dine_in',
      source: 'qr',
      pkg: 0,
      disc: 0,
      insight: {
        qrEntryPoint: 'table',
        tableCode: '1',
        trackedCampaignCode: null,
        discovery: { state: 'answered', optionId: 'src-instagram-reel', labelSnapshot: 'Instagram post or Reel', otherText: null },
        firstVisit: { status: 'returning', responseState: 'answered', labelSnapshot: "No, I've been here before" },
      },
      items: [
        { id: 'demo-bi-h01a', menuId: 'demo-item-cheese-toastie', name: 'Three-Cheese Herb Toastie', qty: 2, unit: 18000, reg: 18000 },
        { id: 'demo-bi-h01b', menuId: 'demo-item-strawberry-shake', name: 'Strawberry Vanilla Shake', qty: 2, unit: 18000, reg: 18000 },
      ],
    },
    {
      id: 'bill-demo-h02',
      num: 'FC-DEMO-0005',
      dateOffset: -2,
      timeSuffix: '17:45:00+05:30',
      custId: 'cust-demo-dev',
      tender: 'cash',
      orderType: 'dine_in',
      source: 'counter',
      pkg: 0,
      disc: 0,
      insight: null,
      items: [
        { id: 'demo-bi-h02a', menuId: 'demo-item-espresso-tonic', name: 'Citrus Espresso Tonic', qty: 2, unit: 15000, reg: 15000 },
        { id: 'demo-bi-h02b', menuId: 'demo-item-brownie', name: 'Belgian Chocolate Brownie', qty: 2, unit: 14000, reg: 14000 },
      ],
    },
    {
      id: 'bill-demo-h03',
      num: 'FC-DEMO-0006',
      dateOffset: -3,
      timeSuffix: '14:10:00+05:30',
      custId: 'cust-demo-aarav',
      tender: 'upi',
      orderType: 'dine_in',
      source: 'qr',
      pkg: 0,
      disc: 5000,
      insight: {
        qrEntryPoint: 'table',
        tableCode: '4',
        trackedCampaignCode: null,
        promoCode: 'META50',
        promoRuleId: 'demo-promo-meta50',
        promoRuleName: 'Meta Reel ₹50 OFF',
        promoChannel: 'meta',
        promoLinkedCampaignId: 'demo-camp-meta',
        discovery: { state: 'answered', optionId: 'src-meta-ad', labelSnapshot: 'Instagram or Facebook ad', otherText: 'Promo: META50' },
        firstVisit: { status: 'first_visit', responseState: 'answered', labelSnapshot: 'Yes, first visit' },
      },
      approvedDiscount: {
        ruleId: 'demo-promo-meta50',
        ruleName: 'Meta Reel ₹50 OFF',
        triggerType: 'promo_code',
        promoCode: 'META50',
        attributionChannel: 'meta',
        linkedCampaignId: 'demo-camp-meta',
        discountType: 'flat',
        discountValue: 5000,
        discountPaise: 5000,
        approvedBy: 'owner',
        approvedReason: 'Promo code META50 (Meta Campaign)',
        approvedAt: `${getIstDateString(-3)}T14:08:00+05:30`,
        selfReported: false,
      },
      items: [
        { id: 'demo-bi-h03a', menuId: 'demo-item-margherita-pizza', name: 'Margherita Sourdough Pizza', qty: 2, unit: 26000, reg: 26000 },
        { id: 'demo-bi-h03b', menuId: 'demo-item-peri-fries', name: 'Peri-Peri Crispy Fries', qty: 2, unit: 12000, reg: 12000 },
      ],
    },
    {
      id: 'bill-demo-h03b',
      num: 'FC-DEMO-0010',
      dateOffset: 0,
      timeSuffix: '15:10:00+05:30',
      custId: null,
      tender: 'upi',
      orderType: 'dine_in',
      source: 'qr',
      pkg: 0,
      disc: 5700,
      insight: {
        qrEntryPoint: 'table',
        tableCode: '5',
        trackedCampaignCode: null,
        promoCode: 'INSTA15',
        promoRuleId: 'demo-promo-insta15',
        promoRuleName: 'Instagram Story 15% OFF',
        promoChannel: 'meta',
        promoLinkedCampaignId: 'demo-camp-meta',
        discovery: { state: 'answered', optionId: 'src-meta-ad', labelSnapshot: 'Instagram or Facebook ad', otherText: 'Promo: INSTA15' },
        firstVisit: { status: 'first_visit', responseState: 'answered', labelSnapshot: 'Yes, first visit' },
      },
      approvedDiscount: {
        ruleId: 'demo-promo-insta15',
        ruleName: 'Instagram Story 15% OFF',
        triggerType: 'promo_code',
        promoCode: 'INSTA15',
        attributionChannel: 'meta',
        linkedCampaignId: 'demo-camp-meta',
        discountType: 'percent',
        discountValue: 15,
        discountPaise: 5700,
        approvedBy: 'owner',
        approvedReason: 'Promo code INSTA15 (Meta Campaign)',
        approvedAt: `${getIstDateString(0)}T15:08:00+05:30`,
        selfReported: false,
      },
      items: [
        { id: 'demo-bi-h03ba', menuId: 'demo-item-paneer-sandwich', name: 'Paneer Tikka Sandwich', qty: 1, unit: 22000, reg: 22000 },
        { id: 'demo-bi-h03bb', menuId: 'demo-item-vietnamese-coffee', name: 'Iced Vietnamese Coffee', qty: 1, unit: 16000, reg: 16000 },
      ],
    },
    {
      id: 'bill-demo-h04',
      num: 'FC-DEMO-0007',
      dateOffset: -7,
      timeSuffix: '12:15:00+05:30',
      custId: 'cust-demo-meera',
      tender: 'upi',
      orderType: 'dine_in',
      source: 'counter',
      pkg: 0,
      disc: 0,
      insight: null,
      items: [
        { id: 'demo-bi-h04a', menuId: 'demo-item-paneer-sandwich', name: 'Paneer Tikka Sandwich', qty: 2, unit: 22000, reg: 22000 },
      ],
    },
    {
      id: 'bill-demo-h05',
      num: 'FC-DEMO-0008',
      dateOffset: -14,
      timeSuffix: '16:30:00+05:30',
      custId: 'cust-demo-rohan',
      tender: 'cash',
      orderType: 'dine_in',
      source: 'counter',
      pkg: 0,
      disc: 0,
      insight: null,
      items: [
        { id: 'demo-bi-h05a', menuId: 'demo-item-margherita-pizza', name: 'Margherita Sourdough Pizza', qty: 1, unit: 26000, reg: 26000 },
        { id: 'demo-bi-h05b', menuId: 'demo-item-vietnamese-coffee', name: 'Iced Vietnamese Coffee', qty: 1, unit: 16000, reg: 16000 },
      ],
    },
    {
      id: 'bill-demo-h06',
      num: 'FC-DEMO-0009',
      dateOffset: -21,
      timeSuffix: '11:45:00+05:30',
      custId: 'cust-demo-kavya',
      tender: 'upi',
      orderType: 'dine_in',
      source: 'counter',
      pkg: 0,
      disc: 0,
      insight: null,
      items: [
        { id: 'demo-bi-h06a', menuId: 'demo-combo-sandwich-brew', name: 'Pick Your Sandwich & Brew Combo', qty: 2, unit: 29900, reg: 38000 },
      ],
    },
  ];

  for (const b of sampleBills) {
    const bDate = getIstDateString(b.dateOffset);
    const sub = b.items.reduce((s, i) => s + i.unit * i.qty, 0);
    const regSub = b.items.reduce((s, i) => s + i.reg * i.qty, 0);
    const total = Math.max(0, sub - b.disc) + b.pkg;
    const cashRecv = b.tender === 'cash' ? total : null;
    const change = b.tender === 'cash' ? 0 : null;
    const sessionTag = b.source === 'qr' ? `demo-sess-${b.id}` : null;

    await tx.query(
      `INSERT INTO sales_bills (
         id, bill_number, idempotency_key, request_hash, business_date,
         channel, customer_id, payment_tender, cash_received_paise, change_paise,
         total_paise, status, paid_at, order_type, subtotal_paise, regular_subtotal_paise,
         discount_type, discount_input, discount_paise, loyalty_points_redeemed, loyalty_discount_paise,
         packaging_charge_paise, order_source, guest_insight, approved_customer_discount,
         qr_session_id, telemetry_tracked
       ) VALUES (
         $1, $2, $3, $4, $5::date,
         'walk_in', $6, $7, $8, $9,
         $10, 'paid', $11::timestamptz, $12, $13, $14,
         'flat', $15, $16, 0, 0,
         $17, $18, $19::jsonb, $20::jsonb,
         $21, $22
       ) ON CONFLICT (id) DO UPDATE SET
         discount_input = EXCLUDED.discount_input,
         discount_paise = EXCLUDED.discount_paise,
         total_paise = EXCLUDED.total_paise,
         guest_insight = EXCLUDED.guest_insight,
         approved_customer_discount = EXCLUDED.approved_customer_discount
       WHERE sales_bills.approved_customer_discount IS NULL
         AND EXCLUDED.approved_customer_discount IS NOT NULL`,
      [
        b.id,
        b.num,
        `demo-idem-${b.id}`,
        `demo-hash-${b.id}`,
        bDate,
        b.custId,
        b.tender,
        cashRecv,
        change,
        total,
        `${bDate}T${b.timeSuffix}`,
        b.orderType,
        sub,
        regSub,
        Number((b.disc / 100).toFixed(2)),
        b.disc,
        b.pkg,
        b.source,
        b.insight ? JSON.stringify(b.insight) : null,
        b.approvedDiscount ? JSON.stringify(b.approvedDiscount) : null,
        sessionTag,
        Boolean(sessionTag),
      ],
    );

    for (const item of b.items) {
      await tx.query(
        `INSERT INTO sales_bill_items (
           id, bill_id, menu_item_id, size_id, item_name, size_label,
           addon_snapshot, combo_snapshot, prep_note, regular_unit_price_paise,
           offer_id, offer_headline, mascot_meta, quantity, unit_price_paise, line_total_paise
         ) VALUES (
           $1, $2, $3, NULL, $4, NULL,
           '[]'::jsonb, '[]'::jsonb, '', $5,
           NULL, NULL, $6::jsonb, $7, $8, $9
         ) ON CONFLICT (id) DO NOTHING`,
        [
          item.id,
          b.id,
          item.menuId,
          item.name,
          item.reg,
          item.mascot ? JSON.stringify(item.mascot) : null,
          item.qty,
          item.unit,
          item.unit * item.qty,
        ],
      );
    }

    if (b.custId) {
      const pts = Math.floor(total / 10000) * 5;
      if (pts > 0) {
        await tx.query(
          `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
           VALUES ($1, $2, $3, 'earn', $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [`demo-loy-${b.id}`, b.custId, b.id, pts, total, `Earned on ${b.num}`],
        );
      }
    }

    await tx.query(
      `INSERT INTO sales_daily_status (business_date, channel, status)
       VALUES ($1::date, 'walk_in', $2)
       ON CONFLICT (business_date, channel) DO NOTHING`,
      [bDate, b.dateOffset === 0 ? 'open' : 'closed'],
    );
  }

  // Active Demo Open Orders (pre-acknowledged so Radar alarm stays silent until a live QR order arrives)
  const demoTabItems = [
    {
      itemId: 'demo-item-paneer-sandwich',
      itemName: 'Paneer Tikka Sandwich',
      sizeId: null,
      sizeLabel: null,
      addonIds: [],
      addonsSnapshot: [],
      comboComponentsSnapshot: [],
      quantity: 1,
      prepNote: 'Light mint mayo',
      expectedUnitPricePaise: 22000,
      agreedUnitPricePaise: 22000,
      regularUnitPricePaise: 22000,
    },
    {
      itemId: 'demo-item-vietnamese-coffee',
      itemName: 'Iced Vietnamese Coffee',
      sizeId: null,
      sizeLabel: null,
      addonIds: [],
      addonsSnapshot: [],
      comboComponentsSnapshot: [],
      quantity: 1,
      prepNote: '',
      expectedUnitPricePaise: 16000,
      agreedUnitPricePaise: 16000,
      regularUnitPricePaise: 16000,
    },
  ];

  const demoKotPrinted = demoTabItems.map((l) => ({
    lineKey: `${l.itemId}::base::::::${l.prepNote.toLowerCase()}`,
    itemName: l.itemName,
    sizeLabel: null,
    addons: [],
    comboComponents: [],
    prepNote: l.prepNote,
    quantity: l.quantity,
  }));

  await tx.query(
    `INSERT INTO sales_held_orders (
       id, ticket_label, business_date, order_type, packaging_charge_paise,
       discount_type, discount_input, customer_id, customer_draft, items_json,
       estimated_total_paise, order_source, order_number, kitchen_status,
       cancel_reason, guest_insight, kot_printed_lines, kot_print_count,
       has_unprinted_changes, last_guest_activity_at, last_guest_note, updated_at
     ) VALUES (
       'hold-demo-table2', 'Table 2', $1::date, 'dine_in', 0,
       'flat', 0, 'cust-demo-meera',
       '{"name":"Meera","phone":"9000011002","qrAlertPending":false}'::jsonb,
       $2::jsonb,
       38000, 'qr', 'DEMO-QR-001', 'preparing',
       '',
       '{"qrEntryPoint":"table","tableCode":"2","trackedCampaignCode":null,"discovery":{"state":"answered","optionId":"src-instagram-reel","labelSnapshot":"Instagram post or Reel","otherText":null},"firstVisit":{"status":"returning","responseState":"answered","labelSnapshot":"No"}}'::jsonb,
       $3::jsonb, 1,
       FALSE, NOW(), 'KOT already printed (demo active tab)', NOW()
     ) ON CONFLICT (id) DO NOTHING`,
    [today, JSON.stringify(demoTabItems), JSON.stringify(demoKotPrinted)],
  );

  // 6. Delivery Daily Reports (last 6 days)
  for (let d = 1; d <= 6; d += 1) {
    const dt = getIstDateString(-d);
    await tx.query(
      `INSERT INTO delivery_daily_reports (id, business_date, platform, status, reported_sales_paise, order_count, source_label, notes)
       VALUES
         ($1, $3::date, 'zomato', 'recorded', $4, $5, 'Demo Portal', '[Demo] Zomato daily settlement'),
         ($2, $3::date, 'swiggy', 'recorded', $6, $7, 'Demo Portal', '[Demo] Swiggy daily settlement')
       ON CONFLICT (business_date, platform) DO NOTHING`,
      [
        `demo-del-z-${d}`,
        `demo-del-s-${d}`,
        dt,
        42000 + d * 4500,
        2 + (d % 3),
        36000 + d * 3500,
        2 + ((d + 1) % 2),
      ],
    );
  }

  // 7. Expenses & Growth Campaigns
  await tx.query(
    `INSERT INTO expenses (id, business_date, category, amount_paise, payment_method, vendor, notes)
     VALUES
       ('demo-exp-rent', $1::date, 'rent', 1800000, 'bank_transfer', 'Indiranagar Commercial Trust', '[Demo] Monthly cafe lease'),
       ('demo-exp-wages', $1::date, 'wages', 1450000, 'bank_transfer', 'Cafe Barista & Kitchen Staff', '[Demo] Staff payroll'),
       ('demo-exp-ing', $2::date, 'ingredients', 420000, 'upi', 'Blue Tokai & Fresh Dairy Co', '[Demo] Coffee beans, cheese & sourdough'),
       ('demo-exp-pkg', $2::date, 'packaging', 95000, 'upi', 'EcoPack Cafe Supplies', '[Demo] Kraft takeaway bags & cups'),
       ('demo-exp-util', $3::date, 'utilities', 240000, 'upi', 'BESCOM & Water Utility', '[Demo] Electricity & RO maintenance'),
       ('demo-exp-ad', $3::date, 'ad_spend', 120000, 'card', 'Meta Ads Manager', '[Demo] Weekend Instagram Reels')
     ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(-5), getIstDateString(-2), today],
  );

  await tx.query(
    `INSERT INTO growth_campaigns (
       id, month, platform, campaign_name, planned_budget_paise,
       manual_attributed_orders, manual_attributed_sales_paise, attribution_source, is_verified, notes
     ) VALUES
       ('demo-growth-meta', $1, 'walk_in', '[Demo] Instagram Cafe Reels', 150000, 14, 520000, 'Meta Ads + QR table attribution', TRUE, 'Driving weekend brunch walk-ins'),
       ('demo-growth-zomato', $1, 'zomato', '[Demo] Zomato Visibility Boost', 100000, 18, 610000, 'Zomato Ads Console', TRUE, 'Peak lunch boost')
     ON CONFLICT (id) DO NOTHING`,
    [currentMonth],
  );

  await tx.query(`
    INSERT INTO growth_expense_links (expense_id, campaign_id)
    VALUES ('demo-exp-ad', 'demo-growth-meta')
    ON CONFLICT DO NOTHING;
  `);

  // 8. Inventory Ingredients, Movements & Recipes
  await tx.query(`
    INSERT INTO inventory_ingredients (
      id, name, purchase_unit, stock_unit, conversion_factor,
      cost_per_stock_unit_paise, current_stock_qty, low_stock_threshold
    ) VALUES
      ('demo-ing-beans', 'Specialty Espresso Beans (Demo)', 'kg', 'g', 1000, 135, 3200, 800),
      ('demo-ing-paneer', 'Malai Paneer Block (Demo)', 'kg', 'g', 1000, 52, 1850, 500),
      ('demo-ing-sourdough', 'Sourdough Slices (Demo)', 'loaf', 'slice', 10, 1800, 26, 8),
      ('demo-ing-mozzarella', 'Buffalo Mozzarella (Demo)', 'kg', 'g', 1000, 68, 420, 600),
      ('demo-ing-milk', 'Full-Cream Milk (Demo)', 'L', 'ml', 1000, 7, 6500, 2000),
      ('demo-ing-fries', 'Crinkle Cut Fries (Demo)', 'kg', 'g', 1000, 24, 2400, 750),
      ('demo-ing-cocoa', 'Dark Chocolate Compound (Demo)', 'kg', 'g', 1000, 85, 1100, 400)
    ON CONFLICT DO NOTHING;
  `);

  await tx.query(
    `INSERT INTO inventory_movements (id, ingredient_id, movement_type, quantity_delta, total_cost_paise, business_date, notes)
     VALUES
       ('demo-mov-1', 'demo-ing-beans', 'purchase', 3500, 472500, $1::date, '[Demo] Weekly roast delivery'),
       ('demo-mov-2', 'demo-ing-beans', 'usage', -300, NULL, $2::date, '[Demo] Espresso & Vietnamese brew shots'),
       ('demo-mov-3', 'demo-ing-paneer', 'purchase', 2000, 104000, $1::date, '[Demo] Fresh paneer stock'),
       ('demo-mov-4', 'demo-ing-mozzarella', 'wastage', -150, NULL, $2::date, '[Demo] Walk-in fridge defrost test')
     ON CONFLICT (id) DO NOTHING`,
    [getIstDateString(-2), today],
  );

  await tx.query(`
    INSERT INTO menu_item_recipes (menu_item_id, ingredient_id, quantity_per_serving)
    VALUES
      ('demo-item-vietnamese-coffee', 'demo-ing-beans', 18),
      ('demo-item-vietnamese-coffee', 'demo-ing-milk', 140),
      ('demo-item-espresso-tonic', 'demo-ing-beans', 18),
      ('demo-item-paneer-sandwich', 'demo-ing-paneer', 90),
      ('demo-item-paneer-sandwich', 'demo-ing-sourdough', 2),
      ('demo-item-cheese-toastie', 'demo-ing-sourdough', 2),
      ('demo-item-cheese-toastie', 'demo-ing-mozzarella', 60),
      ('demo-item-margherita-pizza', 'demo-ing-mozzarella', 110),
      ('demo-item-peri-fries', 'demo-ing-fries', 160),
      ('demo-item-brownie', 'demo-ing-cocoa', 45)
    ON CONFLICT DO NOTHING;
  `);

  // 9. QR Funnel Telemetry Events for Growth Analytics
  await tx.query(
    `INSERT INTO qr_telemetry_events (
       id, session_id, event_type, dedup_key, business_date,
       entry_type, code_value, suggestion_kind, suggestion_key,
       target_item_id, target_item_name, original_unit_price_paise, extra_paid_per_unit_paise
     ) VALUES
       ('demo-tel-v1', 'demo-sess-v1', 'menu_visit', 'demo-v1', $1::date, 'table', '3', NULL, NULL, NULL, NULL, 0, 0),
       ('demo-tel-v2', 'demo-sess-v2', 'menu_visit', 'demo-v2', $1::date, 'table', '2', NULL, NULL, NULL, NULL, 0, 0),
       ('demo-tel-v3', 'demo-sess-v3', 'menu_visit', 'demo-v3', $1::date, 'campaign', 'weekend-walkin', NULL, NULL, NULL, NULL, 0, 0),
       ('demo-tel-s1', 'demo-sess-v1', 'suggestion_shown', 'demo-s1', $1::date, 'table', '3', 'pairing_add', 'pairing_add:demo-item-paneer-sandwich:demo-item-peri-fries', 'demo-item-peri-fries', 'Peri-Peri Crispy Fries', 0, 12000),
       ('demo-tel-ev-1', 'demo-sess-bill-demo-t01', 'suggestion_accepted', 'demo-a1', $1::date, 'table', '3', 'pairing_add', 'pairing_add:demo-item-paneer-sandwich:demo-item-peri-fries', 'demo-item-peri-fries', 'Peri-Peri Crispy Fries', 0, 12000)
     ON CONFLICT DO NOTHING`,
    [today],
  );
}

export async function ensureDemoModeSynced(pool: Pool | null): Promise<void> {
  if (!pool) return;
  const targetActive = isDemoModeEnabled();
  const targetKey: 'on' | 'off' = targetActive ? 'on' : 'off';
  if (cachedSyncTarget === targetKey) return;

  if (inFlightSync) {
    await inFlightSync;
    return;
  }

  inFlightSync = (async () => {
    try {
      if (!(await flagTableAvailable(pool))) {
        cachedSyncTarget = targetKey;
        return;
      }

      await ensurePromoMetadataSchema(pool);

      const existing = await pool.query<{ value_json: DemoModeFlagValue }>(
        `SELECT value_json FROM app_runtime_flags WHERE key = $1`,
        [DEMO_FLAG_KEY],
      );
      const current = existing.rows[0]?.value_json;
      if (current && current.active === targetActive && (!targetActive || current.version === DEMO_DATA_VERSION)) {
        cachedSyncTarget = targetKey;
        return;
      }

      const tx = await pool.connect();
      try {
        await tx.query('BEGIN');
        await tx.query('SELECT pg_advisory_xact_lock($1)', [DEMO_LOCK_KEY]);

        const recheck = await tx.query<{ value_json: DemoModeFlagValue }>(
          `SELECT value_json FROM app_runtime_flags WHERE key = $1 FOR UPDATE`,
          [DEMO_FLAG_KEY],
        );
        const latest = recheck.rows[0]?.value_json;
        if (latest && latest.active === targetActive && (!targetActive || latest.version === DEMO_DATA_VERSION)) {
          await tx.query('COMMIT');
          cachedSyncTarget = targetKey;
          return;
        }

        if (targetActive) {
          const loyRes = await tx.query<{ is_enabled: boolean }>(
            `SELECT is_enabled FROM loyalty_settings WHERE id = 1`,
          );
          const delRes = await tx.query<{ platform: string; is_active: boolean }>(
            `SELECT platform, is_active FROM delivery_platform_settings WHERE platform IN ('swiggy', 'zomato')`,
          );
          const priorLoyalty = latest?.priorLoyaltyEnabled ?? Boolean(loyRes.rows[0]?.is_enabled);
          const priorSwiggy =
            latest?.priorSwiggyActive ?? Boolean(delRes.rows.find((r) => r.platform === 'swiggy')?.is_active);
          const priorZomato =
            latest?.priorZomatoActive ?? Boolean(delRes.rows.find((r) => r.platform === 'zomato')?.is_active);

          await seedComprehensiveDemoData(tx);
          await tx.query(`UPDATE loyalty_settings SET is_enabled = TRUE WHERE id = 1`);
          await tx.query(`UPDATE delivery_platform_settings SET is_active = TRUE WHERE platform IN ('swiggy', 'zomato')`);

          const nextState: DemoModeFlagValue = {
            active: true,
            version: DEMO_DATA_VERSION,
            priorLoyaltyEnabled: priorLoyalty,
            priorSwiggyActive: priorSwiggy,
            priorZomatoActive: priorZomato,
          };
          await tx.query(
            `INSERT INTO app_runtime_flags (key, value_json, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
            [DEMO_FLAG_KEY, JSON.stringify(nextState)],
          );
        } else {
          await tx.query(`SELECT public.purge_demo_data()`);
          if (latest) {
            if (typeof latest.priorLoyaltyEnabled === 'boolean') {
              await tx.query(`UPDATE loyalty_settings SET is_enabled = $1 WHERE id = 1`, [
                latest.priorLoyaltyEnabled,
              ]);
            }
            if (typeof latest.priorSwiggyActive === 'boolean') {
              await tx.query(`UPDATE delivery_platform_settings SET is_active = $1 WHERE platform = 'swiggy'`, [
                latest.priorSwiggyActive,
              ]);
            }
            if (typeof latest.priorZomatoActive === 'boolean') {
              await tx.query(`UPDATE delivery_platform_settings SET is_active = $1 WHERE platform = 'zomato'`, [
                latest.priorZomatoActive,
              ]);
            }
          }
          const offState: DemoModeFlagValue = {
            active: false,
            version: DEMO_DATA_VERSION,
          };
          await tx.query(
            `INSERT INTO app_runtime_flags (key, value_json, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
            [DEMO_FLAG_KEY, JSON.stringify(offState)],
          );
        }

        await tx.query('COMMIT');
        cachedSyncTarget = targetKey;
      } catch (err) {
        await tx.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        tx.release();
      }
    } finally {
      inFlightSync = null;
    }
  })();

  await inFlightSync;
}
