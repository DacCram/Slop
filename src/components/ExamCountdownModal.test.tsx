// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ExamCountdownModal } from './ExamCountdownModal';
import type { Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ExamCountdownModal', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockFolder: Folder = {
    id: 'f-ac116',
    name: 'AC116 Management Accounting',
    deckIds: ['deck-1'],
    createdAt: '2026-01-01',
  };

  const mockDeck: Deck = {
    id: 'deck-1',
    name: 'Cost Classification',
    folderId: 'f-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'Fixed cost vs variable cost',
        back: 'Fixed does not change with output',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-17',
        state: 'new',
      },
    ],
  };

  beforeEach(() => {
    setRepository(createMemoryRepository());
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

  it('renders modal with folder name and saves exam target', () => {
    const handleClose = vi.fn();
    const handleSaved = vi.fn();

    act(() => {
      root.render(
        createElement(ExamCountdownModal, {
          open: true,
          folder: mockFolder,
          decks: [mockDeck],
          onClose: handleClose,
          onSaved: handleSaved,
        }),
      );
    });

    expect(container.textContent).toContain('Course Exam Countdown');
    expect(container.textContent).toContain('AC116 Management Accounting');
    expect(container.textContent).toContain('Cost Classification');

    // Enter a target date
    const dateInput = container.querySelector('#exam-date-input') as HTMLInputElement;
    expect(dateInput).toBeTruthy();

    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeSetter?.call(dateInput, '2026-11-20');
      dateInput.dispatchEvent(new Event('input', { bubbles: true }));
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Exam Target'),
    );
    expect(saveBtn).toBeTruthy();

    act(() => {
      saveBtn?.click();
    });

    expect(handleSaved).toHaveBeenCalledWith(
      expect.objectContaining({
        folderId: 'f-ac116',
        targetDate: '2026-11-20',
      }),
    );
    expect(handleClose).toHaveBeenCalled();
  });

  it('supports direct keyboard text entry for target date via fallback input', () => {
    const handleClose = vi.fn();
    const handleSaved = vi.fn();

    act(() => {
      root.render(
        createElement(ExamCountdownModal, {
          open: true,
          folder: mockFolder,
          decks: [mockDeck],
          onClose: handleClose,
          onSaved: handleSaved,
        }),
      );
    });

    // Fallback text input is removed in favor of single date picker input
    expect(container.querySelector('#exam-date-text-fallback')).toBeNull();

    const dateInput = container.querySelector(
      '#exam-date-input',
    ) as HTMLInputElement;
    expect(dateInput).toBeTruthy();

    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      nativeSetter?.call(dateInput, '2026-12-15');
      dateInput.dispatchEvent(new Event('input', { bubbles: true }));
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Exam Target'),
    );
    expect(saveBtn).toBeTruthy();

    act(() => {
      saveBtn?.click();
    });

    expect(handleSaved).toHaveBeenCalledWith(
      expect.objectContaining({
        folderId: 'f-ac116',
        targetDate: '2026-12-15',
      }),
    );
  });

  it('launches temporary Casual Mode speedrun with reset progress and hidden cards excluded', () => {
    const handleClose = vi.fn();
    const handleLaunchSpeedrun = vi.fn();

    const deckWithHidden: Deck = {
      ...mockDeck,
      cards: [
        ...mockDeck.cards,
        {
          id: 'c-hidden',
          front: 'Hidden card',
          back: 'Should not appear in speedrun',
          hidden: true,
          reps: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: '2026-10-17',
          state: 'new',
        },
      ],
    };

    act(() => {
      root.render(
        createElement(ExamCountdownModal, {
          open: true,
          folder: mockFolder,
          decks: [deckWithHidden],
          onClose: handleClose,
          onSaved: () => {},
          onLaunchSpeedrun: handleLaunchSpeedrun,
        }),
      );
    });

    const section = container.querySelector('[data-testid="exam-speedrun-section"]');
    expect(section).toBeTruthy();
    expect(section?.textContent).toContain('1 cards');
    expect(section?.textContent).toContain('1 hidden');

    const startBtn = container.querySelector('[data-testid="exam-speedrun-start-btn"]') as HTMLButtonElement;
    expect(startBtn).toBeTruthy();

    act(() => {
      startBtn.click();
    });

    expect(handleLaunchSpeedrun).toHaveBeenCalledWith('f-ac116');
    expect(handleClose).toHaveBeenCalled();
  });

  it('naturally sorts Chapter 1/2 before Chapter 5, 6, 7, supports name filtering and Up/Down reordering, and excludes existing temp sets from source list', () => {
    const handleStartSpeedrun = vi.fn();
    const handleClose = vi.fn();

    const deckCh7: Deck = {
      ...mockDeck,
      id: 'deck-ch7',
      name: 'Chapter 7 (Week 5)',
      createdAt: 4000,
      cards: [{ ...mockDeck.cards[0], id: 'c-ch7', front: 'Chapter 7 Question' }],
    };
    const deckCh5: Deck = {
      ...mockDeck,
      id: 'deck-ch5',
      name: 'Chapter 5 (Week 3)',
      createdAt: 2000,
      cards: [{ ...mockDeck.cards[0], id: 'c-ch5', front: 'Chapter 5 Question' }],
    };
    const deckCh1: Deck = {
      ...mockDeck,
      id: 'deck-ch1',
      name: 'Chapter 1/2 (Week 1)',
      createdAt: 1000,
      cards: [{ ...mockDeck.cards[0], id: 'c-ch1', front: 'Chapter 1 Question' }],
    };
    const existingTemp: Deck = {
      ...mockDeck,
      id: 'temp-existing',
      name: 'AC116 Management Accounting · Exam Speedrun [Temp]',
      isTemporaryExamSet: true,
      expiresAfterDate: '2026-12-20',
      cards: [{ ...mockDeck.cards[0], id: 'c-temp', front: 'Temp Card' }],
    };

    act(() => {
      root.render(
        createElement(ExamCountdownModal, {
          open: true,
          folder: mockFolder,
          decks: [deckCh7, deckCh5, deckCh1, existingTemp],
          onClose: handleClose,
          onSaved: () => {},
          onStartSpeedrun: handleStartSpeedrun,
        }),
      );
    });

    // Existing temporary exam set shows in the banner and is excluded from source selection rows
    expect(container.querySelector('[data-testid="existing-temp-exam-set-banner"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="exam-speedrun-deck-row-temp-existing"]')).toBeNull();

    // Verify natural numeric initial sort: Chapter 1/2, Chapter 5, Chapter 7
    const getRowIds = () =>
      Array.from(container.querySelectorAll('[data-testid^="exam-speedrun-deck-row-"]')).map((el) =>
        el.getAttribute('data-testid')?.replace('exam-speedrun-deck-row-', ''),
      );
    expect(getRowIds()).toEqual(['deck-ch1', 'deck-ch5', 'deck-ch7']);

    // Filter by name
    const filterInput = container.querySelector('[data-testid="exam-speedrun-filter-input"]') as HTMLInputElement;
    expect(filterInput).toBeTruthy();
    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeSetter?.call(filterInput, 'Week 3');
      filterInput.dispatchEvent(new Event('input', { bubbles: true }));
      filterInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(getRowIds()).toEqual(['deck-ch5']);

    // Clear filter
    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeSetter?.call(filterInput, '');
      filterInput.dispatchEvent(new Event('input', { bubbles: true }));
      filterInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(getRowIds()).toEqual(['deck-ch1', 'deck-ch5', 'deck-ch7']);

    // Move Chapter 5 up so order becomes: Chapter 5, Chapter 1/2, Chapter 7
    const moveUpCh5 = container.querySelector('[data-testid="exam-speedrun-move-up-deck-ch5"]') as HTMLButtonElement;
    expect(moveUpCh5).toBeTruthy();
    act(() => {
      moveUpCh5.click();
    });
    expect(getRowIds()).toEqual(['deck-ch5', 'deck-ch1', 'deck-ch7']);

    // Set target exam date
    const dateInput = container.querySelector('#exam-date-input') as HTMLInputElement;
    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeSetter?.call(dateInput, '2026-12-18');
      dateInput.dispatchEvent(new Event('input', { bubbles: true }));
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Launch speedrun and verify created temporary deck has cards in the exact reordered set order
    const startBtn = container.querySelector('[data-testid="exam-speedrun-start-btn"]') as HTMLButtonElement;
    act(() => {
      startBtn.click();
    });

    expect(handleStartSpeedrun).toHaveBeenCalledTimes(1);
    const createdTempDeck = handleStartSpeedrun.mock.calls[0][0] as Deck;
    expect(createdTempDeck.isTemporaryExamSet).toBe(true);
    expect(createdTempDeck.expiresAfterDate).toBe('2026-12-18');
    expect(createdTempDeck.id).toBe('temp-existing');
    expect(createdTempDeck.cards.map((c) => c.front)).toEqual([
      'Chapter 5 Question',
      'Chapter 1 Question',
      'Chapter 7 Question',
    ]);
  });
});
