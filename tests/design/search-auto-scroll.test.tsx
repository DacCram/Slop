// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CommandPalette } from '../../src/components/CommandPalette';
import { AppHeader } from '../../src/components/AppHeader';
import type { Deck, Folder } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Search auto-scroll and keyboard navigation on desktop', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockCourses: Folder[] = [
    { id: 'f-1', name: 'Course 1', deckIds: ['d-1'], createdAt: '2026-10-01' },
    { id: 'f-2', name: 'Course 2', deckIds: ['d-2'], createdAt: '2026-10-01' },
    { id: 'f-3', name: 'Course 3', deckIds: ['d-3'], createdAt: '2026-10-01' },
    { id: 'f-4', name: 'Course 4', deckIds: ['d-4'], createdAt: '2026-10-01' },
  ];

  const mockDecks: Deck[] = [
    {
      id: 'd-1',
      name: 'Deck 1',
      folderId: 'f-1',
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [
        { id: 'c-1', front: 'Card Front 1', back: 'Card Back 1', state: 'review', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '', lapses: 0 },
        { id: 'c-2', front: 'Card Front 2', back: 'Card Back 2', state: 'review', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '', lapses: 0 },
        { id: 'c-3', front: 'Card Front 3', back: 'Card Back 3', state: 'review', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '', lapses: 0 },
      ],
    },
    {
      id: 'd-2',
      name: 'Deck 2',
      folderId: 'f-2',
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

  it('CommandPalette smoothly selects next item on ArrowDown and previous on ArrowUp', () => {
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

    const input = container.querySelector('input') as HTMLInputElement;
    expect(input).not.toBeNull();

    // Default item 0 selected
    const item0 = container.querySelector('[data-index="0"]') as HTMLElement;
    expect(item0).not.toBeNull();
    expect(item0.getAttribute('data-selected')).toBe('true');

    // ArrowDown moves to 1
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    const item1 = container.querySelector('[data-index="1"]') as HTMLElement;
    expect(item1.getAttribute('data-selected')).toBe('true');
    expect(item0.getAttribute('data-selected')).toBeNull();

    // ArrowUp moves back to 0
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(item0.getAttribute('data-selected')).toBe('true');
    expect(item1.getAttribute('data-selected')).toBeNull();
  });

  it('AppHeader search bar navigates results with arrow keys and marks active item', () => {
    act(() => {
      root.render(
        createElement(AppHeader, {
          decks: mockDecks,
          folders: mockCourses,
          onSelectDeck: vi.fn(),
          onSelectFolder: vi.fn(),
          activeDeckId: null,
          activeFolderId: null,
          theme: 'dark',
          onToggleTheme: vi.fn(),
          onOpenSearch: vi.fn(),
        })
      );
    });

    const searchInput = container.querySelector('input[type="text"]') as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    // Type query to open search dropdown
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(searchInput, 'Card');
      searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Verify search dropdown shows up and item 0 is selected
    const initialItem = container.querySelector('[data-search-index="0"]') as HTMLElement;
    expect(initialItem).not.toBeNull();
    expect(initialItem.getAttribute('data-selected')).toBe('true');

    // Press ArrowDown to advance selection
    act(() => {
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });

    const secondItem = container.querySelector('[data-search-index="1"]') as HTMLElement;
    expect(secondItem).not.toBeNull();
    expect(secondItem.getAttribute('data-selected')).toBe('true');
    expect(initialItem.getAttribute('data-selected')).toBeNull();
  });
});
