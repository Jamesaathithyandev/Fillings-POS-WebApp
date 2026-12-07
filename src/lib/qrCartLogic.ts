import type { MascotSuggestionMeta } from '../../backend/modules/qrManagement/types';
import type {
  DemoMenuItem,
  DietaryType,
  QrVisitAttribution,
} from './qrDemoMenu';

export interface CartSelection {
  sizeId: string | null;
  slotChoiceIds: Record<string, string>;
  addonIds: string[];
  prepNote: string;
}

export interface QrCartLine {
  lineKey: string;
  itemId: string;
  kind: 'item' | 'combo';
  name: string;
  photo: string;
  quantity: number;
  unitPricePaise: number;
  regularUnitPricePaise: number;
  offerId?: string | null;
  mascotMeta?: MascotSuggestionMeta | null;
  selection: CartSelection;
  summaryText: string;
  upgradedFrom?: {
    sourceLine: QrCartLine;
  };
}

export interface QrAppliedPromo {
  code: string;
  ruleId: string;
  ruleName: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  savingPaise: number;
  attributionChannel: 'meta' | 'google' | 'local' | '';
  linkedCampaignId: string | null;
}

export interface QrCartState {
  lines: QrCartLine[];
  rejectedUpgradeComboIds: string[];
  orderType?: 'dine_in' | 'takeaway';
  packagingPaise?: number;
  appliedPromo?: QrAppliedPromo | null;
  pendingSubmitIdempotencyKey?: string;
  pendingSubmitPayloadHash?: string;
  attribution: QrVisitAttribution;
}

export function createEmptyQrCartState(
  entryType: QrVisitAttribution['entryType'],
  tableCode: string | null,
  campaignCode: string | null,
): QrCartState {
  return {
    lines: [],
    rejectedUpgradeComboIds: [],
    orderType: tableCode ? 'dine_in' : 'takeaway',
    packagingPaise: 0,
    appliedPromo: null,
    attribution: {
      entryType,
      tableCode,
      campaignCode,
      orderChannel:
        entryType === 'campaign'
          ? 'qr_campaign'
          : tableCode
            ? 'qr_table'
            : 'qr_takeaway',
      discoveryState: 'unanswered',
      discoverySource: null,
      discoveryLabelSnapshot: null,
      discoveryOtherText: null,
      firstVisit: null,
    },
  };
}

export interface CartDriftIssue {
  lineKey: string;
  itemName: string;
  kind: 'unavailable' | 'price_changed';
  reason: string;
  oldUnitPricePaise: number;
  newUnitPricePaise: number | null;
}

export function computeItemPricing(
  item: DemoMenuItem,
  selection: CartSelection,
): {
  unitPricePaise: number;
  regularUnitPricePaise: number;
  savingsPerUnitPaise: number;
  summaryText: string;
  missingRequiredSlot: boolean;
} {
  let addonsPaise = 0;
  const addonNames: string[] = [];
  for (const addonId of selection.addonIds) {
    const found = item.addons?.find((a) => a.id === addonId);
    if (found) {
      addonsPaise += found.pricePaise;
      addonNames.push(found.name);
    }
  }

  if (item.kind === 'combo' && item.comboSlots && item.comboSlots.length > 0) {
    let deltaPaise = 0;
    let regularSlotsPaise = 0;
    const choiceNames: string[] = [];
    let missingRequiredSlot = false;

    for (const slot of item.comboSlots) {
      const availableFallback =
        slot.choices.find((c) => c.isDefault && c.isAvailable !== false) ??
        slot.choices.find((c) => c.isAvailable !== false) ??
        slot.choices[0];
      const chosenId = selection.slotChoiceIds[slot.id] ?? availableFallback?.itemId;
      const choice = slot.choices.find((c) => c.itemId === chosenId);
      if (!choice || choice.isAvailable === false) {
        missingRequiredSlot = true;
      }
      if (choice) {
        deltaPaise += choice.deltaPaise;
        regularSlotsPaise += choice.regularPricePaise;
        choiceNames.push(choice.name);
      }
    }

    const unitPricePaise = Math.max(0, item.pricePaise + deltaPaise + addonsPaise);
    const regularUnitPricePaise = regularSlotsPaise + addonsPaise;
    const savingsPerUnitPaise = Math.max(0, regularUnitPricePaise - unitPricePaise);
    const parts = [...choiceNames];
    if (addonNames.length > 0) parts.push(`+ ${addonNames.join(', ')}`);
    if (selection.prepNote.trim()) parts.push(`Note: ${selection.prepNote.trim()}`);

    return {
      unitPricePaise,
      regularUnitPricePaise,
      savingsPerUnitPaise,
      summaryText: parts.join(' · '),
      missingRequiredSlot,
    };
  }

  const size = item.sizes?.find((s) => s.id === selection.sizeId) ?? item.sizes?.[0] ?? null;
  const sizeDelta = size ? size.deltaPaise : 0;
  const unitPricePaise = Math.max(0, item.pricePaise + sizeDelta + addonsPaise);
  const regularBase = item.regularPricePaise ?? item.pricePaise;
  const regularUnitPricePaise = regularBase + sizeDelta + addonsPaise;
  const savingsPerUnitPaise = Math.max(0, regularUnitPricePaise - unitPricePaise);

  const parts: string[] = [];
  if (size) parts.push(size.label);
  if (addonNames.length > 0) parts.push(`+ ${addonNames.join(', ')}`);
  if (selection.prepNote.trim()) parts.push(`Note: ${selection.prepNote.trim()}`);

  return {
    unitPricePaise,
    regularUnitPricePaise,
    savingsPerUnitPaise,
    summaryText: parts.join(' · '),
    missingRequiredSlot: item.isAvailable === false,
  };
}

