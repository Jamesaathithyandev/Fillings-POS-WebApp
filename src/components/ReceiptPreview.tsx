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
    margin: '5px 0',
  };
  const rowStyle = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
  } as const;
  const labelStyle = {
    minWidth: 0,
    overflowWrap: 'anywhere' as const,
  };
  const valueStyle = {
    flexShrink: 0,
    whiteSpace: 'nowrap' as const,
  };
  const align = settings.headerAlignment === 'left' ? 'left' : 'center';
  const istTime = formatIstTime(bill.paidAt);
  const logoSize = settings.paperWidth === '58mm' ? 76 : 96;

  return (
    <div
      className={`receipt-sheet receipt-${settings.paperWidth === '58mm' ? '58' : '80'}`}
      data-preview={isPreview ? 'true' : undefined}
    >
      <div style={{ textAlign: align, marginBottom: 4 }}>
        {sample && <strong>SAMPLE · NO SALE</strong>}
        {unpaid && <div><strong>UNPAID · ORDER {bill.billNumber}</strong></div>}
        <div
          style={{
            display: 'flex',
            justifyContent: align === 'left' ? 'flex-start' : 'center',
            marginTop: 0,
            marginBottom: 4,
          }}
        >
          <img
            src="/design/qr/07-Seal.svg"
            alt={settings.storeName || 'Fillings Cafe'}
            width={logoSize}
            height={logoSize}
            style={{
              width: logoSize,
              height: logoSize,
              objectFit: 'contain',
              display: 'block',
              filter: 'grayscale(100%) brightness(115%) contrast(320%)',
            }}
          />
        </div>
        <div style={{ fontWeight: 800, fontSize: '13px', letterSpacing: '0.02em' }}>
          {(settings.storeName || 'Fillings Cafe').toUpperCase()}
        </div>
        {settings.headerTagline && (
          <div style={{ fontSize: '10px', opacity: 0.85 }}>{settings.headerTagline}</div>
        )}
        {settings.addressLine1 && (
          <div style={{ fontSize: '10px', marginTop: 1 }}>{settings.addressLine1}</div>
        )}
        {settings.addressLine2 && (
          <div style={{ fontSize: '10px' }}>{settings.addressLine2}</div>
        )}
        {settings.phone && (
          <div style={{ fontSize: '10px' }}>Tel: {settings.phone}</div>
        )}
        {settings.taxLabel && (
          <div style={{ fontSize: '10px', fontWeight: 600, marginTop: 1 }}>{settings.taxLabel}</div>
        )}
        {settings.showOrderType && (
          <div style={{ fontSize: '10.5px', fontWeight: 700, marginTop: 2, letterSpacing: '0.03em' }}>
            {bill.orderType === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'} {unpaid ? 'BILL' : 'RECEIPT'} · INR
          </div>
        )}
      </div>

      {(settings.showBillMeta || settings.showCustomer || settings.showPaymentDetails) && (
        <div style={{ fontSize: '10px', lineHeight: 1.35 }}>
          {settings.showBillMeta && (
            <>
              <div style={rowStyle}>
                <span style={labelStyle}>Bill: {bill.billNumber}</span>
                {istTime && <span style={valueStyle}>{istTime} IST</span>}
              </div>
              <div style={rowStyle}>
                <span style={labelStyle}>
                  Date: {bill.businessDate}
                  {!unpaid && bill.id.startsWith('hold-') ? ` · #${bill.id.slice(-6).toUpperCase()}` : ''}
                </span>
                {settings.showCustomer && !bill.customerPhone && (
                  <span style={valueStyle}>Guest: {bill.customerName || 'Guest'}</span>
                )}
              </div>
            </>
          )}
          {settings.showCustomer && (bill.customerPhone || !settings.showBillMeta) && (
            <div style={rowStyle}>
              <span style={labelStyle}>Customer: {bill.customerName || 'Guest'}</span>
              {bill.customerPhone && <span style={valueStyle}>{bill.customerPhone}</span>}
            </div>
          )}
          {!unpaid && settings.showPaymentDetails && (
            <div style={rowStyle}>
              <span style={labelStyle}>Tender: {bill.paymentTender.toUpperCase()}</span>
              <span style={valueStyle}>Status: {bill.status.toUpperCase()}</span>
            </div>
          )}
        </div>
      )}

      <hr style={hrStyle} />

      <div>
        {bill.items.map((item) => (
          <div key={item.id} style={{ marginBottom: 3 }}>
            <div style={{ ...rowStyle, fontWeight: 600 }}>
              <span style={labelStyle}>
                {item.quantity}x {item.itemName}
                {settings.showItemModifiers && item.sizeLabel ? ` (${item.sizeLabel})` : ''}
              </span>
              <span style={valueStyle}>{formatMoney(item.lineTotalPaise)}</span>
            </div>
            {settings.showItemModifiers && item.comboComponents && item.comboComponents.length > 0 && (
              <div style={{ fontSize: '9.5px', paddingLeft: 10 }}>
                {item.comboComponents.map((c) => `${c.quantity}x ${c.componentName}`).join(', ')}
              </div>
            )}
            {settings.showItemModifiers && item.addons.length > 0 && (
              <div style={{ fontSize: '9.5px', paddingLeft: 10 }}>
                + {item.addons.map((a) => a.name).join(', ')}
              </div>
            )}
            {settings.showPrepNotes && item.prepNote && (
              <div style={{ fontSize: '9.5px', paddingLeft: 10, fontStyle: 'italic' }}>
                Note: {item.prepNote}
              </div>
            )}
          </div>
        ))}
      </div>

      <hr style={hrStyle} />

      {settings.showPriceBreakdown && (
        <div style={{ fontSize: '10px', display: 'flex', flexDirection: 'column', gap: 1 }}>
          {bill.regularSubtotalPaise !== undefined && bill.regularSubtotalPaise > bill.subtotalPaise && (
            <>
              <div style={rowStyle}>
                <span style={labelStyle}>Menu Regular Price</span>
                <span style={valueStyle}>{formatMoney(bill.regularSubtotalPaise)}</span>
              </div>
              <div style={{ ...rowStyle, fontWeight: 700 }}>
                <span style={labelStyle}>Combo &amp; Offer Savings</span>
                <span style={valueStyle}>−{formatMoney(bill.regularSubtotalPaise - bill.subtotalPaise)}</span>
              </div>
            </>
          )}
          <div style={rowStyle}>
            <span style={labelStyle}>Subtotal</span>
            <span style={valueStyle}>{formatMoney(bill.subtotalPaise)}</span>
          </div>
          {bill.discountPaise > 0 && (
            <div style={rowStyle}>
              <span style={labelStyle}>
                {bill.approvedCustomerDiscount
                  ? bill.approvedCustomerDiscount.ruleName
                  : `Discount (${bill.discountType === 'percent' ? `${bill.discountInput}%` : 'Flat'})`}
              </span>
              <span style={valueStyle}>−{formatMoney(bill.discountPaise)}</span>
            </div>
          )}
          {bill.packagingChargePaise > 0 && (
            <div style={rowStyle}>
              <span style={labelStyle}>Packaging (Takeaway)</span>
              <span style={valueStyle}>+{formatMoney(bill.packagingChargePaise)}</span>
            </div>
          )}
          <div style={rowStyle}>
            <span style={labelStyle}>Taxes</span>
            <span style={valueStyle}>{settings.taxLabel ? `Incl. (${settings.taxLabel})` : 'Included'}</span>
          </div>
        </div>
      )}

      {settings.showLoyaltySummary && bill.loyaltyDiscountPaise > 0 && (
        <div style={{ ...rowStyle, fontSize: '10px', marginTop: 1 }}>
          <span style={labelStyle}>Loyalty ({bill.loyaltyPointsRedeemed} pts)</span>
          <span style={valueStyle}>−{formatMoney(bill.loyaltyDiscountPaise)}</span>
        </div>
      )}

      <div
        style={{
          ...rowStyle,
          fontWeight: 800,
          fontSize: '12px',
          marginTop: 4,
          paddingTop: 3,
          borderTop: `1px ${settings.dividerStyle === 'solid' ? 'solid' : 'dashed'} #000`,
        }}
      >
        <span style={labelStyle}>TOTAL</span>
        <span style={valueStyle}>{formatMoney(bill.totalPaise)}</span>
      </div>

      {!unpaid && settings.showPaymentDetails && bill.paymentTender === 'cash' && bill.cashReceivedPaise !== null && (
        <div style={{ fontSize: '10px', marginTop: 3 }}>
          <div style={rowStyle}>
            <span style={labelStyle}>Cash Received</span>
            <span style={valueStyle}>{formatMoney(bill.cashReceivedPaise)}</span>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Change</span>
            <span style={valueStyle}>{formatMoney(bill.changePaise ?? 0)}</span>
          </div>
        </div>
      )}

      {bill.refund && (
        <>
          <hr style={hrStyle} />
          <div style={{ fontSize: '10px' }}>
            <div style={{ fontWeight: 700 }}>REFUNDED: {formatMoney(bill.refund.refundAmountPaise)}</div>
            <div>Tender: {bill.refund.refundTender.toUpperCase()}</div>
            <div>Reason: {bill.refund.reason}</div>
          </div>
        </>
      )}

      {(settings.footerHeading || settings.footerNote) && (
        <div style={{ textAlign: 'center', marginTop: 6, fontSize: '10px', lineHeight: 1.3 }}>
          {settings.footerHeading && <div style={{ fontWeight: 700 }}>{settings.footerHeading}</div>}
          {settings.footerNote && <div style={{ fontSize: '9.5px', marginTop: 2 }}>{settings.footerNote}</div>}
        </div>
      )}
    </div>
  );
}
