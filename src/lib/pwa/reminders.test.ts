import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setRepository, readSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import { srsToday } from '../date';
import type { Deck, Folder, SRSCard } from '../../types';
import {
  REMINDERS_CONFIG_KEY,
  REMINDERS_LAST_SENT_DAY_KEY,
  loadReminderConfig,
  saveReminderConfig,
  formatReminderBody,
  getReminderDueCount,
  hasReachedReminderTime,
  shouldFireReminder,
  fireReminderNotification,
  checkAndTriggerDailyReminder,
  requestReminderPermission,
  subscribeToWebPush,
  urlBase64ToUint8Array,
  buildReminderMailtoUrl,
} from './reminders';

const NOW = new Date(2026, 9, 14, 10, 30, 0).getTime(); // 10:30 local
const TODAY = srsToday(NOW);

function makeCard(over: Partial<SRSCard> = {}): SRSCard {
  return {
    id: Math.random().toString(36).slice(2),
    front: 'Q',
    back: 'A',
    reps: 1,
    interval: 3,
    easeFactor: 2.5,
    dueDate: TODAY,
    state: 'review',
    ...over,
  };
}

function makeDeck(cards: SRSCard[], over: Partial<Deck> = {}): Deck {
  return {
    id: 'deck-1',
    name: 'Accounting 101',
    createdAt: NOW,
    updatedAt: NOW,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    ...over,
  };
}

