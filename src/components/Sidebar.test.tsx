// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Sidebar } from './Sidebar';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Sidebar Component (Course Folder Selection Invariant)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockFolders: Folder[] = [
    { id: 'f-1', name: 'AC116 Management Accounting', deckIds: ['d-1'], createdAt: '2026-10-01' },
    { id: 'f-2', name: 'AC113 Financial Accounting', deckIds: ['d-2'], createdAt: '2026-10-01' },
  ];

  const mockDecks: Deck[] = [
    {
      id: 'd-1',
      name: 'Variance Analysis',
      folderId: 'f-1',
      cards: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    },
    {
      id: 'd-2',
      name: 'IFRS 15',
      folderId: 'f-2',
      cards: [],
      createdAt: 2000,
      updatedAt: 2000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-13', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    },
  ];

  const sampleData: AppData = {
    version: 1,
    decks: mockDecks,
    folders: mockFolders,
    stats: { days: {} },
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

  it('always selects and stays on folder when clicked even if already selected (never toggles to null)', () => {
    const onSelectFolder = vi.fn();
    const onNavigate = vi.fn();

    // Render with f-1 already active
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(Sidebar, {
              decks: mockDecks,
              folders: mockFolders,
              currentView: 'home',
              activeFolderId: 'f-1',
              onNavigate,
              onSelectFolder,
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              onDropFileToFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    // Find the button for AC116
    const buttons = Array.from(container.querySelectorAll('button'));
    const ac116Btn = buttons.find((b) => b.textContent?.includes('AC116 Management Accounting'));
    expect(ac116Btn).toBeDefined();

    // Click it
    act(() => {
      ac116Btn!.click();
    });

    // Must call with 'f-1', NOT null!
    expect(onSelectFolder).toHaveBeenCalledWith('f-1');
    expect(onNavigate).toHaveBeenCalledWith('home');
  });

  it('selects null only when clicking Home', () => {
    const onSelectFolder = vi.fn();
    const onNavigate = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(Sidebar, {
              decks: mockDecks,
              folders: mockFolders,
              currentView: 'home',
              activeFolderId: 'f-1',
              onNavigate,
              onSelectFolder,
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              onDropFileToFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const homeBtn = buttons.find((b) => b.textContent?.includes('Home'));
    expect(homeBtn).toBeDefined();

    act(() => {
      homeBtn!.click();
    });

    expect(onSelectFolder).toHaveBeenCalledWith(null);
  });
});
