// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { BrandLogo } from '../../src/components/BrandLogo';
import { BottomNav } from '../../src/components/BottomNav';
import { LibraryView } from '../../src/modes/LibraryView';
import { ToastProvider } from '../../src/store/ToastContext';
import { StoreProvider } from '../../src/store/StoreContext';
import { makeData, makeDeck } from '../helpers/fixtures';
import { computeHash, parseHash } from '../../src/App';

describe('Step 5 & Step 6: History Navigation, BottomNav Stats Tab, and Retina BrandLogo', () => {
  it('renders BrandLogo with pure crisp vector paths and zero raster SVG filters', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(createElement(BrandLogo, { size: 32 }));
    });

    const svg = container.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 32 32');

    // Must not contain raster blur filters
    const filter = container.querySelector('filter');
    expect(filter).toBeNull();
    const feBlur = container.querySelector('feGaussianBlur');
    expect(feBlur).toBeNull();
    const feDropShadow = container.querySelector('feDropShadow');
    expect(feDropShadow).toBeNull();
  });

  it('renders BottomNav with dedicated Stats tab when onOpenStats is provided', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const onOpenStats = vi.fn();
    const onNavigate = vi.fn();
    const onToggleSidebar = vi.fn();

    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          onNavigate,
          onOpenStats,
          onToggleSidebar,
        }),
      );
    });

    const statsBtn = container.querySelector('button[aria-label="Stats & Activity"]') as HTMLButtonElement;
    expect(statsBtn).toBeTruthy();
    expect(statsBtn.textContent).toContain('Stats');

    act(() => {
      statsBtn.click();
    });
    expect(onOpenStats).toHaveBeenCalledTimes(1);
  });

  it('renders BottomNav with dedicated Match tab when onOpenMatch is provided', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const onOpenMatch = vi.fn();
    const onNavigate = vi.fn();
    const onToggleSidebar = vi.fn();

    act(() => {
      root.render(
        createElement(BottomNav, {
          currentView: 'home',
          onNavigate,
          onOpenMatch,
          onToggleSidebar,
        }),
      );
    });

    const matchBtn = (container.querySelector('button[aria-label="Match"]') ||
      container.querySelector('button[aria-label="Match Game"]')) as HTMLButtonElement;
    expect(matchBtn).toBeTruthy();
    expect(matchBtn.textContent).toContain('Match');

    act(() => {
      matchBtn.click();
    });
    expect(onOpenMatch).toHaveBeenCalledTimes(1);
  });

  it('renders active folder pill in LibraryView with high-contrast text-[var(--accent-foreground)]', () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    const testData = makeData({
      decks: [
        makeDeck({
          id: 'deck-1',
          name: 'Accounting Fundamentals',
          folderId: 'folder-ac116',
          cards: [],
        }),
      ],
      folders: [
        {
          id: 'folder-ac116',
          name: 'AC116',
          color: '#8b5cf6',
        },
      ],
    });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(LibraryView, {
              data: testData,
              activeFolderId: 'folder-ac116',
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

    // The active pill for AC116 must have text-[var(--accent-foreground)] and not hardcoded text-white
    const activePill = Array.from(container.querySelectorAll('button')).find(
      (b) => b.className.includes('rounded-full') && b.textContent?.includes('AC116'),
    );
    expect(activePill).toBeTruthy();
    expect(activePill?.className).toContain('text-[var(--accent-foreground)]');
    expect(activePill?.className).not.toContain('text-white');
  });

  it('correctly maps URL hashes and state bidirectionally (computeHash & parseHash)', () => {
    // 1. Home / All Decks
    expect(computeHash({ activeDeckId: null, activeFolderId: null, currentNavView: 'home', mode: 'review' })).toBe('#/');
    expect(parseHash('#/')).toEqual({ activeDeckId: null, activeFolderId: null, currentNavView: 'home' });
    expect(parseHash('')).toEqual({ activeDeckId: null, activeFolderId: null, currentNavView: 'home' });

    // 2. Filtered Course
    expect(computeHash({ activeDeckId: null, activeFolderId: 'folder-ac116', currentNavView: 'home', mode: 'review' })).toBe('#/course/folder-ac116');
    expect(parseHash('#/course/folder-ac116')).toEqual({ activeDeckId: null, activeFolderId: 'folder-ac116', currentNavView: 'home' });

    // 3. Library
    expect(computeHash({ activeDeckId: null, activeFolderId: null, currentNavView: 'library', mode: 'review' })).toBe('#/library');
    expect(parseHash('#/library')).toEqual({ activeDeckId: null, activeFolderId: null, currentNavView: 'library' });
    expect(computeHash({ activeDeckId: null, activeFolderId: 'folder-ac113', currentNavView: 'library', mode: 'review' })).toBe('#/library/folder-ac113');
    expect(parseHash('#/library/folder-ac113')).toEqual({ activeDeckId: null, activeFolderId: 'folder-ac113', currentNavView: 'library' });

    // 4. Stats
    expect(computeHash({ activeDeckId: null, activeFolderId: null, currentNavView: 'stats', mode: 'review' })).toBe('#/stats');
    expect(parseHash('#/stats')).toEqual({ activeDeckId: null, currentNavView: 'stats' });

    // 5. Global SRS Review
    expect(computeHash({ activeDeckId: null, activeFolderId: null, currentNavView: 'global-srs', mode: 'review' })).toBe('#/review');
    expect(parseHash('#/review')).toEqual({ activeDeckId: null, currentNavView: 'global-srs' });

    // 6. Deck Study Modes
    expect(computeHash({ activeDeckId: 'deck-1', activeFolderId: null, currentNavView: 'home', mode: 'review' })).toBe('#/study/deck-1/review');
    expect(parseHash('#/study/deck-1/review')).toEqual({ activeDeckId: 'deck-1', mode: 'review' });

    expect(computeHash({ activeDeckId: 'deck-1', activeFolderId: null, currentNavView: 'home', mode: 'flashcards' })).toBe('#/study/deck-1/flashcards');
    expect(parseHash('#/study/deck-1/flashcards')).toEqual({ activeDeckId: 'deck-1', mode: 'flashcards' });

    expect(computeHash({ activeDeckId: 'deck-1', activeFolderId: null, currentNavView: 'home', mode: 'match' })).toBe('#/study/deck-1/match');
    expect(parseHash('#/study/deck-1/match')).toEqual({ activeDeckId: 'deck-1', mode: 'match' });

    // 7. Deck Editor
    expect(computeHash({ activeDeckId: 'deck-1', activeFolderId: null, currentNavView: 'home', mode: 'browse' })).toBe('#/deck/deck-1/edit');
    expect(parseHash('#/deck/deck-1/edit')).toEqual({ activeDeckId: 'deck-1', mode: 'browse' });
  });
});
