export const COUNTRY = "Côte d'Ivoire";
export const TIME_ZONE = 'Africa/Abidjan';
export const LOCALE = 'fr-CI';
export const DATE_FORMAT = 'JJ-MM-AAAA';
export const TIME_FORMAT = 'HH:mm';
export const CURRENCY_CODE = 'XOF';
export const CURRENCY_LABEL = 'FCFA';

let serverOffsetMs = 0;
let lastSyncedAt = 0;

const datePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timePartsFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const weekdayFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'long',
});

function partsMap(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  return Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
}

export function now(): Date {
  return new Date(Date.now() + serverOffsetMs);
}

export function nowIso(): string {
  return now().toISOString();
}

export function toDateString(date: Date | string | number = now()): string {
  const valid = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(valid.getTime())) return '';
  const parts = partsMap(datePartsFormatter, valid);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function todayDate(): string {
  return toDateString(now());
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function formatDate(value: unknown): string {
  if (!value) return 'Date non renseignée';
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    return `${day}-${month}-${year}`;
  }
  if (/^\d{2}-\d{2}-\d{4}$/.test(text)) {
    return text;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  const parts = partsMap(datePartsFormatter, parsed);
  return `${parts.day}-${parts.month}-${parts.year}`;
}

export function formatTime(value?: Date | string | number): string {
  const date = value ? new Date(value) : now();
  if (Number.isNaN(date.getTime())) return '';
  const parts = partsMap(timePartsFormatter, date);
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${hour}:${parts.minute}`;
}

export function formatDateTime(value: unknown): string {
  if (!value) return 'Date non renseignée';
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return String(value);
  return `${formatDate(parsed.toISOString())} ${formatTime(parsed)}`;
}

export function formatHeaderClock(date: Date = now()): string {
  const weekday = weekdayFormatter.format(date);
  const capWeekday = weekday ? weekday.charAt(0).toUpperCase() + weekday.slice(1) : '';
  return `${capWeekday} ${formatDate(date)} · ${formatTime(date)}`;
}

export function getDayOfWeek(dateValue: string): number {
  if (!isValidDate(dateValue)) {
    const parsed = new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) return -1;
    return parsed.getUTCDay();
  }
  return new Date(`${dateValue}T12:00:00Z`).getUTCDay();
}

export function addCalendarDays(dateText: string, days: number): string {
  const [year, month, day] = dateText.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function formatMoney(amount: unknown, withCurrency = true): string {
  const value = Math.round(Number(amount || 0));
  const formatted = value.toLocaleString(LOCALE);
  return withCurrency ? `${formatted} ${CURRENCY_LABEL}` : formatted;
}

export function syncFromTimestamp(serverEpochMs: number, rttMs = 0): void {
  const numeric = Number(serverEpochMs);
  if (!Number.isFinite(numeric)) return;
  const clientMidpoint = Date.now() - Math.max(0, Number(rttMs || 0)) / 2;
  serverOffsetMs = numeric - clientMidpoint;
  lastSyncedAt = Date.now();
}

export function syncFromResponseHeader(response: { headers?: { get?: (k: string) => string | null } } | null | undefined): void {
  try {
    const dateHeader = response?.headers?.get?.('date');
    if (!dateHeader) return;
    const parsed = Date.parse(dateHeader);
    if (Number.isFinite(parsed)) {
      syncFromTimestamp(parsed, 0);
    }
  } catch {
    // Ignore unreadable headers
  }
}

export async function syncServerTime(): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  try {
    const t0 = Date.now();
    const response = await fetch('/api/time', { cache: 'no-store' });
    const t1 = Date.now();
    if (!response.ok) return false;
    const data = (await response.json()) as { epochMs?: number };
    if (Number.isFinite(Number(data?.epochMs))) {
      syncFromTimestamp(Number(data.epochMs), t1 - t0);
      return true;
    }
    syncFromResponseHeader(response);
    return true;
  } catch {
    return false;
  }
}

export function getLastSyncedAt(): number {
  return lastSyncedAt;
}

export const AbidjanTime = {
  COUNTRY,
  TIME_ZONE,
  LOCALE,
  DATE_FORMAT,
  TIME_FORMAT,
  CURRENCY_CODE,
  CURRENCY_LABEL,
  now,
  nowIso,
  todayDate,
  toDateString,
  isValidDate,
  formatDate,
  formatTime,
  formatDateTime,
  formatHeaderClock,
  getDayOfWeek,
  addCalendarDays,
  formatMoney,
  syncFromTimestamp,
  syncFromResponseHeader,
  syncServerTime,
  getLastSyncedAt,
};
