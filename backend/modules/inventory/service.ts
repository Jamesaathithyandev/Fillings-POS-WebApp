import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';

export type MovementType = 'purchase' | 'usage' | 'wastage' | 'correction';

export interface IngredientRow {
  id: string;
  name: string;
  purchaseUnit: string;
  stockUnit: string;
  conversionFactor: number;
  costPerStockUnitPaise: number;
  currentStockQty: number;
  lowStockThreshold: number;
  isLowStock: boolean;
}

export interface MovementRow {
  id: string;
  ingredientId: string;
  ingredientName: string;
  movementType: MovementType;
  quantityDelta: number;
  totalCostPaise: number | null;
  businessDate: string;
  notes: string;
  createdAt: string;
}

export interface RecipeSummaryRow {
  menuItemId: string;
  menuItemName: string;
  walkInPricePaise: number;
  recipeCostPaise: number;
  estimatedMarginPaise: number;
  ingredients: Array<{
    ingredientId: string;
    ingredientName: string;
    stockUnit: string;
    quantityPerServing: number;
    lineCostPaise: number;
  }>;
}

export interface InventoryWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  ingredients: IngredientRow[];
  movements: MovementRow[];
  recipes: RecipeSummaryRow[];
  menuItems: Array<{ id: string; name: string; walkInPricePaise: number }>;
  note?: string;
}

export function computeRecipeCostPaise(
  lines: Array<{ quantityPerServing: number; costPerStockUnitPaise: number }>,
): number {
  const total = lines.reduce(
    (sum, l) => sum + l.quantityPerServing * l.costPerStockUnitPaise,
    0,
  );
  return Math.round(total);
}

export async function getInventoryWorkspace(
  pool: Pool | null,
): Promise<InventoryWorkspacePayload> {
  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      ingredients: [],
      movements: [],
      recipes: [],
      menuItems: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }
  if (!(await tableExists(pool, 'inventory_ingredients'))) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      ingredients: [],
      movements: [],
      recipes: [],
      menuItems: [],
      note: 'Inventory tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [ingRes, movRes, recRes, menuRes] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      purchase_unit: string;
      stock_unit: string;
      conversion_factor: string;
      cost_per_stock_unit_paise: string;
      current_stock_qty: string;
      low_stock_threshold: string;
    }>('SELECT * FROM inventory_ingredients ORDER BY name ASC'),
    pool.query<{
      id: string;
      ingredient_id: string;
      ingredient_name: string;
      movement_type: MovementType;
      quantity_delta: string;
      total_cost_paise: string | null;
      business_date: string;
      notes: string;
      created_at: string;
    }>(
      `SELECT m.id, m.ingredient_id, i.name AS ingredient_name, m.movement_type,
              m.quantity_delta, m.total_cost_paise, to_char(m.business_date, 'YYYY-MM-DD') AS business_date,
              m.notes, m.created_at
       FROM inventory_movements m
       JOIN inventory_ingredients i ON i.id = m.ingredient_id
       ORDER BY m.business_date DESC, m.created_at DESC
       LIMIT 100`,
    ),
    pool.query<{
      menu_item_id: string;
      menu_item_name: string;
      walk_in_price_paise: string;
      ingredient_id: string;
      ingredient_name: string;
      stock_unit: string;
      quantity_per_serving: string;
      cost_per_stock_unit_paise: string;
    }>(
      `SELECT r.menu_item_id, mi.name AS menu_item_name, mi.walk_in_price_paise,
              r.ingredient_id, i.name AS ingredient_name, i.stock_unit,
              r.quantity_per_serving, i.cost_per_stock_unit_paise
       FROM menu_item_recipes r
       JOIN menu_items mi ON mi.id = r.menu_item_id
       JOIN inventory_ingredients i ON i.id = r.ingredient_id
       ORDER BY mi.name ASC, i.name ASC`,
    ),
    pool.query<{ id: string; name: string; walk_in_price_paise: string }>(
      `SELECT id, name, walk_in_price_paise FROM menu_items WHERE is_archived = FALSE ORDER BY name ASC`,
    ),
  ]);

  const ingredients: IngredientRow[] = ingRes.rows.map((r) => {
    const qty = Number(r.current_stock_qty);
    const thresh = Number(r.low_stock_threshold);
    return {
      id: r.id,
      name: r.name,
      purchaseUnit: r.purchase_unit,
      stockUnit: r.stock_unit,
      conversionFactor: Number(r.conversion_factor),
      costPerStockUnitPaise: Number(r.cost_per_stock_unit_paise),
      currentStockQty: qty,
      lowStockThreshold: thresh,
      isLowStock: qty <= thresh,
    };
  });

  const movements: MovementRow[] = movRes.rows.map((m) => ({
    id: m.id,
    ingredientId: m.ingredient_id,
    ingredientName: m.ingredient_name,
    movementType: m.movement_type,
    quantityDelta: Number(m.quantity_delta),
    totalCostPaise: m.total_cost_paise !== null ? Number(m.total_cost_paise) : null,
    businessDate: m.business_date,
    notes: m.notes,
    createdAt: m.created_at,
  }));

  const recipeMap = new Map<string, RecipeSummaryRow>();
  for (const r of recRes.rows) {
    const qty = Number(r.quantity_per_serving);
    const unitCost = Number(r.cost_per_stock_unit_paise);
    const lineCostPaise = Math.round(qty * unitCost);
    const existing = recipeMap.get(r.menu_item_id) ?? {
      menuItemId: r.menu_item_id,
      menuItemName: r.menu_item_name,
      walkInPricePaise: Number(r.walk_in_price_paise),
      recipeCostPaise: 0,
      estimatedMarginPaise: 0,
      ingredients: [],
    };
    existing.ingredients.push({
      ingredientId: r.ingredient_id,
      ingredientName: r.ingredient_name,
      stockUnit: r.stock_unit,
      quantityPerServing: qty,
      lineCostPaise,
    });
    recipeMap.set(r.menu_item_id, existing);
  }

  const recipes = Array.from(recipeMap.values()).map((rec) => {
    const recipeCostPaise = rec.ingredients.reduce((s, l) => s + l.lineCostPaise, 0);
    return {
      ...rec,
      recipeCostPaise,
      estimatedMarginPaise: rec.walkInPricePaise - recipeCostPaise,
    };
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    ingredients,
    movements,
    recipes,
    menuItems: menuRes.rows.map((m) => ({
      id: m.id,
      name: m.name,
      walkInPricePaise: Number(m.walk_in_price_paise),
    })),
  };
}

