import type { PublicQrCatalog } from '../menu/types';
import type { GuestInsightAttribution } from '../qrCheckout/types';
import type { MascotSuggestionMeta } from '../qrManagement/types';
import type {
  CheckoutLineInput,
  SalesAddonSnapshot,
  SalesComboSnapshot,
} from './types';

export type QrDiscountTriggerType = 'first_visit' | 'discovery_source' | 'campaign' | 'promo_code';
export type KitchenStatus = 'placed' | 'preparing' | 'ready' | 'cancelled';

export interface QrDiscountRule {
  id: string;
  name: string;
  triggerType: QrDiscountTriggerType;
  triggerValue: string;
  attributionChannel?: 'meta' | 'google' | 'local' | '';
  linkedCampaignId?: string | null;
  linkedCampaignLabel?: string | null;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minSpendPaise: number;
  maxSavingPaise: number | null;
  expiresDate: string | null;
  allowWithMenuDeals: boolean;
  maxRedemptionsPerCustomer: number | null;
  isActive: boolean;
  sortOrder: number;
}

export interface ApprovedCustomerDiscount {
  ruleId: string;
  ruleName: string;
  triggerType: QrDiscountTriggerType;
  promoCode?: string | null;
  attributionChannel?: string | null;
  linkedCampaignId?: string | null;
  discountType: 'percent' | 'flat';
  discountValue: number;
  discountPaise: number;
  approvedBy: string;
  approvedReason: string;
  approvedAt: string;
  selfReported: boolean;
}

export interface EligibleDiscountEvaluation {
  rule: QrDiscountRule;
  eligible: boolean;
  reason: string | null;
  savingPaise: number;
  finalTotalBeforeLoyaltyPaise: number;
  isBestSaving: boolean;
  selfReported: boolean;
  identityVerificationNote: string | null;
}

export interface KotLineSnapshot {
  lineKey: string;
  itemName: string;
  sizeLabel: string | null;
  addons: SalesAddonSnapshot[];
  comboComponents: SalesComboSnapshot[];
  prepNote: string;
  quantity: number;
}

export interface KotDeltaResult {
  mode: 'initial' | 'delta' | 'reprint' | 'none';
  label: string;
  addedOrIncreasedLines: KotLineSnapshot[];
  cancelledOrReducedLines: Array<KotLineSnapshot & { deltaQty: number }>;
}

export interface PublicGuestOrderItemInput {
  itemId: string;
  sizeId?: string | null;
  slotChoiceIds?: Record<string, string>;
  addonIds?: string[];
  quantity: number;
  prepNote?: string;
  offerId?: string | null;
  expectedUnitPricePaise?: number;
  mascotMeta?: MascotSuggestionMeta | null;
}

export interface PublicGuestOrderView {
  orderId: string;
  orderNumber: string;
  tableCode: string | null;
  orderType: 'dine_in' | 'takeaway';
  kitchenStatus: KitchenStatus;
  cancelReason: string | null;
  isPaid: boolean;
  billNumber: string | null;
  items: Array<{
    itemId: string;
    itemName: string;
    sizeLabel: string | null;
    summaryText: string;
    quantity: number;
    unitPricePaise: number;
    regularUnitPricePaise: number;
    lineTotalPaise: number;
  }>;
  itemSubtotalPaise: number;
  regularSubtotalPaise: number;
  menuSavingsPaise: number;
  packagingChargePaise: number;
  approvedDiscount: {
    ruleName: string;
    promoCode?: string | null;
    discountPaise: number;
  } | null;
  taxLabel: string;
  payableTotalPaise: number;
  updatedAt: string;
}

