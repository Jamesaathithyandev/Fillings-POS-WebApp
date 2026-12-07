import type {
  DailyPairingRule,
  DailyPickComponent,
  DailyPickView,
  FestiveEventView,
  MenuItemView,
  PairRole,
} from './types';

export function getIstDateOffset(offsetDays: number, now: Date = new Date()): string {
  // Format today in IST first, then shift calendar date cleanly
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = todayIst.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getIstTimeHms(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const hour = map.get('hour') === '24' ? '00' : map.get('hour') ?? '00';
  return `${hour}:${map.get('minute') ?? '00'}:${map.get('second') ?? '00'}`;
}

export function deterministicHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function computeDailyRulePrice(
  regularPaise: number,
  discountType: DailyPairingRule['discountType'],
  discountValue: number,
): number {
  if (discountType === 'percent') {
    const pct = Math.min(99, Math.max(0, discountValue));
    return Math.max(0, Math.round(regularPaise * (1 - pct / 100)));
  }
  if (discountType === 'flat') {
    return Math.max(0, regularPaise - Math.max(0, discountValue));
  }
  return regularPaise;
}

export function buildDailyPickDraft(params: {
  rule: DailyPairingRule;
  businessDate: string;
  items: MenuItemView[];
  recentItemIds: Set<string>;
}): Omit<DailyPickView, 'isAvailable' | 'unavailableReason'> | null {
  const { rule, businessDate, items, recentItemIds } = params;
  const excluded = new Set(rule.excludedItemIds);

  const candidatesBase = items.filter(
    (i) =>
      !i.isArchived &&
      i.showOnQr &&
      i.itemType === 'standard' &&
      i.isEffectivelyAvailable &&
      !excluded.has(i.id),
  );

  const chosenIds = new Set<string>();
  const components: DailyPickComponent[] = [];
  let regularTotalPaise = 0;

  for (let idx = 0; idx < rule.slotRoles.length; idx++) {
    const slot = rule.slotRoles[idx];
    const roleMatches = candidatesBase.filter((i) => i.pairRole === slot.role && !chosenIds.has(i.id));
    const pool = roleMatches.length > 0
      ? roleMatches
      : candidatesBase.filter((i) => !chosenIds.has(i.id));
    if (pool.length === 0) return null;

    // Prefer items not recently featured over previous days
    const freshPool = pool.filter((i) => !recentItemIds.has(i.id));
    const finalPool = (freshPool.length > 0 ? freshPool : pool).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const seed = deterministicHash(`${businessDate}|${rule.id}|${idx}|${slot.role}`);
    const picked = finalPool[seed % finalPool.length];
    chosenIds.add(picked.id);

    const qty = Math.max(1, Math.round(slot.quantity || 1));
    components.push({
      itemId: picked.id,
      itemName: picked.name,
      role: slot.role,
      quantity: qty,
      isAvailable: true,
    });
    regularTotalPaise += picked.walkInPricePaise * qty;
  }

  if (components.length === 0) return null;

  const sellingPricePaise = computeDailyRulePrice(
    regularTotalPaise,
    rule.discountType,
    rule.discountValue,
  );
  const savingsPaise = Math.max(0, regularTotalPaise - sellingPricePaise);

  const namesSummary = components
    .map((c) => (c.quantity > 1 ? `${c.quantity}× ${c.itemName}` : c.itemName))
    .join(' + ');

  return {
    id: `dp-${businessDate}-${rule.id}`,
    ruleId: rule.id,
    businessDate,
    name: `${rule.name}: ${namesSummary}`,
    description: `Fresh daily pairing crafted from today's kitchen picks.`,
    components,
    sellingPricePaise,
    regularPricePaise: regularTotalPaise,
    savingsPaise,
    status: rule.autoPublish ? 'published' : 'pending',
    isManualEdited: false,
    isPinned: false,
    featuredInOffers: false,
    offerTerms: 'Today Only · Daily Pick',
  };
}

export function resolveDailyPickLive(
  pick: Omit<DailyPickView, 'regularPricePaise' | 'savingsPaise' | 'isAvailable' | 'unavailableReason'> & {
    regularPricePaise?: number;
  },
  itemsById: Map<string, MenuItemView>,
  rule?: DailyPairingRule | null,
): DailyPickView {
  const excluded = new Set(rule?.excludedItemIds ?? []);
  const allItems = Array.from(itemsById.values());
  const usedIds = new Set(pick.components.map((c) => c.itemId));

  const resolvedComponents: DailyPickComponent[] = [];
  let unavailableReason: string | null = null;
  let regularTotalPaise = 0;

  for (const comp of pick.components) {
    const item = itemsById.get(comp.itemId);
    const valid =
      item && !item.isArchived && item.showOnQr && item.isEffectivelyAvailable;

    if (valid) {
      resolvedComponents.push({
        ...comp,
        itemName: item.name,
        isAvailable: true,
      });
      regularTotalPaise += item.walkInPricePaise * comp.quantity;
      continue;
    }

    // Never overwrite manual edits — mark disabled cleanly
    if (pick.isManualEdited) {
      resolvedComponents.push({ ...comp, isAvailable: false });
      unavailableReason = unavailableReason ?? `${comp.itemName} is sold out`;
      if (item) regularTotalPaise += item.walkInPricePaise * comp.quantity;
      continue;
    }

    // Auto-generated pick: try an available replacement of the same role immediately
    const replacement = allItems.find(
      (cand) =>
        !cand.isArchived &&
        cand.showOnQr &&
        cand.itemType === 'standard' &&
        cand.isEffectivelyAvailable &&
        cand.pairRole === (comp.role || ('main' as PairRole)) &&
        !usedIds.has(cand.id) &&
        !excluded.has(cand.id),
    );
    if (replacement) {
      usedIds.add(replacement.id);
      resolvedComponents.push({
        itemId: replacement.id,
        itemName: replacement.name,
        role: replacement.pairRole,
        quantity: comp.quantity,
        isAvailable: true,
      });
      regularTotalPaise += replacement.walkInPricePaise * comp.quantity;
    } else {
      resolvedComponents.push({ ...comp, isAvailable: false });
      unavailableReason = unavailableReason ?? `${comp.itemName} is sold out`;
      if (item) regularTotalPaise += item.walkInPricePaise * comp.quantity;
    }
  }

  // If auto-adjusted and pick wasn't manually edited, preserve rule discount structure cleanly
  const sellingPricePaise =
    !pick.isManualEdited && rule
      ? computeDailyRulePrice(regularTotalPaise, rule.discountType, rule.discountValue)
      : pick.sellingPricePaise;
  const savingsPaise = Math.max(0, regularTotalPaise - sellingPricePaise);

  return {
    ...pick,
    components: resolvedComponents,
    sellingPricePaise,
    regularPricePaise: regularTotalPaise,
    savingsPaise,
    isAvailable: unavailableReason === null,
    unavailableReason,
  };
}

export function isFestivalActiveAt(
  ev: Pick<FestiveEventView, 'isPaused' | 'startDate' | 'endDate' | 'startTimeIst' | 'endTimeIst'>,
  now: Date = new Date(),
): boolean {
  if (ev.isPaused) return false;
  const dateStr = getIstDateOffset(0, now);
  if (dateStr < ev.startDate || dateStr > ev.endDate) return false;

  const timeStr = getIstTimeHms(now);
  const st = ev.startTimeIst ? (ev.startTimeIst.length === 5 ? `${ev.startTimeIst}:00` : ev.startTimeIst.slice(0, 8)) : null;
  const et = ev.endTimeIst ? (ev.endTimeIst.length === 5 ? `${ev.endTimeIst}:00` : ev.endTimeIst.slice(0, 8)) : null;

  if (st && et) {
    if (st <= et) {
      if (timeStr < st || timeStr > et) return false;
    } else if (timeStr < st && timeStr > et) {
      return false;
    }
  } else if (st && timeStr < st) {
    return false;
  } else if (et && timeStr > et) {
    return false;
  }
  return true;
}

export function resolveHighestPriorityFestival(
  events: FestiveEventView[],
  now: Date = new Date(),
): FestiveEventView | null {
  const active = events
    .filter((e) => isFestivalActiveAt(e, now))
    .sort((a, b) => b.priority - a.priority || b.startDate.localeCompare(a.startDate) || a.title.localeCompare(b.title));
  return active[0] ?? null;
}
