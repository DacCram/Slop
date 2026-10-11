/**
 * Date helpers. SRS "days" roll over at DAY_START_HOUR local time (like Anki's 4am cutoff),
 * so a late-night session still counts towards the same study day.
 */
export const DAY_START_HOUR = 4;
const DAY_MS = 86_400_000;

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parts(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.split('-').map(Number);
  return [y, (m || 1) - 1, d || 1];
}

/** Current SRS day as YYYY-MM-DD. */
export function srsToday(now: number = Date.now()): string {
  return toDateStr(new Date(now - DAY_START_HOUR * 3_600_000));
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = parts(dateStr);
  return toDateStr(new Date(y, m, d + days));
}

/** Whole days from a to b (b - a), DST-safe. */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm, bd) - Date.UTC(ay, am, ad)) / DAY_MS);
}

/** Timestamp when the given SRS day begins. */
export function dayStartTimestamp(dateStr: string): number {
  const [y, m, d] = parts(dateStr);
  return new Date(y, m, d, DAY_START_HOUR).getTime();
}

const trim1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Compact interval label for rating buttons: "<1m", "10m", "1d", "6d", "1.2mo", "2.1y". */
export function formatMinutes(mins: number): string {
  if (mins < 1) return '<1m';
  if (mins < 60) return `${Math.round(mins)}m`;
  if (mins < 1440) return `${trim1(mins / 60)}h`;
  return formatDays(mins / 1440);
}

export function formatDays(days: number): string {
  if (days < 1) return formatMinutes(days * 1440);
  if (days < 30) return `${Math.round(days)}d`;
  if (days < 365) return `${trim1(days / 30)}mo`;
  return `${trim1(days / 365)}y`;
}

/** Human "time until" phrase: "in 8 minutes", "in 3 hours", "tomorrow", "in 4 days". */
export function formatUntil(target: number, now: number = Date.now()): string {
  const ms = target - now;
  if (ms <= 0) return 'now';
  const mins = Math.ceil(ms / 60_000);
  if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.round(mins / 60);
  if (hours < 20) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = diffDays(srsToday(now), srsToday(target));
  if (days <= 1) return 'tomorrow';
  if (days < 30) return `in ${days} days`;
  const months = Math.round(days / 30);
  if (days < 365) return `in ${months} month${months === 1 ? '' : 's'}`;
  return `in ${trim1(days / 365)} years`;
}

/** Stopwatch format: 12.3s or 1:02.4 */
export function formatClock(ms: number): string {
  const totalTenths = Math.floor(ms / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return min > 0 ? `${min}:${pad(sec)}.${tenths}` : `${sec}.${tenths}s`;
}

/** Friendly duration: "4m 12s" */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Relative due label for the card browser. */
export function formatDueLabel(dateStr: string, today: string): string {
  const d = diffDays(today, dateStr);
  if (d < 0) return `${-d}d overdue`;
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  return `in ${formatDays(d)}`;
}
