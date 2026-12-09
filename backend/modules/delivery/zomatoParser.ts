import type { ZomatoOrderRecord } from './types';

export const ZOMATO_EXPORT_COLUMNS = [
  'Restaurant ID',
  'Restaurant name',
  'Subzone',
  'City',
  'Order ID',
  'Order Placed At',
  'Order Status',
  'Delivery',
  'Distance',
  'Items in order',
  'Instructions',
  'Discount construct',
  'Bill subtotal',
  'Packaging charges',
  'Restaurant discount (Promo)',
  'Restaurant discount (Flat offs, Freebies & others)',
  'Gold discount',
  'Brand pack discount',
  'Total',
  'Rating',
  'Review',
  'Cancellation / Rejection reason',
  'Restaurant compensation (Cancellation)',
  'Restaurant penalty (Rejection)',
  'KPT duration (minutes)',
  'Rider wait time (minutes)',
  'Order Ready Marked',
  'Customer complaint tag',
  'Customer ID',
  'Customer Phone',
] as const;

type ZomatoColumnKey = keyof ZomatoOrderRecord;

const COLUMN_MAP: Array<{ key: ZomatoColumnKey; aliases: string[] }> = [
  { key: 'restaurantId', aliases: ['restaurant id'] },
  { key: 'restaurantName', aliases: ['restaurant name'] },
  { key: 'subzone', aliases: ['subzone'] },
  { key: 'city', aliases: ['city'] },
  { key: 'orderId', aliases: ['order id'] },
  { key: 'orderPlacedAtRaw', aliases: ['order placed at'] },
  { key: 'orderStatus', aliases: ['order status'] },
  { key: 'deliveryMode', aliases: ['delivery', 'delivery mode'] },
  { key: 'distance', aliases: ['distance'] },
  { key: 'itemsInOrder', aliases: ['items in order'] },
  { key: 'instructions', aliases: ['instructions'] },
  { key: 'discountConstruct', aliases: ['discount construct'] },
  { key: 'billSubtotalPaise', aliases: ['bill subtotal'] },
  { key: 'packagingChargesPaise', aliases: ['packaging charges'] },
  { key: 'restaurantDiscountPromoPaise', aliases: ['restaurant discount promo'] },
  {
    key: 'restaurantDiscountFlatPaise',
    aliases: ['restaurant discount flat offs freebies others', 'restaurant discount flat offs freebies & others'],
  },
  { key: 'goldDiscountPaise', aliases: ['gold discount'] },
  { key: 'brandPackDiscountPaise', aliases: ['brand pack discount'] },
  { key: 'totalPaise', aliases: ['total'] },
  { key: 'rating', aliases: ['rating'] },
  { key: 'review', aliases: ['review'] },
  { key: 'cancellationRejectionReason', aliases: ['cancellation rejection reason'] },
  { key: 'restaurantCompensationPaise', aliases: ['restaurant compensation cancellation'] },
  { key: 'restaurantPenaltyPaise', aliases: ['restaurant penalty rejection'] },
  { key: 'kptDurationMinutes', aliases: ['kpt duration minutes'] },
  { key: 'riderWaitTimeMinutes', aliases: ['rider wait time minutes'] },
  { key: 'orderReadyMarked', aliases: ['order ready marked'] },
  { key: 'customerComplaintTag', aliases: ['customer complaint tag'] },
  { key: 'customerId', aliases: ['customer id'] },
  { key: 'customerPhone', aliases: ['customer phone'] },
];

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function cleanHeader(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    return Number.isInteger(v) ? String(v) : String(v);
  }
  return String(v).trim();
}

