import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import {
  buildDailyPickDraft,
  getIstDateOffset,
  isFestivalActiveAt,
  resolveDailyPickLive,
} from './dailyFestiveLogic';
import { computeComboDefaultRegularPaise, evaluateOfferAgainstMenu } from './qrCatalog';
import { isPhotoStorageConfigured } from './storage';
import type {
  AvailabilityMode,
  DailyPairingRule,
  DailyPickComponent,
  DailyPickStatus,
  DailyPickView,
  DailyRuleDiscountType,
  DailyRuleSlot,
  DietaryType,
  FestiveEventView,
  MenuAddon,
  MenuCategory,
  MenuComboComponent,
  MenuComboSlot,
  MenuComboSlotChoice,
  MenuItemSize,
  MenuItemType,
  MenuItemView,
  MenuOfferView,
  MenuPayload,
  OfferDiscountType,
  PairRole,
} from './types';

function formatIstTime(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));
}

function computeOwnAvailability(
  mode: AvailabilityMode,
  soldOutUntil: string | null,
  nowMs: number,
): { available: boolean; reason: string | null } {
  if (mode === 'in_stock') {
    return { available: true, reason: null };
  }
  if (mode === 'sold_out_indefinite') {
    return { available: false, reason: 'Sold out indefinitely' };
  }
  if (soldOutUntil) {
    const untilMs = new Date(soldOutUntil).getTime();
    if (!Number.isNaN(untilMs) && untilMs > nowMs) {
      return { available: false, reason: `Sold out until ${formatIstTime(soldOutUntil)} IST` };
    }
  }
  return { available: true, reason: null };
}

