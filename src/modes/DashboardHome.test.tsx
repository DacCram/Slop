// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DashboardHome } from './DashboardHome';
import type { Deck, Folder } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DashboardHome - Surface Learn, Test, Blocks, Combine Sets', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockFolder: Folder = {
    id: 'f-ac116',
    name: 'AC116',
    description: 'Accounting Principles',
    color: 'indigo',
    deckIds: ['deck-1'],
    createdAt: '2026-10-01',
  };

  const mockDeck: Deck = {
    id: 'deck-1',
    name: 'Accounting Fundamentals',
    folderId: 'f-ac116',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is equity?',
        back: 'Assets minus liabilities',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'new',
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

  it('surfaces Learn, Test, Blocks, and Combine Sets buttons on Home Today card', () => {
    const handleOpenDeck = vi.fn();
    const handleOpenGlobalSRS = vi.fn();
    const handleSelectFolder = vi.fn();
    const handleCombineSets = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: null,
          onOpenDeck: handleOpenDeck,
          onOpenGlobalSRS: handleOpenGlobalSRS,
          onSelectFolder: handleSelectFolder,
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
          onCombineSets: handleCombineSets,
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const learnBtn = buttons.find((b) => b.textContent?.includes('Learn'));
    const testBtn = buttons.find((b) => b.textContent?.includes('Test'));
    const blocksBtn = buttons.find((b) => b.textContent?.includes('Blocks'));
    const combineBtn = buttons.find((b) => b.textContent?.includes('Combine Sets'));

    expect(learnBtn).toBeTruthy();
    expect(testBtn).toBeTruthy();
    expect(blocksBtn).toBeTruthy();
    expect(combineBtn).toBeTruthy();

    act(() => {
      combineBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleCombineSets).toHaveBeenCalledTimes(1);

    act(() => {
      learnBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenDeck).toHaveBeenCalledWith('deck-1', 'learn');
  });

  it('renders mode launchers on deck cards in course view', () => {
    const handleOpenDeck = vi.fn();

    act(() => {
      root.render(
        createElement(DashboardHome, {
          decks: [mockDeck],
          folders: [mockFolder],
          activeFolderId: 'f-ac116',
          onOpenDeck: handleOpenDeck,
          onOpenGlobalSRS: () => {},
          onSelectFolder: () => {},
          onNewFolder: () => {},
          onImport: () => {},
          onDeckSettings: () => {},
          onAssignFolder: () => {},
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const testBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Practice Exam');
    const blocksBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Blocks Game');

    expect(testBtn).toBeTruthy();
    expect(blocksBtn).toBeTruthy();

    act(() => {
      testBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(handleOpenDeck).toHaveBeenCalledWith('deck-1', 'test');
  });
});
