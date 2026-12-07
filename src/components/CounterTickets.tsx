import type { ReceiptSettings } from '@/backend/modules/receipt/types';
import type { MenuItemView } from '@/backend/modules/menu/types';
import type { KotDeltaResult } from '@/backend/modules/sales/qrIntegration';
import type { HeldOrderView, SalesBillView, SalesWorkspacePayload } from '@/backend/modules/sales/types';

export function KitchenTicket({
  bill,
  settings,
  sample,
  updated,
  label,
  delta,
}: {
  bill: SalesBillView;
  settings: ReceiptSettings;
  sample: boolean;
  updated: boolean;
  label: string;
  delta?: KotDeltaResult | null;
}) {
  const displayLines = delta && delta.mode !== 'initial' && delta.mode !== 'reprint'
    ? delta.addedOrIncreasedLines
    : bill.items;
  const cancelledLines = delta?.cancelledOrReducedLines ?? [];

  return (
    <article className={'receipt-sheet kitchen-ticket receipt-' + settings.paperWidth.slice(0, 2)}>
      {sample && <strong>SAMPLE · DO NOT PREPARE</strong>}
      <h2>Kitchen order · {bill.billNumber}</h2>
      <b>
        {bill.orderType === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'} · {label}
      </b>
      <div>{new Date(bill.paidAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</div>
      <p className="kitchen-ticket-status">
        <b>
          {delta
            ? delta.label
            : updated
              ? 'UPDATED · replaces earlier ticket'
              : 'FULL ORDER'}
        </b>
      </p>
      {displayLines.length === 0 && cancelledLines.length === 0 && (
        <div>No new kitchen items since previous KOT print.</div>
      )}
      {displayLines.map((item, idx) => (
        <section key={'id' in item ? item.id : `${item.lineKey}-${idx}`}>
          <div className="kot-item-title">
            <strong>
              {delta?.mode === 'delta' ? '+' : ''}
              {item.quantity} × {item.itemName}
              {item.sizeLabel ? ` · ${item.sizeLabel}` : ''}
              {item.comboComponents.length > 0 ? ' [COMBO]' : ''}
            </strong>
          </div>
          {(item.comboComponents.length > 0 || item.addons.length > 0 || item.prepNote) && (
            <div className="kot-sublines">
              {item.comboComponents.map((a) => (
                <div key={a.componentItemId}>
                  - {item.quantity * a.quantity} × {a.componentName}
                </div>
              ))}
              {item.addons.map((a) => (
                <div key={a.id}>+ {a.name}</div>
              ))}
              {item.prepNote && (
                <div>
                  <b>Note: {item.prepNote}</b>
                </div>
              )}
            </div>
          )}
        </section>
      ))}
      {cancelledLines.length > 0 && (
        <div style={{ marginTop: 6, paddingTop: 5, borderTop: '1px dashed #000' }}>
          <strong>CANCELLED / REDUCED (already in kitchen):</strong>
          {cancelledLines.map((c, idx) => (
            <div key={`${c.lineKey}-cancel-${idx}`} style={{ marginTop: 3 }}>
              <div className="kot-item-title">
                <b>
                  CANCEL −{c.deltaQty} × {c.itemName}
                  {c.sizeLabel ? ` (${c.sizeLabel})` : ''}
                  {c.comboComponents.length > 0 ? ' [COMBO]' : ''}
                </b>
              </div>
              {c.comboComponents.length > 0 && (
                <div className="kot-sublines">
                  {c.comboComponents.map((cc) => (
                    <div key={cc.componentItemId}>
                      - −{c.deltaQty * cc.quantity} × {cc.componentName}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

const menu = [
  ['Paneer Tikka Sandwich', 'Sandwiches', 280, 'Grilled sourdough, spiced paneer'],
  ['Margherita Pizza', 'Pizza', 260, 'Mozzarella, tomato and fresh basil'],
  ['Iced Vietnamese Coffee', 'Drinks', 220, 'Cold brew and condensed milk'],
  ['Peri-Peri Fries', 'Sides', 120, 'Crisp potato fries, chilli seasoning'],
  ['Strawberry Shake', 'Drinks', 180, 'Strawberry and vanilla ice cream'],
  ['Chocolate Brownie', 'Desserts', 140, 'Dark chocolate and cocoa drizzle'],
  ['Coffee & Sandwich Combo', 'Combos', 460, 'Vietnamese coffee and paneer toastie'],
] as const;

export function sampleWorkspace(live: SalesWorkspacePayload): SalesWorkspacePayload {
  const menuItems: MenuItemView[] = menu.map(([name, category, price, description], i) => ({
    id: 'sample-' + i,
    categoryId: category,
    categoryName: category,
    name,
    description,
    itemType: i === 6 ? 'combo' : 'standard',
    walkInPricePaise: price * 100,
    swiggyPricePaise: null,
    zomatoPricePaise: null,
    swiggyAlias: '',
    zomatoAlias: '',
    photoStorageId: null,
    availabilityMode: 'in_stock',
    soldOutAt: null,
    soldOutUntil: null,
    isEffectivelyAvailable: true,
    unavailableReason: null,
    listedPartnerChannels: [],
    manualPartnerReminder: null,
    photoUrl: '',
    dietary: 'veg',
    allergens: [],
    pairRole: 'main',
    showOnQr: true,
    isNew: false,
    isSpecial: false,
    isRecommended: false,
    isComboPaused: false,
    isComboPinned: false,
    sortOrder: i,
    comboSlots: [],
    regularTotalPaise: null,
    isArchived: false,
    archivedAt: null,
    sizes: [],
    addonIds: [],
    comboComponents:
      i === 6
        ? [0, 2].map((n) => ({
            comboItemId: 'sample-' + i,
            componentItemId: 'sample-' + n,
            componentName: menu[n][0],
            quantity: 1,
            componentAvailable: true,
            componentArchived: false,
          }))
        : [],
  }));
  const businessDate = live.businessDate;
  const time = businessDate + 'T12:30:00+05:30';
  const heldOrders: HeldOrderView[] = [
    [0, 2],
    [1, 3],
  ].map((ids, i) => ({
    id: 'sample-00' + (i + 1),
    ticketLabel: i ? 'Pickup 02' : 'Table 04',
    businessDate,
    orderType: i ? 'takeaway' : 'dine_in',
    packagingChargePaise: i * 1500,
    discountType: 'flat',
    discountInput: 0,
    customerId: null,
    customerDraft: {},
    items: ids.map((n) => ({
      itemId: menuItems[n].id,
      sizeId: null,
      addonIds: [],
      quantity: 1,
      expectedUnitPricePaise: menuItems[n].walkInPricePaise,
    })),
    estimatedTotalPaise: ids.reduce((sum, n) => sum + menuItems[n].walkInPricePaise, i * 1500),
    createdAt: time,
    updatedAt: time,
  }));
  const bills: SalesBillView[] = [4, 5].map((n, i) => {
    const item = menuItems[n],
      amount = item.walkInPricePaise;
    return {
      id: 'paid-' + i,
      billNumber: 'DEMO-00' + (i + 1),
      businessDate,
      channel: 'walk_in',
      customerId: null,
      customerName: null,
      customerPhone: null,
      orderType: 'dine_in',
      subtotalPaise: amount,
      discountType: 'flat',
      discountInput: 0,
      discountPaise: 0,
      packagingChargePaise: 0,
      paymentTender: i ? 'upi' : 'cash',
      cashReceivedPaise: i ? null : amount,
      changePaise: 0,
      loyaltyPointsRedeemed: 0,
      loyaltyDiscountPaise: 0,
      totalPaise: amount,
      status: 'paid',
      paidAt: time,
      refund: null,
      items: [
        {
          id: item.id,
          menuItemId: item.id,
          itemName: item.name,
          sizeId: null,
          sizeLabel: null,
          addons: [],
          comboComponents: [],
          prepNote: '',
          quantity: 1,
          unitPricePaise: amount,
          lineTotalPaise: amount,
        },
      ],
    };
  });
  return {
    ...live,
    businessDate,
    menuItems,
    heldOrders,
    bills,
    addons: [],
    note: undefined,
    dayStatus: 'open',
    customersAvailable: false,
    migrationApplied: true,
    v2MigrationApplied: true,
    categories: [...new Set(menuItems.map((i) => i.categoryName))].map((name, sortOrder) => ({
      name,
      id: name,
      subtitle: '',
      isPublished: true,
      isArchived: false,
      sortOrder,
    })),
  };
}
