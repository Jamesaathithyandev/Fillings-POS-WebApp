import { Pool } from 'pg';

function istToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(ymd: string, delta: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

async function main() {
  const connectionString =
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:devlocal@127.0.0.1:5432/fillings_dev';
  const parsed = new URL(connectionString);
  const dbName = parsed.pathname.replace(/^\//, '');
  const isLocalHost =
    parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  const forced = process.argv.includes('--force');

  if ((!isLocalHost || dbName !== 'fillings_dev') && !forced) {
    throw new Error(
      `Refusing to seed non-local DB "${parsed.hostname}/${dbName}". Re-run with --force only if intended.`,
    );
  }

  const pool = new Pool({ connectionString });
  const today = istToday();
  const weekEnd = addDays(today, 6);

  console.log(`[Stage 6 Dev Seed] Connecting to ${parsed.hostname}/${dbName} for IST date ${today}...`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Sample Ad Campaign linked to Campaign QR
    await client.query(
      `INSERT INTO ad_campaigns (id, channel, start_date, end_date, spend_paise, notes)
       VALUES ($1, 'meta', $2::date, $3::date, 50000, $4)
       ON CONFLICT (id) DO UPDATE SET
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         spend_paise = EXCLUDED.spend_paise,
         notes = EXCLUDED.notes`,
      [
        'stage6-dev-camp-meta',
        today,
        weekEnd,
        '[Stage 6 Dev] Meta Weekend Promo',
      ],
    );

    // 2. Sample Campaign QR + Disabled QR
    await client.query(
      `INSERT INTO qr_codes (id, kind, code, name, table_label, linked_campaign_id, status, notes)
       VALUES
         ('stage6-dev-qr-camp', 'campaign', 'weekend-walkin', '[Stage 6 Dev] Weekend Promo QR', NULL, 'stage6-dev-camp-meta', 'active', 'Linked to Meta Weekend Promo; used in reconciliation seed'),
         ('stage6-dev-qr-disabled', 'table', 'disabled-sample', '[Stage 6 Dev] Disabled Patio Sample', 'Patio Sample', NULL, 'disabled', 'Sample disabled QR card for testing 403 block')
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         linked_campaign_id = EXCLUDED.linked_campaign_id,
         status = EXCLUDED.status,
         notes = EXCLUDED.notes,
         updated_at = NOW()`,
    );

    // 3. Paid Order 1: ₹200 net (₹220 Paneer Sandwich - ₹20 staff discount),
    // Campaign QR `weekend-walkin`, guest reported `Google Maps` + `First visit = Yes`
    const bill1Insight = {
      qrEntryPoint: 'campaign',
      tableCode: null,
      trackedCampaignCode: 'weekend-walkin',
      discovery: {
        state: 'answered',
        optionId: 'src-google-maps',
        labelSnapshot: 'Google Maps',
        otherText: null,
      },
      firstVisit: {
        status: 'first_visit',
        responseState: 'answered',
        labelSnapshot: "Yes, it's my first visit",
      },
    };
    const bill1Discount = {
      ruleId: 'stage6-dev-rule-welcome',
      ruleName: '[Stage 6 Dev] First Visit ₹20 OFF',
      triggerType: 'first_visit',
      discountType: 'flat',
      discountValue: 2000,
      discountPaise: 2000,
      approvedBy: 'owner@fillingscafe.local',
      approvedReason: '[Stage 6 Dev] Sample staff-approved QR discount',
      approvedAt: `${today}T09:22:00+05:30`,
      selfReported: true,
    };

    await client.query(
      `INSERT INTO sales_bills (
         id, bill_number, idempotency_key, request_hash, business_date,
         channel, customer_id, payment_tender, cash_received_paise, change_paise,
         total_paise, status, paid_at, order_type, subtotal_paise, regular_subtotal_paise,
         discount_type, discount_input, discount_paise, loyalty_points_redeemed, loyalty_discount_paise,
         packaging_charge_paise, order_source, guest_insight, approved_customer_discount,
         qr_session_id, telemetry_tracked
       ) VALUES (
         'stage6-dev-bill-1', 'FC-DEV-S6-0001', 'stage6-dev-idem-bill-1', 'stage6-dev-hash-1', $1::date,
         'walk_in', NULL, 'upi', NULL, NULL,
         20000, 'paid', $2::timestamptz, 'dine_in', 22000, 22000,
         'flat', 20, 2000, 0, 0,
         0, 'qr', $3::jsonb, $4::jsonb,
         'stage6-dev-sess-1', TRUE
       )
       ON CONFLICT (id) DO UPDATE SET
         business_date = EXCLUDED.business_date,
         subtotal_paise = EXCLUDED.subtotal_paise,
         regular_subtotal_paise = EXCLUDED.regular_subtotal_paise,
         discount_paise = EXCLUDED.discount_paise,
         total_paise = EXCLUDED.total_paise,
         status = 'paid',
         guest_insight = EXCLUDED.guest_insight,
         approved_customer_discount = EXCLUDED.approved_customer_discount,
         qr_session_id = EXCLUDED.qr_session_id,
         telemetry_tracked = TRUE`,
      [
        today,
        `${today}T09:25:00+05:30`,
        JSON.stringify(bill1Insight),
        JSON.stringify(bill1Discount),
      ],
    );

    await client.query(
      `INSERT INTO sales_bill_items (
         id, bill_id, menu_item_id, size_id, item_name, size_label,
         addon_snapshot, combo_snapshot, prep_note, quantity,
         unit_price_paise, regular_unit_price_paise, line_total_paise,
         offer_id, offer_headline, mascot_meta
       ) VALUES (
         'stage6-dev-bi-1', 'stage6-dev-bill-1', 'item-paneer-sandwich', NULL, 'Paneer Tikka Sandwich', NULL,
         '[]'::jsonb, '[]'::jsonb, '[Stage 6 Dev]', 1,
         22000, 22000, 22000,
         NULL, NULL, NULL
       )
       ON CONFLICT (id) DO UPDATE SET
         unit_price_paise = EXCLUDED.unit_price_paise,
         line_total_paise = EXCLUDED.line_total_paise`,
    );

    // 4. Paid Order 2: ₹300 net (₹180 Cheese Toastie + ₹120 Mascot Pairing Peri-Peri Fries),
    // Table 4, guest skipped survey
    const bill2Insight = {
      qrEntryPoint: 'table',
      tableCode: '4',
      trackedCampaignCode: null,
      discovery: {
        state: 'skipped',
        optionId: null,
        labelSnapshot: null,
        otherText: null,
      },
      firstVisit: {
        status: 'unknown',
        responseState: 'skipped',
        labelSnapshot: null,
      },
    };

    await client.query(
      `INSERT INTO sales_bills (
         id, bill_number, idempotency_key, request_hash, business_date,
         channel, customer_id, payment_tender, cash_received_paise, change_paise,
         total_paise, status, paid_at, order_type, subtotal_paise, regular_subtotal_paise,
         discount_type, discount_input, discount_paise, loyalty_points_redeemed, loyalty_discount_paise,
         packaging_charge_paise, order_source, guest_insight, approved_customer_discount,
         qr_session_id, telemetry_tracked
       ) VALUES (
         'stage6-dev-bill-2', 'FC-DEV-S6-0002', 'stage6-dev-idem-bill-2', 'stage6-dev-hash-2', $1::date,
         'walk_in', NULL, 'cash', 50000, 20000,
         30000, 'paid', $2::timestamptz, 'dine_in', 30000, 30000,
         'flat', 0, 0, 0, 0,
         0, 'qr', $3::jsonb, NULL,
         'stage6-dev-sess-2', TRUE
       )
       ON CONFLICT (id) DO UPDATE SET
         business_date = EXCLUDED.business_date,
         subtotal_paise = EXCLUDED.subtotal_paise,
         total_paise = EXCLUDED.total_paise,
         status = 'paid',
         guest_insight = EXCLUDED.guest_insight,
         qr_session_id = EXCLUDED.qr_session_id,
         telemetry_tracked = TRUE`,
      [today, `${today}T10:20:00+05:30`, JSON.stringify(bill2Insight)],
    );

    const mascotFriesMeta = {
      telemetryEventId: 'stage6-dev-ev-fries-acc',
      suggestionKind: 'pairing_add',
      suggestionKey: 'pairing_add:item-cheese-toastie:item-peri-fries',
      label: 'Pairs well with Three-Cheese Herb Toastie',
      targetItemId: 'item-peri-fries',
      originalUnitPricePaise: 0,
      extraPaidPerUnitPaise: 12000,
    };

    await client.query(
      `INSERT INTO sales_bill_items (
         id, bill_id, menu_item_id, size_id, item_name, size_label,
         addon_snapshot, combo_snapshot, prep_note, quantity,
         unit_price_paise, regular_unit_price_paise, line_total_paise,
         offer_id, offer_headline, mascot_meta
       ) VALUES
         (
           'stage6-dev-bi-2a', 'stage6-dev-bill-2', 'item-cheese-toastie', NULL, 'Three-Cheese Herb Toastie', NULL,
           '[]'::jsonb, '[]'::jsonb, '[Stage 6 Dev]', 1,
           18000, 18000, 18000,
           NULL, NULL, NULL
         ),
         (
           'stage6-dev-bi-2b', 'stage6-dev-bill-2', 'item-peri-fries', NULL, 'Peri-Peri Crispy Fries', NULL,
           '[]'::jsonb, '[]'::jsonb, '[Stage 6 Dev]', 1,
           12000, 12000, 12000,
           NULL, NULL, $1::jsonb
         )
       ON CONFLICT (id) DO UPDATE SET
         mascot_meta = EXCLUDED.mascot_meta,
         line_total_paise = EXCLUDED.line_total_paise`,
      [JSON.stringify(mascotFriesMeta)],
    );

    // 5. Held Unpaid Order: ₹140 (Belgian Chocolate Brownie) + Cancelled Held Order: ₹160 (Iced Vietnamese Coffee)
    const unpaidItems = [
      {
        itemId: 'item-brownie',
        itemName: 'Belgian Chocolate Brownie',
        quantity: 1,
        agreedUnitPricePaise: 14000,
        regularUnitPricePaise: 14000,
        addons: [],
        comboComponents: [],
        prepNote: '[Stage 6 Dev] Open unpaid example',
        summaryText: 'Belgian Chocolate Brownie',
      },
    ];
    const unpaidInsight = {
      qrEntryPoint: 'table',
      tableCode: '2',
      trackedCampaignCode: null,
      discovery: {
        state: 'unanswered',
        optionId: null,
        labelSnapshot: null,
        otherText: null,
      },
      firstVisit: {
        status: 'unknown',
        responseState: 'unanswered',
        labelSnapshot: null,
      },
    };

    await client.query(
      `INSERT INTO sales_held_orders (
         id, ticket_label, business_date, order_type, packaging_charge_paise,
         discount_type, discount_input, customer_id, customer_draft, items_json,
         estimated_total_paise, order_source, order_number, idempotency_key,
         kitchen_status, cancel_reason, guest_insight, approved_customer_discount,
         qr_session_id
       ) VALUES (
         'stage6-dev-held-unpaid', '[Stage 6 Dev] Table 2 (Unpaid ₹140)', $1::date, 'dine_in', 0,
         'flat', 0, NULL, '{}'::jsonb, $2::jsonb,
         14000, 'qr', 'QR-S6-U1', 'stage6-dev-idem-unpaid',
         'preparing', '', $3::jsonb, NULL,
         'stage6-dev-sess-unpaid'
       )
       ON CONFLICT (id) DO UPDATE SET
         business_date = EXCLUDED.business_date,
         kitchen_status = 'preparing',
         estimated_total_paise = 14000,
         items_json = EXCLUDED.items_json`,
      [today, JSON.stringify(unpaidItems), JSON.stringify(unpaidInsight)],
    );

    const cancelItems = [
      {
        itemId: 'item-vietnamese-coffee',
        itemName: 'Iced Vietnamese Coffee',
        quantity: 1,
        agreedUnitPricePaise: 16000,
        regularUnitPricePaise: 16000,
        addons: [],
        comboComponents: [],
        prepNote: '[Stage 6 Dev] Cancelled example',
        summaryText: 'Iced Vietnamese Coffee',
      },
    ];
    const cancelInsight = {
      ...unpaidInsight,
      qrEntryPoint: 'general',
      tableCode: null,
    };

    await client.query(
      `INSERT INTO sales_held_orders (
         id, ticket_label, business_date, order_type, packaging_charge_paise,
         discount_type, discount_input, customer_id, customer_draft, items_json,
         estimated_total_paise, order_source, order_number, idempotency_key,
         kitchen_status, cancel_reason, guest_insight, approved_customer_discount,
         qr_session_id
       ) VALUES (
         'stage6-dev-held-cancel', '[Stage 6 Dev] Main (Cancelled ₹160)', $1::date, 'dine_in', 0,
         'flat', 0, NULL, '{}'::jsonb, $2::jsonb,
         16000, 'qr', 'QR-S6-C1', 'stage6-dev-idem-cancel',
         'cancelled', '[Stage 6 Dev] Cancelled order reconciliation example', $3::jsonb, NULL,
         'stage6-dev-sess-cancel'
       )
       ON CONFLICT (id) DO UPDATE SET
         business_date = EXCLUDED.business_date,
         kitchen_status = 'cancelled',
         estimated_total_paise = 16000,
         items_json = EXCLUDED.items_json`,
      [today, JSON.stringify(cancelItems), JSON.stringify(cancelInsight)],
    );

    // 6. Telemetry events (4 menu visits + 1 undone combo upgrade + 1 kept pairing add-on)
    await client.query(
      `INSERT INTO qr_telemetry_events (
         id, session_id, event_type, dedup_key, business_date, entry_type, code_value,
         suggestion_kind, suggestion_key, target_item_id, target_item_name,
         original_unit_price_paise, extra_paid_per_unit_paise
       ) VALUES
         ('stage6-dev-ev-v1', 'stage6-dev-sess-1', 'menu_visit', $1, $2::date, 'campaign', 'weekend-walkin', NULL, NULL, NULL, NULL, 0, 0),
         ('stage6-dev-ev-v2', 'stage6-dev-sess-2', 'menu_visit', $3, $2::date, 'table', '4', NULL, NULL, NULL, NULL, 0, 0),
         ('stage6-dev-ev-v3', 'stage6-dev-sess-unpaid', 'menu_visit', $9, $2::date, 'table', '2', NULL, NULL, NULL, NULL, 0, 0),
         ('stage6-dev-ev-v4', 'stage6-dev-sess-cancel', 'menu_visit', $10, $2::date, 'general', 'main', NULL, NULL, NULL, NULL, 0, 0),
         ('stage6-dev-ev-combo-show', 'stage6-dev-sess-1', 'suggestion_shown', $4, $2::date, 'campaign', 'weekend-walkin', 'combo_upgrade', 'combo_upgrade:combo-coffee-sandwich', 'combo-coffee-sandwich', 'Pick Your Sandwich & Brew Combo', 22000, 7900),
         ('stage6-dev-ev-combo-acc', 'stage6-dev-sess-1', 'suggestion_accepted', $5, $2::date, 'campaign', 'weekend-walkin', 'combo_upgrade', 'combo_upgrade:combo-coffee-sandwich', 'combo-coffee-sandwich', 'Pick Your Sandwich & Brew Combo', 22000, 7900),
         ('stage6-dev-ev-combo-undo', 'stage6-dev-sess-1', 'suggestion_undone', $6, $2::date, 'campaign', 'weekend-walkin', 'combo_upgrade', 'combo_upgrade:combo-coffee-sandwich', 'combo-coffee-sandwich', 'Pick Your Sandwich & Brew Combo', 22000, 7900),
         ('stage6-dev-ev-fries-show', 'stage6-dev-sess-2', 'suggestion_shown', $7, $2::date, 'table', '4', 'pairing_add', 'pairing_add:item-cheese-toastie:item-peri-fries', 'item-peri-fries', 'Peri-Peri Crispy Fries', 0, 12000),
         ('stage6-dev-ev-fries-acc', 'stage6-dev-sess-2', 'suggestion_accepted', $8, $2::date, 'table', '4', 'pairing_add', 'pairing_add:item-cheese-toastie:item-peri-fries', 'item-peri-fries', 'Peri-Peri Crispy Fries', 0, 12000)
       ON CONFLICT (event_type, dedup_key) DO UPDATE SET
         business_date = EXCLUDED.business_date,
         extra_paid_per_unit_paise = EXCLUDED.extra_paid_per_unit_paise`,
      [
        `visit:stage6-dev-sess-1:${today}`,
        today,
        `visit:stage6-dev-sess-2:${today}`,
        `shown:stage6-dev-sess-1:combo:${today}`,
        `acc:stage6-dev-sess-1:combo:${today}`,
        `undo:stage6-dev-sess-1:combo:${today}`,
        `shown:stage6-dev-sess-2:fries:${today}`,
        `acc:stage6-dev-sess-2:fries:${today}`,
        `visit:stage6-dev-sess-unpaid:${today}`,
        `visit:stage6-dev-sess-cancel:${today}`,
      ],
    );

    await client.query('COMMIT');
    console.log('[Stage 6 Dev Seed] Complete!');
    console.log('  Paid orders : 2 (FC-DEV-S6-0001 ₹200 + FC-DEV-S6-0002 ₹300 = ₹500 net, ₹250 avg)');
    console.log('  Unpaid held : 1 (QR-S6-U1 ₹140)');
    console.log('  Cancelled   : 1 (QR-S6-C1 ₹160)');
    console.log('  Staff disc. : ₹20 on FC-DEV-S6-0001');
    console.log('  Mascot      : 1 undone combo upgrade (₹0 kept), 1 kept pairing add-on (₹120 extra paid)');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[Stage 6 Dev Seed] Failed:', err);
  process.exit(1);
});
