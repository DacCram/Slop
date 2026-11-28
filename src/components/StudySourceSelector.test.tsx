// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { StudySourceSelector } from './StudySourceSelector';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('StudySourceSelector Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockFolders: Folder[] = [
    { id: 'f-1', name: 'AC116 Management Accounting', color: 'indigo', deckIds: ['d-1'], createdAt: '2026-10-01' },
    { id: 'f-2', name: 'AC113 Financial Accounting', color: 'emerald', deckIds: ['d-2'], createdAt: '2026-10-01' },
  ];

  const mockDecks: Deck[] = [
    {
      id: 'd-1',
      name: 'Variance Analysis',
      folderId: 'f-1',
      cards: [{ id: 'c1', front: 'Q1', back: 'A1', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '2026-10-15', state: 'new' }],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    },
    {
      id: 'd-2',
      name: 'IFRS 15',
      folderId: 'f-2',
      cards: [{ id: 'c2', front: 'Q2', back: 'A2', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '2026-10-15', state: 'new' }],
      createdAt: 2000,
      updatedAt: 2000,
      settings: { newPerDay: 20, reviewsPerDay: 200 },
      daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    },
  ];

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    const sampleData: AppData = {
      version: 1,
      decks: mockDecks,
      folders: mockFolders,
      stats: { days: {} },
    };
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

  it('renders the currently active deck name on trigger pill', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudySourceSelector, {
              currentDeckId: 'd-1',
              currentDeckName: 'Variance Analysis',
              onSelectSource: vi.fn(),
            }),
          ),
        ),
      );
    });

    const trigger = container.querySelector('button[aria-label="Change study source set or folder"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toContain('Variance Analysis');
  });

  it('opens dropdown on click, displays All Courses, Folders, and Sets, and fires onSelectSource', () => {
    const onSelectSource = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudySourceSelector, {
              currentDeckId: 'd-1',
              currentDeckName: 'Variance Analysis',
              onSelectSource,
            }),
          ),
        ),
      );
    });

    const trigger = container.querySelector('button[aria-label="Change study source set or folder"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });

    // Dropdown listbox should be open
    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).not.toBeNull();
    expect(listbox.className).toContain('z-[100]');
    expect(listbox.style.backgroundColor).toBe('var(--surface-card)');
    const rootWrapper = container.firstElementChild as HTMLElement;
    expect(rootWrapper.className).toContain('z-50');
    expect(listbox?.textContent).toContain('All Courses');
    expect(listbox?.textContent).toContain('AC116 Management Accounting');
    expect(listbox?.textContent).toContain('IFRS 15');

    // Click 'All Courses'
    const allCoursesBtn = Array.from(listbox!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('All Courses'),
    );
    expect(allCoursesBtn).toBeDefined();

    act(() => {
      allCoursesBtn!.click();
    });

    expect(onSelectSource).toHaveBeenCalledWith('all');
  });

  it('supports align="right" and dismisses when clicking or tapping outside', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudySourceSelector, {
              currentDeckId: 'd-1',
              currentDeckName: 'Variance Analysis',
              onSelectSource: vi.fn(),
              align: 'right',
            }),
          ),
        ),
      );
    });

    const trigger = container.querySelector('button[aria-label="Change study source set or folder"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });

    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).not.toBeNull();
    expect(listbox.className).toContain('right-0');

    // Simulate pointerdown outside
    act(() => {
      document.dispatchEvent(new Event('pointerdown'));
    });

    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it('filters sets when selecting a folder pill and allows search filtering', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(StudySourceSelector, {
              currentDeckId: 'd-1',
              currentDeckName: 'Variance Analysis',
              onSelectSource: vi.fn(),
            }),
          ),
        ),
      );
    });

    const trigger = container.querySelector('button[aria-label="Change study source set or folder"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });

    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).not.toBeNull();

    // Click the AC116 folder pill
    const folderPills = Array.from(listbox.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('AC116 Management Accounting'),
    );
    expect(folderPills.length).toBeGreaterThan(0);

    act(() => {
      folderPills[0].click();
    });

    // In AC116, Variance Analysis is shown and IFRS 15 is filtered out
    expect(listbox.textContent).toContain('Variance Analysis');
    expect(listbox.textContent).not.toContain('IFRS 15');

    // Type in search box
    const searchInput = listbox.querySelector('input[aria-label="Search study sources"]') as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    act(() => {
      searchInput.value = 'Variance';
      searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(listbox.textContent).toContain('Variance Analysis');
  });
});
