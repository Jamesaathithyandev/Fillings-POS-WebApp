import {
  getIstDateOffset,
  resolveHighestPriorityFestival,
} from './dailyFestiveLogic';
import type {
  DailyPickView,
  MenuItemView,
  MenuOfferView,
  MenuPayload,
  OfferDiscountType,
  PublicQrCatalog,
  PublicQrComboSlot,
  PublicQrFestival,
  PublicQrMenuItem,
  PublicQrOffer,
} from './types';

export function resolvePublicPhotoUrl(
  photoStorageId: string | null,
  photoUrl: string,
  fallback = '/design/paneer-tikka-sandwich.webp',
): string {
  if (photoStorageId) {
    return `/api/public/menu/photos/${encodeURIComponent(photoStorageId)}`;
  }
  if (photoUrl.trim()) return photoUrl.trim();
  return fallback;
}

export function getIstDateTimeParts(now: Date = new Date()): {
  dateStr: string;
  timeStr: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const hour = map.get('hour') === '24' ? '00' : map.get('hour') ?? '00';
  return {
    dateStr: `${map.get('year')}-${map.get('month')}-${map.get('day')}`,
    timeStr: `${hour}:${map.get('minute') ?? '00'}:${map.get('second') ?? '00'}`,
  };
}

function normalizeTimeHms(t: string | null): string | null {
  if (!t) return null;
  const trimmed = t.trim();
  if (!trimmed) return null;
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed.slice(0, 8);
}

export function isOfferScheduledActiveNow(
  offer: Pick<
    MenuOfferView,
    'isArchived' | 'isPaused' | 'startDate' | 'endDate' | 'startTimeIst' | 'endTimeIst'
  >,
  now: Date = new Date(),
): boolean {
  if (offer.isArchived || offer.isPaused) return false;
  const { dateStr, timeStr } = getIstDateTimeParts(now);

  if (offer.startDate && dateStr < offer.startDate) return false;
  if (offer.endDate && dateStr > offer.endDate) return false;

  const startT = normalizeTimeHms(offer.startTimeIst);
  const endT = normalizeTimeHms(offer.endTimeIst);
  if (startT && endT) {
    if (startT <= endT) {
      if (timeStr < startT || timeStr > endT) return false;
    } else {
      if (timeStr < startT && timeStr > endT) return false;
    }
  } else if (startT && timeStr < startT) {
    return false;
  } else if (endT && timeStr > endT) {
    return false;
  }

  return true;
}

export function computeOfferDealPrice(
  regularPaise: number,
  discountType: OfferDiscountType,
  discountValue: number,
): number {
  if (discountType === 'fixed_price') return Math.max(0, discountValue);
  if (discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, discountValue));
    return Math.max(0, Math.round(regularPaise * (1 - pct / 100)));
  }
  return Math.max(0, regularPaise - Math.max(0, discountValue));
}

export function evaluateOfferAgainstMenu(
  offer: Omit<
    MenuOfferView,
    | 'isScheduledActiveNow'
    | 'effectiveDealAvailable'
    | 'regularPricePaise'
    | 'dealPricePaise'
    | 'savingsPaise'
    | 'primaryTargetItemId'
  >,
  itemById: Map<string, MenuItemView>,
  now: Date = new Date(),
): MenuOfferView {
  const scheduled = isOfferScheduledActiveNow(offer, now);
  const linkedItems = offer.targetItemIds
    .map((id) => itemById.get(id))
    .filter((i): i is MenuItemView => Boolean(i && !i.isArchived && i.showOnQr));

  const availableTargets = linkedItems.filter((i) => i.isEffectivelyAvailable);
  const primary = availableTargets[0] ?? linkedItems[0] ?? null;

  const baseRegular = primary ? primary.walkInPricePaise : null;
  const dealPrice =
    baseRegular !== null
      ? computeOfferDealPrice(baseRegular, offer.discountType, offer.discountValue)
      : offer.discountType === 'fixed_price'
        ? offer.discountValue
        : null;
  const savings =
    baseRegular !== null && dealPrice !== null && baseRegular > dealPrice
      ? baseRegular - dealPrice
      : null;

  const hasAnyAvailableTarget =
    offer.targetItemIds.length === 0 || availableTargets.length > 0;

  return {
    ...offer,
    isScheduledActiveNow: scheduled,
    effectiveDealAvailable: scheduled && hasAnyAvailableTarget,
    regularPricePaise: baseRegular,
    dealPricePaise: dealPrice,
    savingsPaise: savings,
    primaryTargetItemId: primary?.id ?? null,
  };
}

