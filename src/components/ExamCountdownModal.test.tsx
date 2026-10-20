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

    const fallbackInput = container.querySelector(
      '#exam-date-text-fallback',
    ) as HTMLInputElement;
    expect(fallbackInput).toBeTruthy();

    act(() => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      nativeSetter?.call(fallbackInput, '2026-12-15');
      fallbackInput.dispatchEvent(new Event('input', { bubbles: true }));
      fallbackInput.dispatchEvent(new Event('change', { bubbles: true }));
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
});
