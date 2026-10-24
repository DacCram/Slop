// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeckSettingsModal } from './DeckSettingsModal';
import type { AppData, Deck } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { getDeckDesiredRetention, getDeckScheduler, setDeckDesiredRetention, setDeckScheduler } from '../lib/fsrs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DeckSettingsModal Scheduler Selector & FSRS Bridge Status', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleDeck: Deck = {
    id: 'deck-acct-1',
    name: 'Financial Accounting',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-04-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'card-1',
        front: 'What is accruals concept?',
        back: 'Revenues and expenses are recorded when earned or incurred.',
        reps: 3,
        interval: 12,
        easeFactor: 2.5,
        dueDate: '2026-04-20',
        state: 'review',
        lapses: 0,
        history: [{ t: 1700000000000, r: 3, ivl: 12, ef: 2.5, s: 'review' }],
      },
      {
        id: 'card-2',
        front: 'What is prudence?',
        back: 'Do not overstate assets or income.',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-04-15',
        state: 'new',
        lapses: 0,
        history: [],
      },
    ],
  };

  beforeEach(() => {
    const initialData: AppData = {
      version: 1,
      decks: [sampleDeck],
      folders: [],
      stats: { days: {} },
    };
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit(initialData);
    setRepository(memoryRepo);
    setDeckScheduler(sampleDeck.id, 'sm2');
    setDeckDesiredRetention(sampleDeck.id, 0.9);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
  });

  it('defaults to SM-2 (Classic) and allows switching to FSRS with desired retention presets and bridge status note', async () => {
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(DeckSettingsModal, {
              open: true,
              deck: sampleDeck,
              onClose,
            }),
          ),
        ),
      );
    });

    const sm2Btn = document.querySelector('[data-testid="scheduler-option-sm2"]') as HTMLButtonElement | null;
    const fsrsBtn = document.querySelector('[data-testid="scheduler-option-fsrs"]') as HTMLButtonElement | null;
    expect(sm2Btn).not.toBeNull();
    expect(fsrsBtn).not.toBeNull();
    expect(sm2Btn?.textContent).toContain('SM-2 (Classic)');
    expect(fsrsBtn?.textContent).toContain('FSRS (Modern Memory Model)');

    // Switch to FSRS
    await act(async () => {
      fsrsBtn?.click();
    });

    // Bridge status note and Desired Retention controls appear
    const bridgeNote = document.querySelector('[data-testid="fsrs-bridge-note"]');
    expect(bridgeNote).not.toBeNull();
    expect(bridgeNote?.textContent).toContain('1 card');

    const preset95 = document.querySelector('[data-testid="retention-preset-95"]') as HTMLButtonElement | null;
    expect(preset95).not.toBeNull();
    await act(async () => {
      preset95?.click();
    });

    // Save changes
    const saveBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save changes'),
    ) as HTMLButtonElement | undefined;
    expect(saveBtn).toBeDefined();

    await act(async () => {
      saveBtn?.click();
    });

    expect(getDeckScheduler(sampleDeck.id)).toBe('fsrs');
    expect(getDeckDesiredRetention(sampleDeck.id)).toBeCloseTo(0.95, 2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pauses and resumes new cards for N days directly from deck settings', async () => {
    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(DeckSettingsModal, {
              open: true,
              deck: sampleDeck,
              onClose: () => {},
            }),
          ),
        ),
      );
    });

    const pause7dBtn = document.querySelector('[data-testid="deck-pause-7d-btn"]') as HTMLButtonElement | null;
    expect(pause7dBtn).not.toBeNull();

    await act(async () => {
      pause7dBtn?.click();
    });

    const resumeBtn = document.querySelector('[data-testid="deck-resume-new-btn"]') as HTMLButtonElement | null;
    expect(resumeBtn).not.toBeNull();
  });
});