export function parseIstDateTimeInput(raw?: string | null): Date {
  if (!raw || !raw.trim()) return new Date();
  const clean = raw.trim();
  // Expect YYYY-MM-DDTHH:MM or YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}T12:00:00+05:30`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(clean)) {
    const withSec = clean.length === 16 ? `${clean}:00` : clean;
    const parsed = new Date(`${withSec}+05:30`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fallback = new Date(clean);
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
}

export async function getMenuData(
  pool: Pool | null,
  asOfDate?: Date,
): Promise<MenuPayload> {
  const health = await checkDatabaseHealth(pool);
  const storageConfigured = isPhotoStorageConfigured();

  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      stage2Applied: false,
      stage3Applied: false,
      storageConfigured,
      categories: [],
      addons: [],
      items: [],
      offers: [],
      dailyRules: [],
      todayDailyPicks: [],
      tomorrowDailyPicks: [],
      festiveEvents: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasMenuTables = await tableExists(pool, 'menu_items');
  if (!hasMenuTables) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      stage2Applied: false,
      stage3Applied: false,
      storageConfigured,
      categories: [],
      addons: [],
      items: [],
      offers: [],
      dailyRules: [],
      todayDailyPicks: [],
      tomorrowDailyPicks: [],
      festiveEvents: [],
      note: 'Menu tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [stage2Applied, stage3Applied] = await Promise.all([
    tableExists(pool, 'menu_offers'),
    tableExists(pool, 'menu_festive_events'),
  ]);

  const targetNow = asOfDate ?? new Date();
  const todayIst = getIstDateOffset(0, targetNow);
  const tomorrowIst = getIstDateOffset(1, targetNow);
  const recentStartIst = getIstDateOffset(-4, targetNow);

  const [
    catRes,
    addonRes,
    itemRes,
    sizeRes,
    itemAddonRes,
    comboRes,
    slotRes,
    slotChoiceRes,
    offerRes,
    offerTargetRes,
    dailyRuleRes,
    dailyPickRes,
    festiveRes,
  ] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      subtitle?: string;
      sort_order: number;
      is_published?: boolean;
      is_archived: boolean;
    }>('SELECT * FROM menu_categories ORDER BY sort_order ASC, name ASC'),
    pool.query<{
      id: string;
      name: string;
      price_paise: string;
      is_available: boolean;
      is_archived: boolean;
    }>('SELECT id, name, price_paise, is_available, is_archived FROM menu_addons ORDER BY name ASC'),
    pool.query<{
      id: string;
      category_id: string;
      name: string;
      description: string;
      item_type: MenuItemType;
      walk_in_price_paise: string;
      swiggy_price_paise: string | null;
      zomato_price_paise: string | null;
      swiggy_alias: string;
      zomato_alias: string;
      photo_storage_id: string | null;
      photo_url?: string;
      dietary?: DietaryType;
      allergens?: string[];
      pair_role?: PairRole;
      show_on_qr?: boolean;
      is_new?: boolean;
      is_special?: boolean;
      is_recommended?: boolean;
      is_combo_paused?: boolean;
      is_combo_pinned?: boolean;
      sort_order?: number;
      availability_mode: AvailabilityMode;
      sold_out_at: string | null;
      sold_out_until: string | null;
      is_archived: boolean;
      archived_at: string | null;
    }>('SELECT * FROM menu_items ORDER BY sort_order ASC, name ASC'),
    pool.query<{
      id: string;
      item_id: string;
      label: string;
      walk_in_price_paise: string;
      swiggy_price_paise: string | null;
      zomato_price_paise: string | null;
      sort_order: number;
      is_archived: boolean;
    }>('SELECT * FROM menu_item_sizes ORDER BY sort_order ASC, label ASC'),
    pool.query<{ item_id: string; addon_id: string }>('SELECT item_id, addon_id FROM menu_item_addons'),
    pool.query<{
      combo_item_id: string;
      component_item_id: string;
      quantity: number;
    }>('SELECT combo_item_id, component_item_id, quantity FROM menu_combo_components'),
    stage2Applied
      ? pool.query<{
          id: string;
          combo_item_id: string;
          title: string;
          quantity: number;
          sort_order: number;
        }>('SELECT id, combo_item_id, title, quantity, sort_order FROM menu_combo_slots ORDER BY sort_order ASC')
      : Promise.resolve(null),
    stage2Applied
      ? pool.query<{
          id: string;
          slot_id: string;
          item_id: string;
          extra_paise: string;
          is_default: boolean;
          sort_order: number;
        }>('SELECT id, slot_id, item_id, extra_paise, is_default, sort_order FROM menu_combo_slot_choices ORDER BY sort_order ASC')
      : Promise.resolve(null),
    stage2Applied
      ? pool.query<{
          id: string;
          headline: string;
          description: string;
          photo_storage_id: string | null;
          photo_url: string;
          discount_type: OfferDiscountType;
          discount_value: string;
          terms_text: string;
          start_date: string | null;
          end_date: string | null;
          start_time_ist: string | null;
          end_time_ist: string | null;
          sort_order: number;
          is_pinned: boolean;
          is_paused: boolean;
          is_archived: boolean;
        }>(
          `SELECT id, headline, description, photo_storage_id, photo_url,
                  discount_type, discount_value::text AS discount_value, terms_text,
                  start_date::text AS start_date, end_date::text AS end_date,
                  start_time_ist::text AS start_time_ist, end_time_ist::text AS end_time_ist,
                  sort_order, is_pinned, is_paused, is_archived
           FROM menu_offers
           ORDER BY is_pinned DESC, sort_order ASC, created_at DESC`,
        )
      : Promise.resolve(null),
    stage2Applied
      ? pool.query<{ offer_id: string; item_id: string }>('SELECT offer_id, item_id FROM menu_offer_targets')
      : Promise.resolve(null),
    stage3Applied
      ? pool.query<{
          id: string;
          name: string;
          slot_roles: DailyRuleSlot[];
          discount_type: DailyRuleDiscountType;
          discount_value: string;
          auto_publish: boolean;
          excluded_item_ids: string[];
          is_active: boolean;
          sort_order: number;
        }>('SELECT * FROM menu_daily_rules ORDER BY sort_order ASC, name ASC')
      : Promise.resolve(null),
    stage3Applied
      ? pool.query<{
          id: string;
          rule_id: string | null;
          business_date: string;
          name: string;
          description: string;
          components_json: DailyPickComponent[];
          selling_price_paise: string;
          status: DailyPickStatus;
          is_manual_edited: boolean;
          is_pinned: boolean;
          featured_in_offers: boolean;
          offer_terms: string;
        }>(
          `SELECT id, rule_id, business_date::text AS business_date, name, description,
                  components_json, selling_price_paise::text AS selling_price_paise,
                  status, is_manual_edited, is_pinned, featured_in_offers, offer_terms
           FROM menu_daily_picks
           WHERE business_date BETWEEN $1::date AND $2::date
           ORDER BY business_date ASC, is_pinned DESC, created_at ASC`,
          [recentStartIst, tomorrowIst],
        )
      : Promise.resolve(null),
    stage3Applied
      ? pool.query<{
          id: string;
          title: string;
          banner_headline: string;
          banner_subtitle: string;
          mascot_greeting: string;
          offer_terms: string;
          photo_url: string;
          start_date: string;
          end_date: string;
          start_time_ist: string | null;
          end_time_ist: string | null;
          priority: number;
          featured_item_ids: string[];
          discount_type: 'none' | OfferDiscountType;
          discount_value: string;
          is_paused: boolean;
        }>(
          `SELECT id, title, banner_headline, banner_subtitle, mascot_greeting,
                  offer_terms, photo_url, start_date::text AS start_date, end_date::text AS end_date,
                  start_time_ist::text AS start_time_ist, end_time_ist::text AS end_time_ist,
                  priority, featured_item_ids, discount_type, discount_value::text AS discount_value,
                  is_paused
           FROM menu_festive_events
           ORDER BY priority DESC, start_date DESC`,
        )
      : Promise.resolve(null),
  ]);

  const categories: MenuCategory[] = catRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    subtitle: r.subtitle ?? '',
    sortOrder: r.sort_order,
    isPublished: r.is_published ?? true,
    isArchived: r.is_archived,
  }));
  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const addons: MenuAddon[] = addonRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    pricePaise: Number(r.price_paise),
    isAvailable: r.is_available,
    isArchived: r.is_archived,
  }));

  const nowMs = targetNow.getTime();
  const rawItemById = new Map(itemRes.rows.map((r) => [r.id, r]));

  const sizesByItem = new Map<string, MenuItemSize[]>();
  for (const s of sizeRes.rows) {
    const parent = rawItemById.get(s.item_id);
    const sizeWalkIn = Number(s.walk_in_price_paise);
    const sizeSwiggy = s.swiggy_price_paise !== null ? Number(s.swiggy_price_paise) : null;
    const sizeZomato = s.zomato_price_paise !== null ? Number(s.zomato_price_paise) : null;
    const parentSwiggy =
      parent?.swiggy_price_paise !== null && parent?.swiggy_price_paise !== undefined
        ? Number(parent.swiggy_price_paise)
        : null;
    const parentZomato =
      parent?.zomato_price_paise !== null && parent?.zomato_price_paise !== undefined
        ? Number(parent.zomato_price_paise)
        : null;

    const list = sizesByItem.get(s.item_id) ?? [];
    list.push({
      id: s.id,
      itemId: s.item_id,
      label: s.label,
      walkInPricePaise: sizeWalkIn,
      swiggyPricePaise: sizeSwiggy,
      zomatoPricePaise: sizeZomato,
      effectiveWalkInPaise: sizeWalkIn,
      effectiveSwiggyPaise: sizeSwiggy ?? parentSwiggy,
      effectiveZomatoPaise: sizeZomato ?? parentZomato,
      sortOrder: s.sort_order,
      isArchived: s.is_archived,
    });
    sizesByItem.set(s.item_id, list);
  }

  const addonIdsByItem = new Map<string, string[]>();
  for (const row of itemAddonRes.rows) {
    const list = addonIdsByItem.get(row.item_id) ?? [];
    list.push(row.addon_id);
    addonIdsByItem.set(row.item_id, list);
  }

  const comboRowsByItem = new Map<string, Array<{ component_item_id: string; quantity: number }>>();
  for (const c of comboRes.rows) {
    const list = comboRowsByItem.get(c.combo_item_id) ?? [];
    list.push({ component_item_id: c.component_item_id, quantity: c.quantity });
    comboRowsByItem.set(c.combo_item_id, list);
  }

  const choicesBySlotId = new Map<string, Array<{
    id: string;
    slot_id: string;
    item_id: string;
    extra_paise: number;
    is_default: boolean;
    sort_order: number;
  }>>();
  for (const ch of slotChoiceRes?.rows ?? []) {
    const list = choicesBySlotId.get(ch.slot_id) ?? [];
    list.push({
      id: ch.id,
      slot_id: ch.slot_id,
      item_id: ch.item_id,
      extra_paise: Number(ch.extra_paise),
      is_default: ch.is_default,
      sort_order: ch.sort_order,
    });
    choicesBySlotId.set(ch.slot_id, list);
  }

  const slotsByComboId = new Map<string, Array<{
    id: string;
    combo_item_id: string;
    title: string;
    quantity: number;
    sort_order: number;
  }>>();
  for (const sl of slotRes?.rows ?? []) {
    const list = slotsByComboId.get(sl.combo_item_id) ?? [];
    list.push(sl);
    slotsByComboId.set(sl.combo_item_id, list);
  }

  function isItemAvailable(itemId: string, visited = new Set<string>()): { available: boolean; reason: string | null } {
    if (visited.has(itemId)) return { available: false, reason: 'Circular combo reference' };
    visited.add(itemId);
    const row = rawItemById.get(itemId);
    if (!row) return { available: false, reason: 'Missing item' };
    if (row.is_archived) return { available: false, reason: 'Archived' };

    const own = computeOwnAvailability(row.availability_mode, row.sold_out_until, nowMs);
    if (!own.available) return own;

    if (row.item_type === 'combo') {
      const comps = comboRowsByItem.get(itemId) ?? [];
      for (const comp of comps) {
        const compCheck = isItemAvailable(comp.component_item_id, new Set(visited));
        if (!compCheck.available) {
          const compName = rawItemById.get(comp.component_item_id)?.name ?? 'component';
          return { available: false, reason: `Component unavailable (${compName})` };
        }
      }

      const slots = slotsByComboId.get(itemId) ?? [];
      for (const slot of slots) {
        const chs = choicesBySlotId.get(slot.id) ?? [];
        if (chs.length > 0 && !chs.some((c) => isItemAvailable(c.item_id, new Set(visited)).available)) {
          return { available: false, reason: `All choices sold out in "${slot.title}"` };
        }
      }
    }
    return { available: true, reason: null };
  }

  const partialItems: MenuItemView[] = itemRes.rows.map((r) => {
    const swiggyPricePaise = r.swiggy_price_paise !== null ? Number(r.swiggy_price_paise) : null;
    const zomatoPricePaise = r.zomato_price_paise !== null ? Number(r.zomato_price_paise) : null;
    const listedPartnerChannels: Array<'Swiggy' | 'Zomato'> = [];
    if (swiggyPricePaise !== null || r.swiggy_alias.trim() !== '') listedPartnerChannels.push('Swiggy');
    if (zomatoPricePaise !== null || r.zomato_alias.trim() !== '') listedPartnerChannels.push('Zomato');

    const avail = isItemAvailable(r.id);
    const comboComponents: MenuComboComponent[] = (comboRowsByItem.get(r.id) ?? []).map((c) => {
      const compRow = rawItemById.get(c.component_item_id);
      const compAvail = isItemAvailable(c.component_item_id);
      return {
        comboItemId: r.id,
        componentItemId: c.component_item_id,
        componentName: compRow?.name ?? 'Unknown item',
        quantity: c.quantity,
        componentAvailable: compAvail.available,
        componentArchived: Boolean(compRow?.is_archived),
      };
    });

    const comboSlots: MenuComboSlot[] = (slotsByComboId.get(r.id) ?? []).map((sl) => {
      const choices: MenuComboSlotChoice[] = (choicesBySlotId.get(sl.id) ?? []).map((ch) => {
        const target = rawItemById.get(ch.item_id);
        const chAvail = isItemAvailable(ch.item_id);
        return {
          id: ch.id,
          slotId: sl.id,
          itemId: ch.item_id,
          itemName: target?.name ?? 'Unknown item',
          dietary: target?.dietary ?? 'veg',
          regularPricePaise: target ? Number(target.walk_in_price_paise) : 0,
          extraPaise: ch.extra_paise,
          isDefault: ch.is_default,
          sortOrder: ch.sort_order,
          isAvailable: chAvail.available,
        };
      });
      return {
        id: sl.id,
        comboItemId: r.id,
        title: sl.title,
        quantity: sl.quantity,
        sortOrder: sl.sort_order,
        choices,
      };
    });

    const manualPartnerReminder =
      !avail.available && listedPartnerChannels.length > 0
        ? `Update ${listedPartnerChannels.join(' & ')} partner app(s) manually.`
        : null;

    return {
      id: r.id,
      categoryId: r.category_id,
      categoryName: categoryNameById.get(r.category_id) ?? 'Uncategorized',
      name: r.name,
      description: r.description,
      itemType: r.item_type,
      walkInPricePaise: Number(r.walk_in_price_paise),
      swiggyPricePaise,
      zomatoPricePaise,
      swiggyAlias: r.swiggy_alias,
      zomatoAlias: r.zomato_alias,
      photoStorageId: r.photo_storage_id,
      photoUrl: r.photo_url ?? '',
      dietary: r.dietary ?? 'veg',
      allergens: Array.isArray(r.allergens) ? r.allergens : [],
      pairRole: r.pair_role ?? 'main',
      showOnQr: r.show_on_qr ?? true,
      isNew: r.is_new ?? false,
      isSpecial: r.is_special ?? false,
      isRecommended: r.is_recommended ?? false,
      isComboPaused: r.is_combo_paused ?? false,
      isComboPinned: r.is_combo_pinned ?? false,
      sortOrder: r.sort_order ?? 0,
      availabilityMode: r.availability_mode,
      soldOutAt: r.sold_out_at,
      soldOutUntil: r.sold_out_until,
      isEffectivelyAvailable: avail.available,
      unavailableReason: avail.reason,
      listedPartnerChannels,
      manualPartnerReminder,
      isArchived: r.is_archived,
      archivedAt: r.archived_at,
      sizes: sizesByItem.get(r.id) ?? [],
      addonIds: addonIdsByItem.get(r.id) ?? [],
      comboComponents,
      comboSlots,
      regularTotalPaise: null,
    };
  });

  const itemById = new Map(partialItems.map((i) => [i.id, i]));
  const items: MenuItemView[] = partialItems.map((i) => ({
    ...i,
    regularTotalPaise: computeComboDefaultRegularPaise(i, itemById),
  }));

  const targetsByOffer = new Map<string, string[]>();
  for (const t of offerTargetRes?.rows ?? []) {
    const list = targetsByOffer.get(t.offer_id) ?? [];
    list.push(t.item_id);
    targetsByOffer.set(t.offer_id, list);
  }

  const offers: MenuOfferView[] = (offerRes?.rows ?? []).map((o) =>
    evaluateOfferAgainstMenu(
      {
        id: o.id,
        headline: o.headline,
        description: o.description,
        photoStorageId: o.photo_storage_id,
        photoUrl: o.photo_url,
        discountType: o.discount_type,
        discountValue: Number(o.discount_value),
        termsText: o.terms_text,
        targetItemIds: targetsByOffer.get(o.id) ?? [],
        startDate: o.start_date,
        endDate: o.end_date,
        startTimeIst: o.start_time_ist,
        endTimeIst: o.end_time_ist,
        sortOrder: o.sort_order,
        isPinned: o.is_pinned,
        isPaused: o.is_paused,
        isArchived: o.is_archived,
      },
      itemById,
      targetNow,
    ),
  );

  // Stage 3: Daily Rules, Lazy Daily Picks for Today + Tomorrow, and Festive Events
  const dailyRules: DailyPairingRule[] = (dailyRuleRes?.rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    slotRoles: Array.isArray(r.slot_roles) ? r.slot_roles : [],
    discountType: r.discount_type,
    discountValue: Number(r.discount_value),
    autoPublish: r.auto_publish,
    excludedItemIds: Array.isArray(r.excluded_item_ids) ? r.excluded_item_ids : [],
    isActive: r.is_active,
    sortOrder: r.sort_order,
  }));
  const ruleById = new Map(dailyRules.map((r) => [r.id, r]));

  const existingPickRows = dailyPickRes?.rows ?? [];
  const rawPicksById = new Map<string, typeof existingPickRows[number]>();
  for (const r of existingPickRows) {
    rawPicksById.set(r.id, r);
  }

  // Lazy generation for missing rule x {todayIst, tomorrowIst} (never overwrites existing/manual picks!)
  if (stage3Applied) {
    const recentItemIdsForToday = new Set(
      existingPickRows
        .filter((p) => p.business_date < todayIst && p.status === 'published')
        .flatMap((p) => (Array.isArray(p.components_json) ? p.components_json.map((c) => c.itemId) : [])),
    );

    const insertQueue: Array<{ dateStr: string; draft: NonNullable<ReturnType<typeof buildDailyPickDraft>> }> = [];
    for (const dateStr of [todayIst, tomorrowIst]) {
      const recentSet = new Set(recentItemIdsForToday);
      if (dateStr === tomorrowIst) {
        // Avoid repeating today's picks tomorrow too!
        for (const p of existingPickRows.filter((x) => x.business_date === todayIst)) {
          for (const c of p.components_json ?? []) recentSet.add(c.itemId);
        }
      }
      for (const rule of dailyRules) {
        if (!rule.isActive) continue;
        const expectedId = `dp-${dateStr}-${rule.id}`;
        if (rawPicksById.has(expectedId)) continue;
        const draft = buildDailyPickDraft({ rule, businessDate: dateStr, items, recentItemIds: recentSet });
        if (draft) {
          insertQueue.push({ dateStr, draft });
          rawPicksById.set(draft.id, {
            id: draft.id,
            rule_id: draft.ruleId,
            business_date: dateStr,
            name: draft.name,
            description: draft.description,
            components_json: draft.components,
            selling_price_paise: String(draft.sellingPricePaise),
            status: draft.status,
            is_manual_edited: draft.isManualEdited,
            is_pinned: draft.isPinned,
            featured_in_offers: draft.featuredInOffers,
            offer_terms: draft.offerTerms,
          });
        }
      }
    }

    for (const { draft } of insertQueue) {
      await pool.query(
        `INSERT INTO menu_daily_picks
           (id, rule_id, business_date, name, description, components_json, selling_price_paise,
            status, is_manual_edited, is_pinned, featured_in_offers, offer_terms)
         VALUES ($1, $2, $3::date, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO NOTHING`,
        [
          draft.id,
          draft.ruleId,
          draft.businessDate,
          draft.name,
          draft.description,
          JSON.stringify(draft.components),
          draft.sellingPricePaise,
          draft.status,
          draft.isManualEdited,
          draft.isPinned,
          draft.featuredInOffers,
          draft.offerTerms,
        ],
      );
    }
  }

  const allPicksResolved: DailyPickView[] = Array.from(rawPicksById.values()).map((r) =>
    resolveDailyPickLive(
      {
        id: r.id,
        ruleId: r.rule_id,
        businessDate: r.business_date,
        name: r.name,
        description: r.description,
        components: Array.isArray(r.components_json) ? r.components_json : [],
        sellingPricePaise: Number(r.selling_price_paise),
        status: r.status,
        isManualEdited: r.is_manual_edited,
        isPinned: r.is_pinned,
        featuredInOffers: r.featured_in_offers,
        offerTerms: r.offer_terms,
      },
      itemById,
      r.rule_id ? ruleById.get(r.rule_id) : null,
    ),
  );

  const todayDailyPicks = allPicksResolved.filter((p) => p.businessDate === todayIst);
  const tomorrowDailyPicks = allPicksResolved.filter((p) => p.businessDate === tomorrowIst);

  const festiveEvents: FestiveEventView[] = (festiveRes?.rows ?? []).map((f) => {
    const partial: FestiveEventView = {
      id: f.id,
      title: f.title,
      bannerHeadline: f.banner_headline,
      bannerSubtitle: f.banner_subtitle,
      mascotGreeting: f.mascot_greeting,
      offerTerms: f.offer_terms,
      photoUrl: f.photo_url,
      startDate: f.start_date,
      endDate: f.end_date,
      startTimeIst: f.start_time_ist,
      endTimeIst: f.end_time_ist,
      priority: f.priority,
      featuredItemIds: Array.isArray(f.featured_item_ids) ? f.featured_item_ids : [],
      discountType: f.discount_type,
      discountValue: Number(f.discount_value),
      isPaused: f.is_paused,
      isActiveNow: false,
    };
    partial.isActiveNow = isFestivalActiveAt(partial, targetNow);
    return partial;
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    stage2Applied,
    stage3Applied,
    storageConfigured,
    categories,
    addons,
    items,
    offers,
    dailyRules,
    todayDailyPicks,
    tomorrowDailyPicks,
    festiveEvents,
  };
}

