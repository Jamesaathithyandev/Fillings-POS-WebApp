/**
 * Seed sample walk-in orders (last 38 days) + 2 sample ad campaigns for manual testing of /growth.
 * Usage: node --experimental-strip-types scripts/seed-ad-roi.ts
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { addDaysIst, todayIstDate } from '../backend/modules/growth/roi';

async function main() {
  const conn = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!conn) {
    throw new Error('Set DIRECT_URL or DATABASE_URL before running seed-ad-roi.');
  }
  const pool = new Pool({ connectionString: conn });

  try {
    const today = todayIstDate();
    const start = addDaysIst(today, -36);

    // Seed 2 sample customers
    const cust1 = 'seed-cust-1';
    const cust2 = 'seed-cust-2';
    await pool.query(
      `INSERT INTO customers (id, name, phone_display, phone_normalized)
       VALUES ($1, 'Asha Menon', '+91 98765 00001', '9876500001'),
              ($2, 'Rahul Nair', '+91 98765 00002', '9876500002')
       ON CONFLICT (id) DO NOTHING`,
      [cust1, cust2],
    );

    // Seed daily walk-in bills for 35 days; last 6 days get higher sales to simulate ad lift
    for (let i = 0; i < 35; i++) {
      const bizDate = addDaysIst(start, i);
      const isBoosted = i >= 29;
      const totalPaise = isBoosted ? 220_000 : 120_000;
      const billId = `seed-roi-bill-${bizDate}`;
      await pool.query(
        `INSERT INTO sales_bills
           (id, bill_number, idempotency_key, request_hash, business_date, channel, customer_id, payment_tender, total_paise, status)
         VALUES ($1, $2, $3, $4, $5::date, 'walk_in', $6, 'upi', $7, 'paid')
         ON CONFLICT (id) DO NOTHING`,
        [
          billId,
          `SEED-${bizDate.replace(/-/g, '')}`,
          `seed-idem-${bizDate}`,
          `seed-hash-${bizDate}`,
          bizDate,
          i === 30 ? cust1 : i === 32 ? cust2 : null,
          totalPaise,
        ],
      );
    }

    // Seed 2 sample campaigns
    const camp1Start = addDaysIst(today, -7);
    const camp1End = addDaysIst(today, -5);
    const camp2Start = addDaysIst(today, -14);
    const camp2End = addDaysIst(today, -12);

    await pool.query(
      `INSERT INTO ad_campaigns (id, channel, start_date, end_date, spend_paise, notes)
       VALUES
         ($1, 'meta', $2::date, $3::date, 100000, 'Sample weekend Meta reel'),
         ($4, 'google', $5::date, $6::date, 150000, 'Sample Google local search')
       ON CONFLICT (id) DO NOTHING`,
      [
        `seed-camp-meta-${randomUUID().slice(0, 6)}`,
        camp1Start,
        camp1End,
        `seed-camp-google-${randomUUID().slice(0, 6)}`,
        camp2Start,
        camp2End,
      ],
    );

    console.log('Seeded 35 days of sample bills and 2 sample ad campaigns.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
