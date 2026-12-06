export const AD_CHANNELS = ['meta', 'google', 'swiggy', 'zomato'] as const;
export type AdChannel = (typeof AD_CHANNELS)[number];

export const AD_CHANNEL_LABELS: Record<AdChannel, string> = {
  meta: 'Meta',
  google: 'Google',
  swiggy: 'Swiggy',
  zomato: 'Zomato',
};

export const CARRYOVER_DAYS = 3;
export const BASELINE_WEEKS = 4;
export const DEFAULT_GROSS_MARGIN_PCT = 35;

export const MIN_CAMPAIGN_DAYS_FOR_CONFIDENCE = 3;
export const MIN_BASELINE_DAYS_MEDIUM = 3;
export const MIN_BASELINE_DAYS_HIGH = 4;

export const NOISE_Z_MEDIUM = 1.0;
export const NOISE_Z_HIGH = 1.5;

export const MAX_BUDGET_STEP_PCT = 20;

export const ROI_THRESHOLDS = {
  increaseAbove: 1.0,
  keepMin: 0,
} as const;

export const RECOMMENDATION_COPY = {
  increase: {
    signal: 'Likely worked' as const,
    action: `Increase budget by ~${MAX_BUDGET_STEP_PCT}%`,
  },
  keep: {
    signal: 'Unclear' as const,
    action: 'Keep the same and re-test',
  },
  lower: {
    signal: "Likely didn't" as const,
    action: 'Lower or pause',
  },
  inconclusive: {
    signal: 'Unclear' as const,
    action: 'Inconclusive, run longer or keep spend steady',
  },
} as const;
