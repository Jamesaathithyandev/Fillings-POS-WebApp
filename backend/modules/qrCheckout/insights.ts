import type {
  CashierCustomerSummary,
  DiscoverySourceOption,
  FirstVisitStatus,
  GroupedDiscoveryInsight,
  GuestInsightAttribution,
  PublicQrCheckoutConfig,
  QrCheckoutSettings,
  QrEntryPoint,
  QuestionResponseState,
} from './types';

export const DEFAULT_DISCOVERY_OPTIONS: DiscoverySourceOption[] = [
  { id: 'src-google-maps', label: 'Google Maps', sortOrder: 1, isArchived: false },
  { id: 'src-google-search', label: 'Google Search', sortOrder: 2, isArchived: false },
  { id: 'src-meta-ad', label: 'Instagram or Facebook ad', sortOrder: 3, isArchived: false },
  { id: 'src-instagram-reel', label: 'Instagram post or Reel', sortOrder: 4, isArchived: false },
  { id: 'src-friend-family', label: 'Friend or family', sortOrder: 5, isArchived: false },
  { id: 'src-walk-past', label: 'Walked past the cafe', sortOrder: 6, isArchived: false },
  { id: 'src-local-event', label: 'Local event or promotion', sortOrder: 7, isArchived: false },
  {
    id: 'src-other',
    label: 'Other',
    sortOrder: 8,
    isArchived: false,
    requiresOtherText: true,
  },
];

export const DEFAULT_QR_CHECKOUT_SETTINGS: QrCheckoutSettings = {
  introCopy: 'How did you find us? Two quick answers help us improve Fillings.',
  questionsOrder: ['discovery', 'first_visit'],
  discoveryEnabled: true,
  discoveryPrompt: 'How did you first hear about Fillings?',
  firstVisitEnabled: true,
  firstVisitPrompt: 'Is this your first visit to Fillings?',
  discoveryOptions: DEFAULT_DISCOVERY_OPTIONS.map((o) => ({ ...o })),
};

export function toPublicQrCheckoutConfig(
  settings: QrCheckoutSettings,
  extras?: { taxLabel?: string; takeawayOptions?: Array<{ label: string; paise: number }> },
): PublicQrCheckoutConfig {
  const activeOptions = [...settings.discoveryOptions]
    .filter((o) => !o.isArchived)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((o) => ({
      id: o.id,
      label: o.label,
      requiresOtherText: Boolean(o.requiresOtherText),
    }));

  return {
    introCopy: settings.introCopy,
    questionsOrder: [...settings.questionsOrder],
    discoveryEnabled: settings.discoveryEnabled,
    discoveryPrompt: settings.discoveryPrompt,
    firstVisitEnabled: settings.firstVisitEnabled,
    firstVisitPrompt: settings.firstVisitPrompt,
    discoveryOptions: activeOptions,
    taxLabel: extras?.taxLabel?.trim() ?? '',
    takeawayOptions: Array.isArray(extras?.takeawayOptions) ? extras.takeawayOptions : [],
  };
}

export const DEFAULT_PUBLIC_QR_CHECKOUT: PublicQrCheckoutConfig = toPublicQrCheckoutConfig(
  DEFAULT_QR_CHECKOUT_SETTINGS,
  { taxLabel: '', takeawayOptions: [] },
);

export function buildGuestInsightSnapshot(params: {
  qrEntryPoint: QrEntryPoint;
  tableCode: string | null;
  trackedCampaignCode: string | null;
  promoCode?: string | null;
  promoRuleId?: string | null;
  promoRuleName?: string | null;
  promoChannel?: string | null;
  promoLinkedCampaignId?: string | null;
  discoveryEnabled: boolean;
  firstVisitEnabled: boolean;
  discoveryState: 'answered' | 'skipped' | 'unanswered';
  discoveryOptionId: string | null;
  discoveryLabelSnapshot: string | null;
  discoveryOtherText: string | null;
  firstVisitChoice: 'first_visit' | 'returning' | 'skipped' | 'unanswered';
  knownOptions?: DiscoverySourceOption[];
}): GuestInsightAttribution {
  const promoCodeClean = params.promoCode?.trim().toUpperCase() || null;
  const promoChannelClean = params.promoChannel?.trim() || null;

  let discoveryState: QuestionResponseState = !params.discoveryEnabled
    ? 'disabled'
    : params.discoveryState;

  let optionId: string | null = null;
  let labelSnapshot: string | null = null;
  let otherText: string | null = null;

  if (promoCodeClean && promoChannelClean === 'meta') {
    const metaOpt = params.knownOptions?.find((o) => o.id === 'src-meta-ad');
    discoveryState = 'answered';
    optionId = 'src-meta-ad';
    labelSnapshot = metaOpt?.label || 'Instagram or Facebook ad';
    otherText = `Promo: ${promoCodeClean}`;
  } else if (discoveryState === 'answered' && params.discoveryOptionId) {
    optionId = params.discoveryOptionId;
    const matched = params.knownOptions?.find((o) => o.id === optionId);
    labelSnapshot = params.discoveryLabelSnapshot?.trim() || matched?.label || optionId;
    otherText = params.discoveryOtherText?.trim() || null;
  }

  let firstVisitResponseState: QuestionResponseState;
  let firstVisitStatus: FirstVisitStatus;
  let firstVisitLabelSnapshot: string | null = null;

  if (!params.firstVisitEnabled) {
    firstVisitResponseState = 'disabled';
    firstVisitStatus = 'unknown';
  } else if (params.firstVisitChoice === 'first_visit') {
    firstVisitResponseState = 'answered';
    firstVisitStatus = 'first_visit';
    firstVisitLabelSnapshot = 'Yes, first visit';
  } else if (params.firstVisitChoice === 'returning') {
    firstVisitResponseState = 'answered';
    firstVisitStatus = 'returning';
    firstVisitLabelSnapshot = 'No, I’ve been here before';
  } else if (params.firstVisitChoice === 'skipped') {
    firstVisitResponseState = 'skipped';
    firstVisitStatus = 'unknown';
  } else {
    firstVisitResponseState = 'unanswered';
    firstVisitStatus = 'unknown';
  }

  return {
    qrEntryPoint: params.qrEntryPoint,
    tableCode: params.tableCode,
    trackedCampaignCode: params.trackedCampaignCode,
    ...(promoCodeClean
      ? {
          promoCode: promoCodeClean,
          promoRuleId: params.promoRuleId ?? null,
          promoRuleName: params.promoRuleName ?? null,
          promoChannel: promoChannelClean,
          promoLinkedCampaignId: params.promoLinkedCampaignId ?? null,
        }
      : {}),
    discovery: {
      state: discoveryState,
      optionId,
      labelSnapshot,
      otherText,
    },
    firstVisit: {
      status: firstVisitStatus,
      responseState: firstVisitResponseState,
      labelSnapshot: firstVisitLabelSnapshot,
    },
  };
}

