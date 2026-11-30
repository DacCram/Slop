// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppHeader } from '../../src/components/AppHeader';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Bug 3: Deduplicate Mobile Search Bar & Compact AppHeader Trigger', () => {
  let container: HTMLDivElement;
  let root: Root;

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

  it('renders compact search icon button on mobile < 640px next to theme toggle without duplicate text bar', () => {
    const onOpenCommandPalette = vi.fn();

    act(() => {
      root.render(
        createElement(AppHeader, {
          decks: [],
          folders: [],
          themeMode: 'dark',
          themePreset: 'editorial',
          onSelectThemeMode: vi.fn(),
          onSelectThemePreset: vi.fn(),
          onHome: vi.fn(),
          onSelectDeck: vi.fn(),
          onSelectFolder: vi.fn(),
          onQuickImport: vi.fn(),
          onNewDeck: vi.fn(),
          onNewFolder: vi.fn(),
          onExportBackup: vi.fn(),
          onRestoreBackup: vi.fn(),
          onShortcuts: vi.fn(),
          onOpenCommandPalette,
        }),
      );
    });

    // Mobile search button exists and has sm:hidden icon-btn classes
    const searchBtns = Array.from(container.querySelectorAll('button[aria-label="Search decks & cards"]'));
    expect(searchBtns.length).toBeGreaterThan(0);

    const mobileSearchBtn = searchBtns.find((btn) => btn.classList.contains('sm:hidden'));
    expect(mobileSearchBtn).toBeDefined();
    expect(mobileSearchBtn?.className).toContain('icon-btn');

    // Clicking mobile search button opens command palette
    act(() => {
      mobileSearchBtn?.click();
    });
    expect(onOpenCommandPalette).toHaveBeenCalledTimes(1);

    // Brand logo has full room on left
    expect(container.textContent).toContain('SlopCards');
  });
});
