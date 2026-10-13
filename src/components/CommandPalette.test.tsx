// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CommandPalette } from './CommandPalette';
import type { Deck, Folder } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CommandPalette Component (Clean content jumper)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockCourses: Folder[] = [
    { id: 'course-ac116', name: 'AC116 Management Accounting', deckIds: ['deck-1'], createdAt: '2026-10-01' },
    { id: 'course-ac113', name: 'AC113 Financial Accounting', deckIds: ['deck-2'], createdAt: '2026-10-01' },
  ];

  const mockDecks: Deck[] = [
    {
      id: 'deck-1',
      name: 'Variance Analysis',
      folderId: 'course-ac116',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        {
          id: 'card-1',
          front: 'What is standard costing?',
          back: 'A technique using predetermined standard costs.',
          state: 'review',
          reps: 2,
          interval: 5,
          easeFactor: 2.5,
          dueDate: '2026-10-15',
          lapses: 0,
        },
      ],
    },
    {
      id: 'deck-2',
      name: 'IFRS 15 Revenue',
      folderId: 'course-ac113',
      createdAt: 2000,
      updatedAt: 2000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [],
    },
  ];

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

  it('strictly displays Courses and Decks without utility actions in default view', () => {
    act(() => {
      root.render(
        createElement(CommandPalette, {
          open: true,
          onClose: vi.fn(),
          decks: mockDecks,
          courses: mockCourses,
          onSelectDeck: vi.fn(),
          onSelectCourse: vi.fn(),
        })
      );
    });

    const textContent = container.textContent || '';

    // Must show Courses & Decks
    expect(textContent).toContain('AC116 Management Accounting');
    expect(textContent).toContain('AC113 Financial Accounting');
    expect(textContent).toContain('Variance Analysis');
    expect(textContent).toContain('IFRS 15 Revenue');

    // Must NOT contain utility action items
    expect(textContent).not.toContain('New Deck');
    expect(textContent).not.toContain('Import Cards');
    expect(textContent).not.toContain('Back Up Now');
    expect(textContent).not.toContain('Switch Theme');
    expect(textContent).not.toContain('Study Weak Spots & Leeches');
  });
});
