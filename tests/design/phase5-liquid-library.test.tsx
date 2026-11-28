// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LibraryView } from '../../src/modes/LibraryView';
import type { AppData, Deck, Folder } from '../../src/types';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 5: Liquid Glass Study Library, Course Bento Shelf and Stacked Deck Cards', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleFolder1: Folder = {
    id: 'folder-ac116',
    name: 'AC116',
    color: 'emerald',
    deckIds: ['deck-1'],
    createdAt: '2026-10-01',
  };

  const sampleFolder2: Folder = {
    id: 'folder-law',
    name: 'Law and Business',
    color: 'sky',
    deckIds: ['deck-2'],
    createdAt: '2026-10-01',
  };

  // Deck 1 has 1 learned card and 1 due review card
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
        id: 'c1',
        front: 'Debit',
        back: 'Increases Asset',
        reps: 3,
        interval: 10,
        easeFactor: 2.5,
        dueDate: '2026-10-01',
        state: 'review',
      },
      {
        id: 'c2',
        front: 'Credit',
        back: 'Decreases Asset',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-20',
        state: 'learning',
      },
    ],
  };

  // Deck 2 is completely UNSTARTED (all cards in 'new' state, reps = 0)
  const sampleDeck2: Deck = {
    id: 'deck-2',
    name: 'Business Law Foundations',
    description: 'Contract law',
    folderId: 'folder-law',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c3',
        front: 'Offer',
        back: 'Expression of willingness',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'new',
      },
      {
        id: 'c4',
        front: 'Acceptance',
        back: 'Unconditional assent',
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
    folders: [sampleFolder1, sampleFolder2],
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

    return defaultProps;
  }

  it('renders Course Bento Shelf Strip with circular SVG progress rings and due pills', () => {
    const props = renderLibrary();

    // Look for course bento shelf
    expect(container.textContent).toContain('Courses');
    expect(container.textContent).toContain('AC116');
    expect(container.textContent).toContain('Law and Business');

    // Look for svg circular progress ring
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);

    // AC116 has 1 due review card, so it should display a due pill
    const ac116Card = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('AC116'),
    );
    expect(ac116Card).toBeDefined();
    expect(ac116Card?.textContent).toContain('1 due');

    // Clicking AC116 triggers onSelectFolder
    act(() => {
      ac116Card?.click();
    });
    expect(props.onSelectFolder).toHaveBeenCalledWith('folder-ac116');
  });

  it('renders Inset Glass Well on Deck Cards with NEW, LEARN, DUE breakdown', () => {
    renderLibrary();

    expect(container.textContent).toContain('NEW');
    expect(container.textContent).toContain('LEARN');
    expect(container.textContent).toContain('DUE');

    // Deck 1 has 0 new, 1 learning, 1 due
    // Deck 2 has 2 new, 0 learning, 0 due
    expect(container.textContent).toContain('Financial Accounting Concepts');
    expect(container.textContent).toContain('Business Law Foundations');
  });

  it('guarantees unstarted decks have 0% progress bar (never 100% blue bar)', () => {
    renderLibrary();

    // Find the card for Business Law Foundations (unstarted)
    const deckHeaders = Array.from(container.querySelectorAll('h3')).filter((h) =>
      h.textContent?.includes('Business Law Foundations'),
    );
    expect(deckHeaders.length).toBe(1);

    const deckCard = deckHeaders[0].closest('div[tabindex="0"]') as HTMLElement;
    expect(deckCard).not.toBeNull();

    // Find progress bar inside unstarted deck card
    const progressBarTrack = deckCard.querySelector('.rounded-full.bg-\\[var\\(--surface-inset\\)\\]');
    expect(progressBarTrack).not.toBeNull();

    // Neither learnedBar nor learningBar should be present inside the unstarted deck track
    const progressFillSegments = progressBarTrack?.children;
    expect(progressFillSegments?.length).toBe(0);

    // Mastery readout should be 0%
    expect(deckCard.textContent).toContain('0%');
  });

  it('renders translucent liquid glass action buttons on deck cards', () => {
    const props = renderLibrary();

    // Check action buttons
    const studyBtns = Array.from(container.querySelectorAll('button')).filter((btn) =>
      btn.textContent?.includes('Study'),
    );
    expect(studyBtns.length).toBeGreaterThan(0);

    const flashcardsBtn = container.querySelector('button[aria-label="Casual Flashcards"]') as HTMLButtonElement;
    expect(flashcardsBtn).toBeTruthy();

    const matchBtn = container.querySelector('button[aria-label="Match Game"]') as HTMLButtonElement;
    expect(matchBtn).toBeTruthy();

    const browseBtn = (container.querySelector('button[aria-label="Cards"]') ||
      container.querySelector('button[aria-label="Cards / Edit"]') ||
      container.querySelector('button[aria-label="Edit"]')) as HTMLButtonElement;
    expect(browseBtn).toBeTruthy();

    // Clicking flashcards button opens flashcards mode
    act(() => {
      flashcardsBtn.click();
    });
    expect(props.onOpen).toHaveBeenCalledWith('deck-1', 'flashcards');
  });

  it('strictly contains zero em dashes across all UI copy', () => {
    renderLibrary();
    expect(container.textContent).not.toMatch(/[\u2014]/);
  });
});
