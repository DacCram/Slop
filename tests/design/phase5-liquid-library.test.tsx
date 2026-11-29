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

  it('renders course shelves with circular SVG progress rings and a course study pill', () => {
    const props = renderLibrary();

    expect(container.textContent).toContain('Your courses');
    expect(container.textContent).toContain('AC116');
    expect(container.textContent).toContain('Law and Business');
    expect(container.querySelectorAll('svg circle').length).toBeGreaterThan(0);

    const studyPill = container.querySelector('[data-testid="library-course-study-folder-ac116"]') as HTMLButtonElement;
    expect(studyPill).toBeTruthy();
    act(() => {
      studyPill.click();
    });
    expect(props.onOpen).toHaveBeenCalledWith('folder:folder-ac116', 'review');
  });

  it('shows each set with its card, new and due counts', () => {
    renderLibrary();
    expect(container.textContent).toContain('Financial Accounting Concepts');
    expect(container.textContent).toContain('Business Law Foundations');
    expect(container.textContent).toMatch(/\d+ new/);
    expect(container.textContent).toMatch(/\d+ due/);
  });

  it('guarantees unstarted sets show an empty progress ring (never a full one)', () => {
    renderLibrary();
    const row = Array.from(container.querySelectorAll('[data-testid^="library-set-"]')).find((li) =>
      li.textContent?.includes('Business Law Foundations'),
    ) as HTMLElement;
    expect(row).toBeTruthy();
    const arcs = row.querySelectorAll('svg circle');
    const progressArc = arcs[arcs.length - 1] as SVGCircleElement;
    const dash = Number(progressArc.getAttribute('stroke-dasharray'));
    const offset = Number(progressArc.getAttribute('stroke-dashoffset'));
    expect(dash).toBeGreaterThan(0);
    expect(offset).toBeCloseTo(dash, 3);
  });

  it('offers flashcards, match and edit as glass circles in the set action sheet', () => {
    const props = renderLibrary();
    const more = container.querySelector('[data-testid="library-set-more-deck-1"]') as HTMLButtonElement;
    expect(more.className).toContain('rounded-full');
    act(() => {
      more.click();
    });
    expect(document.querySelector('[data-testid="library-sheet-match"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="library-sheet-edit"]')).toBeTruthy();
    act(() => {
      (document.querySelector('[data-testid="library-sheet-flashcards"]') as HTMLButtonElement).click();
    });
    expect(props.onOpen).toHaveBeenCalledWith('deck-1', 'flashcards');
  });

  it('strictly contains zero em dashes across all UI copy', () => {
    renderLibrary();
    expect(container.textContent).not.toMatch(/[\u2014]/);
  });
});
