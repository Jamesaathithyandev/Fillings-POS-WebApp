import { env as cfEnv } from 'cloudflare:workers';
import {
  resolveCanonicalCategorySlug,
  resolvePlannedCategoryMeta,
} from './slugs';
import type {
  PublicDailyPick,
  PublicFestivalBanner,
  PublicMenuAddon,
  PublicMenuCategory,
  PublicMenuItem,
  PublicMenuOffer,
  PublicMenuSize,
  StorefrontCatalog,
} from './seo';

interface RuntimeSupabaseConfig {
  url: string;
  key: string;
  bucket: string;
  excludeDemo: boolean | null;
}

function readRuntimeVar(name: string): string | undefined {
  try {
    const record = cfEnv as unknown as Record<string, unknown> | undefined;
    const cfVal = record?.[name];
    if (typeof cfVal === 'string' && cfVal.trim()) return cfVal.trim();
  } catch {
    // Fallback outside workerd runtime
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  const viteVal = metaEnv?.[name];
  if (typeof viteVal === 'string' && viteVal.trim()) return viteVal.trim();
  const procVal =
    typeof globalThis !== 'undefined' &&
    'process' in globalThis &&
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
  if (typeof procVal === 'string' && procVal.trim()) return procVal.trim();
  return undefined;
}

export function getSupabaseConfig(): RuntimeSupabaseConfig | null {
  const url = readRuntimeVar('SUPABASE_URL')?.replace(/\/+$/, '');
  const serviceKey = readRuntimeVar('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = readRuntimeVar('SUPABASE_ANON_KEY');
  const key = serviceKey || anonKey;
  if (!url || !key) return null;

  const bucket = readRuntimeVar('SUPABASE_MENU_BUCKET') || 'menu-photos';
  const rawExcl = readRuntimeVar('EXCLUDE_DEMO_ITEMS')?.toLowerCase();
  const excludeDemo =
    rawExcl === 'true' ? true : rawExcl === 'false' ? false : null;

  return { url, key, bucket, excludeDemo };
}

function supabaseHeaders(key: string): HeadersInit {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
  };
}

async function querySupabaseTable<T>(
  cfg: RuntimeSupabaseConfig,
  pathAndQuery: string,
): Promise<{ ok: true; data: T[] } | { ok: false; status: number }> {
  try {
    const res = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
      headers: supabaseHeaders(cfg.key),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const json = (await res.json()) as unknown;
    return { ok: true, data: Array.isArray(json) ? (json as T[]) : [] };
  } catch {
    return { ok: false, status: 500 };
  }
}

function getIstDateTimeParts(now: Date = new Date()): { dateStr: string; timeStr: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const hour = map.get('hour') === '24' ? '00' : map.get('hour') ?? '00';
  return {
    dateStr: `${map.get('year')}-${map.get('month')}-${map.get('day')}`,
    timeStr: `${hour}:${map.get('minute') ?? '00'}:${map.get('second') ?? '00'}`,
  };
}

function normalizeTimeHms(t: string | null | undefined): string | null {
  if (!t) return null;
  const s = t.trim();
  if (!s) return null;
  return s.length === 5 ? `${s}:00` : s.slice(0, 8);
}

function isWindowActiveNow(
  params: {
    startDate: string | null;
    endDate: string | null;
    startTimeIst: string | null;
    endTimeIst: string | null;
  },
  now: Date,
): boolean {
  const { dateStr, timeStr } = getIstDateTimeParts(now);
  if (params.startDate && dateStr < params.startDate) return false;
  if (params.endDate && dateStr > params.endDate) return false;

  const startT = normalizeTimeHms(params.startTimeIst);
  const endT = normalizeTimeHms(params.endTimeIst);
  if (startT && endT) {
    if (startT <= endT) {
      if (timeStr < startT || timeStr > endT) return false;
    } else if (timeStr < startT && timeStr > endT) {
      return false;
    }
  } else if (startT && timeStr < startT) {
    return false;
  } else if (endT && timeStr > endT) {
    return false;
  }
  return true;
}

function resolvePhotoUrl(
  photoStorageId: string | null | undefined,
  photoUrl: string | null | undefined,
  fallback: string,
): string {
  if (photoStorageId && photoStorageId.trim()) {
    return `/media/${encodeURIComponent(photoStorageId.trim())}`;
  }
  const clean = photoUrl?.trim();
  if (clean && (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('/'))) {
    return clean;
  }
  return fallback;
}

interface RawCategoryRow {
  id: string;
  name: string;
  subtitle?: string | null;
  sort_order: number;
  is_published?: boolean;
  is_archived: boolean;
}

interface RawItemRow {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  item_type: 'standard' | 'combo';
  walk_in_price_paise: number | string;
  photo_storage_id: string | null;
  photo_url?: string | null;
  dietary?: 'veg' | 'egg' | 'non_veg';
  allergens?: string[] | null;
  show_on_qr?: boolean;
  is_new?: boolean;
  is_special?: boolean;
  is_recommended?: boolean;
  is_combo_paused?: boolean;
  sort_order?: number;
  availability_mode: 'in_stock' | 'sold_out_indefinite' | 'sold_out_until';
  sold_out_until: string | null;
  is_archived: boolean;
}

interface RawSizeRow {
  id: string;
  item_id: string;
  label: string;
  walk_in_price_paise: number | string;
  sort_order: number;
  is_archived: boolean;
}

interface RawAddonRow {
  id: string;
  name: string;
  price_paise: number | string;
  is_available: boolean;
  is_archived: boolean;
}

interface RawItemAddonRow {
  item_id: string;
  addon_id: string;
}

interface RawOfferRow {
  id: string;
  headline: string;
  description: string | null;
  photo_storage_id: string | null;
  photo_url: string | null;
  discount_type: 'fixed_price' | 'percent' | 'flat';
  discount_value: number | string;
  terms_text: string | null;
  start_date: string | null;
  end_date: string | null;
  start_time_ist: string | null;
  end_time_ist: string | null;
  sort_order: number;
  is_pinned: boolean;
  is_paused: boolean;
  is_archived: boolean;
}

interface RawOfferTargetRow {
  offer_id: string;
  item_id: string;
}

interface RawFestivalRow {
  id: string;
  title: string;
  banner_headline: string;
  banner_subtitle: string | null;
  offer_terms: string | null;
  photo_url: string | null;
  start_date: string;
  end_date: string;
  start_time_ist: string | null;
  end_time_ist: string | null;
  priority: number;
  is_paused: boolean;
}

interface RawDailyPickRow {
  id: string;
  business_date: string;
  name: string;
  description: string | null;
  selling_price_paise: number | string;
  status: string;
  featured_in_offers: boolean;
  offer_terms: string | null;
}

interface RawRuntimeFlagRow {
  key: string;
  value_json: { active?: boolean } | null;
}

interface CatalogCacheEntry {
  key: string;
  fetchedAtMs: number;
  data: StorefrontCatalog;
}

const CATALOG_FRESH_MS = 60_000;
const CATALOG_STALE_MS = 300_000;
let isolateCatalogCache: CatalogCacheEntry | null = null;
let inFlightCatalogPromise: Promise<StorefrontCatalog> | null = null;

export async function loadStorefrontCatalog(): Promise<StorefrontCatalog> {
  const cfg = getSupabaseConfig();
  const cacheKey = cfg ? `${cfg.url}::${cfg.excludeDemo ?? 'auto'}` : 'unconfigured';
  const nowMs = Date.now();

  if (isolateCatalogCache && isolateCatalogCache.key === cacheKey) {
    const age = nowMs - isolateCatalogCache.fetchedAtMs;
    if (age < CATALOG_FRESH_MS) {
      return isolateCatalogCache.data;
    }
    if (age < CATALOG_STALE_MS) {
      if (!inFlightCatalogPromise) {
        inFlightCatalogPromise = fetchFreshStorefrontCatalog(cfg, cacheKey).finally(() => {
          inFlightCatalogPromise = null;
        });
      }
      return isolateCatalogCache.data;
    }
  }

  if (inFlightCatalogPromise) {
    return inFlightCatalogPromise;
  }

  inFlightCatalogPromise = fetchFreshStorefrontCatalog(cfg, cacheKey).finally(() => {
    inFlightCatalogPromise = null;
  });
  return inFlightCatalogPromise;
}

async function fetchFreshStorefrontCatalog(
  cfg: RuntimeSupabaseConfig | null,
  cacheKey: string,
): Promise<StorefrontCatalog> {
  const now = new Date();

  if (!cfg) {
    return {
      status: 'unconfigured',
      notice:
        'Live database credentials (SUPABASE_URL & key) are not configured in this preview environment yet. Connect them in Cloudflare Pages environment settings to stream your live menu.',
      isDemoData: false,
      generatedAt: now.toISOString(),
      categories: [],
      items: [],
      offers: [],
      festival: null,
      dailyPicks: [],
    };
  }

  const { dateStr: todayIst } = getIstDateTimeParts(now);

  const [
    catRes,
    itemRes,
    sizeRes,
    addonRes,
    itemAddonRes,
    offerRes,
    offerTargetRes,
    festiveRes,
    dailyPickRes,
    flagRes,
  ] = await Promise.all([
    querySupabaseTable<RawCategoryRow>(
      cfg,
      'menu_categories?select=id,name,subtitle,sort_order,is_published,is_archived&is_archived=eq.false&order=sort_order.asc,name.asc',
    ),
    querySupabaseTable<RawItemRow>(
      cfg,
      'menu_items?select=id,category_id,name,description,item_type,walk_in_price_paise,photo_storage_id,photo_url,dietary,allergens,show_on_qr,is_new,is_special,is_recommended,is_combo_paused,sort_order,availability_mode,sold_out_until,is_archived&is_archived=eq.false&order=sort_order.asc,name.asc',
    ),
    querySupabaseTable<RawSizeRow>(
      cfg,
      'menu_item_sizes?select=id,item_id,label,walk_in_price_paise,sort_order,is_archived&is_archived=eq.false&order=sort_order.asc',
    ),
    querySupabaseTable<RawAddonRow>(
      cfg,
      'menu_addons?select=id,name,price_paise,is_available,is_archived&is_archived=eq.false&is_available=eq.true',
    ),
    querySupabaseTable<RawItemAddonRow>(cfg, 'menu_item_addons?select=item_id,addon_id'),
    querySupabaseTable<RawOfferRow>(
      cfg,
      'menu_offers?select=id,headline,description,photo_storage_id,photo_url,discount_type,discount_value,terms_text,start_date,end_date,start_time_ist,end_time_ist,sort_order,is_pinned,is_paused,is_archived&is_archived=eq.false&is_paused=eq.false&order=is_pinned.desc,sort_order.asc',
    ),
    querySupabaseTable<RawOfferTargetRow>(cfg, 'menu_offer_targets?select=offer_id,item_id'),
    querySupabaseTable<RawFestivalRow>(
      cfg,
      'menu_festive_events?select=id,title,banner_headline,banner_subtitle,offer_terms,photo_url,start_date,end_date,start_time_ist,end_time_ist,priority,is_paused&is_paused=eq.false&order=priority.desc,start_date.desc',
    ),
    querySupabaseTable<RawDailyPickRow>(
      cfg,
      `menu_daily_picks?select=id,business_date,name,description,selling_price_paise,status,featured_in_offers,offer_terms&business_date=eq.${todayIst}&status=eq.published`,
    ),
    querySupabaseTable<RawRuntimeFlagRow>(
      cfg,
      'app_runtime_flags?select=key,value_json&key=eq.demo_mode_state',
    ),
  ]);

  if (!catRes.ok || !itemRes.ok) {
    return {
      status: 'error',
      notice:
        'Menu database could not be reached cleanly right now. Call or WhatsApp 08220088119 for today’s menu.',
      isDemoData: false,
      generatedAt: now.toISOString(),
      categories: [],
      items: [],
      offers: [],
      festival: null,
      dailyPicks: [],
    };
  }

  const demoFlagActive = flagRes.ok ? Boolean(flagRes.data[0]?.value_json?.active) : false;
  const hasRealItems = itemRes.data.some((it) => !it.id.startsWith('demo-'));
  const shouldExcludeDemo = cfg.excludeDemo === true || !demoFlagActive || hasRealItems;

  const isDemoId = (id: string) => id.startsWith('demo-');

  const rawCategories = catRes.data.filter(
    (c) => (c.is_published ?? true) && (!shouldExcludeDemo || !isDemoId(c.id)),
  );
  const rawItems = itemRes.data.filter(
    (i) =>
      (i.show_on_qr ?? true) &&
      !(i.item_type === 'combo' && i.is_combo_paused) &&
      (!shouldExcludeDemo || !isDemoId(i.id)),
  );

  const sizesByItem = new Map<string, PublicMenuSize[]>();
  for (const s of sizeRes.ok ? sizeRes.data : []) {
    const arr = sizesByItem.get(s.item_id) ?? [];
    arr.push({ id: s.id, label: s.label, pricePaise: Number(s.walk_in_price_paise) });
    sizesByItem.set(s.item_id, arr);
  }

  const addonById = new Map<string, PublicMenuAddon>();
  for (const a of addonRes.ok ? addonRes.data : []) {
    addonById.set(a.id, { id: a.id, name: a.name, pricePaise: Number(a.price_paise) });
  }

  const addonIdsByItem = new Map<string, string[]>();
  for (const link of itemAddonRes.ok ? itemAddonRes.data : []) {
    const arr = addonIdsByItem.get(link.item_id) ?? [];
    arr.push(link.addon_id);
    addonIdsByItem.set(link.item_id, arr);
  }

  const categoryMetaMap = new Map<string, PublicMenuCategory>();
  const usedSlugs = new Set<string>();
  for (const c of rawCategories) {
    const planned = resolvePlannedCategoryMeta(c.name);
    let slug = resolveCanonicalCategorySlug(c.name);
    if (usedSlugs.has(slug)) {
      slug = `${slug}-${c.id.slice(-4).toLowerCase()}`;
    }
    usedSlugs.add(slug);

    categoryMetaMap.set(c.id, {
      id: c.id,
      name: c.name,
      slug,
      subtitle: c.subtitle?.trim() || '',
      sortOrder: c.sort_order,
      fallbackImage: planned?.fallbackImage ?? '/design/paneer-tikka-sandwich.webp',
      seoTitle:
        planned?.seoTitle ?? `${c.name} in Cheran Ma Nagar, Coimbatore | Fillings Cafe`,
      seoDescription:
        planned?.seoDescription ??
        `Browse ${c.name} at Fillings Cafe, Cheran Ma Nagar, Coimbatore near SITRA & Airport. Open 9 AM–11 PM daily for dine-in, takeaway & 3 km delivery.`,
      shortDescription:
        planned?.shortDescription ||
        c.subtitle?.trim() ||
        `Freshly prepared ${c.name} at Fillings Cafe, Coimbatore.`,
      itemCount: 0,
    });
  }

  // Ensure combos appear cleanly if any combo items exist
  const hasCombos = rawItems.some((i) => i.item_type === 'combo');
  if (hasCombos && !categoryMetaMap.has('combos')) {
    categoryMetaMap.set('combos', {
      id: 'combos',
      name: 'Combos & Value Meals',
      slug: 'combos',
      subtitle: 'Curated meal & coffee pairings',
      sortOrder: -1,
      fallbackImage: '/design/coffee-sandwich-combo.png',
      seoTitle: 'Combos & Value Meals in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
      seoDescription:
        'Combo meals & coffee pairings at Fillings Cafe, Cheran Ma Nagar, Coimbatore near SITRA & Airport.',
      shortDescription: 'Savory combinations paired with chilled brews and shakes.',
      itemCount: 0,
    });
  }

  const items: PublicMenuItem[] = [];
  const itemById = new Map<string, PublicMenuItem>();
  const nowMs = now.getTime();

  for (const row of rawItems) {
    const targetCatId = row.item_type === 'combo' ? 'combos' : row.category_id;
    const cat = categoryMetaMap.get(targetCatId);
    if (!cat) continue;

    let isAvailable = true;
    let unavailableReason: string | null = null;
    if (row.availability_mode === 'sold_out_indefinite') {
      isAvailable = false;
      unavailableReason = 'Currently sold out';
    } else if (row.availability_mode === 'sold_out_until' && row.sold_out_until) {
      const untilMs = new Date(row.sold_out_until).getTime();
      if (Number.isFinite(untilMs) && nowMs < untilMs) {
        isAvailable = false;
        unavailableReason = 'Temporarily sold out';
      }
    }

    const addons = (addonIdsByItem.get(row.id) ?? [])
      .map((id) => addonById.get(id))
      .filter((a): a is PublicMenuAddon => Boolean(a));

    const mapped: PublicMenuItem = {
      id: row.id,
      categoryId: cat.id,
      categoryName: cat.name,
      categorySlug: cat.slug,
      name: row.name,
      description: row.description?.trim() ?? '',
      itemType: row.item_type,
      pricePaise: Number(row.walk_in_price_paise),
      regularPricePaise: null,
      dietary: row.dietary ?? 'veg',
      allergens: Array.isArray(row.allergens) ? row.allergens : [],
      photoUrl: resolvePhotoUrl(row.photo_storage_id, row.photo_url, cat.fallbackImage),
      isAvailable,
      unavailableReason,
      isNew: Boolean(row.is_new),
      isSpecial: Boolean(row.is_special),
      isRecommended: Boolean(row.is_recommended),
      sizes: sizesByItem.get(row.id) ?? [],
      addons,
    };

    cat.itemCount += 1;
    items.push(mapped);
    itemById.set(mapped.id, mapped);
  }

  const offerTargetsByOffer = new Map<string, string[]>();
  for (const ot of offerTargetRes.ok ? offerTargetRes.data : []) {
    const arr = offerTargetsByOffer.get(ot.offer_id) ?? [];
    arr.push(ot.item_id);
    offerTargetsByOffer.set(ot.offer_id, arr);
  }

  const offers: PublicMenuOffer[] = [];
  for (const off of offerRes.ok ? offerRes.data : []) {
    if (shouldExcludeDemo && isDemoId(off.id)) continue;
    if (
      !isWindowActiveNow(
        {
          startDate: off.start_date,
          endDate: off.end_date,
          startTimeIst: off.start_time_ist,
          endTimeIst: off.end_time_ist,
        },
        now,
      )
    ) {
      continue;
    }

    const targets = (offerTargetsByOffer.get(off.id) ?? [])
      .map((id) => itemById.get(id))
      .filter((it): it is PublicMenuItem => Boolean(it));
    const primary = targets.find((t) => t.isAvailable) ?? targets[0] ?? null;
    const baseReg = primary ? primary.pricePaise : null;
    const val = Number(off.discount_value);

    let dealPrice: number | null = null;
    if (baseReg !== null) {
      if (off.discount_type === 'fixed_price') dealPrice = Math.max(0, val);
      else if (off.discount_type === 'percent') {
        dealPrice = Math.max(0, Math.round(baseReg * (1 - Math.min(100, Math.max(0, val)) / 100)));
      } else dealPrice = Math.max(0, baseReg - Math.max(0, val));
    } else if (off.discount_type === 'fixed_price') {
      dealPrice = val;
    }

    const savingsPaise =
      baseReg !== null && dealPrice !== null && baseReg > dealPrice ? baseReg - dealPrice : null;

    offers.push({
      id: off.id,
      headline: off.headline,
      description: off.description?.trim() ?? '',
      termsText: off.terms_text?.trim() ?? '',
      photoUrl: resolvePhotoUrl(off.photo_storage_id, off.photo_url, '/design/coffee-sandwich-combo.png'),
      discountType: off.discount_type,
      discountValue: val,
      regularPricePaise: baseReg,
      dealPricePaise: dealPrice,
      savingsPaise,
      isAvailable: targets.length === 0 || targets.some((t) => t.isAvailable),
      isPinned: Boolean(off.is_pinned),
      targetItemNames: targets.map((t) => t.name),
    });
  }

  let festival: PublicFestivalBanner | null = null;
  for (const f of festiveRes.ok ? festiveRes.data : []) {
    if (shouldExcludeDemo && isDemoId(f.id)) continue;
    if (
      isWindowActiveNow(
        {
          startDate: f.start_date,
          endDate: f.end_date,
          startTimeIst: f.start_time_ist,
          endTimeIst: f.end_time_ist,
        },
        now,
      )
    ) {
      festival = {
        id: f.id,
        title: f.title,
        headline: f.banner_headline,
        subtitle: f.banner_subtitle?.trim() ?? '',
        terms: f.offer_terms?.trim() ?? '',
        photoUrl: f.photo_url?.trim() || '/design/coffee-sandwich-combo.png',
      };
      break;
    }
  }

  const dailyPicks: PublicDailyPick[] = (dailyPickRes.ok ? dailyPickRes.data : [])
    .filter((d) => (!shouldExcludeDemo || !isDemoId(d.id)) && d.featured_in_offers)
    .map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description?.trim() ?? '',
      sellingPricePaise: Number(d.selling_price_paise),
      terms: d.offer_terms?.trim() ?? 'Today Special',
    }));

  const categories = Array.from(categoryMetaMap.values()).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );

  const catalog: StorefrontCatalog = {
    status: 'live',
    notice:
      demoFlagActive && !hasRealItems
        ? 'Currently previewing live sample items while DEMO_MODE is active in Supabase. Once you publish your Coimbatore menu in Supabase, it replaces this list automatically.'
        : null,
    isDemoData: demoFlagActive && !hasRealItems,
    generatedAt: now.toISOString(),
    categories,
    items,
    offers,
    festival,
    dailyPicks,
  };

  isolateCatalogCache = {
    key: cacheKey,
    fetchedAtMs: Date.now(),
    data: catalog,
  };

  return catalog;
}

