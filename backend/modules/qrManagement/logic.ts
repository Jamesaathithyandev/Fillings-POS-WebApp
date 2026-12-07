import type {
  OrderingAvailabilityStatus,
  QrCodeKind,
  QrCodeRecord,
  QrOrderingSettings,
  QrScanValidationResult,
  SpecialClosure,
  WeekdayHours,
} from './types';

export const DEFAULT_WEEKLY_HOURS: WeekdayHours[] = [
  { day: 1, label: 'Monday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 2, label: 'Tuesday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 3, label: 'Wednesday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 4, label: 'Thursday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 5, label: 'Friday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 6, label: 'Saturday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
  { day: 0, label: 'Sunday', isOpen: true, openTime: '08:30', closeTime: '22:30' },
];

export const DEFAULT_QR_ORDERING_SETTINGS: QrOrderingSettings = {
  publicBaseUrl: '',
  publicUrlConfirmed: false,
  pauseNewOrders: false,
  pauseReason: '',
  allowAdditionsWhenPaused: true,
  weeklyHours: DEFAULT_WEEKLY_HOURS.map((d) => ({ ...d })),
  specialClosures: [],
  trackingStartedAt: new Date().toISOString(),
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeTimeString(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return TIME_RE.test(trimmed) ? trimmed : fallback;
}

export function normalizePublicBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('Public menu URL must start with https:// or http://.');
    }
    return `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`.replace(/\/+$/, '');
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('http')
        ? err.message
        : 'Enter a valid full URL such as https://menu.yourcafe.in',
    );
  }
}

export function isLocalOrExampleHost(urlStr: string): boolean {
  if (!urlStr) return true;
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host === 'example.com' ||
      host.endsWith('.example.com') ||
      host.endsWith('.example') ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return true;
  }
}

export function normalizeWeeklyHours(raw: unknown): WeekdayHours[] {
  const byDay = new Map<number, WeekdayHours>();
  for (const def of DEFAULT_WEEKLY_HOURS) {
    byDay.set(def.day, { ...def });
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Partial<WeekdayHours>;
      if (typeof e.day !== 'number' || !byDay.has(e.day)) continue;
      const base = byDay.get(e.day)!;
      byDay.set(e.day, {
        day: e.day,
        label: base.label,
        isOpen: typeof e.isOpen === 'boolean' ? e.isOpen : base.isOpen,
        openTime: normalizeTimeString(e.openTime, base.openTime),
        closeTime: normalizeTimeString(e.closeTime, base.closeTime),
      });
    }
  }
  // Display Mon..Sun order consistently
  return [1, 2, 3, 4, 5, 6, 0].map((d) => byDay.get(d)!);
}