export function groupDiscoveryInsightsByStableId(
  snapshots: GuestInsightAttribution[],
  currentOptions: DiscoverySourceOption[],
): GroupedDiscoveryInsight[] {
  const optionMap = new Map(currentOptions.map((o) => [o.id, o]));
  const buckets = new Map<string, { count: number; labels: Set<string>; fallbackLabel: string }>();

  for (const snap of snapshots) {
    if (snap.discovery.state !== 'answered' || !snap.discovery.optionId) continue;
    const id = snap.discovery.optionId;
    const existing = buckets.get(id) ?? {
      count: 0,
      labels: new Set<string>(),
      fallbackLabel: snap.discovery.labelSnapshot ?? id,
    };
    existing.count += 1;
    if (snap.discovery.labelSnapshot) {
      existing.labels.add(snap.discovery.labelSnapshot);
    }
    buckets.set(id, existing);
  }

  const out: GroupedDiscoveryInsight[] = [];
  for (const [optionId, data] of buckets.entries()) {
    const opt = optionMap.get(optionId);
    out.push({
      optionId,
      currentLabel: opt?.label ?? data.fallbackLabel,
      isArchived: opt?.isArchived ?? true,
      count: data.count,
      submittedLabels: [...data.labels],
    });
  }

  return out.sort((a, b) => b.count - a.count || a.currentLabel.localeCompare(b.currentLabel));
}

export function buildCashierCustomerSummary(insight: GuestInsightAttribution): CashierCustomerSummary {
  const orderContextLine = insight.tableCode
    ? `Table ${insight.tableCode} · QR order`
    : insight.trackedCampaignCode
      ? `Campaign ${insight.trackedCampaignCode} · QR order`
      : 'Walk-in / General · QR order';

  const customerLines: string[] = [];

  if (insight.trackedCampaignCode && insight.tableCode) {
    customerLines.push(`Campaign ${insight.trackedCampaignCode} · Tracked QR link`);
  }

  if (insight.promoCode) {
    const channelHint =
      insight.promoChannel === 'meta'
        ? 'Meta Campaign → Ads online'
        : insight.promoChannel === 'google'
          ? 'Google Campaign'
          : insight.promoChannel === 'local'
            ? 'Local / Partner Promo'
            : 'Campaign Promo';
    customerLines.push(`Promo code ${insight.promoCode} (${channelHint})`);
  }

  if (insight.firstVisit.status === 'first_visit') {
    customerLines.push('First visit · Guest reported');
  } else if (insight.firstVisit.status === 'returning') {
    customerLines.push('Returning customer · Guest reported');
  } else if (insight.firstVisit.responseState === 'skipped') {
    customerLines.push('Visit status unknown · Skipped by guest');
  } else if (insight.firstVisit.responseState === 'unanswered') {
    customerLines.push('Visit status unknown · Unanswered');
  }

  if (insight.discovery.state === 'answered' && insight.discovery.labelSnapshot) {
    const detail = insight.discovery.otherText
      ? `${insight.discovery.labelSnapshot}: ${insight.discovery.otherText}`
      : insight.discovery.labelSnapshot;
    customerLines.push(`${detail} · Guest reported`);
  } else if (insight.discovery.state === 'skipped') {
    customerLines.push('Discovery source · Skipped by guest');
  } else if (insight.discovery.state === 'unanswered') {
    customerLines.push('Discovery source · Unanswered');
  }

  return {
    orderContextLine,
    customerLines,
    staffNote: 'Admin view only — eligible discounts require staff approval in Stage 5.',
  };
}
