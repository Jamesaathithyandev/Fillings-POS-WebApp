import type { ReceiptSettings } from '@/backend/modules/receipt/types';
import type { SalesBillView } from '@/backend/modules/sales/types';

function formatMoney(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatIstTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function ReceiptPreview({
  bill,
  settings,
  isPreview = false,
  unpaid = false, sample = false,
}: {
  bill: SalesBillView;
  settings: ReceiptSettings;
  isPreview?: boolean; unpaid?:boolean; sample?:boolean;
}) {
  const hrStyle = {
    border: 0,
    borderTop: `1px ${settings.dividerStyle === 'solid' ? 'solid' : 'dashed'} #000`,
    margin: '8px 0',
  };
  const align = settings.headerAlignment === 'left' ? 'left' : 'center';
  const istTime = formatIstTime(bill.paidAt);

  return (
    <div
      className={`receipt-sheet receipt-${settings.paperWidth === '58mm' ? '58' : '80'}`}
      data-preview={isPreview ? 'true' : undefined}
    >
      <div style={{ textAlign: align, marginBottom: 6 }}>
        {sample && <strong>SAMPLE · NO SALE</strong>}
        {unpaid && <div><strong>UNPAID · ORDER {bill.billNumber}</strong></div>}
        <div
          style={{
            display: 'flex',
            justifyContent: align === 'left' ? 'flex-start' : 'center',
            marginBottom: 6,
          }}
        >
          <img
            src="/design/fillings-seal.png"
            alt={settings.storeName || 'Fillings Cafe'}
            width={settings.paperWidth === '58mm' ? 56 : 68}
            height={settings.paperWidth === '58mm' ? 56 : 68}
            style={{
              width: settings.paperWidth === '58mm' ? 56 : 68,
              height: settings.paperWidth === '58mm' ? 56 : 68,
              objectFit: 'contain',
              display: 'block',
              filter: 'grayscale(100%) contrast(175%)',
            }}
          />
        </div>
        <div style={{ fontWeight: 800, fontSize: '14px', letterSpacing: '0.03em' }}>
          {(settings.storeName || 'Fillings Cafe').toUpperCase()}
        </div>
        {settings.headerTagline && (
          <div style={{ fontSize: '10.5px', opacity: 0.85, marginTop: 1 }}>{settings.headerTagline}</div>
        )}
        {settings.addressLine1 && (
          <div style={{ fontSize: '10.5px', marginTop: 2 }}>{settings.addressLine1}</div>
        )}
        {settings.addressLine2 && (
          <div style={{ fontSize: '10.5px' }}>{settings.addressLine2}</div>
        )}
        {settings.phone && (
          <div style={{ fontSize: '10.5px' }}>Tel: {settings.phone}</div>
        )}
        {settings.taxLabel && (
          <div style={{ fontSize: '10.5px', fontWeight: 600, marginTop: 2 }}>{settings.taxLabel}</div>
        )}
        {settings.showOrderType && (
          <div style={{ fontSize: '11px', fontWeight: 700, marginTop: 4, letterSpacing: '0.04em' }}>
            {bill.orderType === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'} {unpaid?'BILL':'RECEIPT'} · INR
          </div>
        )}
      </div>

      {(settings.showBillMeta || settings.showCustomer || settings.showPaymentDetails) && (
        <div style={{ fontSize: '11px', lineHeight: 1.45 }}>
          {settings.showBillMeta && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>Bill: {bill.billNumber}</span>
                {istTime && <span>{istTime} IST</span>}
              </div>
              <div>Date: {bill.businessDate}</div>
              {!unpaid && bill.id.startsWith('hold-') && <div>Order #{bill.id.slice(-6).toUpperCase()}</div>}
            </>
          )}
          {settings.showCustomer && (
            <>
              <div>Customer: {bill.customerName || 'Guest'}</div>
              {bill.customerPhone && <div>Phone: {bill.customerPhone}</div>}
            </>
          )}
          {!unpaid && settings.showPaymentDetails && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>Tender: {bill.paymentTender.toUpperCase()}</span>
              <span>Status: {bill.status.toUpperCase()}</span>
            </div>
          )}
        </div>
      )}

      <hr style={hrStyle} />

      <div>
        {bill.items.map((item) => (
          <div key={item.id} style={{ marginBottom: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600 }}>
              <span>
                {item.quantity}x {item.itemName}
                {settings.showItemModifiers && item.sizeLabel ? ` (${item.sizeLabel})` : ''}
              </span>
              <span style={{ whiteSpace: 'nowrap' }}>{formatMoney(item.lineTotalPaise)}</span>
            </div>
            {settings.showItemModifiers && item.comboComponents && item.comboComponents.length > 0 && (
              <div style={{ fontSize: '10px', paddingLeft: 10 }}>
                {item.comboComponents.map((c) => `${c.quantity}x ${c.componentName}`).join(', ')}
              </div>
            )}
            {settings.showItemModifiers && item.addons.length > 0 && (
              <div style={{ fontSize: '10px', paddingLeft: 10 }}>
                + {item.addons.map((a) => a.name).join(', ')}
              </div>
            )}
            {settings.showPrepNotes && item.prepNote && (
              <div style={{ fontSize: '10px', paddingLeft: 10, fontStyle: 'italic' }}>
                Note: {item.prepNote}
              </div>
            )}
          </div>
        ))}
      </div>

      <hr style={hrStyle} />

      {settings.showPriceBreakdown && (
        <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {bill.regularSubtotalPaise !== undefined && bill.regularSubtotalPaise > bill.subtotalPaise && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Menu Regular Price</span>
                <span>{formatMoney(bill.regularSubtotalPaise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>Combo &amp; Offer Savings</span>
                <span>−{formatMoney(bill.regularSubtotalPaise - bill.subtotalPaise)}</span>
              </div>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Subtotal</span>
            <span>{formatMoney(bill.subtotalPaise)}</span>
          </div>
          {bill.discountPaise > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>
                {bill.approvedCustomerDiscount
                  ? bill.approvedCustomerDiscount.ruleName
                  : `Discount (${bill.discountType === 'percent' ? `${bill.discountInput}%` : 'Flat'})`}
              </span>
              <span>−{formatMoney(bill.discountPaise)}</span>
            </div>
          )}
          {bill.packagingChargePaise > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Packaging (Takeaway)</span>
              <span>+{formatMoney(bill.packagingChargePaise)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Taxes</span>
            <span>{settings.taxLabel ? `Included (${settings.taxLabel})` : 'Included'}</span>
          </div>
        </div>
      )}

      {settings.showLoyaltySummary && bill.loyaltyDiscountPaise > 0 && (
        <div style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
          <span>Loyalty ({bill.loyaltyPointsRedeemed} pts)</span>
          <span>−{formatMoney(bill.loyaltyDiscountPaise)}</span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontWeight: 800,
          fontSize: '13px',
          marginTop: 5,
          paddingTop: 4,
          borderTop: `1px ${settings.dividerStyle === 'solid' ? 'solid' : 'dashed'} #000`,
        }}
      >
        <span>TOTAL</span>
        <span>{formatMoney(bill.totalPaise)}</span>
      </div>

      {!unpaid && settings.showPaymentDetails && bill.paymentTender === 'cash' && bill.cashReceivedPaise !== null && (
        <div style={{ fontSize: '11px', marginTop: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Cash Received</span>
            <span>{formatMoney(bill.cashReceivedPaise)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Change</span>
            <span>{formatMoney(bill.changePaise ?? 0)}</span>
          </div>
        </div>
      )}

      {bill.refund && (
        <>
          <hr style={hrStyle} />
          <div style={{ fontSize: '11px' }}>
            <div style={{ fontWeight: 700 }}>REFUNDED: {formatMoney(bill.refund.refundAmountPaise)}</div>
            <div>Tender: {bill.refund.refundTender.toUpperCase()}</div>
            <div>Reason: {bill.refund.reason}</div>
          </div>
        </>
      )}

      {(settings.footerHeading || settings.footerNote) && (
        <div style={{ textAlign: 'center', marginTop: 10, fontSize: '11px', lineHeight: 1.4 }}>
          {settings.footerHeading && <div style={{ fontWeight: 700 }}>{settings.footerHeading}</div>}
          {settings.footerNote && <div style={{ fontSize: '10px', marginTop: 3 }}>{settings.footerNote}</div>}
        </div>
      )}
    </div>
  );
}
