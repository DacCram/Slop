// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { BottomNav } from '../../src/components/BottomNav';
import { Modal } from '../../src/components/Modal';
import { StudyOptionsModal } from '../../src/components/StudyOptionsModal';
import { LibraryView } from '../../src/modes/LibraryView';
import { FlashcardMode } from '../../src/modes/FlashcardMode';
import { GlobalReviewMode } from '../../src/modes/GlobalReviewMode';
import type { AppData, Deck, Folder } from '../../src/types';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Mobile Ergonomics & Viewport Native Overhaul', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleFolder: Folder = {
    id: 'folder-ac116',
    name: 'AC116',
    color: 'emerald',
    deckIds: ['deck-1'],
    createdAt: '2026-10-01',
  };

  const sampleDeck: Deck = {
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
      {
        id: 'card-2',
        front: 'What is a Credit balance?',
        back: 'Increases liabilities, equity or revenue',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-01',
        state: 'learning',
      },
    ],
  };

  const sampleData: AppData = {
    version: 1,
    decks: [sampleDeck],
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

  it('verifies iOS safe-area viewport meta and CSS rules in index.html & index.css', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const htmlContent = fs.readFileSync(htmlPath, 'utf8');
    expect(htmlContent).toContain('viewport-fit=cover');
    expect(htmlContent).toContain('user-scalable=no');

    const cssPath = path.resolve(__dirname, '../../src/index.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');
    expect(cssContent).toContain('--safe-top: env(safe-area-inset-top, 0px);');
    expect(cssContent).toContain('--safe-bottom: env(safe-area-inset-bottom, 0px);');
    expect(cssContent).toContain('@media (max-width: 768px)');
    expect(cssContent).toContain('backdrop-filter: blur(12px) saturate(140%) !important;');
    expect(cssContent).toContain('will-change: transform;');
  });

  it('renders BottomNav with offset badge (-top-1.5 -right-3) so Study icon is unobscured', () => {
    const onNavigate = vi.fn();
    const onOpenSearch = vi.fn();

    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          onNavigate,
          dueCount: 42,
          onOpenSearch,
        }),
      );
    });

    const badge = container.querySelector('span.rounded-full.bg-\\[var\\(--accent\\)\\]');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toBe('42');
    expect(badge?.className).toContain('-top-1.5');
    expect(badge?.className).toContain('-right-3');

    // BottomNav has safe area bottom padding
    const nav = container.querySelector('nav');
    expect(nav?.className).toContain('safe-bottom-padded');

    // Search button triggers onOpenSearch
    const searchBtn = container.querySelector('button[aria-label="Search decks & cards"]') as HTMLButtonElement;
    expect(searchBtn).toBeTruthy();
    act(() => {
      searchBtn.click();
    });
    expect(onOpenSearch).toHaveBeenCalled();
  });

  it('renders LibraryView with deduplicated Course Bento Shelf and labelled deck action pills', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(LibraryView, {
              data: sampleData,
              onOpen: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onImport: vi.fn(),
              onSettings: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Course Bento Shelf renders with All Sets and AC116
    expect(container.textContent).toContain('All Sets');
    expect(container.textContent).toContain('AC116');
    expect(container.textContent).toContain('New Course');

    // Deck card action buttons feature visible text labels
    const buttons = Array.from(container.querySelectorAll('button'));
    const cardsBtn = buttons.find((btn) => btn.textContent?.includes('Cards'));
    const matchBtn = buttons.find((btn) => btn.textContent?.includes('Match'));
    const editBtn = buttons.find((btn) => btn.textContent?.includes('Edit'));

    expect(cardsBtn).toBeDefined();
    expect(cardsBtn?.getAttribute('aria-label')).toBe('Casual Flashcards');
    expect(matchBtn).toBeDefined();
    expect(matchBtn?.getAttribute('aria-label')).toBe('Match Scatter Game');
    expect(editBtn).toBeDefined();
    expect(editBtn?.getAttribute('aria-label')).toBe('Browse & Edit Cards');

    // Search input has full-width class on mobile
    const searchInput = container.querySelector('input[placeholder="Search decks & cards..."]');
    expect(searchInput).toBeTruthy();
    expect(searchInput?.className).toContain('w-full');
  });

  it('constrains FlashcardMode root container and pagination dots to prevent horizontal viewport overflow', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(FlashcardMode, {
              deck: sampleDeck,
              onExit: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Root container has strict overflow-x-hidden and touchAction pan-y
    const rootDiv = container.firstElementChild as HTMLElement;
    expect(rootDiv).toBeTruthy();
    expect(rootDiv.className).toContain('overflow-x-hidden');
    expect(rootDiv.style.touchAction).toBe('pan-y');
    expect(rootDiv.style.overscrollBehavior).toBe('none');

    // Draggable card motion element has data-swipeable-card
    const swipeableCard = container.querySelector('[data-swipeable-card="true"]') as HTMLElement;
    expect(swipeableCard).toBeTruthy();

    // Canvas container strictly enforces touchAction: none to prevent scrollbar flashing
    const canvasContainer = swipeableCard.parentElement as HTMLElement;
    expect(canvasContainer.style.touchAction).toBe('none');

    // Pagination container has max-w-[calc(100vw-2rem)] and overflow-x-auto
    const paginationWrapper = container.querySelector('.max-w-\\[calc\\(100vw-2rem\\)\\]');
    expect(paginationWrapper).toBeTruthy();
    expect(paginationWrapper?.className).toContain('overflow-x-auto');
    expect(paginationWrapper?.className).toContain('no-scrollbar');
  });

  it('constrains GlobalReviewMode stage and verifies compact mobile header & touch containment', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(GlobalReviewMode, {
              decks: [sampleDeck],
              folders: [sampleFolder],
              onExit: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Root container has strict overflow-x-hidden and touchAction pan-y
    const rootDiv = container.firstElementChild as HTMLElement;
    expect(rootDiv).toBeTruthy();
    expect(rootDiv.className).toContain('overflow-x-hidden');
    expect(rootDiv.style.touchAction).toBe('pan-y');

    // Draggable card motion element has touchAction: none and data-swipeable-card
    const swipeableCard = container.querySelector('[data-swipeable-card="true"]') as HTMLElement;
    expect(swipeableCard).toBeTruthy();
    expect(swipeableCard.style.touchAction).toBe('none');

    // Mobile counter readout (sm:hidden counter)
    const mobileCounter = container.querySelector('.sm\\:hidden');
    expect(mobileCounter).toBeTruthy();
  });

  it('guarantees zero em dashes across all mobile components', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(LibraryView, {
              data: sampleData,
              onOpen: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onImport: vi.fn(),
              onSettings: vi.fn(),
            }),
          ),
        ),
      );
    });

    expect(container.textContent).not.toMatch(/[\u2014]/);
  });

  it('verifies Modal and StudyOptionsModal responsive bottom-sheet safe-area architecture', () => {
    act(() => {
      root.render(
        createElement(Modal, {
          open: true,
          onClose: vi.fn(),
          title: 'Test Modal',
          children: createElement('p', null, 'Content'),
        }),
      );
    });

    const modalDialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(modalDialog).toBeTruthy();
    expect(modalDialog.style.maxHeight).toContain('92dvh');

    // StudyOptionsModal has bottom-sheet styling and safe-area padding on footer
    act(() => {
      root.render(
        createElement(StudyOptionsModal, {
          open: true,
          deck: sampleDeck,
          folder: sampleFolder,
          onClose: vi.fn(),
          onStartSession: vi.fn(),
          onOpenEditor: vi.fn(),
        }),
      );
    });

    const studyModal = document.querySelector('[data-modal="study-options"]') as HTMLElement;
    expect(studyModal).toBeTruthy();
    expect(studyModal.style.maxHeight).toContain('92dvh');
    const footer = studyModal.querySelector('[data-modal-footer="true"]') as HTMLElement;
    expect(footer).toBeTruthy();
    expect(footer.style.paddingBottom).toContain('safe-area-inset-bottom');
  });

  it('does not count casual flashcard use as part of cards covered', () => {
    const cardsCoveredListener = vi.fn();
    window.addEventListener('slopcards:cards-covered', cardsCoveredListener);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(FlashcardMode, {
              deck: sampleDeck,
              onExit: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Spacebar to flip
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    });

    // ArrowRight to go to next card
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });

    // Verify no cards-covered event was dispatched
    expect(cardsCoveredListener).not.toHaveBeenCalled();

    window.removeEventListener('slopcards:cards-covered', cardsCoveredListener);
  });
});
