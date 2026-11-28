// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { StudyOptionsModal } from '../../src/components/StudyOptionsModal';
import { ReviewMode } from '../../src/modes/ReviewMode';
import { FlashcardMode } from '../../src/modes/FlashcardMode';
import { MatchMode } from '../../src/modes/MatchMode';
import { GlobalReviewMode } from '../../src/modes/GlobalReviewMode';
import type { Deck, Folder } from '../../src/types';
import { StoreProvider } from '../../src/store/StoreContext';
import { ToastProvider } from '../../src/store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Desktop Regression Fix & Casual Wheel Layout Verification', () => {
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

  it('guarantees study mode root containers do NOT use fixed inset-0 on desktop', () => {
    const reviewPath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');
    const flashcardPath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
    const matchPath = path.resolve(__dirname, '../../src/modes/MatchMode.tsx');
    const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');

    const reviewCode = fs.readFileSync(reviewPath, 'utf8');
    const flashcardCode = fs.readFileSync(flashcardPath, 'utf8');
    const matchCode = fs.readFileSync(matchPath, 'utf8');
    const globalReviewCode = fs.readFileSync(globalReviewPath, 'utf8');

    // None of the study modes should use global fixed inset-0 that covers desktop sidebar
    expect(reviewCode).not.toContain('fixed inset-0 z-40');
    expect(flashcardCode).not.toContain('fixed inset-0 z-40');
    expect(matchCode).not.toContain('fixed inset-0 z-40');
    expect(globalReviewCode).not.toContain('fixed inset-0 z-40');

    // All should use relative w-full h-full max-h-dvh inside main
    expect(reviewCode).toContain('relative w-full h-full max-h-dvh');
    expect(flashcardCode).toContain('relative w-full h-full max-h-dvh');
    expect(matchCode).toContain('relative w-full h-full max-h-dvh');
    expect(globalReviewCode).toContain('relative w-full h-full max-h-dvh');
  });

  it('guarantees desktop card stage wrappers have sleek proportions and do not stretch to 750px', () => {
    const reviewPath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');
    const flashcardPath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
    const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');

    const reviewCode = fs.readFileSync(reviewPath, 'utf8');
    const flashcardCode = fs.readFileSync(flashcardPath, 'utf8');
    const globalReviewCode = fs.readFileSync(globalReviewPath, 'utf8');

    expect(reviewCode).toContain('md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px]');
    expect(flashcardCode).toContain('md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px]');
    expect(globalReviewCode).toContain('md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px]');
  });

  it('guarantees StudyOptionsModal has sm:max-w-[540px], sm:line-clamp-none and no 520px clamp', () => {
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

    const modal = document.querySelector('[data-modal="study-options"]') as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.className).toContain('sm:max-w-[540px]');
    expect(modal.className).toContain('sm:max-h-[90vh]');
    expect(modal.style.maxHeight).toContain('92dvh');
    expect(modal.style.maxHeight).not.toContain('520px');

    // Mode descriptions must not clip on mobile and keep sm:line-clamp-none on desktop
    const paragraphs = Array.from(modal.querySelectorAll('p'));
    const reviewDesc = paragraphs.find((p) => p.textContent?.includes('Scheduled reviews with Again'));
    expect(reviewDesc).toBeTruthy();
    expect(reviewDesc?.className).toContain('sm:line-clamp-none');
    expect(reviewDesc?.className).not.toContain('line-clamp-1');
  });

  it('verifies MatchMode renders exit button and centered desktop grid', () => {
    const onExit = vi.fn();
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(MatchMode, {
              deck: sampleDeck,
              onExit,
            }),
          ),
        ),
      );
    });

    // Exit button is present in header
    const exitBtn = container.querySelector('button[title="Exit Match Game"]') as HTMLButtonElement;
    expect(exitBtn).toBeTruthy();
    expect(exitBtn.textContent).toContain('Exit');
    act(() => {
      exitBtn.click();
    });
    expect(onExit).toHaveBeenCalled();

    // Check MatchMode code has responsive tile heights
    const matchPath = path.resolve(__dirname, '../../src/modes/MatchMode.tsx');
    const matchCode = fs.readFileSync(matchPath, 'utf8');
    expect(matchCode).toContain('min-h-[5.5rem] sm:min-h-[6.5rem] lg:min-h-[7.5rem] max-h-[140px]');
  });

  it('guarantees zero em dashes across all study modes and components', () => {
    const files = [
      'src/modes/ReviewMode.tsx',
      'src/modes/FlashcardMode.tsx',
      'src/modes/MatchMode.tsx',
      'src/modes/GlobalReviewMode.tsx',
      'src/modes/DashboardHome.tsx',
      'src/components/StudyOptionsModal.tsx',
    ];

    for (const f of files) {
      const code = fs.readFileSync(path.resolve(__dirname, '../../', f), 'utf8');
      expect(code, `File ${f} contains em dash`).not.toContain('\u2014');
    }
  });
});
