/**
 * src/lib/pwa/reminders.ts
 *
 * Daily SRS study reminders via Service Worker Notification API, Web Push subscription
 * (when VITE_VAPID_PUBLIC_KEY is configured), and optional email/webhook delivery.
 *
 * All preferences and last-sent state are persisted via the repository settings layer
 * (`readSetting` / `writeSetting`) with zero changes to the stored AppData format.
 */

import type { Deck, Folder } from '../../types';
import { getQueueCounts } from '../counts';
import { srsToday } from '../date';
import { getRepository, readSetting, writeSetting } from '../repo';

export const REMINDERS_CONFIG_KEY = 'recall.reminders.config';
export const REMINDERS_LAST_SENT_DAY_KEY = 'recall.reminders.lastSentDay';
export const DEFAULT_REMINDER_TIME = '09:00';

export interface ReminderConfig {
  enabled: boolean;
  /** 24-hour time string in HH:MM format (e.g. "09:00", "18:30") */
  time: string;
  /** Optional email address for email / mailto study reminders */
  email: string;
  /** Optional webhook URL to POST reminder payloads when triggered */
  webhookUrl: string;
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  enabled: false,
  time: DEFAULT_REMINDER_TIME,
  email: '',
  webhookUrl: '',
};

const TIME_HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidReminderTime(time: string | undefined | null): boolean {
  if (typeof time !== 'string') return false;
  return TIME_HH_MM_RE.test(time.trim());
}

export function parseReminderTime(time: string): { hours: number; minutes: number } | null {
  const trimmed = (time ?? '').trim();
  const match = TIME_HH_MM_RE.exec(trimmed);
  if (!match) return null;
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
  };
}

export function loadReminderConfig(): ReminderConfig {
  const raw = readSetting(REMINDERS_CONFIG_KEY);
  if (!raw) {
    return { ...DEFAULT_REMINDER_CONFIG };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ReminderConfig>;
    const time = isValidReminderTime(parsed.time) ? parsed.time!.trim() : DEFAULT_REMINDER_TIME;
    return {
      enabled: Boolean(parsed.enabled),
      time,
      email: typeof parsed.email === 'string' ? parsed.email.trim() : '',
      webhookUrl: typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : '',
    };
  } catch {
    return { ...DEFAULT_REMINDER_CONFIG };
  }
}

export function saveReminderConfig(patch: Partial<ReminderConfig>): ReminderConfig {
  const current = loadReminderConfig();
  const nextTime =
    patch.time !== undefined
      ? isValidReminderTime(patch.time)
        ? patch.time.trim()
        : DEFAULT_REMINDER_TIME
      : current.time;

  const next: ReminderConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    time: nextTime,
    email: patch.email !== undefined ? String(patch.email).trim() : current.email,
    webhookUrl: patch.webhookUrl !== undefined ? String(patch.webhookUrl).trim() : current.webhookUrl,
  };

  writeSetting(REMINDERS_CONFIG_KEY, JSON.stringify(next));
  return next;
}

export function getLastSentReminderDay(): string | null {
  return readSetting(REMINDERS_LAST_SENT_DAY_KEY);
}

export function setLastSentReminderDay(dayStr: string | null): void {
  writeSetting(REMINDERS_LAST_SENT_DAY_KEY, dayStr);
}

/**
 * Formats the reminder notification body strictly as:
 * "Your ${dueCount} reviews are due"
 */
export function formatReminderBody(dueCount: number): string {
  const safeCount = Math.max(0, Math.round(dueCount));
  return safeCount === 1 ? 'Your 1 review is due' : `Your ${safeCount} reviews are due`;
}

/**
 * Computes the total due cards count using the canonical `getQueueCounts` engine.
 */
export function getReminderDueCount(
  decks?: Deck[],
  folders?: Folder[],
  now: number = Date.now(),
): number {
  const resolvedDecks = decks ?? getRepository().getData().decks;
  const resolvedFolders = folders ?? getRepository().getData().folders ?? [];
  const counts = getQueueCounts(resolvedDecks, resolvedFolders, now);
  return counts.totalDue;
}

