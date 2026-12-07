import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCashierCustomerSummary,
  buildGuestInsightSnapshot,
  DEFAULT_QR_CHECKOUT_SETTINGS,
  groupDiscoveryInsightsByStableId,
  toPublicQrCheckoutConfig,
} from '../backend/modules/qrCheckout/insights';
import type { DiscoverySourceOption } from '../backend/modules/qrCheckout/types';
import { addOrMergeCartLine, createEmptyQrCartState } from '../src/lib/qrCartLogic';
import { DEMO_MENU_ITEMS } from '../src/lib/qrDemoMenu';

test('Guest can skip everything, keep answers across cart edits, and clear answers on new order', () => {
  const sandwich = DEMO_MENU_ITEMS.find((i) => i.id === 'item-paneer-sandwich');
  assert.ok(sandwich);

  let cart = createEmptyQrCartState('table', '4', null);
  assert.equal(cart.attribution.discoveryState, 'unanswered');
  assert.equal(cart.attribution.firstVisit, null);

  // Guest answers both questions, then edits cart -> answers must stay intact
  cart = {
    ...cart,
    attribution: {
      ...cart.attribution,
      discoveryState: 'answered',
      discoverySource: 'src-meta-ad',
      discoveryLabelSnapshot: 'Instagram or Facebook ad',
      firstVisit: 'yes',
    },
  };
  cart = {
    ...cart,
    lines: addOrMergeCartLine(
      cart.lines,
      sandwich,
      { sizeId: 'regular', slotChoiceIds: {}, addonIds: [], prepNote: '' },
      1,
    ),
  };
  assert.equal(cart.lines.length, 1);
  assert.equal(cart.attribution.discoverySource, 'src-meta-ad');
  assert.equal(cart.attribution.firstVisit, 'yes');

  // Start new order -> clears cart lines and checkout answers while keeping entry point
  const fresh = createNewResetOrder(cart);
  assert.equal(fresh.lines.length, 0);
  assert.equal(fresh.attribution.discoveryState, 'unanswered');
  assert.equal(fresh.attribution.discoverySource, null);
  assert.equal(fresh.attribution.discoveryLabelSnapshot, null);
  assert.equal(fresh.attribution.firstVisit, null);
  assert.equal(fresh.attribution.tableCode, '4');
});

function createNewResetOrder(prev: ReturnType<typeof createEmptyQrCartState>) {
  return createEmptyQrCartState(
    prev.attribution.entryType,
    prev.attribution.tableCode,
    prev.attribution.campaignCode,
  );
}

test('Tracked campaign and different guest-reported discovery source stay completely separate', () => {
  const snap = buildGuestInsightSnapshot({
    qrEntryPoint: 'campaign',
    tableCode: null,
    trackedCampaignCode: 'SUMMER-REEL-20',
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-google-maps',
    discoveryLabelSnapshot: 'Google Maps',
    discoveryOtherText: null,
    firstVisitChoice: 'returning',
    knownOptions: DEFAULT_QR_CHECKOUT_SETTINGS.discoveryOptions,
  });

  assert.equal(snap.qrEntryPoint, 'campaign');
  assert.equal(snap.trackedCampaignCode, 'SUMMER-REEL-20');
  assert.equal(snap.discovery.optionId, 'src-google-maps');
  assert.equal(snap.discovery.labelSnapshot, 'Google Maps');
  assert.equal(snap.firstVisit.status, 'returning');

  const summary = buildCashierCustomerSummary(snap);
  assert.equal(summary.orderContextLine, 'Campaign SUMMER-REEL-20 · QR order');
  assert.ok(summary.customerLines.includes('Returning customer · Guest reported'));
  assert.ok(summary.customerLines.includes('Google Maps · Guest reported'));
  assert.ok(summary.staffNote.includes('Stage 5'));
});