export async function upsertCategory(
  pool: Pool,
  input: {
    id?: string;
    name: string;
    subtitle?: string;
    sortOrder?: number;
    isPublished?: boolean;
    isArchived?: boolean;
  },
): Promise<string> {
  const id = input.id?.trim() || `cat-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required.');

  const hasStage2 = await tableExists(pool, 'menu_offers');
  if (hasStage2) {
    await pool.query(
      `INSERT INTO menu_categories (id, name, subtitle, sort_order, is_published, is_archived, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         subtitle = EXCLUDED.subtitle,
         sort_order = EXCLUDED.sort_order,
         is_published = EXCLUDED.is_published,
         is_archived = EXCLUDED.is_archived,
         updated_at = NOW()`,
      [
        id,
        name,
        input.subtitle?.trim() ?? '',
        input.sortOrder ?? 0,
        input.isPublished ?? true,
        Boolean(input.isArchived),
      ],
    );
  } else {
    await pool.query(
      `INSERT INTO menu_categories (id, name, sort_order, is_archived, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         sort_order = EXCLUDED.sort_order,
         is_archived = EXCLUDED.is_archived,
         updated_at = NOW()`,
      [id, name, input.sortOrder ?? 0, Boolean(input.isArchived)],
    );
  }
  return id;
}

export async function reorderCategories(pool: Pool, orderedIds: string[]): Promise<void> {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error('Provide ordered category ids.');
  }
  await pool.query('BEGIN');
  try {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await pool.query(
        'UPDATE menu_categories SET sort_order = $1, updated_at = NOW() WHERE id = $2',
        [i + 1, orderedIds[i]],
      );
    }
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

export async function upsertAddon(
  pool: Pool,
  input: { id?: string; name: string; pricePaise: number; isAvailable?: boolean; isArchived?: boolean },
): Promise<string> {
  const id = input.id?.trim() || `addon-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Add-on name is required.');
  if (!Number.isInteger(input.pricePaise) || input.pricePaise < 0) {
    throw new Error('Add-on price must be a non-negative integer in paise.');
  }

  await pool.query(
    `INSERT INTO menu_addons (id, name, price_paise, is_available, is_archived)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       price_paise = EXCLUDED.price_paise,
       is_available = EXCLUDED.is_available,
       is_archived = EXCLUDED.is_archived`,
    [id, name, input.pricePaise, input.isAvailable ?? true, Boolean(input.isArchived)],
  );
  return id;
}

export interface UpsertComboSlotInput {
  id?: string;
  title: string;
  quantity?: number;
  choices: Array<{
    id?: string;
    itemId: string;
    extraPaise: number;
    isDefault?: boolean;
  }>;
}

async function assertNoComboCycle(
  pool: Pool,
  comboItemId: string,
  referencedItemIds: string[],
): Promise<void> {
  for (const refId of referencedItemIds) {
    if (refId === comboItemId) {
      throw new Error('A combo cannot include itself.');
    }
  }

  const allCombos = await pool.query<{ combo_item_id: string; component_item_id: string }>(
    'SELECT combo_item_id, component_item_id FROM menu_combo_components',
  );
  const adj = new Map<string, string[]>();
  for (const row of allCombos.rows) {
    if (row.combo_item_id === comboItemId) continue;
    const list = adj.get(row.combo_item_id) ?? [];
    list.push(row.component_item_id);
    adj.set(row.combo_item_id, list);
  }
  adj.set(comboItemId, referencedItemIds);

  const stack = [...(adj.get(comboItemId) ?? [])];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === comboItemId) {
      throw new Error('Circular combo dependency detected.');
    }
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of adj.get(curr) ?? []) {
      stack.push(next);
    }
  }
}