/**
 * Checks whether the current local time has reached or passed the configured HH:MM reminder time.
 */
export function hasReachedReminderTime(timeStr: string, now: number | Date = Date.now()): boolean {
  const parsed = parseReminderTime(timeStr);
  if (!parsed) return false;
  const dt = typeof now === 'number' ? new Date(now) : now;
  const currentMinutes = dt.getHours() * 60 + dt.getMinutes();
  const targetMinutes = parsed.hours * 60 + parsed.minutes;
  return currentMinutes >= targetMinutes;
}

/**
 * Determines whether a daily reminder should fire now.
 * Fires at most once per SRS day (`recall.reminders.lastSentDay`).
 */
export function shouldFireReminder(
  config: ReminderConfig,
  dueCount: number,
  now: number = Date.now(),
  lastSentDay: string | null = getLastSentReminderDay(),
): boolean {
  if (!config.enabled) return false;
  if (dueCount <= 0) return false;
  const today = srsToday(now);
  if (lastSentDay === today) return false;
  return hasReachedReminderTime(config.time, now);
}

export function getNotificationPermissionState(
  notificationCtor?: typeof Notification,
): NotificationPermission | 'unsupported' {
  const ctor =
    notificationCtor ?? (typeof Notification !== 'undefined' ? Notification : undefined);
  if (!ctor) return 'unsupported';
  return ctor.permission;
}

export async function requestReminderPermission(
  notificationCtor?: typeof Notification,
): Promise<NotificationPermission | 'unsupported'> {
  const ctor =
    notificationCtor ?? (typeof Notification !== 'undefined' ? Notification : undefined);
  if (!ctor || typeof ctor.requestPermission !== 'function') {
    return 'unsupported';
  }
  try {
    return await ctor.requestPermission();
  } catch {
    return ctor.permission ?? 'default';
  }
}

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array for `pushManager.subscribe`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  let rawData = '';
  if (typeof atob === 'function') {
    rawData = atob(base64);
  } else if (typeof Buffer !== 'undefined') {
    rawData = Buffer.from(base64, 'base64').toString('binary');
  }
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Registers a Web Push subscription via `registration.pushManager.subscribe` when
 * `VITE_VAPID_PUBLIC_KEY` is configured.
 */
export async function subscribeToWebPush(options?: {
  vapidPublicKey?: string;
  swRegistration?: ServiceWorkerRegistration | null;
  navigatorObj?: Navigator;
}): Promise<PushSubscription | null> {
  const envVapid =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)
      : undefined;
  const vapidKey = (options?.vapidPublicKey ?? envVapid ?? '').trim();
  if (!vapidKey) return null;

  let reg = options?.swRegistration;
  if (reg === undefined) {
    const nav = options?.navigatorObj ?? (typeof navigator !== 'undefined' ? navigator : undefined);
    if (nav && 'serviceWorker' in nav) {
      try {
        reg = (await nav.serviceWorker.getRegistration()) ?? null;
      } catch {
        reg = null;
      }
    }
  }

  if (!reg || !reg.pushManager) return null;

  try {
    const existing = await reg.pushManager.getSubscription();
    if (existing) return existing;

    const appServerKey = urlBase64ToUint8Array(vapidKey);
    return await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey as unknown as BufferSource,
    });
  } catch {
    return null;
  }
}

export function buildReminderMailtoUrl(email: string, dueCount: number): string {
  const body = formatReminderBody(dueCount);
  const subject = `SlopCards Reminder: ${body}`;
  const fullBody = `${body}.\n\nOpen SlopCards to complete your daily spaced repetition session.`;
  return `mailto:${encodeURIComponent(email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(fullBody)}`;
}

export interface FireReminderOptions {
  title?: string;
  swRegistration?: ServiceWorkerRegistration | null;
  notificationCtor?: typeof Notification;
  navigatorObj?: Navigator;
  fetchFn?: typeof fetch;
  config?: ReminderConfig;
}

export interface FireReminderResult {
  sent: boolean;
  channel: 'sw' | 'notification' | 'webhook' | 'none';
  body: string;
}