export function parseCsvMatrix(csvText: string): string[][] {
  const input = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function formatZomatoRawFromParts(
  year: number,
  month: number,
  day: number,
  hour24: number,
  minute: number,
): string {
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const monthName = MONTH_NAMES[month - 1] ?? String(month);
  return `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${ampm}, ${monthName} ${String(day).padStart(2, '0')} ${year}`;
}

export function parseZomatoPlacedAt(value: unknown): {
  raw: string;
  businessDate: string;
  placedAtIso: string;
} | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = value.getUTCMonth() + 1;
    const day = value.getUTCDate();
    const hour24 = value.getUTCHours();
    const minute = value.getUTCMinutes();
    const second = value.getUTCSeconds();
    const businessDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const placedAtIso = `${businessDate}T${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}+05:30`;
    return {
      raw: formatZomatoRawFromParts(year, month, day, hour24, minute),
      businessDate,
      placedAtIso,
    };
  }

  const raw = cellText(value);
  if (!raw) return null;

  // Format: "04:04 PM, December 08 2026" (Zomato standard export)
  const zomatoMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM),?\s+([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(
    raw,
  );
  if (zomatoMatch) {
    let hour = Number(zomatoMatch[1]);
    const minute = Number(zomatoMatch[2]);
    const ampm = zomatoMatch[3].toUpperCase();
    const month = MONTHS[zomatoMatch[4].toLowerCase()];
    const day = Number(zomatoMatch[5]);
    const year = Number(zomatoMatch[6]);
    if (!month || hour < 1 || hour > 12 || minute > 59 || day < 1 || day > 31) return null;
    if (ampm === 'PM' && hour !== 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;

    const businessDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      return null;
    }

    const placedAtIso = `${businessDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`;
    return { raw, businessDate, placedAtIso };
  }

  // Format: "2026-12-08 16:04" or ISO string
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(raw);
  if (isoMatch) {
    const businessDate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const hh = isoMatch[4] ?? '00';
    const mm = isoMatch[5] ?? '00';
    const ss = isoMatch[6] ?? '00';
    return {
      raw,
      businessDate,
      placedAtIso: `${businessDate}T${hh}:${mm}:${ss}+05:30`,
    };
  }

  // Format: "08/12/2026 04:04 PM" or "08-12-2026 16:04"
  const dmyMatch =
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?$/i.exec(raw);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    let hour = dmyMatch[4] ? Number(dmyMatch[4]) : 0;
    const minute = dmyMatch[5] ? Number(dmyMatch[5]) : 0;
    const ampm = dmyMatch[6]?.toUpperCase();
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const businessDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const placedAtIso = `${businessDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`;
    return { raw, businessDate, placedAtIso };
  }

  return null;
}

function parseRupeesPaise(
  v: unknown,
  allowNull: boolean,
): { ok: true; value: number | null } | { ok: false } {
  if (v === null || v === undefined || String(v).trim() === '') {
    return { ok: true, value: allowNull ? null : 0 };
  }
  const normalized =
    typeof v === 'number'
      ? v
      : Number(
          String(v)
            .trim()
            .replace(/^(?:₹|INR|Rs\.?)\s*/i, '')
            .replaceAll(',', ''),
        );
  if (!Number.isFinite(normalized) || normalized < 0) return { ok: false };
  return { ok: true, value: Math.round(normalized * 100) };
}

function parseOptionalDecimal(
  v: unknown,
): { ok: true; value: number | null } | { ok: false } {
  if (v === null || v === undefined || String(v).trim() === '') {
    return { ok: true, value: null };
  }
  const normalized = typeof v === 'number' ? v : Number(String(v).trim().replaceAll(',', ''));
  if (!Number.isFinite(normalized) || normalized < 0) return { ok: false };
  return { ok: true, value: Math.round(normalized * 100) / 100 };
}

export interface ZomatoSheetParseResult {
  headerRowIndex: number;
  matchedColumns: string[];
  missingColumns: string[];
  orders: ZomatoOrderRecord[];
  rowErrors: string[];
}

