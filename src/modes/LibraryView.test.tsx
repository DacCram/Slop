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

describe('LibraryView - Redesigned Command Header, Table View, and Deep Search', () => {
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

  it('renders unified Library Command Header with micro-label and mono summary', () => {
    renderLibrary();

    expect(container.textContent).toContain('Study Library');
    expect(container.textContent).toContain('2 sets · 2 cards');
    expect(container.textContent).toContain('All Sets');
    expect(container.textContent).toContain('AC116');
  });

  it('toggles between Grid View and Compact Table View', () => {
    renderLibrary();

    // Initially in grid view: table is not rendered
    expect(container.querySelector('table')).toBeNull();

    // Find and click the table view button
    const tableBtn = container.querySelector('button[aria-label="Compact Table View"]') as HTMLButtonElement;
    expect(tableBtn).toBeTruthy();

    act(() => {
      tableBtn.click();
    });

    // Table view is now active
    const table = container.querySelector('table');
    expect(table).toBeTruthy();
    expect(container.textContent).toContain('Deck Name');
    expect(container.textContent).toContain('Course');
    expect(container.textContent).toContain('Mastery');
  });

  it('performs deep card search and renders matching flashcards section', () => {
    renderLibrary();

    const searchInput = container.querySelector('input[aria-label="Search study sets or cards"]') as HTMLInputElement;
    expect(searchInput).toBeTruthy();

    // Search for a term that only exists in a card back ("willingness to contract")
    act(() => {
      searchInput.value = 'willingness to contract';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      // Also trigger change event for React
      const tracker = (searchInput as any)._valueTracker;
      if (tracker) tracker.setValue('');
      searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(container.textContent).toContain('Matching Flashcards');
    expect(container.textContent).toContain('What constitutes an Offer in English Law?');
    expect(container.textContent).toContain('An expression of willingness to contract on specified terms');
    expect(container.textContent).toContain('Edit card');
    expect(container.textContent).toContain('Open in Browse');
  });

  it('contains zero macOS traffic lights and zero Command symbols', () => {
    renderLibrary();

    const html = container.innerHTML;
    expect(html).not.toContain('#ff5f56');
    expect(html).not.toContain('#febc2e');
    expect(html).not.toContain('#27c93f');
    expect(html).not.toContain('\u2318');
    // Enforce no em dashes
    expect(container.textContent).not.toMatch(/[\u2014]/);
  });

  it('provides Learn, Test, and Blocks mode buttons on deck cards and table rows', () => {
    const onOpen = vi.fn();
    renderLibrary({ onOpen });

    // Grid View: check for Learn, Test, Blocks buttons
    const learnButtons = Array.from(container.querySelectorAll('button[aria-label="Learn Mode"]')) as HTMLButtonElement[];
    const testButtons = Array.from(container.querySelectorAll('button[aria-label="Practice Test"]')) as HTMLButtonElement[];
    const blocksButtons = Array.from(container.querySelectorAll('button[aria-label="Blocks Game"]')) as HTMLButtonElement[];

    expect(learnButtons.length).toBeGreaterThan(0);
    expect(testButtons.length).toBeGreaterThan(0);
    expect(blocksButtons.length).toBeGreaterThan(0);

    act(() => {
      learnButtons[0].click();
    });
    expect(onOpen).toHaveBeenCalledWith('deck-1', 'learn');

    act(() => {
      testButtons[0].click();
    });
    expect(onOpen).toHaveBeenCalledWith('deck-1', 'test');

    act(() => {
      blocksButtons[0].click();
    });
    expect(onOpen).toHaveBeenCalledWith('deck-1', 'blocks');

    // Switch to table view and verify action buttons
    const tableBtn = container.querySelector('button[aria-label="Compact Table View"]') as HTMLButtonElement;
    act(() => {
      tableBtn.click();
    });

    const tableLearnButtons = Array.from(container.querySelectorAll('button[aria-label="Learn Mode"]')) as HTMLButtonElement[];
    expect(tableLearnButtons.length).toBeGreaterThan(0);

    act(() => {
      tableLearnButtons[0].click();
    });
    expect(onOpen).toHaveBeenCalledWith('deck-1', 'learn');
  });

  it('renders Duplicate Sets Detected banner and toolbar button when duplicate sets exist', () => {
    // Duplicate deck-1 to simulate duplicate CSV imports
    const duplicateDeck1: Deck = {
      ...sampleDeck1,
      id: 'deck-1-copy',
      name: 'Financial Accounting Concepts',
    };

    const duplicateData: AppData = {
      ...sampleData,
      decks: [sampleDeck1, duplicateDeck1, sampleDeck2],
    };

    renderLibrary({ data: duplicateData });

    const banner = container.querySelector('[data-testid="duplicate-sets-banner"]');
    expect(banner).toBeTruthy();
    expect(banner?.textContent).toContain('Duplicate Study Sets Detected');

    const toolbarDeduplicateBtn = container.querySelector('[data-testid="library-deduplicate-sets-btn"]');
    expect(toolbarDeduplicateBtn).toBeTruthy();
  });

  it('renders Exam Target button when folder is active and opens ExamCountdownModal', () => {
    renderLibrary({ activeFolderId: 'folder-ac116' });

    const buttons = Array.from(container.querySelectorAll('button'));
    const examBtn = buttons.find((b) => b.textContent?.includes('Set Exam') || b.textContent?.includes('to Exam'));
    expect(examBtn).toBeTruthy();

    act(() => {
      examBtn?.click();
    });

    expect(container.textContent).toContain('Course Exam Countdown');
    expect(container.textContent).toContain('AC116');
  });

  it('supports Due Now / Mastered triage filters and groups decks by course in All Decks view', () => {
    renderLibrary();

    expect(container.textContent).toContain('AC116');
    expect(container.textContent).toContain('Standalone');
    expect(container.textContent).toContain('Financial Accounting Concepts');
    expect(container.textContent).toContain('Business Law Foundations');

    const masteredFilterBtn = container.querySelector('[data-testid="library-filter-mastered"]') as HTMLButtonElement;
    expect(masteredFilterBtn).toBeTruthy();
    act(() => {
      masteredFilterBtn.click();
    });
    expect(container.textContent).toContain('Financial Accounting Concepts');
    expect(container.textContent).not.toContain('Business Law Foundations');

    const dueFilterBtn = container.querySelector('[data-testid="library-filter-due"]') as HTMLButtonElement;
    expect(dueFilterBtn).toBeTruthy();
    act(() => {
      dueFilterBtn.click();
    });
    expect(container.textContent).toContain('Financial Accounting Concepts');
    expect(container.textContent).toContain('Business Law Foundations');
  });
});