/**
 * Fires a study reminder notification via Service Worker `registration.showNotification`
 * with fallback to the browser `Notification` API (and optional webhook POST).
 */
export async function fireReminderNotification(
  dueCount: number,
  options?: FireReminderOptions,
): Promise<FireReminderResult> {
  const title = options?.title ?? 'SlopCards Study Reminder';
  const body = formatReminderBody(dueCount);
  const notificationOptions: NotificationOptions = {
    body,
    tag: 'recall-daily-reminder',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  };

  let reg = options?.swRegistration;
  if (reg === undefined) {
    const nav = options?.navigatorObj ?? (typeof navigator !== 'undefined' ? navigator : undefined);
    if (nav && 'serviceWorker' in nav && nav.serviceWorker) {
      try {
        reg = (await nav.serviceWorker.getRegistration()) ?? null;
      } catch {
        reg = null;
      }
    }
  }

  let sent = false;
  let channel: FireReminderResult['channel'] = 'none';

  // 1. Primary: Service Worker registration.showNotification
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(title, notificationOptions);
      sent = true;
      channel = 'sw';
    } catch {
      // Fall through to Notification constructor fallback
    }
  }

  // 2. Fallback: Browser Notification constructor
  if (!sent) {
    const ctor =
      options?.notificationCtor ??
      (typeof Notification !== 'undefined' ? Notification : undefined);
    if (ctor && ctor.permission === 'granted') {
      try {
        new ctor(title, notificationOptions);
        sent = true;
        channel = 'notification';
      } catch {
        // Ignore constructor errors on restricted mobile contexts
      }
    }
  }

  // 3. Optional webhook delivery
  const cfg = options?.config ?? loadReminderConfig();
  const fetchImpl = options?.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (cfg.webhookUrl && fetchImpl) {
    try {
      await fetchImpl(cfg.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          body,
          dueCount,
          email: cfg.email || undefined,
        }),
      });
      if (!sent) {
        sent = true;
        channel = 'webhook';
      }
    } catch {
      // Ignore webhook errors
    }
  }

  return { sent, channel, body };
}

/**
 * Checks whether today's daily reminder is due and fires it at most once per SRS day.
 */
export async function checkAndTriggerDailyReminder(options?: {
  decks?: Deck[];
  folders?: Folder[];
  now?: number;
  swRegistration?: ServiceWorkerRegistration | null;
  notificationCtor?: typeof Notification;
  navigatorObj?: Navigator;
  fetchFn?: typeof fetch;
}): Promise<{ triggered: boolean; dueCount: number; body: string }> {
  const now = options?.now ?? Date.now();
  const config = loadReminderConfig();
  const dueCount = getReminderDueCount(options?.decks, options?.folders, now);
  const body = formatReminderBody(dueCount);
  const lastSentDay = getLastSentReminderDay();

  if (!shouldFireReminder(config, dueCount, now, lastSentDay)) {
    return { triggered: false, dueCount, body };
  }

  const res = await fireReminderNotification(dueCount, {
    swRegistration: options?.swRegistration,
    notificationCtor: options?.notificationCtor,
    navigatorObj: options?.navigatorObj,
    fetchFn: options?.fetchFn,
    config,
  });

  if (res.sent) {
    setLastSentReminderDay(srsToday(now));
    return { triggered: true, dueCount, body: res.body };
  }

  return { triggered: false, dueCount, body };
}

/**
 * Starts the client-side reminder check loop:
 * - Immediate catch-up check on app open
 * - Visibility catch-up check when returning to the tab/PWA
 * - 30-second periodic check for the user-chosen HH:MM time
 */
export function startReminderScheduler(
  getDecksAndFolders?: () => { decks: Deck[]; folders: Folder[] },
  intervalMs: number = 30_000,
): () => void {
  const runCheck = () => {
    const source = getDecksAndFolders ? getDecksAndFolders() : undefined;
    void checkAndTriggerDailyReminder({
      decks: source?.decks,
      folders: source?.folders,
    });
  };

  runCheck();

  const timer = setInterval(runCheck, intervalMs);

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      runCheck();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}