export function buildKotLineKey(line: {
  itemId?: string;
  menuItemId?: string;
  sizeId?: string | null;
  itemName?: string;
  addonIds?: string[];
  addons?: SalesAddonSnapshot[];
  slotChoiceIds?: Record<string, string>;
  comboComponents?: SalesComboSnapshot[];
  prepNote?: string;
}): string {
  const itemPart = line.itemId || line.menuItemId || line.itemName || 'item';
  const sizePart = line.sizeId ?? 'base';
  const addonPart = (
    line.addonIds ??
    line.addons?.map((a) => a.id) ??
    []
  )
    .slice()
    .sort()
    .join(',');
  const slotPart = line.slotChoiceIds
    ? Object.entries(line.slotChoiceIds)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join('|')
    : (line.comboComponents ?? [])
        .map((c) => `${c.componentItemId}:${c.quantity}`)
        .sort()
        .join('|');
  const notePart = (line.prepNote ?? '').trim().toLowerCase();
  return `${itemPart}::${sizePart}::${addonPart}::${slotPart}::${notePart}`;
}

export function computeKotDelta(params: {
  currentLines: KotLineSnapshot[];
  printedLines: KotLineSnapshot[];
  kotPrintCount: number;
  forceFullReprint?: boolean;
}): KotDeltaResult {
  const { currentLines, printedLines, kotPrintCount, forceFullReprint } = params;

  const groupedCurrent = mergeKotLines(currentLines);
  const groupedPrinted = mergeKotLines(printedLines);

  if (kotPrintCount === 0) {
    return {
      mode: 'initial',
      label: 'FULL ORDER · FIRST KOT',
      addedOrIncreasedLines: groupedCurrent,
      cancelledOrReducedLines: [],
    };
  }

  if (forceFullReprint) {
    return {
      mode: 'reprint',
      label: 'DELIBERATE REPRINT · FULL ORDER',
      addedOrIncreasedLines: groupedCurrent,
      cancelledOrReducedLines: [],
    };
  }

  const printedMap = new Map(groupedPrinted.map((l) => [l.lineKey, l]));
  const currentMap = new Map(groupedCurrent.map((l) => [l.lineKey, l]));

  const addedOrIncreasedLines: KotLineSnapshot[] = [];
  const cancelledOrReducedLines: Array<KotLineSnapshot & { deltaQty: number }> = [];

  for (const cur of groupedCurrent) {
    const prev = printedMap.get(cur.lineKey);
    const diff = cur.quantity - (prev?.quantity ?? 0);
    if (diff > 0) {
      addedOrIncreasedLines.push({
        ...cur,
        quantity: diff,
      });
    }
  }

  for (const prev of groupedPrinted) {
    const cur = currentMap.get(prev.lineKey);
    const diff = prev.quantity - (cur?.quantity ?? 0);
    if (diff > 0) {
      cancelledOrReducedLines.push({
        ...prev,
        quantity: prev.quantity,
        deltaQty: diff,
      });
    }
  }

  if (addedOrIncreasedLines.length === 0 && cancelledOrReducedLines.length === 0) {
    return {
      mode: 'none',
      label: 'NO NEW KITCHEN ITEMS',
      addedOrIncreasedLines: [],
      cancelledOrReducedLines: [],
    };
  }

  return {
    mode: 'delta',
    label: 'ADDITIONS / UPDATES SINCE LAST KOT',
    addedOrIncreasedLines,
    cancelledOrReducedLines,
  };
}

function mergeKotLines(lines: KotLineSnapshot[]): KotLineSnapshot[] {
  const map = new Map<string, KotLineSnapshot>();
  for (const l of lines) {
    if (!l || l.quantity <= 0) continue;
    const prev = map.get(l.lineKey);
    if (prev) {
      prev.quantity += l.quantity;
    } else {
      map.set(l.lineKey, { ...l });
    }
  }
  return Array.from(map.values());
}