export interface UpsertItemInput {
  id?: string;
  categoryId: string;
  name: string;
  description?: string;
  itemType: MenuItemType;
  walkInPricePaise: number;
  swiggyPricePaise: number | null;
  zomatoPricePaise: number | null;
  swiggyAlias?: string;
  zomatoAlias?: string;
  photoUrl?: string;
  dietary?: DietaryType;
  allergens?: string[];
  pairRole?: PairRole;
  showOnQr?: boolean;
  isNew?: boolean;
  isSpecial?: boolean;
  isRecommended?: boolean;
  isComboPaused?: boolean;
  isComboPinned?: boolean;
  sortOrder?: number;
  sizes?: Array<{
    id?: string;
    label: string;
    walkInPricePaise: number;
    swiggyPricePaise: number | null;
    zomatoPricePaise: number | null;
    sortOrder?: number;
  }>;
  addonIds?: string[];
  comboComponents?: Array<{ componentItemId: string; quantity: number }>;
  comboSlots?: UpsertComboSlotInput[];
}

export async function upsertMenuItem(pool: Pool, input: UpsertItemInput): Promise<string> {
  const id = input.id?.trim() || `item-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Item name is required.');
  if (!Number.isInteger(input.walkInPricePaise) || input.walkInPricePaise < 0) {
    throw new Error('Walk-in price must be a non-negative integer in paise.');
  }

  const dietary: DietaryType =
    input.dietary === 'egg' || input.dietary === 'non_veg' ? input.dietary : 'veg';
  const validRoles: PairRole[] = ['main', 'drink', 'side', 'dessert', 'shareable', 'other'];
  const pairRole: PairRole = input.pairRole && validRoles.includes(input.pairRole) ? input.pairRole : 'main';
  const allergens = Array.isArray(input.allergens)
    ? Array.from(new Set(input.allergens.map((a) => String(a).trim().toLowerCase()).filter(Boolean)))
    : [];

  if (input.itemType === 'combo') {
    for (const c of input.comboComponents ?? []) {
      if (!Number.isInteger(c.quantity) || c.quantity <= 0) {
        throw new Error('Combo component quantity must be a positive integer.');
      }
    }
    const referenced = [
      ...(input.comboComponents ?? []).map((c) => c.componentItemId),
      ...(input.comboSlots ?? []).flatMap((s) => s.choices.map((ch) => ch.itemId)),
    ];
    await assertNoComboCycle(pool, id, referenced);
  }

  const [stage2, stage3] = await Promise.all([
    tableExists(pool, 'menu_offers'),
    tableExists(pool, 'menu_festive_events'),
  ]);

  await pool.query('BEGIN');
  try {
    if (stage3) {
      await pool.query(
        `INSERT INTO menu_items (
           id, category_id, name, description, item_type,
           walk_in_price_paise, swiggy_price_paise, zomato_price_paise,
           swiggy_alias, zomato_alias,
           photo_url, dietary, allergens, pair_role, show_on_qr, is_new, is_special, is_recommended,
           is_combo_paused, is_combo_pinned, sort_order, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17, $18, $19, $20, $21, NOW())
         ON CONFLICT (id) DO UPDATE SET
           category_id = EXCLUDED.category_id,
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           item_type = EXCLUDED.item_type,
           walk_in_price_paise = EXCLUDED.walk_in_price_paise,
           swiggy_price_paise = EXCLUDED.swiggy_price_paise,
           zomato_price_paise = EXCLUDED.zomato_price_paise,
           swiggy_alias = EXCLUDED.swiggy_alias,
           zomato_alias = EXCLUDED.zomato_alias,
           photo_url = EXCLUDED.photo_url,
           dietary = EXCLUDED.dietary,
           allergens = EXCLUDED.allergens,
           pair_role = EXCLUDED.pair_role,
           show_on_qr = EXCLUDED.show_on_qr,
           is_new = EXCLUDED.is_new,
           is_special = EXCLUDED.is_special,
           is_recommended = EXCLUDED.is_recommended,
           is_combo_paused = EXCLUDED.is_combo_paused,
           is_combo_pinned = EXCLUDED.is_combo_pinned,
           sort_order = EXCLUDED.sort_order,
           updated_at = NOW()`,
        [
          id,
          input.categoryId,
          name,
          input.description?.trim() ?? '',
          input.itemType,
          input.walkInPricePaise,
          input.swiggyPricePaise,
          input.zomatoPricePaise,
          input.swiggyAlias?.trim() ?? '',
          input.zomatoAlias?.trim() ?? '',
          input.photoUrl?.trim() ?? '',
          dietary,
          JSON.stringify(allergens),
          pairRole,
          input.showOnQr ?? true,
          Boolean(input.isNew),
          Boolean(input.isSpecial),
          Boolean(input.isRecommended),
          Boolean(input.isComboPaused),
          Boolean(input.isComboPinned),
          input.sortOrder ?? 0,
        ],
      );
    } else if (stage2) {
      await pool.query(
        `INSERT INTO menu_items (
           id, category_id, name, description, item_type,
           walk_in_price_paise, swiggy_price_paise, zomato_price_paise,
           swiggy_alias, zomato_alias,
           photo_url, dietary, show_on_qr, is_new, is_special, is_recommended,
           is_combo_paused, is_combo_pinned, sort_order, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, NOW())
         ON CONFLICT (id) DO UPDATE SET
           category_id = EXCLUDED.category_id,
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           item_type = EXCLUDED.item_type,
           walk_in_price_paise = EXCLUDED.walk_in_price_paise,
           swiggy_price_paise = EXCLUDED.swiggy_price_paise,
           zomato_price_paise = EXCLUDED.zomato_price_paise,
           swiggy_alias = EXCLUDED.swiggy_alias,
           zomato_alias = EXCLUDED.zomato_alias,
           photo_url = EXCLUDED.photo_url,
           dietary = EXCLUDED.dietary,
           show_on_qr = EXCLUDED.show_on_qr,
           is_new = EXCLUDED.is_new,
           is_special = EXCLUDED.is_special,
           is_recommended = EXCLUDED.is_recommended,
           is_combo_paused = EXCLUDED.is_combo_paused,
           is_combo_pinned = EXCLUDED.is_combo_pinned,
           sort_order = EXCLUDED.sort_order,
           updated_at = NOW()`,
        [
          id,
          input.categoryId,
          name,
          input.description?.trim() ?? '',
          input.itemType,
          input.walkInPricePaise,
          input.swiggyPricePaise,
          input.zomatoPricePaise,
          input.swiggyAlias?.trim() ?? '',
          input.zomatoAlias?.trim() ?? '',
          input.photoUrl?.trim() ?? '',
          dietary,
          input.showOnQr ?? true,
          Boolean(input.isNew),
          Boolean(input.isSpecial),
          Boolean(input.isRecommended),
          Boolean(input.isComboPaused),
          Boolean(input.isComboPinned),
          input.sortOrder ?? 0,
        ],
      );
    } else {
      await pool.query(
        `INSERT INTO menu_items (
           id, category_id, name, description, item_type,
           walk_in_price_paise, swiggy_price_paise, zomato_price_paise,
           swiggy_alias, zomato_alias, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           category_id = EXCLUDED.category_id,
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           item_type = EXCLUDED.item_type,
           walk_in_price_paise = EXCLUDED.walk_in_price_paise,
           swiggy_price_paise = EXCLUDED.swiggy_price_paise,
           zomato_price_paise = EXCLUDED.zomato_price_paise,
           swiggy_alias = EXCLUDED.swiggy_alias,
           zomato_alias = EXCLUDED.zomato_alias,
           updated_at = NOW()`,
        [
          id,
          input.categoryId,
          name,
          input.description?.trim() ?? '',
          input.itemType,
          input.walkInPricePaise,
          input.swiggyPricePaise,
          input.zomatoPricePaise,
          input.swiggyAlias?.trim() ?? '',
          input.zomatoAlias?.trim() ?? '',
        ],
      );
    }

    if (Array.isArray(input.sizes)) {
      await pool.query('DELETE FROM menu_item_sizes WHERE item_id = $1', [id]);
      for (let idx = 0; idx < input.sizes.length; idx += 1) {
        const s = input.sizes[idx];
        const sizeLabel = s.label.trim();
        if (!sizeLabel) continue;
        await pool.query(
          `INSERT INTO menu_item_sizes (
             id, item_id, label, walk_in_price_paise, swiggy_price_paise, zomato_price_paise, sort_order
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            s.id?.trim() || `size-${randomUUID()}`,
            id,
            sizeLabel,
            s.walkInPricePaise,
            s.swiggyPricePaise,
            s.zomatoPricePaise,
            s.sortOrder ?? idx,
          ],
        );
      }
    }

    if (Array.isArray(input.addonIds)) {
      await pool.query('DELETE FROM menu_item_addons WHERE item_id = $1', [id]);
      for (const addonId of input.addonIds) {
        await pool.query(
          `INSERT INTO menu_item_addons (item_id, addon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [id, addonId],
        );
      }
    }

    if (input.itemType === 'combo' && Array.isArray(input.comboComponents)) {
      await pool.query('DELETE FROM menu_combo_components WHERE combo_item_id = $1', [id]);
      for (const comp of input.comboComponents) {
        await pool.query(
          `INSERT INTO menu_combo_components (combo_item_id, component_item_id, quantity)
           VALUES ($1, $2, $3)`,
          [id, comp.componentItemId, comp.quantity],
        );
      }
    } else if (input.itemType === 'standard') {
      await pool.query('DELETE FROM menu_combo_components WHERE combo_item_id = $1', [id]);
    }

    if (stage2) {
      await pool.query('DELETE FROM menu_combo_slots WHERE combo_item_id = $1', [id]);
      if (input.itemType === 'combo' && Array.isArray(input.comboSlots)) {
        for (let sIdx = 0; sIdx < input.comboSlots.length; sIdx += 1) {
          const sl = input.comboSlots[sIdx];
          const slTitle = sl.title.trim();
          if (!slTitle || sl.choices.length === 0) continue;
          const slotId = `slot-${randomUUID()}`;
          await pool.query(
            `INSERT INTO menu_combo_slots (id, combo_item_id, title, quantity, sort_order)
             VALUES ($1, $2, $3, $4, $5)`,
            [slotId, id, slTitle, Math.max(1, Math.round(sl.quantity ?? 1)), sIdx],
          );

          const hasDefault = sl.choices.some((c) => c.isDefault);
          for (let cIdx = 0; cIdx < sl.choices.length; cIdx += 1) {
            const ch = sl.choices[cIdx];
            const extraPaise = Math.round(Number(ch.extraPaise) || 0);
            await pool.query(
              `INSERT INTO menu_combo_slot_choices (id, slot_id, item_id, extra_paise, is_default, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [
                `choice-${randomUUID()}`,
                slotId,
                ch.itemId,
                extraPaise,
                hasDefault ? Boolean(ch.isDefault) : cIdx === 0,
                cIdx,
              ],
            );
          }
        }
      }
    }

    await pool.query('COMMIT');
    return id;
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

