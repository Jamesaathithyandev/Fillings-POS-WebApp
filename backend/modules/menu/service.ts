import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import { isPhotoStorageConfigured } from './storage';
import type {
  AvailabilityMode,
  MenuAddon,
  MenuCategory,
  MenuComboComponent,
  MenuItemSize,
  MenuItemType,
  MenuItemView,
  MenuPayload,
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
  // Timed sellout expired; effectively in stock without needing a cron job
  return { available: true, reason: null };
}

export async function getMenuData(pool: Pool | null): Promise<MenuPayload> {
  const health = await checkDatabaseHealth(pool);
  const storageConfigured = isPhotoStorageConfigured();

  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      storageConfigured,
      categories: [],
      addons: [],
      items: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasMenuTables = await tableExists(pool, 'menu_items');
  if (!hasMenuTables) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      storageConfigured,
      categories: [],
      addons: [],
      items: [],
      note: 'Menu tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [catRes, addonRes, itemRes, sizeRes, itemAddonRes, comboRes] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      sort_order: number;
      is_archived: boolean;
    }>('SELECT id, name, sort_order, is_archived FROM menu_categories ORDER BY sort_order ASC, name ASC'),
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
      availability_mode: AvailabilityMode;
      sold_out_at: string | null;
      sold_out_until: string | null;
      is_archived: boolean;
      archived_at: string | null;
    }>('SELECT * FROM menu_items ORDER BY name ASC'),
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
  ]);

  const categories: MenuCategory[] = catRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    sortOrder: r.sort_order,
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

  const nowMs = Date.now();
  const rawItemById = new Map(itemRes.rows.map((r) => [r.id, r]));

  const sizesByItem = new Map<string, MenuItemSize[]>();
  for (const s of sizeRes.rows) {
    const parent = rawItemById.get(s.item_id);
    const sizeWalkIn = Number(s.walk_in_price_paise);
    const sizeSwiggy = s.swiggy_price_paise !== null ? Number(s.swiggy_price_paise) : null;
    const sizeZomato = s.zomato_price_paise !== null ? Number(s.zomato_price_paise) : null;
    const parentSwiggy = parent?.swiggy_price_paise !== null && parent?.swiggy_price_paise !== undefined
      ? Number(parent.swiggy_price_paise)
      : null;
    const parentZomato = parent?.zomato_price_paise !== null && parent?.zomato_price_paise !== undefined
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
    }
    return { available: true, reason: null };
  }

  const items: MenuItemView[] = itemRes.rows.map((r) => {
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
    };
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    storageConfigured,
    categories,
    addons,
    items,
  };
}

export async function upsertCategory(
  pool: Pool,
  input: { id?: string; name: string; sortOrder?: number; isArchived?: boolean },
): Promise<string> {
  const id = input.id?.trim() || `cat-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required.');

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
  return id;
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

async function assertNoComboCycle(
  pool: Pool,
  comboItemId: string,
  components: Array<{ componentItemId: string; quantity: number }>,
): Promise<void> {
  for (const c of components) {
    if (c.componentItemId === comboItemId) {
      throw new Error('A combo cannot include itself.');
    }
    if (!Number.isInteger(c.quantity) || c.quantity <= 0) {
      throw new Error('Combo component quantity must be a positive integer.');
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
  adj.set(
    comboItemId,
    components.map((c) => c.componentItemId),
  );

  // DFS from comboItemId to detect if comboItemId is reachable from any descendant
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
}

export async function upsertMenuItem(pool: Pool, input: UpsertItemInput): Promise<string> {
  const id = input.id?.trim() || `item-${randomUUID()}`;
  const name = input.name.trim();
  if (!name) throw new Error('Item name is required.');
  if (!Number.isInteger(input.walkInPricePaise) || input.walkInPricePaise < 0) {
    throw new Error('Walk-in price must be a non-negative integer in paise.');
  }

  if (input.itemType === 'combo' && input.comboComponents) {
    await assertNoComboCycle(pool, id, input.comboComponents);
  }

  await pool.query('BEGIN');
  try {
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

    await pool.query('COMMIT');
    return id;
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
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
