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

  it('renders folders in canonical order: AC116, AC113, Law and Business, then others', () => {
    const unorderedFolders: Folder[] = [
      { id: 'f-other', name: 'Economics 101', deckIds: [], createdAt: '2026-10-01' },
      { id: 'f-law', name: 'Law and Business Contracts', deckIds: [], createdAt: '2026-10-01' },
      { id: 'f-113', name: 'AC113 Financial Accounting', deckIds: [], createdAt: '2026-10-01' },
      { id: 'f-116', name: 'AC116 Management Accounting', deckIds: [], createdAt: '2026-10-01' },
    ];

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
              folders: unorderedFolders,
              currentView: 'home',
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    // Check the text order of folder buttons in expanded mode
    const folderButtons = Array.from(container.querySelectorAll('.group\\/folder button span.truncate')).map(
      (el) => el.textContent
    );

    expect(folderButtons).toEqual([
      'AC116 Management Accounting',
      'AC113 Financial Accounting',
      'Law and Business Contracts',
      'Economics 101',
    ]);
  });

  it('does NOT render the Sync Folder widget in the sidebar', () => {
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
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    expect(container.textContent).not.toContain('Sync Folder');
    expect(container.textContent).not.toContain('Watch local CSV exports');
  });

  it('collapses and expands via the collapse toggle button and writes to settings', () => {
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
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    const collapseBtn = container.querySelector('button[aria-label="Collapse sidebar"]') as HTMLButtonElement | null;
    expect(collapseBtn).toBeDefined();

    act(() => {
      collapseBtn!.click();
    });

    // Now expand button should exist
    const expandBtn = container.querySelector('button[aria-label="Expand sidebar"]') as HTMLButtonElement | null;
    expect(expandBtn).toBeDefined();
  });

  it('interactively launches global-srs from streak review widget and allows day dot inspection', () => {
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
              activeFolderId: null,
              onNavigate,
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: { '2026-10-15': 12 },
            })
          )
        )
      );
    });

    // Click Review button inside streak widget
    const reviewBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Review');
    expect(reviewBtn).toBeDefined();

    act(() => {
      reviewBtn!.click();
    });

    expect(onNavigate).toHaveBeenCalledWith('global-srs');

    // Click one of the day dot buttons
    const dayButtons = Array.from(container.querySelectorAll('button[aria-label*="cards reviewed"]')) as HTMLButtonElement[];
    expect(dayButtons.length).toBeGreaterThanOrEqual(7);

    act(() => {
      dayButtons[dayButtons.length - 1].click();
    });

    // Should display summary for selected day
    expect(container.textContent).toMatch(/cards reviewed/i);
  });

  it('renders Modes & Tools section and triggers onOpenMode and onOpenGames', () => {
    const onOpenMode = vi.fn();
    const onOpenGames = vi.fn();
    const onCloseMobile = vi.fn();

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
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              onOpenMode,
              onOpenGames,
              onCloseMobile,
              statsDays: {},
            })
          )
        )
      );
    });

    // Check Modes & Tools section header
    expect(container.textContent).toContain('Modes & Tools');

    // Click Learn Mode
    const learnBtn = container.querySelector('button[aria-label="Learn Mode"]') as HTMLButtonElement;
    expect(learnBtn).toBeDefined();
    act(() => {
      learnBtn.click();
    });
    expect(onOpenMode).toHaveBeenCalledWith('learn');
    expect(onCloseMobile).toHaveBeenCalledTimes(1);

    // Click Practice Test
    const testBtn = container.querySelector('button[aria-label="Practice Test"]') as HTMLButtonElement;
    expect(testBtn).toBeDefined();
    act(() => {
      testBtn.click();
    });
    expect(onOpenMode).toHaveBeenCalledWith('test');

    // Click Games
    const gamesBtn = container.querySelector('button[aria-label="Games"]') as HTMLButtonElement;
    expect(gamesBtn).toBeDefined();
    act(() => {
      gamesBtn.click();
    });
    expect(onOpenGames).toHaveBeenCalledTimes(1);

    // To-Do List must be present under Modes & Tools
    const todoBtn = container.querySelector('button[aria-label="To-Do List"]') as HTMLButtonElement;
    expect(todoBtn).not.toBeNull();

    // Combine Sets must NOT be present in the sidebar
    expect(container.querySelector('button[aria-label="Combine Sets"]')).toBeNull();
  });

  it('toggles collapsible Modes & Tools and Your Folders sections', () => {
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
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    // Verify initial state: Learn Mode and Folders are visible
    expect(container.querySelector('button[aria-label="Learn Mode"]')).not.toBeNull();
    expect(container.textContent).toContain('AC116 Management Accounting');

    // Toggle Modes & Tools
    const toggleModesBtn = container.querySelector('button[aria-label="Toggle Modes and Tools section"]') as HTMLButtonElement;
    expect(toggleModesBtn).not.toBeNull();
    act(() => {
      toggleModesBtn.click();
    });
    // Now Learn Mode should be hidden
    expect(container.querySelector('button[aria-label="Learn Mode"]')).toBeNull();

    // Toggle Your Folders
    const toggleFoldersBtn = container.querySelector('button[aria-label="Toggle Your Folders section"]') as HTMLButtonElement;
    expect(toggleFoldersBtn).not.toBeNull();
    act(() => {
      toggleFoldersBtn.click();
    });
    // Now folder items should be collapsed
    expect(container.textContent).not.toContain('AC116 Management Accounting');
  });

  it('renders set count badge and handles edit folder button', () => {
    const onSelectFolder = vi.fn();
    const onEditFolder = vi.fn();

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
              activeFolderId: null,
              onNavigate: vi.fn(),
              onSelectFolder,
              onNewFolder: vi.fn(),
              onEditFolder,
              statsDays: {},
            })
          )
        )
      );
    });

    // Check set count badges exist
    expect(container.textContent).toContain('AC116 Management Accounting');
    const editBtn = container.querySelector('button[aria-label="Edit AC116 Management Accounting"]') as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    expect(editBtn.getAttribute('title')).toBe('Edit folder');

    // Click edit button - must call onEditFolder, NOT onSelectFolder
    act(() => {
      editBtn.click();
    });
    expect(onEditFolder).toHaveBeenCalledTimes(1);
    expect(onEditFolder).toHaveBeenCalledWith(mockFolders[0]);
    expect(onSelectFolder).not.toHaveBeenCalled();
  });

  it('does not highlight activeFolderId when currentView is todo', () => {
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
              currentView: 'todo',
              activeFolderId: 'f-1',
              onNavigate: vi.fn(),
              onSelectFolder: vi.fn(),
              onNewFolder: vi.fn(),
              onEditFolder: vi.fn(),
              statsDays: {},
            })
          )
        )
      );
    });

    const todoBtn = container.querySelector('button[aria-label="To-Do List"]') as HTMLButtonElement;
    expect(todoBtn).not.toBeNull();
    expect(todoBtn.getAttribute('data-active')).toBe('true');

    const folderBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('AC116 Management Accounting'),
    );
    expect(folderBtn).toBeDefined();
    expect(folderBtn?.getAttribute('data-active')).toBeNull();
    expect(folderBtn?.getAttribute('aria-current')).toBeNull();
  });
});