export function normalizeSpecialClosures(raw: unknown): SpecialClosure[] {
  if (!Array.isArray(raw)) return [];
  const out: SpecialClosure[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Partial<SpecialClosure> | null;
    if (!item || typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      continue;
    }
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 80) : 'Special hours';
    const fullDay = Boolean(item.fullDay);
    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `closure-${item.date}-${i}`;
    while (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);

    out.push({
      id,
      date: item.date,
      label,
      fullDay,
      openTime: fullDay ? undefined : normalizeTimeString(item.openTime, '10:00'),
      closeTime: fullDay ? undefined : normalizeTimeString(item.closeTime, '18:00'),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function getIstClock(now: Date): { date: string; time: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour').padStart(2, '0');
  const minute = get('minute').padStart(2, '0');
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${minute}`,
    weekday: wdMap[get('weekday')] ?? 1,
  };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function isWithinTimeWindow(nowTime: string, openTime: string, closeTime: string): boolean {
  const nowM = toMinutes(nowTime);
  const openM = toMinutes(openTime);
  const closeM = toMinutes(closeTime);
  if (openM === closeM) return false;
  if (closeM > openM) {
    return nowM >= openM && nowM < closeM;
  }
  // Overnight window (e.g. 18:00 -> 01:00)
  return nowM >= openM || nowM < closeM;
}

function formatTime12h(hhmm: string): string {
  const [hRaw, m] = hhmm.split(':').map(Number);
  const ampm = hRaw >= 12 ? 'PM' : 'AM';
  const h = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function checkOrderingAvailability(
  settings: QrOrderingSettings,
  now = new Date(),
): OrderingAvailabilityStatus {
  const clock = getIstClock(now);
  const weekly = normalizeWeeklyHours(settings.weeklyHours);
  const todayClosure = settings.specialClosures.find((c) => c.date === clock.date);
  const todayHours = weekly.find((w) => w.day === clock.weekday) ?? DEFAULT_WEEKLY_HOURS[0];

  if (settings.pauseNewOrders) {
    return {
      isOpenForNewOrders: false,
      isOpenForAdditions: Boolean(settings.allowAdditionsWhenPaused),
      mode: 'paused',
      reason:
        settings.pauseReason.trim() ||
        'QR ordering is temporarily paused right now. Please check back shortly or order at the counter.',
      nextOpenLabel: null,
      currentIstDate: clock.date,
      currentIstTime: clock.time,
    };
  }

  if (todayClosure) {
    if (todayClosure.fullDay) {
      return {
        isOpenForNewOrders: false,
        isOpenForAdditions: false,
        mode: 'special_closed',
        reason: `QR ordering is closed today (${todayClosure.label}).`,
        nextOpenLabel: 'Check weekly schedule',
        currentIstDate: clock.date,
        currentIstTime: clock.time,
      };
    }
    const openT = todayClosure.openTime || todayHours.openTime;
    const closeT = todayClosure.closeTime || todayHours.closeTime;
    if (!isWithinTimeWindow(clock.time, openT, closeT)) {
      const opensLaterToday = toMinutes(clock.time) < toMinutes(openT);
      return {
        isOpenForNewOrders: false,
        isOpenForAdditions: false,
        mode: 'special_closed',
        reason: `Special hours today (${todayClosure.label}): ${formatTime12h(openT)} – ${formatTime12h(closeT)} IST.`,
        nextOpenLabel: opensLaterToday ? `Opens today at ${formatTime12h(openT)} IST` : null,
        currentIstDate: clock.date,
        currentIstTime: clock.time,
      };
    }
    return {
      isOpenForNewOrders: true,
      isOpenForAdditions: true,
      mode: 'open',
      reason: null,
      nextOpenLabel: null,
      currentIstDate: clock.date,
      currentIstTime: clock.time,
    };
  }

  if (!todayHours.isOpen || !isWithinTimeWindow(clock.time, todayHours.openTime, todayHours.closeTime)) {
    const opensLaterToday =
      todayHours.isOpen && toMinutes(clock.time) < toMinutes(todayHours.openTime);
    let nextOpenLabel: string | null = opensLaterToday
      ? `Opens today at ${formatTime12h(todayHours.openTime)} IST`
      : null;

    if (!nextOpenLabel) {
      for (let offset = 1; offset <= 7; offset += 1) {
        const nextDayNum = (clock.weekday + offset) % 7;
        const cand = weekly.find((w) => w.day === nextDayNum);
        if (cand?.isOpen) {
          nextOpenLabel = `Opens ${offset === 1 ? 'tomorrow' : cand.label} at ${formatTime12h(cand.openTime)} IST`;
          break;
        }
      }
    }

    return {
      isOpenForNewOrders: false,
      isOpenForAdditions: false,
      mode: 'outside_hours',
      reason: todayHours.isOpen
        ? `QR ordering is open ${todayHours.label}s from ${formatTime12h(todayHours.openTime)} to ${formatTime12h(todayHours.closeTime)} IST.`
        : `QR ordering is closed on ${todayHours.label}s.`,
      nextOpenLabel,
      currentIstDate: clock.date,
      currentIstTime: clock.time,
    };
  }

  return {
    isOpenForNewOrders: true,
    isOpenForAdditions: true,
    mode: 'open',
    reason: null,
    nextOpenLabel: null,
    currentIstDate: clock.date,
    currentIstTime: clock.time,
  };
}

export function buildQrDestinationPath(record: Pick<QrCodeRecord, 'kind' | 'code'>): string {
  if (record.kind === 'general') {
    return record.code === 'main' ? '/order' : `/order?qr=${encodeURIComponent(record.code)}`;
  }
  if (record.kind === 'table') {
    return `/order/t/${encodeURIComponent(record.code)}`;
  }
  return `/order/c/${encodeURIComponent(record.code)}`;
}

export function resolveScannedQrCodeValidation(params: {
  entryType: QrCodeKind;
  code: string | null;
  records: QrCodeRecord[];
}): QrScanValidationResult {
  const { entryType, code, records } = params;
  if (records.length === 0) {
    // Fallback only before Stage 6 migration is applied
    return { valid: true, status: 'active', reason: null, record: null };
  }

  if (entryType === 'general') {
    const targetCode = code?.trim() || 'main';
    const match = records.find(
      (r) => r.kind === 'general' && r.code.toLowerCase() === targetCode.toLowerCase(),
    );
    if (!match) {
      if (!code?.trim()) {
        const anyActiveGeneral = records.find((r) => r.kind === 'general' && r.status === 'active');
        if (anyActiveGeneral) {
          return { valid: true, status: 'active', reason: null, record: anyActiveGeneral };
        }
      }
      return {
        valid: false,
        status: 'invalid',
        reason: 'This general QR link is no longer active. Please ask Fillings Cafe staff.',
        record: null,
      };
    }
    if (match.status === 'disabled') {
      return {
        valid: false,
        status: 'disabled',
        reason: 'This QR code has been disabled. Please ask Fillings Cafe staff for a valid menu link.',
        record: match,
      };
    }
    if (match.status === 'replaced') {
      return {
        valid: false,
        status: 'replaced',
        reason: 'This QR card has been replaced. Please scan the updated QR card or ask staff.',
        record: match,
      };
    }
    return { valid: true, status: 'active', reason: null, record: match };
  }

  const trimmed = code?.trim();
  if (!trimmed) {
    return {
      valid: false,
      status: 'invalid',
      reason: 'Missing QR code identifier.',
      record: null,
    };
  }

  const found = records.find((r) => r.code.toLowerCase() === trimmed.toLowerCase());
  if (!found || found.kind !== entryType) {
    return {
      valid: false,
      status: 'invalid',
      reason:
        entryType === 'table'
          ? `Table QR code "${trimmed}" is invalid or unrecognized. We will not guess another table.`
          : `Campaign QR code "${trimmed}" is invalid or unrecognized.`,
      record: null,
    };
  }

  if (found.status === 'disabled') {
    return {
      valid: false,
      status: 'disabled',
      reason: `${found.name} QR code is currently disabled. Please ask staff for help.`,
      record: found,
    };
  }

  if (found.status === 'replaced') {
    return {
      valid: false,
      status: 'replaced',
      reason: `${found.name} printed card was replaced. Please scan the new QR card instead.`,
      record: found,
    };
  }

  return { valid: true, status: 'active', reason: null, record: found };
}

export function sanitizeQrTokenInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}