test('Skipped, unanswered, and disabled questions stay distinct and never infer a first visit', () => {
  const skippedSnap = buildGuestInsightSnapshot({
    qrEntryPoint: 'general',
    tableCode: null,
    trackedCampaignCode: null,
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'skipped',
    discoveryOptionId: null,
    discoveryLabelSnapshot: null,
    discoveryOtherText: null,
    firstVisitChoice: 'skipped',
  });
  assert.equal(skippedSnap.discovery.state, 'skipped');
  assert.equal(skippedSnap.firstVisit.responseState, 'skipped');
  assert.equal(skippedSnap.firstVisit.status, 'unknown');

  const unansweredSnap = buildGuestInsightSnapshot({
    qrEntryPoint: 'general',
    tableCode: null,
    trackedCampaignCode: null,
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'unanswered',
    discoveryOptionId: null,
    discoveryLabelSnapshot: null,
    discoveryOtherText: null,
    firstVisitChoice: 'unanswered',
  });
  assert.equal(unansweredSnap.discovery.state, 'unanswered');
  assert.equal(unansweredSnap.firstVisit.responseState, 'unanswered');
  assert.equal(unansweredSnap.firstVisit.status, 'unknown');

  const disabledSnap = buildGuestInsightSnapshot({
    qrEntryPoint: 'general',
    tableCode: null,
    trackedCampaignCode: null,
    discoveryEnabled: false,
    firstVisitEnabled: false,
    discoveryState: 'answered',
    discoveryOptionId: 'src-google-maps',
    discoveryLabelSnapshot: 'Google Maps',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
  });
  assert.equal(disabledSnap.discovery.state, 'disabled');
  assert.equal(disabledSnap.discovery.optionId, null);
  assert.equal(disabledSnap.firstVisit.responseState, 'disabled');
  assert.equal(disabledSnap.firstVisit.status, 'unknown');
});

test('Renaming or archiving a discovery option preserves stable ID grouping and historical snapshots', () => {
  const beforeRenameSnap = buildGuestInsightSnapshot({
    qrEntryPoint: 'table',
    tableCode: '4',
    trackedCampaignCode: null,
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-meta-ad',
    discoveryLabelSnapshot: 'Instagram or Facebook ad',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
    knownOptions: DEFAULT_QR_CHECKOUT_SETTINGS.discoveryOptions,
  });

  // Owner renames src-meta-ad -> "Meta Ads" and archives "src-local-event"
  const updatedOptions: DiscoverySourceOption[] = DEFAULT_QR_CHECKOUT_SETTINGS.discoveryOptions.map(
    (opt) => {
      if (opt.id === 'src-meta-ad') return { ...opt, label: 'Meta Ads' };
      if (opt.id === 'src-local-event') return { ...opt, isArchived: true };
      return opt;
    },
  );

  const afterRenameSnap = buildGuestInsightSnapshot({
    qrEntryPoint: 'table',
    tableCode: '2',
    trackedCampaignCode: null,
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-meta-ad',
    discoveryLabelSnapshot: 'Meta Ads',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
    knownOptions: updatedOptions,
  });

  const grouped = groupDiscoveryInsightsByStableId(
    [beforeRenameSnap, afterRenameSnap],
    updatedOptions,
  );
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].optionId, 'src-meta-ad');
  assert.equal(grouped[0].currentLabel, 'Meta Ads');
  assert.equal(grouped[0].count, 2);
  assert.deepEqual(grouped[0].submittedLabels.sort(), ['Instagram or Facebook ad', 'Meta Ads']);

  // Public config hides archived options cleanly
  const publicCfg = toPublicQrCheckoutConfig({
    ...DEFAULT_QR_CHECKOUT_SETTINGS,
    discoveryOptions: updatedOptions,
  });
  assert.ok(!publicCfg.discoveryOptions.some((o) => o.id === 'src-local-event'));
  assert.equal(publicCfg.discoveryOptions.find((o) => o.id === 'src-meta-ad')?.label, 'Meta Ads');
});
