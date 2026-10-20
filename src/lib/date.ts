/**
 * Date helpers. SRS "days" roll over at a configurable local wall-clock hour (default 04:00, like
 * Anki's 4am cutoff), so a late-night session still counts towards the same study day.
 */
/** Default cutoff hour: local midnight (00:00) so day rollover matches the device's local calendar day. */
export const DAY_START_HOUR = 0;
const DAY_MS = 86_400_000;

let dayStartHour = DAY_START_HOUR;

/** Sets the app-wide day cutoff (whole hour 0-23, local time). Invalid input falls back to 0. */
export function setDayStartHour(hour: number): void {
  dayStartHour = Number.isFinite(hour) ? Math.min(23, Math.max(0, Math.round(hour))) : DAY_START_HOUR;
}

export function getDayStartHour(): number {
  return dayStartHour;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parts(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.split('-').map(Number);
  return [y, (m || 1) - 1, d || 1];
}

/**
 * Current SRS day as YYYY-MM-DD. Uses the local wall-clock hour (not "now minus N hours"), so the
 * rollover happens at exactly the cutoff on DST-change days too.
 */
export function srsToday(now: number = Date.now(), cutoffHour: number = dayStartHour): string {
  const d = new Date(now);
  if (d.getHours() < cutoffHour) {
    // Local midnight of the previous calendar day (calendar arithmetic, so DST-safe).
    return toDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
  }
  return toDateStr(d);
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
export function dayStartTimestamp(dateStr: string, cutoffHour: number = dayStartHour): number {
  const [y, m, d] = parts(dateStr);
  return new Date(y, m, d, cutoffHour).getTime();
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
