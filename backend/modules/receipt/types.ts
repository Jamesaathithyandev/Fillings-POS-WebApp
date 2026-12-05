export type ReceiptHeaderAlignment = 'center' | 'left';
export type ReceiptPaperWidth = '58mm' | '80mm';
export type ReceiptDividerStyle = 'dashed' | 'solid';

export interface ReceiptSettings {
  storeName: string;
  headerTagline: string;
  addressLine1: string;
  addressLine2: string;
  phone: string;
  taxLabel: string;
  headerAlignment: ReceiptHeaderAlignment;
  paperWidth: ReceiptPaperWidth;
  dividerStyle: ReceiptDividerStyle;
  showOrderType: boolean;
  showBillMeta: boolean;
  showCustomer: boolean;
  showItemModifiers: boolean;
  showPrepNotes: boolean;
  showPriceBreakdown: boolean;
  showLoyaltySummary: boolean;
  showPaymentDetails: boolean;
  footerHeading: string;
  footerNote: string;
}

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  storeName: 'Fillings Cafe',
  headerTagline: '',
  addressLine1: '',
  addressLine2: '',
  phone: '',
  taxLabel: '',
  headerAlignment: 'center',
  paperWidth: '80mm',
  dividerStyle: 'dashed',
  showOrderType: true,
  showBillMeta: true,
  showCustomer: true,
  showItemModifiers: true,
  showPrepNotes: true,
  showPriceBreakdown: true,
  showLoyaltySummary: true,
  showPaymentDetails: true,
  footerHeading: 'Thank you for visiting Fillings Cafe!',
  footerNote: '',
};