export function buildLineKey(itemId: string, selection: CartSelection): string {
  const slotPairs = Object.entries(selection.slotChoiceIds)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
  const addons = [...selection.addonIds].sort().join(',');
  return `${itemId}|${selection.sizeId ?? ''}|${slotPairs}|${addons}|${selection.prepNote.trim().toLowerCase()}`;
}

export function addOrMergeCartLine(
  lines: QrCartLine[],
  item: DemoMenuItem,
  selection: CartSelection,
  quantity: number,
  upgradedFrom?: { sourceLine: QrCartLine },
  offerId?: string | null,
  mascotMeta?: MascotSuggestionMeta | null,
): QrCartLine[] {
  const pricing = computeItemPricing(item, selection);
  const lineKey = buildLineKey(item.id, selection);
  const next = [...lines];
  const idx = next.findIndex(
    (l) =>
      l.lineKey === lineKey &&
      !upgradedFrom &&
      !mascotMeta &&
      !l.mascotMeta &&
      (l.offerId ?? null) === (offerId ?? null),
  );
  if (idx >= 0) {
    next[idx] = {
      ...next[idx],
      quantity: next[idx].quantity + quantity,
    };
    return next;
  }
  const uniqueKey = upgradedFrom || mascotMeta ? `${lineKey}|m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : lineKey;
  next.push({
    lineKey: uniqueKey,
    itemId: item.id,
    kind: item.kind,
    name: item.name,
    photo: item.photo,
    quantity,
    unitPricePaise: pricing.unitPricePaise,
    regularUnitPricePaise: pricing.regularUnitPricePaise,
    offerId: offerId ?? null,
    mascotMeta: mascotMeta ?? null,
    selection,
    summaryText: pricing.summaryText,
    upgradedFrom,
  });
  return next;
}

export function detectCartDrift(
  lines: QrCartLine[],
  liveItems: DemoMenuItem[],
): CartDriftIssue[] {
  const byId = new Map(liveItems.map((i) => [i.id, i]));
  const issues: CartDriftIssue[] = [];

  for (const line of lines) {
    const live = byId.get(line.itemId);
    if (!live || live.isAvailable === false) {
      issues.push({
        lineKey: line.lineKey,
        itemName: line.name,
        kind: 'unavailable',
        reason: live?.unavailableReason || 'This item is no longer available on the QR menu.',
        oldUnitPricePaise: line.unitPricePaise,
        newUnitPricePaise: null,
      });
      continue;
    }

    if (live.kind === 'combo' && live.comboSlots) {
      let unavailableChoice: string | null = null;
      for (const slot of live.comboSlots) {
        const chosenId = line.selection.slotChoiceIds[slot.id];
        const ch = slot.choices.find((c) => c.itemId === chosenId);
        if (ch && ch.isAvailable === false) {
          unavailableChoice = ch.name;
          break;
        }
      }
      if (unavailableChoice) {
        issues.push({
          lineKey: line.lineKey,
          itemName: line.name,
          kind: 'unavailable',
          reason: `${unavailableChoice} in this combo is now sold out.`,
          oldUnitPricePaise: line.unitPricePaise,
          newUnitPricePaise: null,
        });
        continue;
      }
    }

    const updated = computeItemPricing(live, line.selection);
    if (updated.unitPricePaise !== line.unitPricePaise) {
      issues.push({
        lineKey: line.lineKey,
        itemName: line.name,
        kind: 'price_changed',
        reason: `Price updated from ${formatSimpleRupees(line.unitPricePaise)} to ${formatSimpleRupees(updated.unitPricePaise)}.`,
        oldUnitPricePaise: line.unitPricePaise,
        newUnitPricePaise: updated.unitPricePaise,
      });
    }
  }

  return issues;
}

export function applyCartDriftConfirmation(
  lines: QrCartLine[],
  liveItems: DemoMenuItem[],
): QrCartLine[] {
  const byId = new Map(liveItems.map((i) => [i.id, i]));
  const out: QrCartLine[] = [];

  for (const line of lines) {
    const live = byId.get(line.itemId);
    if (!live || live.isAvailable === false) continue;

    if (live.kind === 'combo' && live.comboSlots) {
      const hasSoldOutChoice = live.comboSlots.some((slot) => {
        const ch = slot.choices.find((c) => c.itemId === line.selection.slotChoiceIds[slot.id]);
        return ch ? ch.isAvailable === false : false;
      });
      if (hasSoldOutChoice) continue;
    }

    const updated = computeItemPricing(live, line.selection);
    out.push({
      ...line,
      name: live.name,
      photo: live.photo,
      unitPricePaise: updated.unitPricePaise,
      regularUnitPricePaise: updated.regularUnitPricePaise,
      summaryText: updated.summaryText,
    });
  }
  return out;
}

export interface UpgradeOpportunity {
  suggestionKey: string;
  mode: 'combo_upgrade' | 'pairing_add';
  sourceLine?: QrCartLine;
  targetItem: DemoMenuItem;
  extraCostPaise: number;
  savingVsSeparatePaise: number;
  proposedSelection: CartSelection;
  headline: string;
}

export function findCartUpgradeOpportunity(
  lines: QrCartLine[],
  menuItems: DemoMenuItem[],
  rejectedSuggestionKeys: string[],
): UpgradeOpportunity | null {
  if (lines.length === 0) return null;

  const combos = menuItems.filter(
    (m) =>
      m.kind === 'combo' &&
      m.isAvailable !== false &&
      m.upgradeFromItemIds &&
      m.upgradeFromItemIds.length > 0 &&
      !rejectedSuggestionKeys.includes(m.id),
  );

  // 1. Combo Upgrade (replaces 1 qty of qualifying standalone item with a saving combo)
  for (const line of lines) {
    if (line.kind !== 'item') continue;
    for (const combo of combos) {
      if (!combo.upgradeFromItemIds?.includes(line.itemId)) continue;
      if (!combo.comboSlots || combo.comboSlots.length === 0) continue;

      const slotChoiceIds: Record<string, string> = {};
      let missingAvailableChoice = false;
      for (const slot of combo.comboSlots) {
        const directMatch = slot.choices.find(
          (c) => c.itemId === line.itemId && c.isAvailable !== false,
        );
        const fallback =
          slot.choices.find((c) => c.isDefault && c.isAvailable !== false) ??
          slot.choices.find((c) => c.isAvailable !== false);
        const picked = directMatch ?? fallback;
        if (!picked) {
          missingAvailableChoice = true;
          break;
        }
        slotChoiceIds[slot.id] = picked.itemId;
      }
      if (missingAvailableChoice) continue;

      const validAddonIds = new Set((combo.addons ?? []).map((a) => a.id));
      const keptAddons = line.selection.addonIds.filter((id) => validAddonIds.has(id));
      const proposedSelection: CartSelection = {
        sizeId: null,
        slotChoiceIds,
        addonIds: keptAddons,
        prepNote: line.selection.prepNote,
      };

      const comboPricing = computeItemPricing(combo, proposedSelection);
      if (comboPricing.savingsPerUnitPaise <= 0) continue;
      const extraCostPaise = Math.max(0, comboPricing.unitPricePaise - line.unitPricePaise);
      const otherChoicesNames = combo.comboSlots
        .filter((s) => slotChoiceIds[s.id] !== line.itemId)
        .map((s) => s.choices.find((c) => c.itemId === slotChoiceIds[s.id])?.name)
        .filter(Boolean);

      return {
        suggestionKey: combo.id,
        mode: 'combo_upgrade',
        sourceLine: line,
        targetItem: combo,
        extraCostPaise,
        savingVsSeparatePaise: comboPricing.savingsPerUnitPaise,
        proposedSelection,
        headline: `Your ${line.name} is part of ${combo.name}. Add ${otherChoicesNames.join(' + ')} for ${formatSimpleRupees(extraCostPaise)} more?`,
      };
    }
  }

  // 2. Compatible pairing suggestion (drink -> side -> dessert missing from cart)
  const itemById = new Map(menuItems.map((i) => [i.id, i]));
  const presentRoles = new Set<string>();
  const cartItemIds = new Set<string>();
  for (const l of lines) {
    cartItemIds.add(l.itemId);
    const meta = itemById.get(l.itemId);
    if (meta?.pairRole) presentRoles.add(meta.pairRole);
    if (l.kind === 'combo') presentRoles.add('combo');
  }

  const desiredRoleOrder: Array<{ missing: string; promptPrefix: string }> = !presentRoles.has('drink') && !presentRoles.has('combo')
    ? [{ missing: 'drink', promptPrefix: 'Make it a meal? Add' }]
    : !presentRoles.has('side')
      ? [{ missing: 'side', promptPrefix: 'Pair with a crisp side? Add' }]
      : !presentRoles.has('dessert')
        ? [{ missing: 'dessert', promptPrefix: 'Sweet finish? Add' }]
        : [];

  for (const step of desiredRoleOrder) {
    const candidate = menuItems
      .filter(
        (m) =>
          m.kind === 'item' &&
          m.isAvailable !== false &&
          m.pairRole === step.missing &&
          !cartItemIds.has(m.id) &&
          !rejectedSuggestionKeys.includes(`pair:${m.id}`),
      )
      .sort((a, b) => (b.badge ? 1 : 0) - (a.badge ? 1 : 0) || a.pricePaise - b.pricePaise)[0];

    if (candidate) {
      return {
        suggestionKey: `pair:${candidate.id}`,
        mode: 'pairing_add',
        targetItem: candidate,
        extraCostPaise: candidate.pricePaise,
        savingVsSeparatePaise: 0,
        proposedSelection: {
          sizeId: candidate.sizes?.[0]?.id ?? null,
          slotChoiceIds: {},
          addonIds: [],
          prepNote: '',
        },
        headline: `${step.promptPrefix} ${candidate.name} for ${formatSimpleRupees(candidate.pricePaise)} more?`,
      };
    }
  }

  return null;
}

export function verifyUpgradeBeforeAccept(
  opportunity: UpgradeOpportunity,
  freshItems: DemoMenuItem[],
):
  | { ok: true; refreshedOpportunity: UpgradeOpportunity }
  | { ok: false; reason: string } {
  const freshTarget = freshItems.find((i) => i.id === opportunity.targetItem.id);
  if (!freshTarget || freshTarget.isAvailable === false) {
    return {
      ok: false,
      reason: `${opportunity.targetItem.name} just sold out and is no longer available.`,
    };
  }

  if (freshTarget.kind === 'combo' && freshTarget.comboSlots) {
    for (const slot of freshTarget.comboSlots) {
      const ch = slot.choices.find((c) => c.itemId === opportunity.proposedSelection.slotChoiceIds[slot.id]);
      if (ch && ch.isAvailable === false) {
        return {
          ok: false,
          reason: `${ch.name} inside this combo just sold out.`,
        };
      }
    }
  }

  const freshPricing = computeItemPricing(freshTarget, opportunity.proposedSelection);
  const freshExtra =
    opportunity.mode === 'combo_upgrade' && opportunity.sourceLine
      ? Math.max(0, freshPricing.unitPricePaise - opportunity.sourceLine.unitPricePaise)
      : freshPricing.unitPricePaise;

  if (freshExtra !== opportunity.extraCostPaise) {
    return {
      ok: false,
      reason: `Price updated from ${formatSimpleRupees(opportunity.extraCostPaise)} to ${formatSimpleRupees(freshExtra)}. Please review again before adding.`,
    };
  }

  return {
    ok: true,
    refreshedOpportunity: {
      ...opportunity,
      targetItem: freshTarget,
      extraCostPaise: freshExtra,
      savingVsSeparatePaise: freshPricing.savingsPerUnitPaise,
    },
  };
}

function formatSimpleRupees(paise: number): string {
  const r = paise / 100;
  return Number.isInteger(r)
    ? `₹${r.toLocaleString('en-IN')}`
    : `₹${r.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function applyCartUpgrade(
  lines: QrCartLine[],
  opportunity: UpgradeOpportunity,
  telemetryEventId?: string,
): { lines: QrCartLine[]; upgradedLineKey: string } {
  const mascotMeta: MascotSuggestionMeta | null = telemetryEventId
    ? {
        telemetryEventId,
        suggestionKind: opportunity.mode === 'combo_upgrade' ? 'combo_upgrade' : 'pairing_add',
        suggestionKey: opportunity.suggestionKey,
        label: opportunity.targetItem.name,
        targetItemId: opportunity.targetItem.id,
        originalUnitPricePaise:
          opportunity.mode === 'combo_upgrade' && opportunity.sourceLine
            ? opportunity.sourceLine.unitPricePaise
            : 0,
        extraPaidPerUnitPaise: opportunity.extraCostPaise,
      }
    : null;

  if (opportunity.mode === 'pairing_add' || !opportunity.sourceLine) {
    const withPairing = addOrMergeCartLine(
      lines,
      opportunity.targetItem,
      opportunity.proposedSelection,
      1,
      undefined,
      null,
      mascotMeta,
    );
    const inserted = withPairing[withPairing.length - 1];
    return { lines: withPairing, upgradedLineKey: inserted.lineKey };
  }

  const next: QrCartLine[] = [];
  let removedOne = false;
  let singleSourceCopy: QrCartLine = { ...opportunity.sourceLine, quantity: 1 };

  for (const l of lines) {
    if (!removedOne && l.lineKey === opportunity.sourceLine.lineKey) {
      removedOne = true;
      singleSourceCopy = { ...l, quantity: 1 };
      if (l.quantity > 1) {
        next.push({ ...l, quantity: l.quantity - 1 });
      }
    } else {
      next.push(l);
    }
  }

  const mergedSelection: CartSelection = {
    ...opportunity.proposedSelection,
    prepNote:
      opportunity.proposedSelection.prepNote || singleSourceCopy.selection.prepNote,
  };

  const withCombo = addOrMergeCartLine(
    next,
    opportunity.targetItem,
    mergedSelection,
    1,
    { sourceLine: singleSourceCopy },
    null,
    mascotMeta,
  );
  const inserted = withCombo[withCombo.length - 1];
  return { lines: withCombo, upgradedLineKey: inserted.lineKey };
}

export function undoCartUpgrade(lines: QrCartLine[], upgradedLineKey: string): QrCartLine[] {
  const target = lines.find((l) => l.lineKey === upgradedLineKey);
  if (!target) return lines;

  // Pairing add -> simply remove 1 qty of the added item
  if (!target.upgradedFrom) {
    return lines
      .map((l) => (l.lineKey === upgradedLineKey ? { ...l, quantity: l.quantity - 1 } : l))
      .filter((l) => l.quantity > 0);
  }

  const restoredSource = target.upgradedFrom.sourceLine;
  const remaining = lines.filter((l) => l.lineKey !== upgradedLineKey);
  const existingIdx = remaining.findIndex(
    (l) =>
      l.itemId === restoredSource.itemId &&
      buildLineKey(l.itemId, l.selection) ===
        buildLineKey(restoredSource.itemId, restoredSource.selection),
  );
  if (existingIdx >= 0) {
    remaining[existingIdx] = {
      ...remaining[existingIdx],
      quantity: remaining[existingIdx].quantity + 1,
    };
    return remaining;
  }
  return [restoredSource, ...remaining];
}

export interface GuidedPreferences {
  appetite: 'quick_bite' | 'full_meal' | 'share' | 'skip';
  dietary: 'veg' | 'any' | 'skip';
  excludeAllergens: string[];
  budget: 'under_180' | '180_300' | 'over_300' | 'any' | 'skip';
}

export interface GuidedRecommendationResult {
  picks: Array<{ item: DemoMenuItem; reason: string }>;
  emptyExplanation: string | null;
  relaxSuggestions: Array<{ label: string; patch: Partial<GuidedPreferences> }>;
}

export function recommendFromPreferences(
  items: DemoMenuItem[],
  prefs: GuidedPreferences,
): GuidedRecommendationResult {
  const availableItems = items.filter((item) => item.isAvailable !== false);

  const matches = availableItems.filter((item) => {
    if (prefs.dietary === 'veg' && item.dietary !== 'veg') return false;
    if (prefs.excludeAllergens.length > 0) {
      const itemAllergens = new Set((item.allergens ?? []).map((a) => a.toLowerCase()));
      if (prefs.excludeAllergens.some((ex) => itemAllergens.has(ex.toLowerCase()))) return false;
      if (prefs.excludeAllergens.includes('egg') && item.dietary === 'egg') return false;
    }
    if (prefs.budget === 'under_180' && item.pricePaise > 18_000) return false;
    if (prefs.budget === '180_300' && (item.pricePaise < 18_000 || item.pricePaise > 32_000)) {
      return false;
    }
    if (prefs.budget === 'over_300' && item.pricePaise < 30_000) return false;

    if (prefs.appetite === 'quick_bite' && item.pairRole && !['side', 'drink', 'dessert'].includes(item.pairRole)) {
      return false;
    }
    if (prefs.appetite === 'full_meal' && item.kind !== 'combo' && item.pairRole && item.pairRole !== 'main') {
      return false;
    }
    if (prefs.appetite === 'share' && item.kind !== 'combo' && item.pairRole !== 'side' && item.pairRole !== 'shareable') {
      return false;
    }

    return true;
  });

  if (matches.length === 0) {
    const activeFilters: string[] = [];
    const relaxSuggestions: Array<{ label: string; patch: Partial<GuidedPreferences> }> = [];
    if (prefs.budget !== 'any' && prefs.budget !== 'skip') {
      activeFilters.push('budget limit');
      relaxSuggestions.push({ label: 'Remove budget limit', patch: { budget: 'any' } });
    }
    if (prefs.excludeAllergens.length > 0) {
      activeFilters.push(`excluding ${prefs.excludeAllergens.join(', ')}`);
      relaxSuggestions.push({ label: 'Clear allergen exclusions', patch: { excludeAllergens: [] } });
    }
    if (prefs.appetite !== 'skip') {
      activeFilters.push(prefs.appetite.replace('_', ' '));
      relaxSuggestions.push({ label: 'Show any portion size', patch: { appetite: 'skip' } });
    }

    return {
      picks: [],
      emptyExplanation:
        activeFilters.length > 0
          ? `No available menu items match all filters right now (${activeFilters.join(' + ')}). Try adjusting one below:`
          : 'No items are currently available.',
      relaxSuggestions,
    };
  }

  const scored = matches.map((item) => {
    let score = 0;
    if (item.isSpecial) score += 2;
    if (item.badge === 'Popular' || item.badge === 'New') score += 1;
    if (item.kind === 'combo') score += 1;
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score || a.item.pricePaise - b.item.pricePaise);

  return {
    picks: scored.slice(0, 3).map(({ item }) => {
      const reasons: string[] = [dietaryLabel(item.dietary)];
      if (item.kind === 'combo' && item.regularPricePaise && item.regularPricePaise > item.pricePaise) {
        reasons.push(`saves ${formatSimpleRupees(item.regularPricePaise - item.pricePaise)}`);
      } else if (item.badge) {
        reasons.push(item.badge);
      }
      if (prefs.budget === 'under_180') reasons.push('under ₹180');
      else if (prefs.budget === '180_300') reasons.push('fits ₹180–₹300');
      return { item, reason: reasons.join(' · ') };
    }),
    emptyExplanation: null,
    relaxSuggestions: [],
  };
}

export function dietaryLabel(d: DietaryType): string {
  if (d === 'veg') return 'Veg';
  if (d === 'egg') return 'Contains Egg';
  return 'Non-Veg';
}
