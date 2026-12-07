import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { isDemoModeEnabled } from '@/backend/modules/demo/service';
import { buildPublicQrCatalog } from '@/backend/modules/menu/qrCatalog';
import { getMenuData, parseIstDateTimeInput } from '@/backend/modules/menu/service';
import { DEFAULT_PUBLIC_QR_CHECKOUT } from '@/backend/modules/qrCheckout/insights';
import { getPublicQrCheckoutConfig } from '@/backend/modules/qrCheckout/service';
import { resolvePublicQrContext } from '@/backend/modules/qrManagement/service';
import type { QrCodeKind } from '@/backend/modules/qrManagement/types';
import type { PublicQrCatalog, PublicQrMenuItem, PublicQrOffer } from '@/backend/modules/menu/types';
import { DEMO_CATEGORIES, DEMO_MENU_ITEMS, DEMO_OFFERS } from './qrDemoMenu';

export function buildDemoFallbackCatalog(): PublicQrCatalog {
  const offers: PublicQrOffer[] = DEMO_OFFERS.map((o) => ({
    id: o.id,
    headline: o.headline,
    description: o.subtitle,
    deadlineLabel: o.deadlineLabel,
    photo: o.photo,
    discountType: 'fixed_price',
    discountValue: o.dealPricePaise,
    regularPricePaise: o.regularPricePaise,
    dealPricePaise: o.dealPricePaise,
    savingsPaise: Math.max(0, o.regularPricePaise - o.dealPricePaise),
    isPinned: true,
    isAvailable: true,
    unavailableReason: null,
    targetItemIds: [o.linkedItemId],
    primaryTargetItemId: o.linkedItemId,
  }));

  const items: PublicQrMenuItem[] = DEMO_MENU_ITEMS.map((i) => ({
    id: i.id,
    kind: i.kind,
    categoryId: i.categoryId,
    name: i.name,
    description: i.description,
    photo: i.photo,
    dietary: i.dietary,
    allergens: i.allergens ?? [],
    pairRole: i.pairRole ?? 'main',
    badge: i.badge,
    isNew: i.badge === 'New',
    isSpecial: Boolean(i.isSpecial),
    isRecommended: i.badge === 'Popular',
    isPinned: false,
    pricePaise: i.pricePaise,
    regularPricePaise: i.regularPricePaise ?? null,
    isAvailable: true,
    unavailableReason: null,
    sizes: i.sizes ?? [],
    addons: i.addons ?? [],
    comboSlots: i.comboSlots?.map((sl) => ({
      id: sl.id,
      title: sl.title,
      quantity: 1,
      choices: sl.choices.map((ch, idx) => ({
        itemId: ch.itemId,
        name: ch.name,
        dietary: ch.dietary,
        regularPricePaise: ch.regularPricePaise,
        deltaPaise: ch.deltaPaise,
        isAvailable: true,
        isDefault: idx === 0,
      })),
    })),
    upgradeFromItemIds: i.upgradeFromItemIds,
  }));

  return {
    source: 'demo_fallback',
    generatedAt: new Date().toISOString(),
    previewAsOfIst: null,
    activeFestival: null,
    offers,
    categories: DEMO_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      sortOrder: c.sortOrder,
    })),
    items,
    checkoutQuestions: DEFAULT_PUBLIC_QR_CHECKOUT,
  };
}

export async function loadPublicQrCatalog(
  previewAsOfParam?: string | null,
  qrContext?: { entryType: QrCodeKind; code: string | null },
): Promise<PublicQrCatalog> {
  let validAsOf: string | null = null;
  let targetNow = new Date();

  // Security guard: ONLY verified owner session may use "Preview as of date and time"
  if (previewAsOfParam && previewAsOfParam.trim()) {
    const cookieStore = await cookies();
    const session = await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    if (session) {
      validAsOf = previewAsOfParam.trim();
      targetNow = parseIstDateTimeInput(validAsOf);
    }
  }

  const pool = await getSyncedPostgresPool();
  const [menu, checkoutQuestions, resolvedQr] = await Promise.all([
    getMenuData(pool, validAsOf ? targetNow : undefined),
    getPublicQrCheckoutConfig(pool),
    resolvePublicQrContext(pool, qrContext?.entryType ?? 'general', qrContext?.code ?? null),
  ]);
  if (menu.databaseStatus !== 'connected' || !menu.migrationApplied) {
    return {
      ...buildDemoFallbackCatalog(),
      demoMode: isDemoModeEnabled(),
      checkoutQuestions,
      orderingAvailability: resolvedQr.availability,
      qrValidation: resolvedQr.validation,
    };
  }
  return {
    ...buildPublicQrCatalog(menu, targetNow, { previewAsOfIst: validAsOf }),
    demoMode: isDemoModeEnabled(),
    checkoutQuestions,
    orderingAvailability: resolvedQr.availability,
    qrValidation: resolvedQr.validation,
  };
}
