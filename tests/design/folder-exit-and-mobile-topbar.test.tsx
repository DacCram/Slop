// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ReviewMode } from '../../src/modes/ReviewMode';
import { FlashcardMode } from '../../src/modes/FlashcardMode';
import { LearnMode } from '../../src/modes/LearnMode';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { MotionGlobalConfig } from 'framer-motion';
import type { Deck, Folder, SRSCard } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Folder Exit Navigation and Mobile Top Bar Ergonomics', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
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

  function makeCard(id: string, front: string, back: string, folderId?: string): SRSCard {
    return {
      id,
      front,
      back,
      folderId,
      state: 'new',
      interval: 0,
      easeFactor: 2.5,
      reps: 0,
      lapses: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  function makeFolder(id: string, name: string): Folder {
    return {
      id,
      name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  function makeDeck(cards: SRSCard[], folderId?: string): Deck {
    return {
      id: 'deck-contract-law',
      name: 'Contract Law (Week 1)',
      description: 'Course study set',
      folderId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-11-03', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      cards,
    };
  }

  it('exits back to the folder when inside a folder and deck in ReviewMode', () => {
    const folder = makeFolder('folder-law', 'Contract Law');
    const deck = makeDeck([makeCard('c1', 'Question 1', 'Answer 1', folder.id)], folder.id);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    const onExitToFolder = vi.fn();
    const onSwitchMode = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder,
              onSwitchMode,
            }),
          ),
        ),
      );
    });

    const exitBtn = container.querySelector('[data-testid="review-exit-button"]') as HTMLButtonElement | null;
    expect(exitBtn).not.toBeNull();
    expect(exitBtn?.textContent).toContain('Contract Law');

    // Click exit button
    act(() => {
      exitBtn?.click();
    });

    expect(onExitToFolder).toHaveBeenCalledTimes(1);
  });

  it('provides both exit to folder and exit to all decks in ReviewMode exit summary modal', () => {
    const folder = makeFolder('folder-law', 'Contract Law');
    const deck = makeDeck([
      makeCard('c1', 'Question 1', 'Answer 1', folder.id),
      makeCard('c2', 'Question 2', 'Answer 2', folder.id),
    ], folder.id);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    const onExitToFolder = vi.fn();
    const onSwitchMode = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder,
              onSwitchMode,
            }),
          ),
        ),
      );
    });

    // Reveal and rate card 1
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', code: 'Digit3' }));
    });

    // Now click exit button - opens summary modal
    const exitBtn = container.querySelector('[data-testid="review-exit-button"]') as HTMLButtonElement | null;
    act(() => {
      exitBtn?.click();
    });

    const confirmFolderBtn = document.body.querySelector('[data-testid="review-confirm-exit-btn"]') as HTMLButtonElement | null;
    const confirmLibraryBtn = document.body.querySelector('[data-testid="review-confirm-exit-library-btn"]') as HTMLButtonElement | null;

    expect(confirmFolderBtn).not.toBeNull();
    expect(confirmFolderBtn?.textContent).toContain('Contract Law');
    expect(confirmLibraryBtn).not.toBeNull();
    expect(confirmLibraryBtn?.textContent).toContain('All Decks');

    // Clicking folder exit calls onExitToFolder
    act(() => {
      confirmFolderBtn?.click();
    });
    expect(onExitToFolder).toHaveBeenCalled();
  });

  it('renders mobile-optimized top bar with Due label and visible mode switcher', () => {
    const folder = makeFolder('folder-law', 'Contract Law');
    const deck = makeDeck([makeCard('c1', 'Question 1', 'Answer 1', folder.id)], folder.id);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck,
              parentFolderId: folder.id,
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Check that Due button exists with mobile short label
    const dueBtn = container.querySelector('[data-testid="review-filter-due"]') as HTMLButtonElement | null;
    expect(dueBtn).not.toBeNull();
    const smHiddenDue = dueBtn?.querySelector('.sm\\:hidden');
    expect(smHiddenDue?.textContent).toBe('Due');

    // Check that mobile mode selector is present and accessible
    const mobileSelect = container.querySelector('[data-testid="study-mode-mobile-select"]');
    expect(mobileSelect).not.toBeNull();
  });

  it('routes to folder from FlashcardMode when deck belongs to a folder', () => {
    const folder = makeFolder('folder-law', 'Contract Law');
    const deck = makeDeck([makeCard('c1', 'Question 1', 'Answer 1', folder.id)], folder.id);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    const onExitToFolder = vi.fn();
    const onSwitchMode = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder,
              onSwitchMode,
            }),
          ),
        ),
      );
    });

    const exitBtn = container.querySelector('header button');
    expect(exitBtn).not.toBeNull();
    expect(exitBtn?.textContent).toContain('Contract Law');

    act(() => {
      (exitBtn as HTMLButtonElement)?.click();
    });

    expect(onExitToFolder).toHaveBeenCalledTimes(1);

    // Also verify mobile mode select is present in FlashcardMode
    const mobileSelect = container.querySelector('[data-testid="study-mode-mobile-select"]');
    expect(mobileSelect).not.toBeNull();
  });

  it('verifies mobile-only usability fixes in ReviewMode and FlashcardMode top bar', async () => {
    const folder = makeFolder('folder-law', 'Contract Law');
    const deck = makeDeck([makeCard('c1', 'Question 1', 'Answer 1', folder.id)], folder.id);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [folder],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder: vi.fn(),
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    const exitBtn = container.querySelector('[data-testid="review-exit-button"]') as HTMLButtonElement | null;
    const smHiddenExit = exitBtn?.querySelector('.sm\\:hidden');
    // On mobile, exit label is simply 'Exit' (not full folder name) to avoid overcrowding
    expect(smHiddenExit?.textContent).toBe('Exit');

    // Render FlashcardMode to check header StudyModeSwitcher is hidden on mobile
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(FlashcardMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder: vi.fn(),
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    const flashExitBtn = container.querySelector('header button');
    const flashSmHiddenExit = flashExitBtn?.querySelector('.sm\\:hidden');
    expect(flashSmHiddenExit?.textContent).toBe('Exit');

    // Verify Casual mode stage has justify-start on mobile and seen counter is not hidden
    const casualStage = container.querySelector('.study-stage-aurora');
    expect(casualStage?.className).toContain('justify-start sm:justify-center');
    const seenCounter = container.querySelector('[data-testid="casual-seen-counter"]');
    expect(seenCounter).not.toBeNull();

    // Verify ReviewMode rating shortcut badges are hidden on mobile
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ReviewMode, {
              deck,
              parentFolderId: folder.id,
              onExitToFolder: vi.fn(),
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Reveal answer to show rating buttons
    const showAnswerBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Show Answer'));
    act(() => {
      showAnswerBtn?.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const ratingKeyBadges = container.querySelectorAll('button [title^="Rating key:"]');
    expect(ratingKeyBadges.length).toBe(4);
    ratingKeyBadges.forEach((badge) => {
      expect(badge.className).toContain('hidden sm:inline-flex');
    });
  });

  it('verifies mobile-only LearnMode optimization with compact layout and reduced scrolling', () => {
    const deck = makeDeck([
      makeCard('c1', 'What is Asset?', 'Resource controlled by entity'),
      makeCard('c2', 'What is Liability?', 'Present obligation'),
    ]);

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(LearnMode, {
              deck,
              onExit: vi.fn(),
              onSwitchMode: vi.fn(),
            }),
          ),
        ),
      );
    });

    // Outer sticky header has exit button
    const outerExit = container.querySelector('[data-testid="learn-exit-button"]');
    expect(outerExit).not.toBeNull();

    // Verify stage counters have data-testid and compact mobile labels
    const stillLearning = container.querySelector('[data-testid="learn-count-still-learning"]');
    expect(stillLearning?.textContent).toContain('Still Learning: 2');
    expect(stillLearning?.querySelector('.sm\\:inline')?.textContent).toContain('Still ');

    // Options exist and have touch-friendly compact styles
    const opt0 = container.querySelector('[data-testid="learn-mc-option-0"]');
    expect(opt0).not.toBeNull();
    expect(opt0?.className).toContain('p-2.5 sm:p-3.5');
  });
});
