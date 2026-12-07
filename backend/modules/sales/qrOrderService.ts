import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { getPostgresPool } from '../../database';
import { isDemoModeEnabled } from '../demo/service';
import { buildPublicQrCatalog } from '../menu/qrCatalog';
import { getMenuData } from '../menu/service';
import { buildGuestInsightSnapshot } from '../qrCheckout/insights';
import { getPublicQrCheckoutConfig, getQrCheckoutSettings } from '../qrCheckout/service';
import type { GuestInsightAttribution, QrEntryPoint } from '../qrCheckout/types';
import { tableExists } from '../../database';
import {
  checkOrderingAvailability,
} from '../qrManagement/logic';
import {
  getQrOrderingSettings,
  resolvePublicQrContext,
} from '../qrManagement/service';
import {
  deriveIdempotentGuestToken,
  hashGuestToken,
  verifyGuestTokenHash,
} from './guestSession';
import { getReceiptSettings } from '../receipt/service';
import { DEFAULT_RECEIPT_SETTINGS, type ReceiptSettings } from '../receipt/types';
import { listQrDiscountRules, matchAndEvaluatePromoCode } from './qrDiscountService';
import {
  buildKotLineKey,
  computeKotDelta,
  evaluateEligibleQrDiscounts,
  reconcileApprovedCustomerDiscount,
  resolveGuestOrderLinesAgainstCatalog,
  type ApprovedCustomerDiscount,
  type KitchenStatus,
  type KotLineSnapshot,
  type PublicGuestOrderItemInput,
  type PublicGuestOrderView,
} from './qrIntegration';
import { computeOrderTotals, getTodayIstDate, loadBillById, SalesError } from './service';
import type {
  CheckoutLineInput,
  CustomerDraftInput,
  OrderType,
  QrAlertBatchLine,
  QrPendingAlertView,
  SalesBillView,
} from './types';

function toAlertBatchLines(lines: CheckoutLineInput[]): QrAlertBatchLine[] {
  return lines.map((l) => {
    const unit = l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0;
    return {
      itemName: l.itemName ?? 'Menu item',
      sizeLabel: l.sizeLabel ?? null,
      summaryText: l.summaryText ?? '',
      prepNote: l.prepNote ?? '',
      quantity: l.quantity,
      unitPricePaise: unit,
      lineTotalPaise: unit * l.quantity,
    };
  });
}

function toKotSnapshots(lines: CheckoutLineInput[]): KotLineSnapshot[] {
  return lines.map((l) => ({
    lineKey: buildKotLineKey({
      itemId: l.itemId,
      sizeId: l.sizeId,
      addonIds: l.addonIds,
      slotChoiceIds: l.slotChoiceIds,
      comboComponents: l.comboComponentsSnapshot,
      prepNote: l.prepNote,
    }),
    itemName: l.itemName ?? 'Menu item',
    sizeLabel: l.sizeLabel ?? null,
    addons: l.addonsSnapshot ?? [],
    comboComponents: l.comboComponentsSnapshot ?? [],
    prepNote: l.prepNote ?? '',
    quantity: l.quantity,
  }));
}

function lineSubtotal(items: CheckoutLineInput[]): {
  subtotalPaise: number;
  regularSubtotalPaise: number;
} {
  let subtotalPaise = 0;
  let regularSubtotalPaise = 0;
  for (const l of items) {
    const unit = l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0;
    const reg = Math.max(unit, l.regularUnitPricePaise ?? unit);
    subtotalPaise += unit * l.quantity;
    regularSubtotalPaise += reg * l.quantity;
  }
  return { subtotalPaise, regularSubtotalPaise };
}

function mergeCheckoutLines(existing: CheckoutLineInput[], additions: CheckoutLineInput[]): CheckoutLineInput[] {
  const result = existing.map((l) => ({ ...l }));
  for (const add of additions) {
    const addKey = buildKotLineKey({
      itemId: add.itemId,
      sizeId: add.sizeId,
      addonIds: add.addonIds,
      slotChoiceIds: add.slotChoiceIds,
      comboComponents: add.comboComponentsSnapshot,
      prepNote: add.prepNote,
    });
    const idx = result.findIndex(
      (ex) =>
        buildKotLineKey({
          itemId: ex.itemId,
          sizeId: ex.sizeId,
          addonIds: ex.addonIds,
          slotChoiceIds: ex.slotChoiceIds,
          comboComponents: ex.comboComponentsSnapshot,
          prepNote: ex.prepNote,
        }) === addKey &&
        (ex.agreedUnitPricePaise ?? ex.expectedUnitPricePaise) ===
          (add.agreedUnitPricePaise ?? add.expectedUnitPricePaise),
    );
    if (idx >= 0) {
      result[idx] = { ...result[idx], quantity: result[idx].quantity + add.quantity };
    } else {
      result.push(add);
    }
  }
  return result;
}

function buildPublicOrderFromHeldRow(
  h: {
    id: string;
    order_number: string | null;
    ticket_label: string;
    order_type: OrderType;
    packaging_charge_paise: string | number;
    discount_type: 'flat' | 'percent';
    discount_input: string | number;
    kitchen_status: KitchenStatus;
    cancel_reason: string;
    guest_insight: GuestInsightAttribution | null;
    approved_customer_discount: ApprovedCustomerDiscount | null;
    items_json: CheckoutLineInput[];
    updated_at: string;
  },
  taxLabel: string,
): PublicGuestOrderView {
  const items = Array.isArray(h.items_json) ? h.items_json : [];
  const { subtotalPaise, regularSubtotalPaise } = lineSubtotal(items);
  const packagingChargePaise = h.order_type === 'takeaway' ? Number(h.packaging_charge_paise) : 0;

  let discountPaise = 0;
  if (h.approved_customer_discount) {
    discountPaise = Math.min(subtotalPaise, Math.max(0, h.approved_customer_discount.discountPaise));
  } else {
    const discIn = Number(h.discount_input) || 0;
    if (discIn > 0) {
      discountPaise =
        h.discount_type === 'percent'
          ? Math.min(subtotalPaise, Math.round((subtotalPaise * Math.min(100, discIn)) / 100))
          : Math.min(subtotalPaise, Math.round(discIn * 100));
    }
  }

  const payableTotalPaise = Math.max(0, subtotalPaise - discountPaise) + packagingChargePaise;

  return {
    orderId: h.id,
    orderNumber: h.order_number || `#${h.id.slice(-6).toUpperCase()}`,
    tableCode: h.guest_insight?.tableCode ?? null,
    orderType: h.order_type,
    kitchenStatus: h.kitchen_status ?? 'placed',
    cancelReason: h.cancel_reason || null,
    isPaid: false,
    billNumber: null,
    items: items.map((l) => {
      const unit = l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0;
      const reg = Math.max(unit, l.regularUnitPricePaise ?? unit);
      return {
        itemId: l.itemId,
        itemName: l.itemName ?? 'Menu item',
        sizeLabel: l.sizeLabel ?? null,
        summaryText: l.summaryText ?? '',
        quantity: l.quantity,
        unitPricePaise: unit,
        regularUnitPricePaise: reg,
        lineTotalPaise: unit * l.quantity,
      };
    }),
    itemSubtotalPaise: subtotalPaise,
    regularSubtotalPaise,
    menuSavingsPaise: Math.max(0, regularSubtotalPaise - subtotalPaise),
    packagingChargePaise,
    approvedDiscount: h.approved_customer_discount
      ? {
          ruleName: h.approved_customer_discount.ruleName,
          promoCode: h.approved_customer_discount.promoCode ?? h.guest_insight?.promoCode ?? null,
          discountPaise,
        }
      : discountPaise > 0
        ? { ruleName: 'Counter Discount', discountPaise }
        : null,
    taxLabel,
    payableTotalPaise,
    updatedAt: new Date(h.updated_at).toISOString(),
  };
}