describe('PWA Study Reminders (src/lib/pwa/reminders.ts)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  describe('Config persistence via recall.reminders.config', () => {
    it('returns default config when nothing is stored', () => {
      const cfg = loadReminderConfig();
      expect(cfg.enabled).toBe(false);
      expect(cfg.time).toBe('09:00');
      expect(cfg.email).toBe('');
      expect(cfg.webhookUrl).toBe('');
    });

    it('persists config via writeSetting(recall.reminders.config) and reloads it', () => {
      const saved = saveReminderConfig({
        enabled: true,
        time: '18:45',
        email: 'student@example.com',
        webhookUrl: 'https://hooks.example.com/remind',
      });

      expect(saved.enabled).toBe(true);
      expect(saved.time).toBe('18:45');
      expect(saved.email).toBe('student@example.com');
      expect(saved.webhookUrl).toBe('https://hooks.example.com/remind');

      const raw = readSetting(REMINDERS_CONFIG_KEY);
      expect(raw).toBeTruthy();

      const reloaded = loadReminderConfig();
      expect(reloaded).toEqual(saved);
    });

    it('falls back to 09:00 if an invalid time string is provided', () => {
      const saved = saveReminderConfig({ enabled: true, time: '99:99' });
      expect(saved.time).toBe('09:00');
    });
  });

  describe('Notification copy and getQueueCounts integration', () => {
    it('formats notification body as "Your ${dueCount} reviews are due"', () => {
      expect(formatReminderBody(12)).toBe('Your 12 reviews are due');
      expect(formatReminderBody(1)).toBe('Your 1 reviews are due');
      expect(formatReminderBody(0)).toBe('Your 0 reviews are due');
    });

    it('computes dueCount from getQueueCounts across decks and folders', () => {
      const cards = Array.from({ length: 12 }, () => makeCard({ state: 'review', dueDate: TODAY }));
      const deck = makeDeck(cards);
      const folders: Folder[] = [];

      const count = getReminderDueCount([deck], folders, NOW);
      expect(count).toBe(12);
      expect(formatReminderBody(count)).toBe('Your 12 reviews are due');
    });
  });

  describe('Time matching and once-per-SRS-day scheduling', () => {
    it('checks whether current time has reached configured HH:MM', () => {
      const morning9 = new Date(2026, 9, 14, 9, 0, 0).getTime();
      expect(hasReachedReminderTime('09:00', morning9)).toBe(true);
      expect(hasReachedReminderTime('08:30', morning9)).toBe(true);
      expect(hasReachedReminderTime('09:01', morning9)).toBe(false);
      expect(hasReachedReminderTime('18:00', morning9)).toBe(false);
    });

    it('fires at most once per SRS day (tracked via recall.reminders.lastSentDay)', () => {
      const cfg = saveReminderConfig({ enabled: true, time: '09:00' });

      // At 10:30 with 12 due and no prior send today -> should fire
      expect(shouldFireReminder(cfg, 12, NOW, null)).toBe(true);

      // Once lastSentDay === TODAY -> should not fire again today
      expect(shouldFireReminder(cfg, 12, NOW, TODAY)).toBe(false);

      // If lastSentDay was yesterday -> should fire today
      expect(shouldFireReminder(cfg, 12, NOW, '2026-10-13')).toBe(true);

      // If 0 cards are due -> should not fire automatic reminder
      expect(shouldFireReminder(cfg, 0, NOW, null)).toBe(false);

      // If disabled -> should not fire
      expect(shouldFireReminder({ ...cfg, enabled: false }, 12, NOW, null)).toBe(false);
    });
  });

  describe('Service Worker showNotification, Notification fallback, and Web Push subscribe', () => {
    it('fires via Service Worker registration.showNotification when available', async () => {
      const showNotification = vi.fn().mockResolvedValue(undefined);
      const fakeReg = { showNotification } as unknown as ServiceWorkerRegistration;

      const res = await fireReminderNotification(12, {
        swRegistration: fakeReg,
      });

      expect(res.sent).toBe(true);
      expect(res.channel).toBe('sw');
      expect(res.body).toBe('Your 12 reviews are due');
      expect(showNotification).toHaveBeenCalledWith(
        'Slopcards Study Reminder',
        expect.objectContaining({
          body: 'Your 12 reviews are due',
          tag: 'recall-daily-reminder',
        }),
      );
    });

    it('falls back to Notification API when Service Worker registration is unavailable', async () => {
      const constructed: Array<{ title: string; options?: NotificationOptions }> = [];
      class FakeNotification {
        static permission: NotificationPermission = 'granted';
        constructor(title: string, options?: NotificationOptions) {
          constructed.push({ title, options });
        }
      }

      const res = await fireReminderNotification(12, {
        swRegistration: null,
        notificationCtor: FakeNotification as unknown as typeof Notification,
      });

      expect(res.sent).toBe(true);
      expect(res.channel).toBe('notification');
      expect(res.body).toBe('Your 12 reviews are due');
      expect(constructed).toHaveLength(1);
      expect(constructed[0].options?.body).toBe('Your 12 reviews are due');
    });

    it('checkAndTriggerDailyReminder sends once and records recall.reminders.lastSentDay', async () => {
      saveReminderConfig({ enabled: true, time: '09:00' });
      const cards = Array.from({ length: 12 }, () => makeCard({ state: 'review', dueDate: TODAY }));
      const deck = makeDeck(cards);
      const showNotification = vi.fn().mockResolvedValue(undefined);
      const fakeReg = { showNotification } as unknown as ServiceWorkerRegistration;

      const first = await checkAndTriggerDailyReminder({
        decks: [deck],
        folders: [],
        now: NOW,
        swRegistration: fakeReg,
      });

      expect(first.triggered).toBe(true);
      expect(first.dueCount).toBe(12);
      expect(first.body).toBe('Your 12 reviews are due');
      expect(readSetting(REMINDERS_LAST_SENT_DAY_KEY)).toBe(TODAY);

      // Calling again on the same SRS day must not re-send
      const second = await checkAndTriggerDailyReminder({
        decks: [deck],
        folders: [],
        now: NOW + 60_000,
        swRegistration: fakeReg,
      });
      expect(second.triggered).toBe(false);
      expect(showNotification).toHaveBeenCalledTimes(1);
    });

    it('registers Web Push subscription via pushManager.subscribe when VITE_VAPID_PUBLIC_KEY is configured', async () => {
      const fakeSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' } as PushSubscription;
      const subscribe = vi.fn().mockResolvedValue(fakeSub);
      const getSubscription = vi.fn().mockResolvedValue(null);
      const fakeReg = {
        pushManager: {
          getSubscription,
          subscribe,
        },
      } as unknown as ServiceWorkerRegistration;

      // Valid base64url string ("BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U")
      const vapidKey = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
      const sub = await subscribeToWebPush({
        vapidPublicKey: vapidKey,
        swRegistration: fakeReg,
      });

      expect(sub).toBe(fakeSub);
      expect(subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    });

    it('returns null from subscribeToWebPush when no VAPID key is configured', async () => {
      const sub = await subscribeToWebPush({
        vapidPublicKey: '',
        swRegistration: null,
      });
      expect(sub).toBeNull();
    });

    it('requests notification permission and handles mailto URL generation', async () => {
      const requestPermission = vi.fn().mockResolvedValue('granted');
      const fakeCtor = {
        permission: 'default',
        requestPermission,
      } as unknown as typeof Notification;

      const perm = await requestReminderPermission(fakeCtor);
      expect(perm).toBe('granted');
      expect(requestPermission).toHaveBeenCalledTimes(1);

      const mailto = buildReminderMailtoUrl('student@example.com', 12);
      expect(mailto).toContain('mailto:student%40example.com');
      expect(mailto).toContain(encodeURIComponent('Your 12 reviews are due'));
      // Verify zero em dashes in generated mailto
      expect(mailto).not.toContain('%E2%80%94');
    });
  });
});