export async function fetchStoragePhotoFromSupabase(
  storageId: string,
): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  const cfg = getSupabaseConfig();
  if (!cfg || !storageId.trim()) return null;

  const metaRes = await querySupabaseTable<{ storage_path: string; mime_type: string }>(
    cfg,
    `storage_objects?select=storage_path,mime_type&id=eq.${encodeURIComponent(storageId.trim())}&limit=1`,
  );
  if (!metaRes.ok || metaRes.data.length === 0) return null;

  const { storage_path, mime_type } = metaRes.data[0];
  if (!storage_path || storage_path.startsWith('local/')) return null;

  const objRes = await fetch(
    `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${storage_path}`,
    { headers: supabaseHeaders(cfg.key) },
  );
  if (!objRes.ok) return null;

  return {
    body: await objRes.arrayBuffer(),
    contentType: mime_type || objRes.headers.get('content-type') || 'image/webp',
  };
}

export interface CateringInquiryPayload {
  id: string;
  contactName: string;
  phone: string;
  eventDate: string;
  guestCount: number | null;
  eventType: string;
  dietaryPreference: string;
  locationArea: string;
  notes: string;
}

export async function saveCateringInquiryToSupabase(
  payload: CateringInquiryPayload,
): Promise<{ savedToDb: boolean }> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { savedToDb: false };

  try {
    const res = await fetch(`${cfg.url}/rest/v1/catering_inquiries`, {
      method: 'POST',
      headers: {
        ...supabaseHeaders(cfg.key),
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        id: payload.id,
        contact_name: payload.contactName,
        phone: payload.phone,
        event_date: payload.eventDate,
        guest_count: payload.guestCount,
        event_type: payload.eventType,
        dietary_preference: payload.dietaryPreference,
        location_area: payload.locationArea,
        notes: payload.notes,
        status: 'new',
      }),
    });
    return { savedToDb: res.ok };
  } catch {
    return { savedToDb: false };
  }
}

export type { PublicMenuSize } from './seo';