function buildPublicOrderFromPaidBill(bill: SalesBillView, taxLabel: string): PublicGuestOrderView {
  const regularSubtotalPaise =
    bill.regularSubtotalPaise ??
    bill.items.reduce(
      (s, i) => s + Math.max(i.unitPricePaise, i.regularUnitPricePaise ?? i.unitPricePaise) * i.quantity,
      0,
    );

  return {
    orderId: bill.id,
    orderNumber: bill.billNumber,
    tableCode: bill.guestInsight?.tableCode ?? null,
    orderType: bill.orderType,
    kitchenStatus: bill.status === 'refunded' ? 'cancelled' : 'ready',
    cancelReason: bill.refund ? `Refunded: ${bill.refund.reason}` : null,
    isPaid: true,
    billNumber: bill.billNumber,
    items: bill.items.map((i) => ({
      itemId: i.menuItemId,
      itemName: i.itemName,
      sizeLabel: i.sizeLabel,
      summaryText: [
        i.sizeLabel,
        i.comboComponents.length > 0
          ? i.comboComponents.map((c) => `${c.quantity}× ${c.componentName}`).join(' + ')
          : '',
        i.addons.length > 0 ? `+ ${i.addons.map((a) => a.name).join(', ')}` : '',
        i.prepNote ? `Note: ${i.prepNote}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
      regularUnitPricePaise: Math.max(i.unitPricePaise, i.regularUnitPricePaise ?? i.unitPricePaise),
      lineTotalPaise: i.lineTotalPaise,
    })),
    itemSubtotalPaise: bill.subtotalPaise,
    regularSubtotalPaise,
    menuSavingsPaise: Math.max(0, regularSubtotalPaise - bill.subtotalPaise),
    packagingChargePaise: bill.packagingChargePaise,
    approvedDiscount: bill.approvedCustomerDiscount
      ? {
          ruleName: bill.approvedCustomerDiscount.ruleName,
          promoCode: bill.approvedCustomerDiscount.promoCode ?? bill.guestInsight?.promoCode ?? null,
          discountPaise: bill.discountPaise,
        }
      : bill.discountPaise > 0
        ? { ruleName: 'Counter Discount', discountPaise: bill.discountPaise }
        : null,
    taxLabel,
    payableTotalPaise: bill.totalPaise,
    updatedAt: bill.paidAt,
  };
}

function hashGuestOrderRequest(params: {
  orderType: OrderType;
  packagingChargePaise: number;
  items: PublicGuestOrderItemInput[];
  entryType: QrEntryPoint;
  tableCode: string | null;
  campaignCode: string | null;
  promoCode?: string | null;
}): string {
  const canonical = {
    orderType: params.orderType,
    packagingChargePaise: params.orderType === 'takeaway' ? params.packagingChargePaise : 0,
    entryType: params.entryType,
    tableCode: params.tableCode,
    campaignCode: params.campaignCode,
    promoCode: (params.promoCode ?? '').trim().toUpperCase() || null,
    items: params.items.map((l) => ({
      itemId: l.itemId,
      sizeId: l.sizeId ?? null,
      slotChoiceIds: l.slotChoiceIds ?? {},
      addonIds: [...(l.addonIds ?? [])].sort(),
      quantity: l.quantity,
      prepNote: (l.prepNote ?? '').trim(),
      offerId: l.offerId ?? null,
    })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export async function validatePublicGuestPromoCode(
  pool: Pool,
  input: {
    promoCode?: string;
    orderType?: OrderType;
    packagingChargePaise?: number;
    items?: PublicGuestOrderItemInput[];
  },
): Promise<{
  code: string;
  ruleId: string;
  ruleName: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  savingPaise: number;
  finalTotalPaise: number;
  attributionChannel: 'meta' | 'google' | 'local' | '';
  linkedCampaignId: string | null;
}> {
  const rawCode = typeof input.promoCode === 'string' ? input.promoCode : '';
  const orderType: OrderType = input.orderType === 'takeaway' ? 'takeaway' : 'dine_in';
  const packagingChargePaise =
    orderType === 'takeaway' ? Math.max(0, Math.round(Number(input.packagingChargePaise) || 0)) : 0;

  const [menu, rulesState] = await Promise.all([
    getMenuData(pool),
    listQrDiscountRules(pool),
  ]);

  let itemSubtotalPaise = 0;
  let menuSavingsPaise = 0;

  if (Array.isArray(input.items) && input.items.length > 0 && menu.migrationApplied) {
    const catalog = buildPublicQrCatalog(menu);
    const { resolvedLines } = resolveGuestOrderLinesAgainstCatalog({
      catalog,
      rawLines: input.items,
    });
    const sums = lineSubtotal(resolvedLines);
    itemSubtotalPaise = sums.subtotalPaise;
    menuSavingsPaise = Math.max(0, sums.regularSubtotalPaise - sums.subtotalPaise);
  }

  const check = matchAndEvaluatePromoCode({
    rules: rulesState.rules,
    promoCode: rawCode,
    itemSubtotalPaise,
    menuSavingsPaise,
    packagingChargePaise,
    todayIst: getTodayIstDate(),
  });

  if (!check.valid) {
    throw new SalesError(check.error, 400);
  }

  return {
    code: check.code,
    ruleId: check.rule.id,
    ruleName: check.rule.name,
    discountType: check.rule.discountType,
    discountValue: check.rule.discountValue,
    savingPaise: check.savingPaise,
    finalTotalPaise: check.finalTotalPaise,
    attributionChannel: check.rule.attributionChannel ?? '',
    linkedCampaignId: check.rule.linkedCampaignId ?? null,
  };
}

export async function submitGuestQrOrder(
  pool: Pool,
  input: {
    idempotencyKey?: string;
    adminPreview?: boolean;
    previewAsOfIst?: string | null;
    entryType?: QrEntryPoint;
    tableCode?: string | null;
    campaignCode?: string | null;
    generalCode?: string | null;
    promoCode?: string | null;
    qrSessionId?: string | null;
    orderType?: OrderType;
    packagingChargePaise?: number;
    guestName?: string | null;
    discoveryState?: 'answered' | 'skipped' | 'unanswered';
    discoverySource?: string | null;
    discoveryLabelSnapshot?: string | null;
    discoveryOtherText?: string | null;
    firstVisit?: 'yes' | 'no' | 'skip' | null;
    items?: PublicGuestOrderItemInput[];
  },
  existingCookieEntries: Array<{ orderId: string; token: string }>,
): Promise<{
  order: PublicGuestOrderView;
  guestToken: string | null;
  idempotentReplay: boolean;
}> {
  if (input.adminPreview || input.previewAsOfIst) {
    throw new SalesError('Admin preview mode cannot submit real orders.', 403, 'PREVIEW_ONLY');
  }

  const idempotencyKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  if (!idempotencyKey || idempotencyKey.length < 16) {
    throw new SalesError('Missing valid order confirmation key.', 400);
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new SalesError('Add at least one item before placing your order.', 400);
  }

  const entryType: QrEntryPoint =
    input.entryType === 'table' || input.entryType === 'campaign' ? input.entryType : 'general';
  const tableCode =
    typeof input.tableCode === 'string' && input.tableCode.trim() ? input.tableCode.trim().slice(0, 24) : null;
  const campaignCode =
    typeof input.campaignCode === 'string' && input.campaignCode.trim()
      ? input.campaignCode.trim().slice(0, 40)
      : null;
  const orderType: OrderType = input.orderType === 'takeaway' ? 'takeaway' : 'dine_in';
  const scannedCode =
    entryType === 'table'
      ? tableCode
      : entryType === 'campaign'
        ? campaignCode
        : typeof input.generalCode === 'string' && input.generalCode.trim()
          ? input.generalCode.trim().slice(0, 40)
          : null;
  const qrSessionId =
    typeof input.qrSessionId === 'string' && input.qrSessionId.trim()
      ? input.qrSessionId.trim().slice(0, 80)
      : null;

  const rawPromoCode = typeof input.promoCode === 'string' ? input.promoCode.replace(/\s+/g, '').toUpperCase() : '';

  const [menu, checkoutSettingsState, publicCheckout, qrCtx, hasStage6, rulesState] = await Promise.all([
    getMenuData(pool),
    getQrCheckoutSettings(pool),
    getPublicQrCheckoutConfig(pool),
    resolvePublicQrContext(pool, entryType, scannedCode),
    tableExists(pool, 'qr_ordering_settings'),
    listQrDiscountRules(pool),
  ]);
  if (!menu.migrationApplied) {
    throw new SalesError('Menu service is temporarily unavailable.', 503);
  }
  if (!qrCtx.validation.valid) {
    throw new SalesError(
      qrCtx.validation.reason || 'This QR code is currently disabled or invalid.',
      403,
      'QR_CODE_DISABLED',
    );
  }
  if (!qrCtx.availability.isOpenForNewOrders) {
    throw new SalesError(
      qrCtx.availability.reason || 'QR ordering is currently paused or closed.',
      403,
      'ORDERING_CLOSED',
    );
  }

  const reqPackaging =
    orderType === 'takeaway' ? Math.max(0, Math.round(Number(input.packagingChargePaise) || 0)) : 0;
  if (
    orderType === 'takeaway' &&
    reqPackaging > 0 &&
    !publicCheckout.takeawayOptions.some((o) => o.paise === reqPackaging)
  ) {
    throw new SalesError('Selected takeaway packaging option changed. Please review your total.', 409, 'CART_STALE', [
      'Takeaway packaging option is no longer current.',
    ]);
  }

  const reqHash = hashGuestOrderRequest({
    orderType,
    packagingChargePaise: reqPackaging,
    items: input.items,
    entryType,
    tableCode,
    campaignCode,
    promoCode: rawPromoCode || null,
  });

  // Validate prices, stock & selections on server first
  const catalog = buildPublicQrCatalog(menu);
  const { resolvedLines, staleReasons } = resolveGuestOrderLinesAgainstCatalog({
    catalog,
    rawLines: input.items,
  });

  const { subtotalPaise: resolvedSubtotalPaise, regularSubtotalPaise: resolvedRegularSubtotalPaise } =
    lineSubtotal(resolvedLines);
  const resolvedMenuSavingsPaise = Math.max(0, resolvedRegularSubtotalPaise - resolvedSubtotalPaise);

  let matchedPromo:
    | {
        code: string;
        rule: (typeof rulesState.rules)[number];
        savingPaise: number;
      }
    | null = null;
  if (rawPromoCode) {
    if (staleReasons.length === 0) {
      const promoCheck = matchAndEvaluatePromoCode({
        rules: rulesState.rules,
        promoCode: rawPromoCode,
        itemSubtotalPaise: resolvedSubtotalPaise,
        menuSavingsPaise: resolvedMenuSavingsPaise,
        packagingChargePaise: reqPackaging,
        todayIst: getTodayIstDate(),
      });
      if (!promoCheck.valid) {
        throw new SalesError(promoCheck.error, 400);
      }
      matchedPromo = {
        code: promoCheck.code,
        rule: promoCheck.rule,
        savingPaise: promoCheck.savingPaise,
      };
    }
  }

  const firstVisitChoice =
    input.firstVisit === 'yes'
      ? 'first_visit'
      : input.firstVisit === 'no'
        ? 'returning'
        : input.firstVisit === 'skip'
          ? 'skipped'
          : 'unanswered';
  const discoveryState =
    input.discoveryState === 'answered' || input.discoveryState === 'skipped'
      ? input.discoveryState
      : 'unanswered';

  const insight = buildGuestInsightSnapshot({
    qrEntryPoint: entryType,
    tableCode,
    trackedCampaignCode: campaignCode,
    promoCode: matchedPromo?.code ?? (rawPromoCode || null),
    promoRuleId: matchedPromo?.rule.id ?? null,
    promoRuleName: matchedPromo?.rule.name ?? null,
    promoChannel: matchedPromo?.rule.attributionChannel ?? null,
    promoLinkedCampaignId: matchedPromo?.rule.linkedCampaignId ?? null,
    discoveryEnabled: checkoutSettingsState.settings.discoveryEnabled,
    firstVisitEnabled: checkoutSettingsState.settings.firstVisitEnabled,
    discoveryState,
    discoveryOptionId: input.discoverySource ?? null,
    discoveryLabelSnapshot: input.discoveryLabelSnapshot ?? null,
    discoveryOtherText: input.discoveryOtherText ?? null,
    firstVisitChoice,
    knownOptions: checkoutSettingsState.settings.discoveryOptions,
  });

  if (checkoutSettingsState.settings.discoveryEnabled && insight.discovery.state !== 'answered') {
    throw new SalesError(
      'Please tell us how you found Fillings before placing your order.',
      400,
      'QUESTIONS_REQUIRED',
    );
  }
  if (
    checkoutSettingsState.settings.discoveryEnabled &&
    insight.discovery.optionId === 'src-other' &&
    !insight.discovery.otherText?.trim()
  ) {
    throw new SalesError(
      'Please enter where you heard about Fillings before placing your order.',
      400,
      'QUESTIONS_REQUIRED',
    );
  }
  if (
    checkoutSettingsState.settings.firstVisitEnabled &&
    insight.firstVisit.responseState !== 'answered'
  ) {
    throw new SalesError(
      'Please select whether this is your first visit before placing your order.',
      400,
      'QUESTIONS_REQUIRED',
    );
  }

  const businessDate = getTodayIstDate();

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [idempotencyKey]);

    // 1. Idempotent replay check in active sales_held_orders
    const existingHeld = await tx.query<{
      id: string;
      order_number: string | null;
      ticket_label: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: 'flat' | 'percent';
      discount_input: string;
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      items_json: CheckoutLineInput[];
      customer_draft: CustomerDraftInput & { submitRequestHash?: string };
      guest_token_hash: string | null;
      updated_at: string;
      created_at: string;
    }>(
      `SELECT id, order_number, ticket_label, order_type, packaging_charge_paise,
              discount_type, discount_input, kitchen_status, cancel_reason,
              guest_insight, approved_customer_discount, items_json,
              customer_draft, guest_token_hash, created_at, updated_at
       FROM sales_held_orders WHERE idempotency_key = $1 FOR UPDATE`,
      [idempotencyKey],
    );

    if (existingHeld.rows[0]) {
      const row = existingHeld.rows[0];
      const storedHash = row.customer_draft?.submitRequestHash;
      if (storedHash && storedHash !== reqHash) {
        throw new SalesError('This checkout attempt key belongs to a different order.', 409, 'IDEMPOTENCY_CONFLICT');
      }

      const matchingCookie = existingCookieEntries.find((c) => c.orderId === row.id);
      let issuedToken: string | null = null;
      if (!matchingCookie || !verifyGuestTokenHash(matchingCookie.token, row.guest_token_hash)) {
        // Recover lost response cookie safely within 15 minutes for exact same idempotent attempt
        // without invalidating an in-flight double-tap token.
        const ageMs = Date.now() - new Date(row.created_at).getTime();
        if (ageMs <= 15 * 60 * 1000) {
          issuedToken = deriveIdempotentGuestToken(row.id, idempotencyKey);
          if (!verifyGuestTokenHash(issuedToken, row.guest_token_hash)) {
            await tx.query('UPDATE sales_held_orders SET guest_token_hash = $1 WHERE id = $2', [
              hashGuestToken(issuedToken),
              row.id,
            ]);
          }
        } else {
          throw new SalesError('Unauthorized to access this order session.', 403);
        }
      }

      await tx.query('COMMIT');
      return {
        order: buildPublicOrderFromHeldRow(row, publicCheckout.taxLabel),
        guestToken: issuedToken,
        idempotentReplay: true,
      };
    }

    // 2. Check if already paid & moved to sales_bills with this idempotency key
    const existingPaid = await tx.query<{ id: string }>(
      'SELECT id FROM sales_bills WHERE idempotency_key = $1',
      [idempotencyKey],
    );
    if (existingPaid.rows[0]) {
      const paidBill = await loadBillById(pool, existingPaid.rows[0].id);
      if (paidBill) {
        const matchCookie = existingCookieEntries.find((c) => c.orderId === paidBill.id);
        if (!matchCookie) {
          throw new SalesError('Unauthorized to access closed order session.', 403);
        }
        await tx.query('COMMIT');
        return {
          order: buildPublicOrderFromPaidBill(paidBill, publicCheckout.taxLabel),
          guestToken: null,
          idempotentReplay: true,
        };
      }
    }

    if (staleReasons.length > 0) {
      throw new SalesError(
        'Some prices or items changed while you were ordering. Review updated items below and tap Confirm.',
        409,
        'CART_STALE',
        staleReasons,
      );
    }

    const demoActive = isDemoModeEnabled();
    const orderId = `${demoActive ? 'hold-demo-' : 'hold-'}${randomUUID()}`;
    const guestToken = deriveIdempotentGuestToken(orderId, idempotencyKey);
    const guestTokenHash = hashGuestToken(guestToken);
    const { subtotalPaise } = lineSubtotal(resolvedLines);

    const promoDiscountPaise = matchedPromo ? Math.min(subtotalPaise, matchedPromo.savingPaise) : 0;
    const promoDiscountInput = Number((promoDiscountPaise / 100).toFixed(2));
    const promoApprovedDiscount: ApprovedCustomerDiscount | null = matchedPromo
      ? {
          ruleId: matchedPromo.rule.id,
          ruleName: matchedPromo.rule.name,
          triggerType: matchedPromo.rule.triggerType,
          promoCode: matchedPromo.code,
          attributionChannel: matchedPromo.rule.attributionChannel || '',
          linkedCampaignId: matchedPromo.rule.linkedCampaignId ?? null,
          discountType: matchedPromo.rule.discountType,
          discountValue: matchedPromo.rule.discountValue,
          discountPaise: promoDiscountPaise,
          approvedBy: 'Promo Code (QR)',
          approvedReason: `Guest entered promo code ${matchedPromo.code}`,
          approvedAt: new Date().toISOString(),
          selfReported: false,
        }
      : null;

    const estimatedTotalPaise = Math.max(0, subtotalPaise - promoDiscountPaise) + reqPackaging;

    const seqRes = await tx.query<{ cnt: string }>(
      `SELECT (
         (SELECT COUNT(*) FROM sales_held_orders WHERE business_date = $1 AND order_source = 'qr')
         +
         (SELECT COUNT(*) FROM sales_bills WHERE business_date = $1 AND order_source = 'qr')
       )::text AS cnt`,
      [businessDate],
    );
    const seq = Number(seqRes.rows[0]?.cnt ?? 0) + 1;
    const orderNumber = `${demoActive ? 'DEMO-QR-' : 'QR-'}${businessDate.replace(/-/g, '').slice(4)}-${String(seq).padStart(3, '0')}`;
    const renamedTableLabel =
      entryType === 'table' && qrCtx.validation.record?.tableLabel
        ? qrCtx.validation.record.tableLabel
        : null;
    const ticketLabel = renamedTableLabel
      ? renamedTableLabel
      : tableCode
        ? `Table ${tableCode}`
        : entryType === 'campaign' && qrCtx.validation.record?.name
          ? qrCtx.validation.record.name
          : orderType === 'dine_in'
            ? 'QR Dine-in'
            : 'QR Takeaway';

    const cleanGuestName =
      typeof input.guestName === 'string' && input.guestName.trim()
        ? input.guestName.trim().slice(0, 60)
        : '';
    const alertDraft: CustomerDraftInput & {
      submitRequestHash: string;
      processedAdditionKeys: string[];
    } = {
      ...(cleanGuestName ? { name: cleanGuestName } : {}),
      submitRequestHash: reqHash,
      processedAdditionKeys: [],
      qrAlertPending: true,
      qrAlertKind: 'new',
      qrAlertEventId: `alert-${randomUUID()}`,
      qrAlertCreatedAt: new Date().toISOString(),
      qrAlertGuestName: cleanGuestName || null,
      qrAlertTableLabel: ticketLabel,
      qrAlertBatchLines: toAlertBatchLines(resolvedLines),
    };
    const guestSummaryNote = cleanGuestName
      ? `${cleanGuestName} (${ticketLabel}) ordered`
      : `New QR order · ${ticketLabel}`;

    const insertRes = await tx.query<{
      id: string;
      order_number: string | null;
      ticket_label: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: 'flat' | 'percent';
      discount_input: string;
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      items_json: CheckoutLineInput[];
      updated_at: string;
    }>(
      hasStage6
        ? `INSERT INTO sales_held_orders (
             id, ticket_label, business_date, order_type, packaging_charge_paise,
             discount_type, discount_input, customer_id, customer_draft, items_json,
             estimated_total_paise, order_source, order_number, idempotency_key,
             guest_token_hash, kitchen_status, cancel_reason, guest_insight,
             approved_customer_discount, kot_printed_lines, kot_print_count,
             has_unprinted_changes, last_guest_activity_at, last_guest_note, qr_session_id, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,'flat',$15,NULL,$6::jsonb,$7::jsonb,$8,'qr',$9,$10,$11,
             'placed','',$12::jsonb,$16::jsonb,'[]'::jsonb,0,TRUE,NOW(),$13,$14,NOW()
           )
           RETURNING id, order_number, ticket_label, order_type, packaging_charge_paise,
                     discount_type, discount_input, kitchen_status, cancel_reason,
                     guest_insight, approved_customer_discount, items_json, updated_at`
        : `INSERT INTO sales_held_orders (
             id, ticket_label, business_date, order_type, packaging_charge_paise,
             discount_type, discount_input, customer_id, customer_draft, items_json,
             estimated_total_paise, order_source, order_number, idempotency_key,
             guest_token_hash, kitchen_status, cancel_reason, guest_insight,
             approved_customer_discount, kot_printed_lines, kot_print_count,
             has_unprinted_changes, last_guest_activity_at, last_guest_note, updated_at
           ) VALUES (
             $1,$2,$3,$4,$5,'flat',$14,NULL,$6::jsonb,$7::jsonb,$8,'qr',$9,$10,$11,
             'placed','',$12::jsonb,$15::jsonb,'[]'::jsonb,0,TRUE,NOW(),$13,NOW()
           )
           RETURNING id, order_number, ticket_label, order_type, packaging_charge_paise,
                     discount_type, discount_input, kitchen_status, cancel_reason,
                     guest_insight, approved_customer_discount, items_json, updated_at`,
      hasStage6
        ? [
            orderId,
            ticketLabel,
            businessDate,
            orderType,
            reqPackaging,
            JSON.stringify(alertDraft),
            JSON.stringify(resolvedLines),
            estimatedTotalPaise,
            orderNumber,
            idempotencyKey,
            guestTokenHash,
            JSON.stringify(insight),
            guestSummaryNote,
            qrSessionId,
            promoDiscountInput,
            promoApprovedDiscount ? JSON.stringify(promoApprovedDiscount) : null,
          ]
        : [
            orderId,
            ticketLabel,
            businessDate,
            orderType,
            reqPackaging,
            JSON.stringify(alertDraft),
            JSON.stringify(resolvedLines),
            estimatedTotalPaise,
            orderNumber,
            idempotencyKey,
            guestTokenHash,
            JSON.stringify(insight),
            guestSummaryNote,
            promoDiscountInput,
            promoApprovedDiscount ? JSON.stringify(promoApprovedDiscount) : null,
          ],
    );

    await tx.query('COMMIT');
    return {
      order: buildPublicOrderFromHeldRow(insertRes.rows[0], publicCheckout.taxLabel),
      guestToken,
      idempotentReplay: false,
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

async function loadSingleAuthorizedGuestOrder(
  pool: Pool,
  candidate: { orderId: string; token: string },
  taxLabel: string,
): Promise<PublicGuestOrderView | null> {
  // Check active held orders first
  const heldRes = await pool.query<{
    id: string;
    order_number: string | null;
    ticket_label: string;
    order_type: OrderType;
    packaging_charge_paise: string;
    discount_type: 'flat' | 'percent';
    discount_input: string;
    kitchen_status: KitchenStatus;
    cancel_reason: string;
    guest_insight: GuestInsightAttribution | null;
    approved_customer_discount: ApprovedCustomerDiscount | null;
    items_json: CheckoutLineInput[];
    guest_token_hash: string | null;
    updated_at: string;
  }>(
    `SELECT id, order_number, ticket_label, order_type, packaging_charge_paise,
            discount_type, discount_input, kitchen_status, cancel_reason,
            guest_insight, approved_customer_discount, items_json, guest_token_hash, updated_at
     FROM sales_held_orders WHERE id = $1`,
    [candidate.orderId],
  );

  const row = heldRes.rows[0];
  if (row) {
    if (!verifyGuestTokenHash(candidate.token, row.guest_token_hash)) return null;
    return buildPublicOrderFromHeldRow(row, taxLabel);
  }

  // Otherwise check closed/paid sales_bills with matching guest_token_hash
  const billTokRes = await pool.query<{ id: string; guest_token_hash: string | null }>(
    'SELECT id, guest_token_hash FROM sales_bills WHERE id = $1',
    [candidate.orderId],
  );
  const billMeta = billTokRes.rows[0];
  if (!billMeta || !verifyGuestTokenHash(candidate.token, billMeta.guest_token_hash)) {
    return null;
  }
  const bill = await loadBillById(pool, billMeta.id);
  return bill ? buildPublicOrderFromPaidBill(bill, taxLabel) : null;
}

export async function loadAuthorizedGuestOrder(
  pool: Pool,
  entries: Array<{ orderId: string; token: string }>,
  preferredOrderId?: string,
): Promise<PublicGuestOrderView | null> {
  if (entries.length === 0) return null;
  const candidate = preferredOrderId
    ? entries.find((e) => e.orderId === preferredOrderId)
    : entries[0];
  if (!candidate) return null;

  const publicCheckout = await getPublicQrCheckoutConfig(pool);
  return loadSingleAuthorizedGuestOrder(pool, candidate, publicCheckout.taxLabel);
}

export async function loadAuthorizedGuestOrders(
  pool: Pool,
  entries: Array<{ orderId: string; token: string }>,
  preferredOrderId?: string,
): Promise<{ order: PublicGuestOrderView | null; orders: PublicGuestOrderView[] }> {
  if (entries.length === 0) return { order: null, orders: [] };
  const publicCheckout = await getPublicQrCheckoutConfig(pool);
  const loaded = await Promise.all(
    entries.map((entry) => loadSingleAuthorizedGuestOrder(pool, entry, publicCheckout.taxLabel)),
  );
  const orders = loaded.filter((o): o is PublicGuestOrderView => o !== null);
  const order =
    (preferredOrderId ? orders.find((o) => o.orderId === preferredOrderId) : undefined) ??
    orders.find((o) => !o.isPaid && o.kitchenStatus !== 'cancelled') ??
    orders[0] ??
    null;
  return { order, orders };
}

export async function appendGuestOrderItems(
  pool: Pool,
  params: {
    orderId: string;
    guestToken: string;
    additionIdempotencyKey: string;
    guestName?: string | null;
    items: PublicGuestOrderItemInput[];
  },
): Promise<{ order: PublicGuestOrderView; discountNotice: string | null }> {
  if (!params.additionIdempotencyKey || params.additionIdempotencyKey.length < 8) {
    throw new SalesError('Missing addition key.', 400);
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new SalesError('Select at least one item to add.', 400);
  }

  const [menu, publicCheckout, rulesState, orderingSettingsState] = await Promise.all([
    getMenuData(pool),
    getPublicQrCheckoutConfig(pool),
    listQrDiscountRules(pool),
    getQrOrderingSettings(pool),
  ]);
  if (orderingSettingsState.migrationApplied) {
    const availability = checkOrderingAvailability(orderingSettingsState.settings);
    if (!availability.isOpenForAdditions) {
      throw new SalesError(
        availability.reason || 'Ordering and additions are currently closed.',
        403,
        'ORDERING_CLOSED',
      );
    }
  }
  const catalog = buildPublicQrCatalog(menu);
  const { resolvedLines, staleReasons } = resolveGuestOrderLinesAgainstCatalog({
    catalog,
    rawLines: params.items,
  });

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [params.orderId]);

    const heldRes = await tx.query<{
      id: string;
      order_number: string | null;
      ticket_label: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: 'flat' | 'percent';
      discount_input: string;
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      items_json: CheckoutLineInput[];
      customer_draft: CustomerDraftInput & { processedAdditionKeys?: string[]; submitRequestHash?: string };
      guest_token_hash: string | null;
      kot_print_count: number;
      updated_at: string;
    }>(
      `SELECT id, order_number, ticket_label, order_type, packaging_charge_paise,
              discount_type, discount_input, kitchen_status, cancel_reason,
              guest_insight, approved_customer_discount, items_json, customer_draft,
              guest_token_hash, kot_print_count, updated_at
       FROM sales_held_orders WHERE id = $1 FOR UPDATE`,
      [params.orderId],
    );

    const row = heldRes.rows[0];
    if (!row) {
      const paidCheck = await tx.query<{ id: string; guest_token_hash: string | null }>(
        'SELECT id, guest_token_hash FROM sales_bills WHERE id = $1',
        [params.orderId],
      );
      if (paidCheck.rows[0]) {
        if (!verifyGuestTokenHash(params.guestToken, paidCheck.rows[0].guest_token_hash)) {
          throw new SalesError('Unauthorized.', 403);
        }
        throw new SalesError(
          'This bill has already been paid and closed at the counter.',
          409,
          'ORDER_CLOSED',
        );
      }
      throw new SalesError('Order not found.', 404);
    }

    if (!verifyGuestTokenHash(params.guestToken, row.guest_token_hash)) {
      throw new SalesError('Unauthorized to edit this order.', 403);
    }
    if (row.kitchen_status === 'cancelled') {
      throw new SalesError('This order was cancelled and cannot be edited.', 409, 'ORDER_CLOSED');
    }

    const processedKeys = Array.isArray(row.customer_draft?.processedAdditionKeys)
      ? row.customer_draft.processedAdditionKeys
      : [];
    if (processedKeys.includes(params.additionIdempotencyKey)) {
      await tx.query('COMMIT');
      return {
        order: buildPublicOrderFromHeldRow(row, publicCheckout.taxLabel),
        discountNotice: null,
      };
    }

    if (staleReasons.length > 0) {
      throw new SalesError(
        'Menu availability or prices changed for the items you tried to add. Please review first.',
        409,
        'CART_STALE',
        staleReasons,
      );
    }

    // Preserve existing agreed items & prices completely intact!
    const existingItems = Array.isArray(row.items_json) ? row.items_json : [];
    const mergedItems = mergeCheckoutLines(existingItems, resolvedLines);
    const { subtotalPaise, regularSubtotalPaise } = lineSubtotal(mergedItems);
    const packaging = row.order_type === 'takeaway' ? Number(row.packaging_charge_paise) : 0;

    // Recheck approved discount eligibility after guest added items
    const reconciled = reconcileApprovedCustomerDiscount({
      currentApproved: row.approved_customer_discount,
      rules: rulesState.rules,
      insight: row.guest_insight,
      itemSubtotalPaise: subtotalPaise,
      menuSavingsPaise: Math.max(0, regularSubtotalPaise - subtotalPaise),
      todayIst: getTodayIstDate(),
    });

    const discountType = reconciled.approved ? 'flat' : row.discount_type;
    const discountInput = reconciled.approved
      ? Number((reconciled.approved.discountPaise / 100).toFixed(2))
      : row.approved_customer_discount && !reconciled.approved
        ? 0
        : Number(row.discount_input) || 0;
    const discountPaise = reconciled.approved
      ? reconciled.approved.discountPaise
      : discountInput > 0
        ? discountType === 'percent'
          ? Math.min(subtotalPaise, Math.round((subtotalPaise * discountInput) / 100))
          : Math.min(subtotalPaise, Math.round(discountInput * 100))
        : 0;
    const estimatedTotalPaise = Math.max(0, subtotalPaise - discountPaise) + packaging;

    const addedDesc = resolvedLines.map((l) => `${l.quantity}× ${l.itemName}`).join(', ');
    const cleanGuestName =
      typeof params.guestName === 'string' && params.guestName.trim()
        ? params.guestName.trim().slice(0, 60)
        : row.customer_draft?.name?.trim() || row.customer_draft?.qrAlertGuestName || '';
    const nextDraft = {
      ...(row.customer_draft ?? {}),
      ...(cleanGuestName ? { name: cleanGuestName } : {}),
      processedAdditionKeys: [params.additionIdempotencyKey, ...processedKeys].slice(0, 20),
      qrAlertPending: true,
      qrAlertKind: 'added' as const,
      qrAlertEventId: `alert-${randomUUID()}`,
      qrAlertCreatedAt: new Date().toISOString(),
      qrAlertGuestName: cleanGuestName || null,
      qrAlertTableLabel: row.ticket_label,
      qrAlertBatchLines: toAlertBatchLines(resolvedLines),
    };

    const updatedRes = await tx.query<{
      id: string;
      order_number: string | null;
      ticket_label: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: 'flat' | 'percent';
      discount_input: string;
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      items_json: CheckoutLineInput[];
      updated_at: string;
    }>(
      `UPDATE sales_held_orders SET
         items_json = $2::jsonb,
         customer_draft = $3::jsonb,
         approved_customer_discount = $4::jsonb,
         discount_type = $5,
         discount_input = $6,
         estimated_total_paise = $7,
         has_unprinted_changes = TRUE,
         last_guest_activity_at = NOW(),
         last_guest_note = $8,
         updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
       WHERE id = $1
       RETURNING id, order_number, ticket_label, order_type, packaging_charge_paise,
                 discount_type, discount_input, kitchen_status, cancel_reason,
                 guest_insight, approved_customer_discount, items_json, updated_at`,
      [
        params.orderId,
        JSON.stringify(mergedItems),
        JSON.stringify(nextDraft),
        reconciled.approved ? JSON.stringify(reconciled.approved) : null,
        discountType,
        discountInput,
        estimatedTotalPaise,
        `Guest added: ${addedDesc}`.slice(0, 140),
      ],
    );

    await tx.query('COMMIT');
    return {
      order: buildPublicOrderFromHeldRow(updatedRes.rows[0], publicCheckout.taxLabel),
      discountNotice: reconciled.notice,
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export async function applyHeldOrderCustomerDiscount(
  pool: Pool,
  params: {
    heldOrderId: string;
    heldVersion: string;
    ruleId: string | null;
    approvedReason?: string;
    approvedBy?: string;
  },
): Promise<{
  approvedCustomerDiscount: ApprovedCustomerDiscount | null;
  updatedAt: string;
  discountType: 'flat' | 'percent';
  discountInput: number;
  estimatedTotalPaise: number;
}> {
  const rulesState = await listQrDiscountRules(pool);
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [params.heldOrderId]);

    const heldRes = await tx.query<{
      id: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      customer_id: string | null;
      guest_insight: GuestInsightAttribution | null;
      items_json: CheckoutLineInput[];
      updated_at: string;
    }>(
      `SELECT id, order_type, packaging_charge_paise, customer_id, guest_insight, items_json, updated_at
       FROM sales_held_orders
       WHERE id = $1 AND date_trunc('milliseconds', updated_at) = $2::timestamptz
       FOR UPDATE`,
      [params.heldOrderId, params.heldVersion],
    );

    const row = heldRes.rows[0];
    if (!row) {
      throw new SalesError(
        'Order was updated (for example, guest added items). Reopen or refresh Orders before changing discount.',
        409,
      );
    }

    const items = Array.isArray(row.items_json) ? row.items_json : [];
    const { subtotalPaise, regularSubtotalPaise } = lineSubtotal(items);
    const packaging = row.order_type === 'takeaway' ? Number(row.packaging_charge_paise) : 0;

    let nextApproved: ApprovedCustomerDiscount | null = null;
    let nextDiscInput = 0;

    if (params.ruleId) {
      const todayIst = getTodayIstDate();
      const evals = evaluateEligibleQrDiscounts({
        rules: rulesState.rules,
        insight: row.guest_insight,
        itemSubtotalPaise: subtotalPaise,
        menuSavingsPaise: Math.max(0, regularSubtotalPaise - subtotalPaise),
        todayIst,
        verifiedCustomerId: row.customer_id,
      });
      const target = evals.find((e) => e.rule.id === params.ruleId);
      if (!target || !target.eligible) {
        throw new SalesError(target?.reason || 'Selected discount rule is not eligible on this order.', 409);
      }

      nextApproved = {
        ruleId: target.rule.id,
        ruleName: target.rule.name,
        triggerType: target.rule.triggerType,
        ...(target.rule.triggerType === 'promo_code'
          ? {
              promoCode: target.rule.triggerValue.trim().toUpperCase(),
              attributionChannel: target.rule.attributionChannel ?? '',
              linkedCampaignId: target.rule.linkedCampaignId ?? null,
            }
          : {}),
        discountType: target.rule.discountType,
        discountValue: target.rule.discountValue,
        discountPaise: target.savingPaise,
        approvedBy: params.approvedBy?.trim() || 'Owner',
        approvedReason: params.approvedReason?.trim() || 'Staff verified discount eligibility',
        approvedAt: new Date().toISOString(),
        selfReported: target.selfReported,
      };
      nextDiscInput = Number((target.savingPaise / 100).toFixed(2));
    }

    const totals = computeOrderTotals({
      itemSubtotalPaise: subtotalPaise,
      orderType: row.order_type,
      packagingChargePaise: packaging,
      discountType: 'flat',
      discountInput: nextDiscInput,
    });

    const upd = await tx.query<{ updated_at: string }>(
      `UPDATE sales_held_orders SET
         approved_customer_discount = $2::jsonb,
         discount_type = 'flat',
         discount_input = $3,
         estimated_total_paise = $4,
         updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
       WHERE id = $1
       RETURNING updated_at`,
      [
        params.heldOrderId,
        nextApproved ? JSON.stringify(nextApproved) : null,
        nextDiscInput,
        totals.beforeLoyaltyTotalPaise,
      ],
    );

    await tx.query('COMMIT');
    return {
      approvedCustomerDiscount: nextApproved,
      updatedAt: new Date(upd.rows[0].updated_at).toISOString(),
      discountType: 'flat',
      discountInput: nextDiscInput,
      estimatedTotalPaise: totals.beforeLoyaltyTotalPaise,
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export async function updateHeldOrderKitchenAndPrint(
  pool: Pool,
  params: {
    heldOrderId: string;
    heldVersion: string;
    kitchenStatus?: KitchenStatus;
    cancelReason?: string;
    printedLines?: KotLineSnapshot[];
    markPrintFailed?: boolean;
  },
): Promise<{
  kitchenStatus: KitchenStatus;
  cancelReason: string;
  kotPrintCount: number;
  kotPrintedLines: KotLineSnapshot[];
  hasUnprintedChanges: boolean;
  updatedAt: string;
}> {
  if (params.kitchenStatus === 'cancelled' && !params.cancelReason?.trim()) {
    throw new SalesError('Enter a reason before cancelling an order.', 400);
  }

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [params.heldOrderId]);

    const heldRes = await tx.query<{
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      kot_printed_lines: KotLineSnapshot[];
      kot_print_count: number;
      has_unprinted_changes: boolean;
    }>(
      `SELECT kitchen_status, cancel_reason, kot_printed_lines, kot_print_count, has_unprinted_changes
       FROM sales_held_orders
       WHERE id = $1 AND date_trunc('milliseconds', updated_at) = $2::timestamptz
       FOR UPDATE`,
      [params.heldOrderId, params.heldVersion],
    );
    const cur = heldRes.rows[0];
    if (!cur) {
      throw new SalesError('Order changed simultaneously. Reload Orders before continuing.', 409);
    }

    const printedNow = !params.markPrintFailed && Array.isArray(params.printedLines);
    const nextStatus =
      params.kitchenStatus ??
      (printedNow && cur.kitchen_status === 'placed' ? 'preparing' : cur.kitchen_status);
    const nextCancelReason =
      params.kitchenStatus === 'cancelled' ? params.cancelReason!.trim() : cur.cancel_reason;

    let nextPrintedLines = Array.isArray(cur.kot_printed_lines) ? cur.kot_printed_lines : [];
    let nextPrintCount = Number(cur.kot_print_count) || 0;
    let nextUnprinted = Boolean(cur.has_unprinted_changes);
    let clearNote = false;

    if (params.markPrintFailed) {
      nextUnprinted = true;
    } else if (printedNow) {
      nextPrintedLines = params.printedLines!;
      nextPrintCount += 1;
      nextUnprinted = false;
      clearNote = true;
    }

    const upd = await tx.query<{
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      kot_printed_lines: KotLineSnapshot[];
      kot_print_count: number;
      has_unprinted_changes: boolean;
      updated_at: string;
    }>(
      `UPDATE sales_held_orders SET
         kitchen_status = $2,
         cancel_reason = $3,
         kot_printed_lines = $4::jsonb,
         kot_print_count = $5,
         has_unprinted_changes = $6,
         last_guest_note = CASE WHEN $7 THEN '' ELSE last_guest_note END,
         customer_draft = CASE WHEN $7 THEN COALESCE(customer_draft, '{}'::jsonb) || '{"qrAlertPending":false}'::jsonb ELSE customer_draft END,
         updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
       WHERE id = $1
       RETURNING kitchen_status, cancel_reason, kot_printed_lines, kot_print_count, has_unprinted_changes, updated_at`,
      [
        params.heldOrderId,
        nextStatus,
        nextCancelReason,
        JSON.stringify(nextPrintedLines),
        nextPrintCount,
        nextUnprinted,
        clearNote,
      ],
    );

    await tx.query('COMMIT');
    const row = upd.rows[0];
    return {
      kitchenStatus: row.kitchen_status,
      cancelReason: row.cancel_reason,
      kotPrintCount: Number(row.kot_print_count),
      kotPrintedLines: Array.isArray(row.kot_printed_lines) ? row.kot_printed_lines : [],
      hasUnprintedChanges: Boolean(row.has_unprinted_changes),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export async function listPendingQrOrderAlerts(
  pool: Pool,
): Promise<{ alerts: QrPendingAlertView[]; receiptSettings: ReceiptSettings }> {
  const hasStage5 = await tableExists(pool, 'qr_discount_rules');
  if (!hasStage5) {
    return { alerts: [], receiptSettings: DEFAULT_RECEIPT_SETTINGS };
  }

  const res = await pool.query<{
    id: string;
    order_number: string | null;
    ticket_label: string;
    business_date: string;
    order_type: OrderType;
    packaging_charge_paise: string;
    discount_type: 'flat' | 'percent';
    discount_input: string;
    customer_id: string | null;
    customer_draft: CustomerDraftInput;
    items_json: CheckoutLineInput[];
    estimated_total_paise: string;
    kitchen_status: KitchenStatus;
    guest_insight: GuestInsightAttribution | null;
    approved_customer_discount: ApprovedCustomerDiscount | null;
    kot_printed_lines: KotLineSnapshot[];
    kot_print_count: number;
    last_guest_activity_at: string | null;
    last_guest_note: string;
    updated_at: string;
    created_at: string;
  }>(
    `SELECT id, order_number, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
            order_type, packaging_charge_paise, discount_type, discount_input,
            customer_id, customer_draft, items_json, estimated_total_paise,
            kitchen_status, guest_insight, approved_customer_discount,
            kot_printed_lines, kot_print_count, last_guest_activity_at, last_guest_note,
            updated_at, created_at
     FROM sales_held_orders
     WHERE order_source = 'qr'
       AND kitchen_status <> 'cancelled'
       AND (
         COALESCE((customer_draft->>'qrAlertPending')::boolean, FALSE) = TRUE
         OR (
           customer_draft->>'qrAlertPending' IS NULL
           AND kitchen_status = 'placed'
           AND COALESCE(kot_print_count, 0) = 0
         )
       )
     ORDER BY COALESCE(last_guest_activity_at, updated_at) ASC`,
  );

  if (res.rows.length === 0) {
    return { alerts: [], receiptSettings: DEFAULT_RECEIPT_SETTINGS };
  }

  const { settings: receiptSettings } = await getReceiptSettings(pool);
  const alerts: QrPendingAlertView[] = res.rows.map((h) => {
    const items = Array.isArray(h.items_json) ? h.items_json : [];
    const currentKotLines = toKotSnapshots(items);
    const printedLines = Array.isArray(h.kot_printed_lines) ? h.kot_printed_lines : [];
    const printCount = Number(h.kot_print_count ?? 0);
    const kotDelta = computeKotDelta({
      currentLines: currentKotLines,
      printedLines,
      kotPrintCount: printCount,
    });

    const draft = h.customer_draft ?? {};
    const draftBatch = Array.isArray(draft.qrAlertBatchLines) && draft.qrAlertBatchLines.length > 0
      ? draft.qrAlertBatchLines
      : kotDelta.addedOrIncreasedLines.length > 0
        ? kotDelta.addedOrIncreasedLines.map((l) => ({
            itemName: l.itemName,
            sizeLabel: l.sizeLabel,
            summaryText: l.addons.map((a) => `+ ${a.name}`).join(', '),
            prepNote: l.prepNote,
            quantity: l.quantity,
            unitPricePaise: 0,
            lineTotalPaise: 0,
          }))
        : toAlertBatchLines(items);

    const { subtotalPaise, regularSubtotalPaise } = lineSubtotal(items);
    const packaging = h.order_type === 'takeaway' ? Number(h.packaging_charge_paise) : 0;
    const discIn = Number(h.discount_input) || 0;
    const totals = computeOrderTotals({
      itemSubtotalPaise: subtotalPaise,
      orderType: h.order_type,
      packagingChargePaise: packaging,
      discountType: h.discount_type,
      discountInput: discIn,
    });
    const orderNumber = h.order_number || `#${h.id.slice(-6).toUpperCase()}`;
    const guestName =
      draft.qrAlertGuestName?.trim() ||
      draft.name?.trim() ||
      (h.guest_insight?.tableCode ? `Table ${h.guest_insight.tableCode} Guest` : 'QR Guest');

    const billSnapshot: SalesBillView = {
      id: h.id,
      billNumber: orderNumber,
      businessDate: h.business_date,
      channel: 'walk_in',
      customerId: h.customer_id,
      customerName: draft.name?.trim() || null,
      customerPhone: draft.phone?.trim() || null,
      orderType: h.order_type,
      subtotalPaise: totals.subtotalPaise,
      regularSubtotalPaise,
      discountType: h.discount_type,
      discountInput: discIn,
      discountPaise: totals.discountPaise,
      packagingChargePaise: totals.packagingChargePaise,
      paymentTender: 'cash',
      cashReceivedPaise: null,
      changePaise: null,
      loyaltyPointsRedeemed: 0,
      loyaltyDiscountPaise: 0,
      orderSource: 'qr',
      guestInsight: h.guest_insight,
      approvedCustomerDiscount: h.approved_customer_discount,
      totalPaise: Number(h.estimated_total_paise) || totals.beforeLoyaltyTotalPaise,
      status: 'paid',
      paidAt: h.last_guest_activity_at || h.updated_at,
      refund: null,
      items: items.map((l, idx) => {
        const unit = l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0;
        const reg = Math.max(unit, l.regularUnitPricePaise ?? unit);
        return {
          id: `${h.id}-i-${idx}`,
          menuItemId: l.itemId,
          sizeId: l.sizeId ?? null,
          itemName: l.itemName ?? 'Menu item',
          sizeLabel: l.sizeLabel ?? null,
          addons: l.addonsSnapshot ?? [],
          comboComponents: l.comboComponentsSnapshot ?? [],
          prepNote: l.prepNote ?? '',
          quantity: l.quantity,
          unitPricePaise: unit,
          regularUnitPricePaise: reg,
          lineTotalPaise: unit * l.quantity,
        };
      }),
    };

    return {
      heldOrderId: h.id,
      heldVersion: new Date(h.updated_at).toISOString(),
      orderNumber,
      ticketLabel: h.ticket_label,
      tableCode: h.guest_insight?.tableCode ?? null,
      orderType: h.order_type,
      kitchenStatus: h.kitchen_status,
      guestName,
      alertKind: draft.qrAlertKind === 'added' || printCount > 0 ? 'added' : 'new',
      alertEventId: draft.qrAlertEventId || `${h.id}:${new Date(h.updated_at).toISOString()}`,
      alertCreatedAt: draft.qrAlertCreatedAt || h.last_guest_activity_at || h.updated_at,
      batchItems: draftBatch,
      batchTotalPaise: draftBatch.reduce((s, x) => s + x.lineTotalPaise, 0),
      fullItemsCount: items.reduce((s, l) => s + l.quantity, 0),
      estimatedTotalPaise: Number(h.estimated_total_paise) || totals.beforeLoyaltyTotalPaise,
      kotPrintCount: printCount,
      kotDelta,
      currentKotLines,
      lastGuestNote: h.last_guest_note ?? '',
      billSnapshot,
    };
  });

  return { alerts, receiptSettings };
}

export async function acceptQrOrderAlert(
  pool: Pool,
  heldOrderId: string,
  expectedEventId?: string,
): Promise<{ ok: true; updatedAt: string; kitchenStatus: KitchenStatus }> {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [heldOrderId]);

    const heldRes = await tx.query<{
      kitchen_status: KitchenStatus;
      customer_draft: CustomerDraftInput;
      updated_at: string;
    }>(
      `SELECT kitchen_status, customer_draft, updated_at
       FROM sales_held_orders WHERE id = $1 FOR UPDATE`,
      [heldOrderId],
    );
    const cur = heldRes.rows[0];
    if (!cur) {
      throw new SalesError('Order was already closed or removed.', 404);
    }

    const curEventId =
      cur.customer_draft?.qrAlertEventId ||
      `${heldOrderId}:${new Date(cur.updated_at).toISOString()}`;
    if (expectedEventId && cur.customer_draft?.qrAlertPending && curEventId !== expectedEventId) {
      throw new SalesError(
        'Customer just added more items — review the updated order items before accepting.',
        409,
      );
    }

    const nextStatus: KitchenStatus =
      cur.kitchen_status === 'placed' ? 'preparing' : cur.kitchen_status;
    const upd = await tx.query<{ kitchen_status: KitchenStatus; updated_at: string }>(
      `UPDATE sales_held_orders SET
         kitchen_status = $2,
         customer_draft = COALESCE(customer_draft, '{}'::jsonb) || '{"qrAlertPending":false}'::jsonb,
         updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
       WHERE id = $1
       RETURNING kitchen_status, updated_at`,
      [heldOrderId, nextStatus],
    );

    await tx.query('COMMIT');
    return {
      ok: true,
      kitchenStatus: upd.rows[0].kitchen_status,
      updatedAt: new Date(upd.rows[0].updated_at).toISOString(),
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export function serializeOrderNotFoundOrPool(pool: Pool | null) {
  return pool ?? getPostgresPool();
}
