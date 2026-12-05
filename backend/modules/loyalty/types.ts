export type LoyaltyEntryType = 'earn' | 'redeem' | 'refund_reverse_earn' | 'refund_restore_redeem';

export interface LoyaltySettings {
  isEnabled: boolean;
  pointsPer100Rupees: number;
  minEligibleSpendPaise: number;
  redeemPaisePerPoint: number;
  minRedeemPoints: number;
  launchDate: string;
}

export interface LoyaltyLedgerRow {
  id: string;
  customerId: string;
  billId: string | null;
  entryType: LoyaltyEntryType;
  pointsDelta: number;
  paiseValue: number;
  note: string;
  createdAt: string;
}

export interface CustomerLoyaltySummary {
  pointsBalance: number;
  ledger: LoyaltyLedgerRow[];
}