export function computeComboDefaultRegularPaise(
  item: Pick<MenuItemView, 'itemType' | 'comboComponents' | 'comboSlots'>,
  itemById: Map<string, MenuItemView>,
): number | null {
  if (item.itemType !== 'combo') return null;

  if (item.comboSlots.length > 0) {
    let total = 0;
    for (const slot of item.comboSlots) {
      const def =
        slot.choices.find((c) => c.isDefault && c.isAvailable) ??
        slot.choices.find((c) => c.isAvailable) ??
        slot.choices[0];
      if (!def) continue;
      total += def.regularPricePaise * slot.quantity;
    }
    return total > 0 ? total : null;
  }

  if (item.comboComponents.length > 0) {
    let total = 0;
    for (const comp of item.comboComponents) {
      const target = itemById.get(comp.componentItemId);
      if (target) total += target.walkInPricePaise * comp.quantity;
    }
    return total > 0 ? total : null;
  }

  return null;
}

export function buildPublicQrCatalog(
  menu: MenuPayload,
  now: Date = new Date(),
  options?: { previewAsOfIst?: string | null; extraDailyPicksForDate?: DailyPickView[] },
): PublicQrCatalog {
  const publishedCategories = menu.categories
    .filter((c) => !c.isArchived && c.isPublished)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const publishedCatIds = new Set(publishedCategories.map((c) => c.id));

  const addonById = new Map(
    menu.addons.filter((a) => !a.isArchived && a.isAvailable).map((a) => [a.id, a]),
  );
  const itemById = new Map(menu.items.map((i) => [i.id, i]));

  const visibleItems: PublicQrMenuItem[] = [];

  for (const item of menu.items) {
    if (item.isArchived || !item.showOnQr) continue;
    if (item.itemType === 'combo' && item.isComboPaused) continue;
    if (item.itemType === 'standard' && !publishedCatIds.has(item.categoryId)) continue;

    const itemAddons = item.addonIds
      .map((id) => addonById.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((a) => ({ id: a.id, name: a.name, pricePaise: a.pricePaise }));

    const itemSizes = item.sizes
      .filter((s) => !s.isArchived)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({
        id: s.id,
        label: s.label,
        deltaPaise: s.effectiveWalkInPaise - item.walkInPricePaise,
      }));

    let comboSlots: PublicQrComboSlot[] | undefined;
    let isAvailable = item.isEffectivelyAvailable;
    let unavailableReason = item.unavailableReason;

    if (item.itemType === 'combo' && item.comboSlots.length > 0) {
      comboSlots = [...item.comboSlots]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((slot) => ({
          id: slot.id,
          title: slot.title,
          quantity: slot.quantity,
          choices: [...slot.choices]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((ch) => ({
              itemId: ch.itemId,
              name: ch.itemName,
              dietary: ch.dietary,
              regularPricePaise: ch.regularPricePaise,
              deltaPaise: ch.extraPaise,
              isAvailable: ch.isAvailable,
              isDefault: ch.isDefault,
            })),
        }));

      if (isAvailable) {
        for (const slot of comboSlots) {
          if (!slot.choices.some((c) => c.isAvailable)) {
            isAvailable = false;
            unavailableReason = `No available options left for ${slot.title}`;
            break;
          }
        }
      }
    }

    const regularPricePaise = computeComboDefaultRegularPaise(item, itemById);

    const badge: PublicQrMenuItem['badge'] = item.isNew
      ? 'New'
      : item.isSpecial
        ? 'Special'
        : item.isRecommended
          ? 'Popular'
          : undefined;

    const upgradeFromItemIds =
      item.itemType === 'combo'
        ? Array.from(
            new Set([
              ...item.comboComponents.map((c) => c.componentItemId),
              ...(comboSlots?.flatMap((s) => s.choices.map((c) => c.itemId)) ?? []),
            ]),
          )
        : undefined;

    visibleItems.push({
      id: item.id,
      kind: item.itemType === 'combo' ? 'combo' : 'item',
      categoryId: item.itemType === 'combo' ? 'combos' : item.categoryId,
      name: item.name,
      description: item.description,
      photo: resolvePublicPhotoUrl(
        item.photoStorageId,
        item.photoUrl,
        item.itemType === 'combo'
          ? '/design/coffee-sandwich-combo.png'
          : '/design/paneer-tikka-sandwich.webp',
      ),
      dietary: item.dietary,
      allergens: item.allergens ?? [],
      pairRole: item.pairRole ?? 'main',
      badge,
      isNew: item.isNew,
      isSpecial: item.isSpecial,
      isRecommended: item.isRecommended,
      isPinned: item.isComboPinned,
      pricePaise: item.walkInPricePaise,
      regularPricePaise:
        regularPricePaise !== null && regularPricePaise > item.walkInPricePaise
          ? regularPricePaise
          : null,
      isAvailable,
      unavailableReason,
      sizes: itemSizes,
      addons: itemAddons,
      comboSlots,
      fixedComponentsSummary:
        item.itemType === 'combo' && item.comboComponents.length > 0 && !comboSlots?.length
          ? item.comboComponents.map((c) => `${c.quantity}× ${c.componentName}`)
          : undefined,
      fixedComponents:
        item.itemType === 'combo' && item.comboComponents.length > 0 && !comboSlots?.length
          ? item.comboComponents.map((c) => ({
              itemId: c.componentItemId,
              itemName: c.componentName,
              quantity: c.quantity,
            }))
          : undefined,
      upgradeFromItemIds,
    });
  }

  // Published Daily Picks for target IST date appear inside Combos (and optionally Today's Offers)
  const targetDateStr = getIstDateOffset(0, now);
  const dailyPickPool = options?.extraDailyPicksForDate ?? [
    ...(menu.todayDailyPicks ?? []),
    ...(menu.tomorrowDailyPicks ?? []),
  ];
  const publishedDailyPicks = dailyPickPool
    .filter((p) => p.businessDate === targetDateStr && p.status === 'published')
    .sort((a, b) => (a.isPinned !== b.isPinned ? (a.isPinned ? -1 : 1) : a.name.localeCompare(b.name)));

  const dailyOffers: PublicQrOffer[] = [];
  for (const dp of publishedDailyPicks) {
    const firstComp = dp.components[0] ? itemById.get(dp.components[0].itemId) : undefined;
    const photo = firstComp
      ? resolvePublicPhotoUrl(firstComp.photoStorageId, firstComp.photoUrl, '/design/coffee-sandwich-combo.png')
      : '/design/coffee-sandwich-combo.png';

    const dpMenuItem: PublicQrMenuItem = {
      id: dp.id,
      kind: 'combo',
      categoryId: 'combos',
      name: dp.name,
      description: dp.description,
      photo,
      dietary: dp.components.some((c) => itemById.get(c.itemId)?.dietary === 'non_veg')
        ? 'non_veg'
        : dp.components.some((c) => itemById.get(c.itemId)?.dietary === 'egg')
          ? 'egg'
          : 'veg',
      allergens: Array.from(
        new Set(dp.components.flatMap((c) => itemById.get(c.itemId)?.allergens ?? [])),
      ),
      pairRole: 'main',
      badge: 'Special',
      isNew: false,
      isSpecial: true,
      isRecommended: dp.isPinned,
      isPinned: dp.isPinned,
      pricePaise: dp.sellingPricePaise,
      regularPricePaise:
        dp.regularPricePaise > dp.sellingPricePaise ? dp.regularPricePaise : null,
      isAvailable: dp.isAvailable,
      unavailableReason: dp.unavailableReason,
      sizes: [],
      addons: [],
      fixedComponentsSummary: dp.components.map((c) => `${c.quantity}× ${c.itemName}`),
      fixedComponents: dp.components.map((c) => ({
        itemId: c.itemId,
        itemName: c.itemName,
        quantity: c.quantity,
      })),
      upgradeFromItemIds: dp.components.map((c) => c.itemId),
      isDailyPick: true,
    };
    visibleItems.push(dpMenuItem);

    if (dp.featuredInOffers && dp.regularPricePaise > dp.sellingPricePaise) {
      dailyOffers.push({
        id: `offer-${dp.id}`,
        headline: dp.name,
        description: dp.description,
        deadlineLabel: dp.offerTerms || 'Today Only · Daily Pick',
        photo,
        discountType: 'fixed_price',
        discountValue: dp.sellingPricePaise,
        regularPricePaise: dp.regularPricePaise,
        dealPricePaise: dp.sellingPricePaise,
        savingsPaise: dp.regularPricePaise - dp.sellingPricePaise,
        isPinned: dp.isPinned,
        isAvailable: dp.isAvailable,
        unavailableReason: dp.unavailableReason,
        targetItemIds: [dp.id],
        primaryTargetItemId: dp.id,
      });
    }
  }

  const rawOrderById = new Map(menu.items.map((i) => [i.id, i.sortOrder]));
  visibleItems.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'combo' ? -1 : 1;
    if (a.kind === 'combo' && a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    const sa = rawOrderById.get(a.id) ?? 0;
    const sb = rawOrderById.get(b.id) ?? 0;
    return sa - sb || a.name.localeCompare(b.name);
  });

  // Active Festive Event in IST
  const fest = resolveHighestPriorityFestival(menu.festiveEvents ?? [], now);
  let activeFestival: PublicQrFestival | null = null;
  const festiveOffers: PublicQrOffer[] = [];
  if (fest) {
    const festTargets = fest.featuredItemIds
      .map((id) => itemById.get(id))
      .filter((i): i is MenuItemView => Boolean(i && !i.isArchived && i.showOnQr));
    const festAvailable = festTargets.filter((i) => i.isEffectivelyAvailable);
    const primaryTarget = festAvailable[0] ?? festTargets[0] ?? null;

    const photo = resolvePublicPhotoUrl(
      primaryTarget?.photoStorageId ?? null,
      fest.photoUrl || primaryTarget?.photoUrl || '',
      '/design/coffee-sandwich-combo.png',
    );

    activeFestival = {
      id: fest.id,
      title: fest.title,
      bannerHeadline: fest.bannerHeadline,
      bannerSubtitle: fest.bannerSubtitle,
      mascotGreeting: fest.mascotGreeting,
      offerTerms: fest.offerTerms,
      photo,
      featuredItemIds: fest.featuredItemIds,
      discountType: fest.discountType,
      discountValue: fest.discountValue,
    };

    if (primaryTarget) {
      const reg = primaryTarget.walkInPricePaise;
      const deal =
        fest.discountType === 'none'
          ? reg
          : computeOfferDealPrice(reg, fest.discountType, fest.discountValue);
      const saving = reg > deal ? reg - deal : null;
      festiveOffers.push({
        id: `fest-offer-${fest.id}`,
        headline: fest.bannerHeadline,
        description: fest.bannerSubtitle || fest.title,
        deadlineLabel: fest.offerTerms || fest.title,
        photo,
        discountType: fest.discountType === 'none' ? 'fixed_price' : fest.discountType,
        discountValue: fest.discountValue,
        regularPricePaise: reg,
        dealPricePaise: deal,
        savingsPaise: saving,
        isPinned: true,
        isAvailable: festAvailable.length > 0,
        unavailableReason: festAvailable.length > 0 ? null : 'Featured festive item is sold out',
        targetItemIds: fest.featuredItemIds,
        primaryTargetItemId: primaryTarget.id,
        isFestive: true,
      });
    }
  }

  const offers: PublicQrOffer[] = [
    ...festiveOffers,
    ...dailyOffers,
    ...menu.offers
      .map((o) => evaluateOfferAgainstMenu(o, itemById, now))
      .filter((o) => o.isScheduledActiveNow)
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return a.sortOrder - b.sortOrder || a.headline.localeCompare(b.headline);
      })
      .map((o) => {
        const targetNames = o.targetItemIds
          .map((id) => itemById.get(id))
          .filter((i): i is MenuItemView => Boolean(i));
        const anyAvailable = o.effectiveDealAvailable;
        return {
          id: o.id,
          headline: o.headline,
          description: o.description,
          deadlineLabel:
            o.termsText || (o.endTimeIst ? `Until ${o.endTimeIst.slice(0, 5)} IST` : 'Limited Offer'),
          photo: resolvePublicPhotoUrl(
            o.photoStorageId,
            o.photoUrl,
            targetNames[0]?.photoUrl || '/design/coffee-sandwich-combo.png',
          ),
          discountType: o.discountType,
          discountValue: o.discountValue,
          regularPricePaise: o.regularPricePaise,
          dealPricePaise: o.dealPricePaise,
          savingsPaise: o.savingsPaise,
          isPinned: o.isPinned,
          isAvailable: anyAvailable,
          unavailableReason: anyAvailable ? null : 'Linked item is currently sold out',
          targetItemIds: o.targetItemIds,
          primaryTargetItemId: o.primaryTargetItemId,
        };
      }),
  ];

  return {
    source: 'database',
    generatedAt: now.toISOString(),
    previewAsOfIst: options?.previewAsOfIst ?? null,
    activeFestival,
    offers,
    categories: publishedCategories.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      sortOrder: c.sortOrder,
    })),
    items: visibleItems,
  };
}