export async function duplicateMenuCombo(pool: Pool, sourceItemId: string): Promise<string> {
  const data = await getMenuData(pool);
  const src = data.items.find((i) => i.id === sourceItemId && i.itemType === 'combo');
  if (!src) throw new Error('Combo not found.');

  return upsertMenuItem(pool, {
    categoryId: src.categoryId,
    name: `${src.name} (Copy)`,
    description: src.description,
    itemType: 'combo',
    walkInPricePaise: src.walkInPricePaise,
    swiggyPricePaise: src.swiggyPricePaise,
    zomatoPricePaise: src.zomatoPricePaise,
    swiggyAlias: src.swiggyAlias,
    zomatoAlias: src.zomatoAlias,
    photoUrl: src.photoUrl,
    dietary: src.dietary,
    allergens: src.allergens,
    pairRole: src.pairRole,
    showOnQr: src.showOnQr,
    isNew: src.isNew,
    isSpecial: src.isSpecial,
    isRecommended: src.isRecommended,
    isComboPaused: true,
    isComboPinned: false,
    sortOrder: src.sortOrder + 1,
    addonIds: src.addonIds,
    comboComponents: src.comboComponents.map((c) => ({
      componentItemId: c.componentItemId,
      quantity: c.quantity,
    })),
    comboSlots: src.comboSlots.map((s) => ({
      title: s.title,
      quantity: s.quantity,
      choices: s.choices.map((ch) => ({
        itemId: ch.itemId,
        extraPaise: ch.extraPaise,
        isDefault: ch.isDefault,
      })),
    })),
  });
}

