// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LibraryView } from './LibraryView';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LibraryView - course shelves', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleFolder: Folder = {
    id: 'folder-ac116',
    name: 'AC116',
    color: 'emerald',
    deckIds: ['deck-1'],
    createdAt: '2026-10-01',
  };

  const sampleDeck1: Deck = {
    id: 'deck-1',
    name: 'Financial Accounting Concepts',
    description: 'Debit and Credit Fundamentals',
    folderId: 'folder-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'card-1',
        front: 'What is a Debit balance?',
        back: 'Increases assets or expenses',
        reps: 2,
        interval: 3,
        easeFactor: 2.5,
        dueDate: '2026-10-01',
        state: 'review',
      },
    ],
  };

  const sampleDeck2: Deck = {
    id: 'deck-2',
    name: 'Business Law Foundations',
    description: 'Contract formation and remedies',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'card-2',
        front: 'What constitutes an Offer in English Law?',
        back: 'An expression of willingness to contract on specified terms',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'new',
      },
    ],
  };

  const sampleData: AppData = {
    version: 1,
    decks: [sampleDeck1, sampleDeck2],
    folders: [sampleFolder],
    stats: { days: { '2026-10-10': 5 } },
  };

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit(sampleData);
    setRepository(memoryRepo);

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

  function renderLibrary(props: Partial<Parameters<typeof LibraryView>[0]> = {}) {
    const defaultProps = {
      data: sampleData,
      onOpen: vi.fn(),
      onSelectFolder: vi.fn(),
      onNewFolder: vi.fn(),
      onImport: vi.fn(),
      onSettings: vi.fn(),
      onOpenStudyOptions: vi.fn(),
      onOpenWeakSpots: vi.fn(),
    };

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(StoreProvider, null, createElement(LibraryView, { ...defaultProps, ...props })),
        ),
      );
    });
  }
  it('renders the course-first header with a library summary', () => {
    renderLibrary();
    expect(container.querySelector('[data-testid="library-view"]')).toBeTruthy();
    expect(container.textContent).toContain('Your courses');
    const summary = container.querySelector('[data-testid="library-summary"]');
    expect(summary?.textContent).toContain('1 course');
    expect(summary?.textContent).toContain('2 sets');
  });

  it('groups sets under their course and keeps loose sets in their own shelf', () => {
    renderLibrary();
    const course = container.querySelector('[data-testid="library-course-folder-ac116"]');
    expect(course?.textContent).toContain('AC116');
    expect(course?.textContent).toContain('Financial Accounting Concepts');
    expect(course?.textContent).not.toContain('Business Law Foundations');

    const unfiled = container.querySelector('[data-testid="library-course-__unfiled__"]');
    expect(unfiled?.textContent).toContain('Sets without a course');
    expect(unfiled?.textContent).toContain('Business Law Foundations');
  });

  it('shows full set names (no truncation classes) and opens study from the row', () => {
    const onOpen = vi.fn();
    const onOpenStudyOptions = vi.fn();
    renderLibrary({ onOpen, onOpenStudyOptions });
    const row = container.querySelector('[data-testid="library-set-deck-1"]');
    const studyBtn = row?.querySelector('button[aria-label="Study Financial Accounting Concepts"]') as HTMLButtonElement;
    expect(studyBtn).toBeTruthy();
    expect(studyBtn.innerHTML).not.toContain('truncate');
    act(() => studyBtn.click());
    expect(onOpenStudyOptions).toHaveBeenCalledWith(expect.objectContaining({ id: 'deck-1' }));
  });

  it('offers every study mode as circles in the set action sheet', () => {
    const onOpen = vi.fn();
    renderLibrary({ onOpen });
    act(() => {
      (container.querySelector('[data-testid="library-set-more-deck-1"]') as HTMLButtonElement).click();
    });
    const sheet = document.querySelector('[data-testid="library-set-sheet"]');
    expect(sheet).toBeTruthy();
    for (const key of ['study', 'learn', 'test', 'flashcards', 'match', 'blocks', 'edit', 'settings']) {
      expect(document.querySelector(`[data-testid="library-sheet-${key}"]`)).toBeTruthy();
    }
    act(() => {
      (document.querySelector('[data-testid="library-sheet-blocks"]') as HTMLButtonElement).click();
    });
    expect(onOpen).toHaveBeenCalledWith('deck-1', 'blocks');
  });

  it('starts a course-wide review from the course study button', () => {
    const onOpen = vi.fn();
    renderLibrary({ onOpen });
    const btn = container.querySelector('[data-testid="library-course-study-folder-ac116"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    act(() => btn.click());
    expect(onOpen).toHaveBeenCalledWith('folder:folder-ac116', 'review');
  });

  it('performs deep card search and lists matching flashcards', () => {
    renderLibrary();
    const input = container.querySelector('[data-testid="library-search"]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'offer');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const matches = container.querySelector('[data-testid="library-card-matches"]');
    expect(matches?.textContent).toContain('What constitutes an Offer in English Law?');
  });

  it('filters sets by Due and New', () => {
    renderLibrary();
    act(() => {
      (container.querySelector('[data-testid="library-filter-new"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Business Law Foundations');
    expect(container.textContent).not.toContain('Financial Accounting Concepts');

    act(() => {
      (container.querySelector('[data-testid="library-filter-due"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Financial Accounting Concepts');
  });

  it('flags duplicate sets with a review banner', () => {
    const duplicateData: AppData = {
      ...sampleData,
      decks: [sampleDeck1, { ...sampleDeck1, id: 'deck-1-copy' }, sampleDeck2],
    };
    renderLibrary({ data: duplicateData });
    const banner = container.querySelector('[data-testid="library-duplicates-banner"]');
    expect(banner?.textContent).toContain('look duplicated');
  });

  it('opens the exam planner from the course circles', () => {
    renderLibrary();
    const examBtn = container.querySelector('[data-testid="library-exam-btn-folder-ac116"]') as HTMLButtonElement;
    expect(examBtn).toBeTruthy();
    act(() => examBtn.click());
    expect(document.body.textContent).toContain('Course Exam Countdown');
  });
});
