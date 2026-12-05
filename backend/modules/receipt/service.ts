import type { Pool } from 'pg';
import { tableExists } from '../../database';
import {
  DEFAULT_RECEIPT_SETTINGS,
  type ReceiptDividerStyle,
  type ReceiptHeaderAlignment,
  type ReceiptPaperWidth,
  type ReceiptSettings,
} from './types';

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function cleanBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export function sanitizeReceiptSettings(input: unknown): ReceiptSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const storeName = cleanStr(raw.storeName, 80, DEFAULT_RECEIPT_SETTINGS.storeName) || DEFAULT_RECEIPT_SETTINGS.storeName;
  const headerAlignment: ReceiptHeaderAlignment = raw.headerAlignment === 'left' ? 'left' : 'center';
  const paperWidth: ReceiptPaperWidth = raw.paperWidth === '58mm' ? '58mm' : '80mm';
  const dividerStyle: ReceiptDividerStyle = raw.dividerStyle === 'solid' ? 'solid' : 'dashed';

  return {
    storeName,
    headerTagline: cleanStr(raw.headerTagline, 120),
    addressLine1: cleanStr(raw.addressLine1, 120),
    addressLine2: cleanStr(raw.addressLine2, 120),
    phone: cleanStr(raw.phone, 40),
    taxLabel: cleanStr(raw.taxLabel, 80),
    headerAlignment,
    paperWidth,
    dividerStyle,
    showOrderType: cleanBool(raw.showOrderType, true),
    showBillMeta: cleanBool(raw.showBillMeta, true),
    showCustomer: cleanBool(raw.showCustomer, true),
    showItemModifiers: cleanBool(raw.showItemModifiers, true),
    showPrepNotes: cleanBool(raw.showPrepNotes, true),
    showPriceBreakdown: cleanBool(raw.showPriceBreakdown, true),
    showLoyaltySummary: cleanBool(raw.showLoyaltySummary, true),
    showPaymentDetails: cleanBool(raw.showPaymentDetails, true),
    footerHeading: cleanStr(raw.footerHeading, 120, DEFAULT_RECEIPT_SETTINGS.footerHeading),
    footerNote: cleanStr(raw.footerNote, 180),
  };
}

export async function getReceiptSettings(
  pool: Pool | null,
): Promise<{ settings: ReceiptSettings; migrationApplied: boolean }> {
  if (!pool) return { settings: { ...DEFAULT_RECEIPT_SETTINGS }, migrationApplied: false };
  const exists = await tableExists(pool, 'receipt_settings');
  if (!exists) return { settings: { ...DEFAULT_RECEIPT_SETTINGS }, migrationApplied: false };

  const res = await pool.query<{
    store_name: string;
    header_tagline: string;
    address_line_1: string;
    address_line_2: string;
    phone: string;
    tax_label: string;
    header_alignment: ReceiptHeaderAlignment;
    paper_width: ReceiptPaperWidth;
    divider_style: ReceiptDividerStyle;
    show_order_type: boolean;
    show_bill_meta: boolean;
    show_customer: boolean;
    show_item_modifiers: boolean;
    show_prep_notes: boolean;
    show_price_breakdown: boolean;
    show_loyalty_summary: boolean;
    show_payment_details: boolean;
    footer_heading: string;
    footer_note: string;
  }>('SELECT * FROM receipt_settings WHERE id = 1');

  const row = res.rows[0];
  if (!row) return { settings: { ...DEFAULT_RECEIPT_SETTINGS }, migrationApplied: true };

  return {
    migrationApplied: true,
    settings: {
      storeName: row.store_name,
      headerTagline: row.header_tagline,
      addressLine1: row.address_line_1,
      addressLine2: row.address_line_2,
      phone: row.phone,
      taxLabel: row.tax_label,
      headerAlignment: row.header_alignment,
      paperWidth: row.paper_width,
      dividerStyle: row.divider_style,
      showOrderType: row.show_order_type,
      showBillMeta: row.show_bill_meta,
      showCustomer: row.show_customer,
      showItemModifiers: row.show_item_modifiers,
      showPrepNotes: row.show_prep_notes,
      showPriceBreakdown: row.show_price_breakdown,
      showLoyaltySummary: row.show_loyalty_summary,
      showPaymentDetails: row.show_payment_details,
      footerHeading: row.footer_heading,
      footerNote: row.footer_note,
    },
  };
}

export async function updateReceiptSettings(
  pool: Pool,
  input: unknown,
): Promise<ReceiptSettings> {
  if (!(await tableExists(pool, 'receipt_settings'))) {
    throw new Error('Receipt design table is not enabled on this database yet (migration 011 pending).');
  }
  const s = sanitizeReceiptSettings(input);

  await pool.query(
    `INSERT INTO receipt_settings (
       id, store_name, header_tagline, address_line_1, address_line_2, phone, tax_label,
       header_alignment, paper_width, divider_style,
       show_order_type, show_bill_meta, show_customer, show_item_modifiers, show_prep_notes,
       show_price_breakdown, show_loyalty_summary, show_payment_details,
       footer_heading, footer_note, updated_at
     ) VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW())
     ON CONFLICT (id) DO UPDATE SET
       store_name = EXCLUDED.store_name,
       header_tagline = EXCLUDED.header_tagline,
       address_line_1 = EXCLUDED.address_line_1,
       address_line_2 = EXCLUDED.address_line_2,
       phone = EXCLUDED.phone,
       tax_label = EXCLUDED.tax_label,
       header_alignment = EXCLUDED.header_alignment,
       paper_width = EXCLUDED.paper_width,
       divider_style = EXCLUDED.divider_style,
       show_order_type = EXCLUDED.show_order_type,
       show_bill_meta = EXCLUDED.show_bill_meta,
       show_customer = EXCLUDED.show_customer,
       show_item_modifiers = EXCLUDED.show_item_modifiers,
       show_prep_notes = EXCLUDED.show_prep_notes,
       show_price_breakdown = EXCLUDED.show_price_breakdown,
       show_loyalty_summary = EXCLUDED.show_loyalty_summary,
       show_payment_details = EXCLUDED.show_payment_details,
       footer_heading = EXCLUDED.footer_heading,
       footer_note = EXCLUDED.footer_note,
       updated_at = NOW()`,
    [
      s.storeName,
      s.headerTagline,
      s.addressLine1,
      s.addressLine2,
      s.phone,
      s.taxLabel,
      s.headerAlignment,
      s.paperWidth,
      s.dividerStyle,
      s.showOrderType,
      s.showBillMeta,
      s.showCustomer,
      s.showItemModifiers,
      s.showPrepNotes,
      s.showPriceBreakdown,
      s.showLoyaltySummary,
      s.showPaymentDetails,
      s.footerHeading,
      s.footerNote,
    ],
  );

  return s;
}