export async function upsertIngredient(
  pool: Pool,
  input: {
    id?: string;
    name: string;
    purchaseUnit: string;
    stockUnit: string;
    conversionFactor: number;
    costPerStockUnitPaise: number;
    lowStockThreshold: number;
  },
): Promise<string> {
  if (!input.name?.trim()) throw new Error('Ingredient name is required.');
  if (!input.purchaseUnit?.trim() || !input.stockUnit?.trim()) {
    throw new Error('Purchase unit and stock unit are required.');
  }
  if (!(input.conversionFactor > 0)) throw new Error('Conversion factor must be > 0.');

  const id = input.id?.trim() || `ing-${randomUUID()}`;
  await pool.query(
    `INSERT INTO inventory_ingredients (
       id, name, purchase_unit, stock_unit, conversion_factor,
       cost_per_stock_unit_paise, low_stock_threshold, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       purchase_unit = EXCLUDED.purchase_unit,
       stock_unit = EXCLUDED.stock_unit,
       conversion_factor = EXCLUDED.conversion_factor,
       cost_per_stock_unit_paise = EXCLUDED.cost_per_stock_unit_paise,
       low_stock_threshold = EXCLUDED.low_stock_threshold,
       updated_at = NOW()`,
    [
      id,
      input.name.trim(),
      input.purchaseUnit.trim(),
      input.stockUnit.trim(),
      input.conversionFactor,
      Math.max(0, input.costPerStockUnitPaise),
      Math.max(0, input.lowStockThreshold),
    ],
  );
  return id;
}

export async function recordStockMovement(
  pool: Pool,
  input: {
    ingredientId: string;
    movementType: MovementType;
    quantityInStockUnits: number;
    totalCostPaise?: number | null;
    businessDate: string;
    notes?: string;
  },
): Promise<void> {
  if (!input.ingredientId) throw new Error('Ingredient is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate || '')) {
    throw new Error('Valid business date (YYYY-MM-DD) is required.');
  }
  if (input.quantityInStockUnits === 0 || Number.isNaN(input.quantityInStockUnits)) {
    throw new Error('Quantity must be non-zero.');
  }

  let delta = input.quantityInStockUnits;
  if (input.movementType === 'purchase') {
    delta = Math.abs(input.quantityInStockUnits);
  } else if (input.movementType === 'usage' || input.movementType === 'wastage') {
    delta = -Math.abs(input.quantityInStockUnits);
  }

  await pool.query('BEGIN');
  try {
    const ingRes = await pool.query<{ id: string }>(
      'SELECT id FROM inventory_ingredients WHERE id = $1 FOR UPDATE',
      [input.ingredientId],
    );
    if (ingRes.rowCount === 0) throw new Error('Ingredient not found.');

    await pool.query(
      `INSERT INTO inventory_movements (
         id, ingredient_id, movement_type, quantity_delta, total_cost_paise, business_date, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `mov-${randomUUID()}`,
        input.ingredientId,
        input.movementType,
        delta,
        input.movementType === 'purchase' ? (input.totalCostPaise ?? null) : null,
        input.businessDate,
        input.notes?.trim() ?? '',
      ],
    );

    if (input.movementType === 'purchase' && input.totalCostPaise && delta > 0) {
      const newUnitCost = input.totalCostPaise / delta;
      await pool.query(
        `UPDATE inventory_ingredients
         SET current_stock_qty = current_stock_qty + $1,
             cost_per_stock_unit_paise = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [delta, newUnitCost, input.ingredientId],
      );
    } else {
      await pool.query(
        `UPDATE inventory_ingredients
         SET current_stock_qty = current_stock_qty + $1, updated_at = NOW()
         WHERE id = $2`,
        [delta, input.ingredientId],
      );
    }

    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}

export async function saveMenuItemRecipe(
  pool: Pool,
  menuItemId: string,
  lines: Array<{ ingredientId: string; quantityPerServing: number }>,
): Promise<void> {
  if (!menuItemId) throw new Error('Menu item is required.');
  await pool.query('BEGIN');
  try {
    await pool.query('DELETE FROM menu_item_recipes WHERE menu_item_id = $1', [menuItemId]);
    for (const l of lines) {
      if (!(l.quantityPerServing > 0)) continue;
      await pool.query(
        `INSERT INTO menu_item_recipes (menu_item_id, ingredient_id, quantity_per_serving)
         VALUES ($1, $2, $3)`,
        [menuItemId, l.ingredientId, l.quantityPerServing],
      );
    }
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}