export function evaluateEligibleQrDiscounts(params: {
  rules: QrDiscountRule[];
  insight: GuestInsightAttribution | null | undefined;
  itemSubtotalPaise: number;
  menuSavingsPaise: number;
  packagingChargePaise?: number;
  todayIst: string;
  enteredPromoCode?: string | null;
  verifiedCustomerId?: string | null;
  verifiedCustomerRedemptionCounts?: Record<string, number>;
}): EligibleDiscountEvaluation[] {
  const {
    rules,
    insight,
    itemSubtotalPaise,
    menuSavingsPaise,
    packagingChargePaise = 0,
    todayIst,
    enteredPromoCode,
    verifiedCustomerId,
    verifiedCustomerRedemptionCounts = {},
  } = params;

  const evals: EligibleDiscountEvaluation[] = [];
  const cleanPromoCode = (enteredPromoCode ?? insight?.promoCode ?? '').trim().toUpperCase();

  for (const rule of [...rules].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (!rule.isActive) continue;
    if (rule.expiresDate && todayIst > rule.expiresDate) continue;

    let triggerMatches = false;
    const selfReported = rule.triggerType !== 'campaign' && rule.triggerType !== 'promo_code';
    if (rule.triggerType === 'promo_code') {
      triggerMatches =
        Boolean(cleanPromoCode) && cleanPromoCode === rule.triggerValue.trim().toUpperCase();
    } else if (insight) {
      if (rule.triggerType === 'first_visit') {
        triggerMatches = insight.firstVisit.status === 'first_visit';
      } else if (rule.triggerType === 'discovery_source') {
        triggerMatches =
          insight.discovery.state === 'answered' &&
          insight.discovery.optionId === rule.triggerValue;
      } else if (rule.triggerType === 'campaign') {
        triggerMatches =
          insight.qrEntryPoint === 'campaign' &&
          Boolean(insight.trackedCampaignCode) &&
          insight.trackedCampaignCode!.toLowerCase() === rule.triggerValue.trim().toLowerCase();
      }
    }

    if (!triggerMatches) continue;

    let eligible = true;
    let reason: string | null = null;
    let identityVerificationNote: string | null = null;

    if (!rule.allowWithMenuDeals && menuSavingsPaise > 0) {
      eligible = false;
      reason = 'Cannot combine with combo/offer deal savings';
    } else if (itemSubtotalPaise < rule.minSpendPaise) {
      eligible = false;
      reason = `Needs ₹${Math.ceil(rule.minSpendPaise / 100)} minimum item spend`;
    } else if (rule.maxRedemptionsPerCustomer !== null) {
      if (!verifiedCustomerId) {
        identityVerificationNote =
          'Per-customer limit only enforced when verified customer identity is linked';
      } else {
        const used = verifiedCustomerRedemptionCounts[rule.id] ?? 0;
        if (used >= rule.maxRedemptionsPerCustomer) {
          eligible = false;
          reason = 'Customer redemption limit reached';
        }
      }
    }

    let savingPaise = 0;
    if (eligible) {
      const rawSaving =
        rule.discountType === 'percent'
          ? Math.round((itemSubtotalPaise * Math.min(100, Math.max(0, rule.discountValue))) / 100)
          : Math.max(0, rule.discountValue);
      const cappedByMax =
        rule.maxSavingPaise !== null && rule.maxSavingPaise >= 0
          ? Math.min(rawSaving, rule.maxSavingPaise)
          : rawSaving;
      savingPaise = Math.min(itemSubtotalPaise, cappedByMax);
      if (savingPaise <= 0) {
        eligible = false;
        reason = 'Produces ₹0 discount on current items';
      }
    }

    evals.push({
      rule,
      eligible,
      reason,
      savingPaise,
      finalTotalBeforeLoyaltyPaise:
        Math.max(0, itemSubtotalPaise - savingPaise) + Math.max(0, packagingChargePaise),
      isBestSaving: false,
      selfReported,
      identityVerificationNote,
    });
  }

  let bestIdx = -1;
  let bestSaving = 0;
  for (let i = 0; i < evals.length; i += 1) {
    if (evals[i].eligible && evals[i].savingPaise > bestSaving) {
      bestSaving = evals[i].savingPaise;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) {
    evals[bestIdx] = { ...evals[bestIdx], isBestSaving: true };
  }

  return evals;
}

export function reconcileApprovedCustomerDiscount(params: {
  currentApproved: ApprovedCustomerDiscount | null | undefined;
  rules: QrDiscountRule[];
  insight: GuestInsightAttribution | null | undefined;
  itemSubtotalPaise: number;
  menuSavingsPaise: number;
  todayIst: string;
}): {
  approved: ApprovedCustomerDiscount | null;
  notice: string | null;
} {
  const { currentApproved, rules, insight, itemSubtotalPaise, menuSavingsPaise, todayIst } = params;
  if (!currentApproved) return { approved: null, notice: null };

  const evals = evaluateEligibleQrDiscounts({
    rules,
    insight,
    itemSubtotalPaise,
    menuSavingsPaise,
    todayIst,
    enteredPromoCode: currentApproved.promoCode ?? insight?.promoCode ?? null,
  });
  const matching = evals.find((e) => e.rule.id === currentApproved.ruleId);
  if (!matching || !matching.eligible) {
    return {
      approved: null,
      notice: matching?.reason
        ? `${currentApproved.ruleName} removed: ${matching.reason}`
        : `${currentApproved.ruleName} is no longer eligible on this order.`,
    };
  }

  return {
    approved: {
      ...currentApproved,
      discountPaise: matching.savingPaise,
    },
    notice: null,
  };
}

export function resolveGuestOrderLinesAgainstCatalog(params: {
  catalog: PublicQrCatalog;
  rawLines: PublicGuestOrderItemInput[];
}): {
  resolvedLines: CheckoutLineInput[];
  staleReasons: string[];
} {
  const { catalog, rawLines } = params;
  const itemMap = new Map(catalog.items.map((i) => [i.id, i]));
  const offerMap = new Map(catalog.offers.map((o) => [o.id, o]));

  const resolvedLines: CheckoutLineInput[] = [];
  const staleReasons: string[] = [];

  for (const raw of rawLines) {
    if (!raw || !raw.itemId || !Number.isInteger(raw.quantity) || raw.quantity < 1) {
      staleReasons.push('Invalid item quantity in order.');
      continue;
    }

    const menuItem = itemMap.get(raw.itemId);
    if (!menuItem) {
      staleReasons.push('An item in your order is no longer on the live QR menu.');
      continue;
    }
    if (!menuItem.isAvailable) {
      staleReasons.push(
        `${menuItem.name} is currently unavailable (${menuItem.unavailableReason || 'sold out'}).`,
      );
      continue;
    }

    let basePricePaise = menuItem.pricePaise;
    let regularBasePaise = menuItem.regularPricePaise ?? menuItem.pricePaise;
    let sizeLabel: string | null = null;
    let resolvedSizeId: string | null = null;
    const comboComponents: SalesComboSnapshot[] = [];

    let resolvedOfferHeadline: string | null = null;
    // Apply claimed Today's Offer if valid & available
    if (raw.offerId) {
      const offer = offerMap.get(raw.offerId);
      if (!offer || !offer.isAvailable) {
        staleReasons.push(`Offer for ${menuItem.name} has expired or sold out.`);
        continue;
      }
      resolvedOfferHeadline = offer.headline;
      if (offer.dealPricePaise !== null && offer.targetItemIds.includes(menuItem.id)) {
        basePricePaise = offer.dealPricePaise;
        regularBasePaise = offer.regularPricePaise ?? regularBasePaise;
      }
    }

    if (raw.sizeId) {
      const sz = menuItem.sizes.find((s) => s.id === raw.sizeId);
      if (!sz) {
        staleReasons.push(`Selected size for ${menuItem.name} is no longer available.`);
        continue;
      }
      basePricePaise += sz.deltaPaise;
      regularBasePaise += sz.deltaPaise;
      sizeLabel = sz.label;
      resolvedSizeId = sz.id;
    }

    const cleanSlotChoices: Record<string, string> = {};
    if (menuItem.kind === 'combo' && menuItem.comboSlots && menuItem.comboSlots.length > 0) {
      let comboSlotFailed = false;
      for (const slot of menuItem.comboSlots) {
        const chosenId = raw.slotChoiceIds?.[slot.id];
        const chosen =
          (chosenId ? slot.choices.find((c) => c.itemId === chosenId) : undefined) ??
          slot.choices.find((c) => c.isDefault && c.isAvailable) ??
          slot.choices.find((c) => c.isAvailable);
        if (!chosen || !chosen.isAvailable) {
          staleReasons.push(
            `One of your choices in ${menuItem.name} (${slot.title}) sold out.`,
          );
          comboSlotFailed = true;
          break;
        }
        cleanSlotChoices[slot.id] = chosen.itemId;
        basePricePaise += chosen.deltaPaise;
        regularBasePaise = Math.max(
          basePricePaise,
          slot.choices.reduce((s, c) => s + (c.itemId === chosen.itemId ? c.regularPricePaise : 0), 0) +
            regularBasePaise -
            regularBasePaise +
            regularBasePaise,
        );
        comboComponents.push({
          componentItemId: chosen.itemId,
          componentName: chosen.name,
          quantity: slot.quantity,
        });
      }
      if (comboSlotFailed) continue;

      // Recalculate exact regular sum across selected choices cleanly
      let chosenRegSum = 0;
      for (const slot of menuItem.comboSlots) {
        const ch = slot.choices.find((c) => c.itemId === cleanSlotChoices[slot.id]);
        if (ch) chosenRegSum += ch.regularPricePaise * slot.quantity;
      }
      if (chosenRegSum > 0) {
        regularBasePaise = chosenRegSum + (resolvedSizeId ? (menuItem.sizes.find((s) => s.id === resolvedSizeId)?.deltaPaise ?? 0) : 0);
      }
    } else if (menuItem.fixedComponents && menuItem.fixedComponents.length > 0) {
      for (const fc of menuItem.fixedComponents) {
        comboComponents.push({
          componentItemId: fc.itemId,
          componentName: fc.itemName,
          quantity: fc.quantity,
        });
      }
    }

    const addons: SalesAddonSnapshot[] = [];
    const resolvedAddonIds: string[] = [];
    let addonsPaise = 0;
    for (const addonId of raw.addonIds ?? []) {
      const addon = menuItem.addons.find((a) => a.id === addonId);
      if (!addon) {
        staleReasons.push(`An extra/add-on on ${menuItem.name} is no longer available.`);
        continue;
      }
      addons.push({ id: addon.id, name: addon.name, pricePaise: addon.pricePaise });
      resolvedAddonIds.push(addon.id);
      addonsPaise += addon.pricePaise;
    }

    const unitPricePaise = basePricePaise + addonsPaise;
    const regularUnitPricePaise = Math.max(unitPricePaise, regularBasePaise + addonsPaise);

    if (
      typeof raw.expectedUnitPricePaise === 'number' &&
      raw.expectedUnitPricePaise !== unitPricePaise
    ) {
      staleReasons.push(
        `Price for ${menuItem.name} updated from ₹${(raw.expectedUnitPricePaise / 100).toFixed(2)} to ₹${(unitPricePaise / 100).toFixed(2)}.`,
      );
      continue;
    }

    const summaryParts: string[] = [];
    if (sizeLabel) summaryParts.push(sizeLabel);
    if (comboComponents.length > 0) {
      summaryParts.push(comboComponents.map((c) => `${c.quantity}× ${c.componentName}`).join(' + '));
    }
    if (addons.length > 0) summaryParts.push(`+ ${addons.map((a) => a.name).join(', ')}`);
    const cleanNote = (raw.prepNote ?? '').trim().slice(0, 140);
    if (cleanNote) summaryParts.push(`Note: ${cleanNote}`);

    resolvedLines.push({
      itemId: menuItem.id,
      itemName: menuItem.name,
      sizeId: resolvedSizeId,
      sizeLabel,
      addonIds: resolvedAddonIds.sort(),
      addonsSnapshot: addons,
      slotChoiceIds: Object.keys(cleanSlotChoices).length > 0 ? cleanSlotChoices : undefined,
      comboComponentsSnapshot: comboComponents,
      quantity: raw.quantity,
      prepNote: cleanNote,
      expectedUnitPricePaise: unitPricePaise,
      agreedUnitPricePaise: unitPricePaise,
      regularUnitPricePaise,
      summaryText: summaryParts.join(' · '),
      offerId: raw.offerId ?? null,
      offerHeadline: resolvedOfferHeadline,
      mascotMeta: raw.mascotMeta ?? null,
    });
  }

  return { resolvedLines, staleReasons };
}
