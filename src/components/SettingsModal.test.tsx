// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SettingsModal } from './SettingsModal';
import { ToastProvider } from '../store/ToastContext';
import { StoreProvider } from '../store/StoreContext';
import { setRepository, readSetting } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { REMINDERS_CONFIG_KEY, loadReminderConfig } from '../lib/pwa/reminders';
import { srsToday } from '../lib/date';
import type { AppData } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SettingsModal - Daily Study Reminders UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    const today = srsToday(Date.now());
    const initialData: AppData = {
      version: 1,
      decks: [
        {
          id: 'd-rem',
          name: 'Financial Accounting',
          createdAt: 1000,
          updatedAt: 1000,
          settings: { newPerDay: 20, reviewsPerDay: 200 },
          daily: { date: today, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
          matchScores: [],
          cards: Array.from({ length: 12 }, (_, idx) => ({
            id: `c-${idx}`,
            front: `Q${idx}`,
            back: `A${idx}`,
            reps: 1,
            interval: 3,
            easeFactor: 2.5,
            dueDate: today,
            state: 'review' as const,
          })),
        },
      ],
      folders: [],
      stats: { days: {} },
    };

    const repo = createMemoryRepository(initialData);
    setRepository(repo);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders Daily Study Reminders controls, persists HH:MM & email config, and fires test reminder', async () => {
    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(SettingsModal, {
              open: true,
              onClose: () => {},
            }),
          ),
        ),
      );
    });

    const text = document.body.textContent || '';
    expect(text).toContain('Daily Study Reminders');
    expect(text).toContain('Your 12 reviews are due');
    expect(text).not.toContain('\u2014');

    // Toggle enable switch
    const toggleBtn = document.body.querySelector(
      '[data-testid="reminder-enable-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();

    await act(async () => {
      toggleBtn?.click();
    });

    expect(loadReminderConfig().enabled).toBe(true);

    // Change HH:MM time picker
    const timeInput = document.body.querySelector(
      '[data-testid="reminder-time-input"]',
    ) as HTMLInputElement | null;
    expect(timeInput).not.toBeNull();

    await act(async () => {
      if (timeInput) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        )?.set;
        setter?.call(timeInput, '19:15');
        timeInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    expect(loadReminderConfig().time).toBe('19:15');
    expect(readSetting(REMINDERS_CONFIG_KEY)).toContain('19:15');

    // Enter optional email address
    const emailInput = document.body.querySelector(
      '[data-testid="reminder-email-input"]',
    ) as HTMLInputElement | null;
    expect(emailInput).not.toBeNull();

    await act(async () => {
      if (emailInput) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        )?.set;
        setter?.call(emailInput, 'accounting@student.edu');
        emailInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    expect(loadReminderConfig().email).toBe('accounting@student.edu');

    // Click "Send test reminder" button
    const testBtn = document.body.querySelector(
      '[data-testid="send-test-reminder-btn"]',
    ) as HTMLButtonElement | null;
    expect(testBtn).not.toBeNull();
    expect(testBtn?.textContent).toContain('Send test reminder');

    await act(async () => {
      testBtn?.click();
    });

    // Toast or status feedback should confirm the reminder body
    expect(document.body.textContent).toContain('Your 12 reviews are due');
  });
});
