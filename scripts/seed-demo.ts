import { Pool } from 'pg';

async function seedDemoDatabase(): Promise<void> {
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed: set ALLOW_DEMO_SEED=true and target only your isolated Preview database.');
  }
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DIRECT_URL or DATABASE_URL is required.');
  }

  const pool = new Pool({
    connectionString: url,
    ssl: url.includes('localhost') || url.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
    max: 1,
  });

  try {
    await pool.query('BEGIN');

    await pool.query(`
      INSERT INTO menu_categories (id, name, sort_order, is_archived)
      VALUES
        ('cat-coffee', 'Cold & Hot Coffee', 1, FALSE),
        ('cat-sandwiches', 'Sandwiches & Toasties', 2, FALSE),
        ('cat-combos', 'Cafe Combos', 3, FALSE)
      ON CONFLICT (id) DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO menu_addons (id, name, price_paise, is_available, is_archived)
      VALUES
        ('addon-oat', 'Oat Milk', 5000, TRUE, FALSE),
        ('addon-cheese', 'Extra Cheese', 4000, TRUE, FALSE),
        ('addon-espresso', 'Extra Espresso Shot', 4500, TRUE, FALSE)
      ON CONFLICT (id) DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO menu_items (
        id, category_id, name, description, item_type,
        walk_in_price_paise, swiggy_price_paise, zomato_price_paise,
        swiggy_alias, zomato_alias, availability_mode, is_archived
      )
      VALUES
        ('item-vietnamese', 'cat-coffee', 'Iced Vietnamese Coffee', 'Condensed milk over strong cold brew', 'standard', 22000, 25000, 25000, 'Vietnamese Iced Coffee', 'Iced Vietnamese', 'in_stock', FALSE),
        ('item-paneer', 'cat-sandwiches', 'Paneer Tikka Sandwich', 'Grilled sourdough with spiced paneer', 'standard', 28000, 32000, 32000, 'Paneer Tikka Grilled Sandwich', 'Paneer Tikka Sandwich', 'in_stock', FALSE),
        ('item-combo-1', 'cat-combos', 'Coffee & Sandwich Combo', 'Iced Vietnamese Coffee + Paneer Tikka Sandwich', 'combo', 46000, NULL, NULL, '', '', 'in_stock', FALSE)
      ON CONFLICT (id) DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO menu_item_sizes (id, item_id, label, walk_in_price_paise, swiggy_price_paise, zomato_price_paise, sort_order)
      VALUES
        ('size-viet-reg', 'item-vietnamese', 'Regular', 22000, 25000, 25000, 1),
        ('size-viet-lg', 'item-vietnamese', 'Large', 27000, 30000, 30000, 2)
      ON CONFLICT (id) DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO menu_item_addons (item_id, addon_id)
      VALUES
        ('item-vietnamese', 'addon-oat'),
        ('item-vietnamese', 'addon-espresso'),
        ('item-paneer', 'addon-cheese')
      ON CONFLICT DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO menu_combo_components (combo_item_id, component_item_id, quantity)
      VALUES
        ('item-combo-1', 'item-vietnamese', 1),
        ('item-combo-1', 'item-paneer', 1)
      ON CONFLICT DO NOTHING;
    `);

    await pool.query('COMMIT');
    console.log('Seeded isolated demo Menu records.');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  } finally {
    await pool.end();
  }
}

seedDemoDatabase().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