export async function setComboState(
  pool: Pool,
  itemId: string,
  state: { isPaused?: boolean; isPinned?: boolean },
): Promise<void> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (state.isPaused !== undefined) {
    vals.push(Boolean(state.isPaused));
    sets.push(`is_combo_paused = $${vals.length}`);
  }
  if (state.isPinned !== undefined) {
    vals.push(Boolean(state.isPinned));
    sets.push(`is_combo_pinned = $${vals.length}`);
  }
  if (sets.length === 0) return;
  vals.push(itemId);
  await pool.query(
    `UPDATE menu_items SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length}`,
    vals,
  );
}

export async function setItemAvailability(
  pool: Pool,
  itemId: string,
  newMode: AvailabilityMode,
  soldOutUntilIso: string | null,
): Promise<void> {
  if (newMode === 'sold_out_until' && !soldOutUntilIso) {
    throw new Error('Select a valid IST date/time for timed sellout.');
  }

  await pool.query('BEGIN');
  try {
    const existing = await pool.query<{ availability_mode: string }>(
      'SELECT availability_mode FROM menu_items WHERE id = $1',
      [itemId],
    );
    const prevMode = existing.rows[0]?.availability_mode;
    if (!prevMode) throw new Error('Menu item not found.');

    const soldOutAt = newMode === 'in_stock' ? null : new Date().toISOString();
    const soldOutUntil = newMode === 'sold_out_until' ? soldOutUntilIso : null;

    await pool.query(
      `UPDATE menu_items
       SET availability_mode = $1, sold_out_at = $2, sold_out_until = $3, updated_at = NOW()
       WHERE id = $4`,
      [newMode, soldOutAt, soldOutUntil, itemId],
    );

    await pool.query(
      `INSERT INTO menu_availability_events (id, item_id, previous_mode, new_mode, sold_out_until)
       VALUES ($1, $2, $3, $4, $5)`,
      [`avail-${randomUUID()}`, itemId, prevMode, newMode, soldOutUntil],
    );

    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

export async function setItemArchived(pool: Pool, itemId: string, archived: boolean): Promise<void> {
  const res = await pool.query(
    `UPDATE menu_items
     SET is_archived = $1, archived_at = $2, updated_at = NOW()
     WHERE id = $3`,
    [archived, archived ? new Date().toISOString() : null, itemId],
  );
  if (res.rowCount === 0) throw new Error('Menu item not found.');
}

export interface UpsertOfferInput {
  id?: string;
  headline: string;
  description?: string;
  photoUrl?: string;
  discountType: OfferDiscountType;
  discountValue: number;
  termsText?: string;
  targetItemIds: string[];
  startDate?: string | null;
  endDate?: string | null;
  startTimeIst?: string | null;
  endTimeIst?: string | null;
  sortOrder?: number;
  isPinned?: boolean;
  isPaused?: boolean;
  isArchived?: boolean;
}

export async function upsertOffer(pool: Pool, input: UpsertOfferInput): Promise<string> {
  const id = input.id?.trim() || `offer-${randomUUID()}`;
  const headline = input.headline.trim();
  if (!headline) throw new Error('Offer headline is required.');
  if (!['fixed_price', 'percent', 'flat'].includes(input.discountType)) {
    throw new Error('Invalid discount type.');
  }
  const discountValue = Math.round(Number(input.discountValue));
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    throw new Error('Discount value must be 0 or greater.');
  }
  if (input.discountType === 'percent' && (discountValue <= 0 || discountValue > 99)) {
    throw new Error('Percentage discount must be between 1 and 99.');
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new Error('Offer end date must be on or after start date.');
  }

  await pool.query('BEGIN');
  try {
    await pool.query(
      `INSERT INTO menu_offers (
         id, headline, description, photo_url, discount_type, discount_value,
         terms_text, start_date, end_date, start_time_ist, end_time_ist,
         sort_order, is_pinned, is_paused, is_archived, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10::time, $11::time, $12, $13, $14, $15, NOW())
       ON CONFLICT (id) DO UPDATE SET
         headline = EXCLUDED.headline,
         description = EXCLUDED.description,
         photo_url = EXCLUDED.photo_url,
         discount_type = EXCLUDED.discount_type,
         discount_value = EXCLUDED.discount_value,
         terms_text = EXCLUDED.terms_text,
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         start_time_ist = EXCLUDED.start_time_ist,
         end_time_ist = EXCLUDED.end_time_ist,
         sort_order = EXCLUDED.sort_order,
         is_pinned = EXCLUDED.is_pinned,
         is_paused = EXCLUDED.is_paused,
         is_archived = EXCLUDED.is_archived,
         updated_at = NOW()`,
      [
        id,
        headline,
        input.description?.trim() ?? '',
        input.photoUrl?.trim() ?? '',
        input.discountType,
        discountValue,
        input.termsText?.trim() ?? '',
        input.startDate || null,
        input.endDate || null,
        input.startTimeIst || null,
        input.endTimeIst || null,
        input.sortOrder ?? 0,
        Boolean(input.isPinned),
        Boolean(input.isPaused),
        Boolean(input.isArchived),
      ],
    );

    await pool.query('DELETE FROM menu_offer_targets WHERE offer_id = $1', [id]);
    for (const targetId of Array.from(new Set(input.targetItemIds ?? []))) {
      await pool.query(
        'INSERT INTO menu_offer_targets (offer_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [id, targetId],
      );
    }

    await pool.query('COMMIT');
    return id;
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

export async function setOfferState(
  pool: Pool,
  offerId: string,
  state: { isPinned?: boolean; isPaused?: boolean; isArchived?: boolean },
): Promise<void> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (state.isPinned !== undefined) {
    vals.push(Boolean(state.isPinned));
    sets.push(`is_pinned = $${vals.length}`);
  }
  if (state.isPaused !== undefined) {
    vals.push(Boolean(state.isPaused));
    sets.push(`is_paused = $${vals.length}`);
  }
  if (state.isArchived !== undefined) {
    vals.push(Boolean(state.isArchived));
    sets.push(`is_archived = $${vals.length}`);
  }
  if (sets.length === 0) return;
  vals.push(offerId);
  await pool.query(
    `UPDATE menu_offers SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length}`,
    vals,
  );
}

export async function reorderOffers(pool: Pool, orderedIds: string[]): Promise<void> {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error('Provide ordered offer ids.');
  }
  await pool.query('BEGIN');
  try {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await pool.query('UPDATE menu_offers SET sort_order = $1, updated_at = NOW() WHERE id = $2', [
        i + 1,
        orderedIds[i],
      ]);
    }
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

// Stage 3: Daily Pairing Rules & Picks + Festive Calendar CRUD
export async function upsertDailyRule(
  pool: Pool,
  input: {
    id?: string;
    name: string;
    slotRoles: DailyRuleSlot[];
    discountType: DailyRuleDiscountType;
    discountValue: number;
    autoPublish?: boolean;
    excludedItemIds?: string[];
    isActive?: boolean;
    sortOrder?: number;
  },
): Promise<string> {
  const id = input.id?.trim() || `rule-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Pairing rule name is required.');
  if (!Array.isArray(input.slotRoles) || input.slotRoles.length === 0) {
    throw new Error('Select at least one pairing slot.');
  }
  const discountValue = Math.round(Number(input.discountValue) || 0);
  if (discountValue < 0) throw new Error('Discount cannot be negative.');

  await pool.query(
    `INSERT INTO menu_daily_rules (
       id, name, slot_roles, discount_type, discount_value,
       auto_publish, excluded_item_ids, is_active, sort_order, updated_at
     )
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7::jsonb, $8, $9, NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       slot_roles = EXCLUDED.slot_roles,
       discount_type = EXCLUDED.discount_type,
       discount_value = EXCLUDED.discount_value,
       auto_publish = EXCLUDED.auto_publish,
       excluded_item_ids = EXCLUDED.excluded_item_ids,
       is_active = EXCLUDED.is_active,
       sort_order = EXCLUDED.sort_order,
       updated_at = NOW()`,
    [
      id,
      name,
      JSON.stringify(input.slotRoles),
      input.discountType,
      discountValue,
      Boolean(input.autoPublish),
      JSON.stringify(input.excludedItemIds ?? []),
      input.isActive ?? true,
      input.sortOrder ?? 0,
    ],
  );
  return id;
}

export async function updateDailyPickManual(
  pool: Pool,
  input: {
    id: string;
    name: string;
    description?: string;
    components: DailyPickComponent[];
    sellingPricePaise: number;
    status?: DailyPickStatus;
    isPinned?: boolean;
    featuredInOffers?: boolean;
    offerTerms?: string;
  },
): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new Error('Pick name is required.');
  if (!Number.isInteger(input.sellingPricePaise) || input.sellingPricePaise < 0) {
    throw new Error('Selling price must be non-negative integer paise.');
  }
  if (!Array.isArray(input.components) || input.components.length === 0) {
    throw new Error('Include at least one component.');
  }

  await pool.query(
    `UPDATE menu_daily_picks
     SET name = $1,
         description = $2,
         components_json = $3::jsonb,
         selling_price_paise = $4,
         status = COALESCE($5, status),
         is_pinned = COALESCE($6, is_pinned),
         featured_in_offers = COALESCE($7, featured_in_offers),
         offer_terms = COALESCE($8, offer_terms),
         is_manual_edited = TRUE,
         updated_at = NOW()
     WHERE id = $9`,
    [
      name,
      input.description?.trim() ?? '',
      JSON.stringify(input.components),
      input.sellingPricePaise,
      input.status ?? null,
      input.isPinned ?? null,
      input.featuredInOffers ?? null,
      input.offerTerms?.trim() ?? null,
      input.id,
    ],
  );
}

export async function setDailyPickState(
  pool: Pool,
  pickId: string,
  state: { status?: DailyPickStatus; isPinned?: boolean; featuredInOffers?: boolean },
): Promise<void> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (state.status !== undefined) {
    vals.push(state.status);
    sets.push(`status = $${vals.length}`);
  }
  if (state.isPinned !== undefined) {
    vals.push(Boolean(state.isPinned));
    sets.push(`is_pinned = $${vals.length}`);
  }
  if (state.featuredInOffers !== undefined) {
    vals.push(Boolean(state.featuredInOffers));
    sets.push(`featured_in_offers = $${vals.length}`);
  }
  if (sets.length === 0) return;
  vals.push(pickId);
  await pool.query(
    `UPDATE menu_daily_picks SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length}`,
    vals,
  );
}

export async function regenerateDailyPicks(pool: Pool, businessDate: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
    throw new Error('Invalid date format.');
  }
  // Delete only un-edited, non-dismissed, non-published picks for that date, then re-seed via getMenuData
  await pool.query(
    `DELETE FROM menu_daily_picks
     WHERE business_date = $1::date
       AND is_manual_edited = FALSE
       AND status = 'pending'`,
    [businessDate],
  );
  await getMenuData(pool, parseIstDateTimeInput(businessDate));
}

export async function upsertFestiveEvent(
  pool: Pool,
  input: {
    id?: string;
    title: string;
    bannerHeadline: string;
    bannerSubtitle?: string;
    mascotGreeting?: string;
    offerTerms?: string;
    photoUrl?: string;
    startDate: string;
    endDate: string;
    startTimeIst?: string | null;
    endTimeIst?: string | null;
    priority?: number;
    featuredItemIds?: string[];
    discountType?: 'none' | OfferDiscountType;
    discountValue?: number;
    isPaused?: boolean;
  },
): Promise<string> {
  const id = input.id?.trim() || `fest-${randomUUID()}`;
  const title = input.title.trim();
  const bannerHeadline = input.bannerHeadline.trim();
  if (!title || !bannerHeadline) {
    throw new Error('Festival title and banner headline are required.');
  }
  if (!input.startDate || !input.endDate || input.endDate < input.startDate) {
    throw new Error('End date must be on or after start date.');
  }
  const discountType = input.discountType ?? 'none';
  const discountValue = Math.round(Number(input.discountValue) || 0);

  await pool.query(
    `INSERT INTO menu_festive_events (
       id, title, banner_headline, banner_subtitle, mascot_greeting,
       offer_terms, photo_url, start_date, end_date, start_time_ist, end_time_ist,
       priority, featured_item_ids, discount_type, discount_value, is_paused, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10::time, $11::time, $12, $13::jsonb, $14, $15, $16, NOW())
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       banner_headline = EXCLUDED.banner_headline,
       banner_subtitle = EXCLUDED.banner_subtitle,
       mascot_greeting = EXCLUDED.mascot_greeting,
       offer_terms = EXCLUDED.offer_terms,
       photo_url = EXCLUDED.photo_url,
       start_date = EXCLUDED.start_date,
       end_date = EXCLUDED.end_date,
       start_time_ist = EXCLUDED.start_time_ist,
       end_time_ist = EXCLUDED.end_time_ist,
       priority = EXCLUDED.priority,
       featured_item_ids = EXCLUDED.featured_item_ids,
       discount_type = EXCLUDED.discount_type,
       discount_value = EXCLUDED.discount_value,
       is_paused = EXCLUDED.is_paused,
       updated_at = NOW()`,
    [
      id,
      title,
      bannerHeadline,
      input.bannerSubtitle?.trim() ?? '',
      input.mascotGreeting?.trim() ?? '',
      input.offerTerms?.trim() ?? '',
      input.photoUrl?.trim() ?? '',
      input.startDate,
      input.endDate,
      input.startTimeIst || null,
      input.endTimeIst || null,
      Math.round(Number(input.priority) || 10),
      JSON.stringify(input.featuredItemIds ?? []),
      discountType,
      discountValue,
      Boolean(input.isPaused),
    ],
  );
  return id;
}

export async function setFestivePaused(pool: Pool, id: string, isPaused: boolean): Promise<void> {
  await pool.query(
    'UPDATE menu_festive_events SET is_paused = $1, updated_at = NOW() WHERE id = $2',
    [Boolean(isPaused), id],
  );
}

export async function deleteFestiveEvent(pool: Pool, id: string): Promise<void> {
  await pool.query('DELETE FROM menu_festive_events WHERE id = $1', [id]);
}