export function extractZomatoOrdersFromMatrix(matrix: unknown[][]): ZomatoSheetParseResult {
  let headerRowIndex = -1;
  let colIndices = new Map<ZomatoColumnKey, number>();

  const scanLimit = Math.min(20, matrix.length);
  for (let r = 0; r < scanLimit; r += 1) {
    const row = matrix[r] ?? [];
    const mapped = new Map<ZomatoColumnKey, number>();
    for (let c = 0; c < row.length; c += 1) {
      const h = cleanHeader(row[c]);
      if (!h) continue;
      for (const spec of COLUMN_MAP) {
        if (!mapped.has(spec.key) && spec.aliases.includes(h)) {
          mapped.set(spec.key, c);
        }
      }
    }
    if (mapped.has('orderId') && mapped.has('orderPlacedAtRaw') && mapped.has('totalPaise')) {
      headerRowIndex = r;
      colIndices = mapped;
      break;
    }
  }

  if (headerRowIndex < 0) {
    return {
      headerRowIndex: 0,
      matchedColumns: [],
      missingColumns: ['Order ID', 'Order Placed At', 'Total'],
      orders: [],
      rowErrors: [
        'Could not locate Zomato Order History headers (requires at least "Order ID", "Order Placed At", and "Total").',
      ],
    };
  }

  const matchedColumns: string[] = [];
  const missingColumns: string[] = [];
  const headerCells = matrix[headerRowIndex] ?? [];
  for (const label of ZOMATO_EXPORT_COLUMNS) {
    const found = headerCells.some((cell) => cleanHeader(cell) === cleanHeader(label));
    if (found) matchedColumns.push(label);
    else missingColumns.push(label);
  }

  const orders: ZomatoOrderRecord[] = [];
  const rowErrors: string[] = [];

  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i] ?? [];
    const hasAnyValue = row.some((v) => v !== null && v !== undefined && String(v).trim() !== '');
    if (!hasAnyValue) continue;

    const str = (key: ZomatoColumnKey) => {
      const idx = colIndices.get(key);
      return idx === undefined ? '' : cellText(row[idx]);
    };
    const rawCell = (key: ZomatoColumnKey) => {
      const idx = colIndices.get(key);
      return idx === undefined ? undefined : row[idx];
    };

    const excelRowNum = i + 1;
    const orderId = str('orderId');
    if (!orderId) {
      rowErrors.push(`Row ${excelRowNum}: Missing Order ID.`);
      continue;
    }

    const placed = parseZomatoPlacedAt(rawCell('orderPlacedAtRaw'));
    if (!placed) {
      rowErrors.push(
        `Row ${excelRowNum} (Order ${orderId}): Unrecognized "Order Placed At" value "${str('orderPlacedAtRaw')}".`,
      );
      continue;
    }

    const billSubtotal = parseRupeesPaise(rawCell('billSubtotalPaise'), false);
    const packaging = parseRupeesPaise(rawCell('packagingChargesPaise'), false);
    const promoDisc = parseRupeesPaise(rawCell('restaurantDiscountPromoPaise'), false);
    const flatDisc = parseRupeesPaise(rawCell('restaurantDiscountFlatPaise'), false);
    const goldDisc = parseRupeesPaise(rawCell('goldDiscountPaise'), false);
    const brandDisc = parseRupeesPaise(rawCell('brandPackDiscountPaise'), false);
    const total = parseRupeesPaise(rawCell('totalPaise'), false);
    const comp = parseRupeesPaise(rawCell('restaurantCompensationPaise'), true);
    const penalty = parseRupeesPaise(rawCell('restaurantPenaltyPaise'), true);
    const rating = parseOptionalDecimal(rawCell('rating'));
    const kpt = parseOptionalDecimal(rawCell('kptDurationMinutes'));
    const riderWait = parseOptionalDecimal(rawCell('riderWaitTimeMinutes'));

    if (
      !billSubtotal.ok ||
      !packaging.ok ||
      !promoDisc.ok ||
      !flatDisc.ok ||
      !goldDisc.ok ||
      !brandDisc.ok ||
      !total.ok ||
      !comp.ok ||
      !penalty.ok ||
      !rating.ok ||
      !kpt.ok ||
      !riderWait.ok
    ) {
      rowErrors.push(`Row ${excelRowNum} (Order ${orderId}): Invalid currency or numeric field.`);
      continue;
    }

    orders.push({
      restaurantId: str('restaurantId'),
      restaurantName: str('restaurantName'),
      subzone: str('subzone'),
      city: str('city'),
      orderId,
      orderPlacedAtRaw: placed.raw,
      placedAtIso: placed.placedAtIso,
      businessDate: placed.businessDate,
      orderStatus: str('orderStatus'),
      deliveryMode: str('deliveryMode'),
      distance: str('distance'),
      itemsInOrder: str('itemsInOrder'),
      instructions: str('instructions'),
      discountConstruct: str('discountConstruct'),
      billSubtotalPaise: billSubtotal.value ?? 0,
      packagingChargesPaise: packaging.value ?? 0,
      restaurantDiscountPromoPaise: promoDisc.value ?? 0,
      restaurantDiscountFlatPaise: flatDisc.value ?? 0,
      goldDiscountPaise: goldDisc.value ?? 0,
      brandPackDiscountPaise: brandDisc.value ?? 0,
      totalPaise: total.value ?? 0,
      rating: rating.value,
      review: str('review'),
      cancellationRejectionReason: str('cancellationRejectionReason'),
      restaurantCompensationPaise: comp.value,
      restaurantPenaltyPaise: penalty.value,
      kptDurationMinutes: kpt.value,
      riderWaitTimeMinutes: riderWait.value,
      orderReadyMarked: str('orderReadyMarked'),
      customerComplaintTag: str('customerComplaintTag'),
      customerId: str('customerId'),
      customerPhone: str('customerPhone'),
    });
  }

  return {
    headerRowIndex,
    matchedColumns,
    missingColumns,
    orders,
    rowErrors,
  };
}
