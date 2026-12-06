import test from 'node:test';
import assert from 'node:assert/strict';
import { addDaysIst, evaluateCampaignsRoi, type DailyMetricPoint } from '../backend/modules/growth/roi';

function buildBaselineDays(
  startDate: string,
  days: number,
  dailyRevenuePaise: number,
  dailyOrders = 20,
  newCustomers: number | null = 3,
): DailyMetricPoint[] {
  const out: DailyMetricPoint[] = [];
  for (let i = 0; i < days; i++) {
    out.push({
      date: addDaysIst(startDate, i),
      revenuePaise: dailyRevenuePaise,
      orders: dailyOrders,
      newCustomers,
    });
  }
  return out;
}

test('Ad ROI normal case: clear lift over 4-week baseline yields high confidence & increase recommendation', () => {
  // 28 baseline days before 2026-11-27 (Fri), then 3-day campaign Fri-Sun + 3-day carryover (6 days)
  const metrics = buildBaselineDays('2026-10-30', 28, 100_000, 10, 2);
  // Add campaign window 2026-11-27 to 2026-12-02 with strong lift (+100_000/day -> +600_000 rev, +210_000 GP at 35%)
  metrics.push(...buildBaselineDays('2026-11-27', 6, 200_000, 20, 6));

  const { results } = evaluateCampaignsRoi({
    campaigns: [
      {
        id: 'c1',
        channel: 'meta',
        startDate: '2026-11-27',
        endDate: '2026-11-29',
        spendPaise: 100_000, // ₹1,000 spend -> ₹2,100 GP -> ROI 2.10
        notes: 'Weekend reel',
      },
    ],
    metricsByChannel: { meta: metrics },
    grossMarginPct: 35,
    carryoverDays: 3,
  });

  const r = results[0];
  assert.equal(r.baselineDaysMatched, 4);
  assert.equal(r.incrementalRevenuePaise, 600_000);
  assert.equal(r.incrementalGrossProfitPaise, 210_000);
  assert.equal(r.roi, 2.1);
  assert.equal(r.revenuePerRupee, 6);
  assert.equal(r.newCustomersCount, 36);
  assert.equal(r.confidence, 'high');
  assert.equal(r.signal, 'Likely worked');
  assert.match(r.recommendation, /Increase budget by ~20%/);
});

test('Ad ROI not enough baseline data: < 3 matching weekdays yields low confidence & inconclusive', () => {
  const metrics = [
    ...buildBaselineDays('2026-11-20', 7, 100_000, 10, null),
    ...buildBaselineDays('2026-11-27', 6, 200_000, 20, null),
  ];

  const { results } = evaluateCampaignsRoi({
    campaigns: [
      {
        id: 'c2',
        channel: 'google',
        startDate: '2026-11-27',
        endDate: '2026-11-29',
        spendPaise: 50_000,
        notes: 'Search',
      },
    ],
    metricsByChannel: { google: metrics },
  });

  assert.equal(results[0].baselineDaysMatched, 1);
  assert.equal(results[0].newCustomersCount, null);
  assert.equal(results[0].confidence, 'low');
  assert.equal(results[0].recommendation, 'Inconclusive, run longer or keep spend steady');
});

test('Ad ROI overlapping campaigns: flags both and lowers confidence', () => {
  const metrics = [
    ...buildBaselineDays('2026-10-30', 28, 100_000, 10, 2),
    ...buildBaselineDays('2026-11-27', 7, 200_000, 20, 5),
  ];

  const { results } = evaluateCampaignsRoi({
    campaigns: [
      {
        id: 'c-meta',
        channel: 'meta',
        startDate: '2026-11-27',
        endDate: '2026-11-29',
        spendPaise: 80_000,
        notes: 'Meta',
      },
      {
        id: 'c-google',
        channel: 'google',
        startDate: '2026-11-28',
        endDate: '2026-11-30',
        spendPaise: 80_000,
        notes: 'Google',
      },
    ],
    metricsByChannel: { meta: metrics, google: metrics },
  });

  for (const r of results) {
    assert.equal(r.isOverlapping, true);
    assert.equal(r.overlapNote, 'overlapping, results blended');
    assert.equal(r.confidence, 'medium');
  }
});

test('Ad ROI zero-order days: negative lift with medium/high confidence recommends lower or pause', () => {
  const metrics = [
    ...buildBaselineDays('2026-10-30', 28, 100_000, 10, 2),
    ...buildBaselineDays('2026-11-27', 6, 0, 0, 0),
  ];

  const { results } = evaluateCampaignsRoi({
    campaigns: [
      {
        id: 'c-zero',
        channel: 'swiggy',
        startDate: '2026-11-27',
        endDate: '2026-11-29',
        spendPaise: 50_000,
        notes: 'Swiggy CPC',
      },
    ],
    metricsByChannel: { swiggy: metrics },
  });

  assert.equal(results[0].actualOrders, 0);
  assert.equal(results[0].incrementalRevenuePaise, -600_000);
  assert.equal(results[0].confidence, 'high');
  assert.equal(results[0].signal, "Likely didn't");
  assert.equal(results[0].recommendation, 'Lower or pause');
});

test('Ad ROI noisy baseline: lift within normal day-to-day variation yields low confidence & inconclusive', () => {
  const metrics: DailyMetricPoint[] = [];
  // Baseline swings wildly between ₹500 and ₹2,500 (50_000 and 250_000 paise -> stdDev = 100_000)
  for (let i = 0; i < 28; i++) {
    metrics.push({
      date: addDaysIst('2026-10-30', i),
      revenuePaise: i % 2 === 0 ? 50_000 : 250_000,
      orders: 15,
      newCustomers: 2,
    });
  }
  // Campaign window averages 170_000/day -> +20_000/day lift, well within 100_000 stdDev
  metrics.push(...buildBaselineDays('2026-11-27', 6, 170_000, 16, 2));

  const { results } = evaluateCampaignsRoi({
    campaigns: [
      {
        id: 'c-noisy',
        channel: 'zomato',
        startDate: '2026-11-27',
        endDate: '2026-11-29',
        spendPaise: 50_000,
        notes: 'Zomato promo',
      },
    ],
    metricsByChannel: { zomato: metrics },
  });

  assert.equal(results[0].confidence, 'low');
  assert.equal(results[0].signal, 'Unclear');
  assert.equal(results[0].recommendation, 'Inconclusive, run longer or keep spend steady');
});
