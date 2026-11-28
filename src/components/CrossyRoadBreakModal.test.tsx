// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrossyRoadBreakModal } from './CrossyRoadBreakModal';
import { SettingsModal } from './SettingsModal';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import {
  ROADSTER_INCENTIVE_KEY,
  isRoadsterIncentiveEnabled,
} from '../modes/CrossyRoadMode';
import { writeSetting } from '../lib/repo';
import type { Deck } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDeck(): Deck {
  return {
    id: 'deck-break-test',
    name: 'Audit Principles',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      {
        id: 'c1',
        front: 'Audit Evidence',
        back: 'Information used by the auditor in arriving at conclusions.',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'new',
      },
    ],
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('CrossyRoadBreakModal (15-Card Study Incentive)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders reward break banner with cards covered count and skip break button', () => {
    const handleClose = vi.fn();
    const handleFinish = vi.fn();
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadBreakModal, {
          open: true,
          deck,
          cardsCoveredCount: 15,
          onClose: handleClose,
          onFinishBreak: handleFinish,
        }),
      );
    });

    const modal = document.body.querySelector('[data-testid="crossy-road-break-modal"]');
    expect(modal).not.toBeNull();
    expect(document.body.textContent).toContain('15 Cards Reviewed!');
    expect(document.body.textContent).toContain('1-Run Reward Break');

    const skipBtn = document.body.querySelector('[data-testid="skip-roadster-break"]') as HTMLButtonElement;
    expect(skipBtn).toBeTruthy();

    act(() => {
      skipBtn.click();
    });

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('dismisses when Esc key is pressed', () => {
    const handleClose = vi.fn();
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadBreakModal, {
          open: true,
          deck,
          cardsCoveredCount: 30,
          onClose: handleClose,
        }),
      );
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('disables roadster incentive and closes modal when "Don\'t show again" is clicked', () => {
    const handleClose = vi.fn();
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadBreakModal, {
          open: true,
          deck,
          cardsCoveredCount: 15,
          onClose: handleClose,
        }),
      );
    });

    const dontShowBtn = document.body.querySelector(
      '[data-testid="dont-show-again-roadster-break"]',
    ) as HTMLButtonElement;
    expect(dontShowBtn).toBeTruthy();

    act(() => {
      dontShowBtn.click();
    });

    expect(handleClose).toHaveBeenCalledTimes(1);
    expect(isRoadsterIncentiveEnabled()).toBe(false);
  });

  it('defaults the SettingsModal "Tesla Roadster Study Breaks (Every 15 Cards)" switch to OFF when unset and toggles ON/OFF', () => {
    writeSetting(ROADSTER_INCENTIVE_KEY, null);
    expect(isRoadsterIncentiveEnabled()).toBe(false);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SettingsModal, {
              open: true,
              onClose: vi.fn(),
            }),
          ),
        ),
      );
    });

    const toggleSwitch = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle Tesla Roadster Study Breaks"]',
    );
    expect(toggleSwitch).not.toBeNull();
    expect(toggleSwitch?.getAttribute('aria-checked')).toBe('false');

    // Toggle ON
    act(() => {
      toggleSwitch?.click();
    });
    expect(toggleSwitch?.getAttribute('aria-checked')).toBe('true');
    expect(isRoadsterIncentiveEnabled()).toBe(true);

    // Toggle OFF
    act(() => {
      toggleSwitch?.click();
    });
    expect(toggleSwitch?.getAttribute('aria-checked')).toBe('false');
    expect(isRoadsterIncentiveEnabled()).toBe(false);
  });
});
