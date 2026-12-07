export type QrQuestionKey = 'discovery' | 'first_visit';

export interface DiscoverySourceOption {
  id: string;
  label: string;
  sortOrder: number;
  isArchived: boolean;
  requiresOtherText?: boolean;
}

export interface QrCheckoutSettings {
  introCopy: string;
  questionsOrder: QrQuestionKey[];
  discoveryEnabled: boolean;
  discoveryPrompt: string;
  firstVisitEnabled: boolean;
  firstVisitPrompt: string;
  discoveryOptions: DiscoverySourceOption[];
}

export interface PublicDiscoveryOption {
  id: string;
  label: string;
  requiresOtherText?: boolean;
}

export interface PublicTakeawayOption {
  label: string;
  paise: number;
}

export interface PublicQrCheckoutConfig {
  introCopy: string;
  questionsOrder: QrQuestionKey[];
  discoveryEnabled: boolean;
  discoveryPrompt: string;
  firstVisitEnabled: boolean;
  firstVisitPrompt: string;
  discoveryOptions: PublicDiscoveryOption[];
  taxLabel: string;
  takeawayOptions: PublicTakeawayOption[];
}

export type QuestionResponseState = 'answered' | 'skipped' | 'unanswered' | 'disabled';
export type FirstVisitStatus = 'first_visit' | 'returning' | 'unknown';
export type QrEntryPoint = 'general' | 'table' | 'campaign';

export type PromoAttributionChannel = 'meta' | 'google' | 'local' | '';

export interface GuestInsightAttribution {
  qrEntryPoint: QrEntryPoint;
  tableCode: string | null;
  trackedCampaignCode: string | null;
  promoCode?: string | null;
  promoRuleId?: string | null;
  promoRuleName?: string | null;
  promoChannel?: PromoAttributionChannel | string | null;
  promoLinkedCampaignId?: string | null;
  discovery: {
    state: QuestionResponseState;
    optionId: string | null;
    labelSnapshot: string | null;
    otherText: string | null;
  };
  firstVisit: {
    status: FirstVisitStatus;
    responseState: QuestionResponseState;
    labelSnapshot: string | null;
  };
}

export interface GroupedDiscoveryInsight {
  optionId: string;
  currentLabel: string;
  isArchived: boolean;
  count: number;
  submittedLabels: string[];
}

export interface CashierCustomerSummary {
  orderContextLine: string;
  customerLines: string[];
  staffNote: string;
}
