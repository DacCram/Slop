// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodoMode } from './TodoMode';
import type { Deck } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { ToastProvider } from '../store/ToastContext';
import { addTask, loadTasks, toggleTaskDone, upsertShift } from '../lib/tasks/taskStore';
import { addDays, srsToday } from '../lib/date';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('TodoMode Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockDecks: Deck[] = [
    {
      id: 'deck-ac116',
      name: 'AC116 Variance Analysis',
      cards: [],
      createdAt: 1000,
      updatedAt: 1000,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-11-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    },
  ];

  beforeEach(() => {
    const repo = createMemoryRepository();
    setRepository(repo);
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

  it('renders To-Do List without streak, shows notes/subtasks inline, and switches tabs cleanly', () => {
    const today = srsToday();
    addTask({
      title: 'Uni lecture review',
      details: 'Focus on variances chapter',
      space: 'uni',
      dueDate: today,
      subtasks: [{ title: 'Read slides' }],
      linkedDeckId: 'deck-ac116',
    });
    addTask({ title: 'Work shift prep', space: 'work', dueDate: addDays(today, 2) });
    addTask({ title: 'Personal groceries', space: 'personal', dueDate: today });
    upsertShift({ title: 'Code Ninjas', date: today, startTime: '16:00', endTime: '19:00' });

    const onOpenDeck = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(TodoMode, { decks: mockDecks, onOpenDeck }),
        ),
      );
    });

    expect(container.querySelector('h1')?.textContent).toBe('To-Do List');
    expect(container.querySelector('[data-testid="task-streak-pill"]')).toBeNull();
    expect(container.textContent).toContain('Code Ninjas');
    expect(container.textContent).toContain('Uni lecture review');
    expect(container.textContent).toContain('Focus on variances chapter');
    expect(container.textContent).toContain('Read slides');
    expect(container.textContent).toContain('Work shift prep');
    expect(container.textContent).toContain('Personal groceries');

    // Composer options start open by default
    expect(container.querySelector('[data-testid="composer-options"]')).not.toBeNull();

    // Switch to Work tab
    const workTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('Work'),
    ) as HTMLButtonElement;
    act(() => {
      workTab.click();
    });
    expect(container.textContent).toContain('Work shift prep');
    expect(container.textContent).not.toContain('Uni lecture review');
  });

  it('triggers onOpenSearch, supports click-to-rename, and opens Roundup via menu', () => {
    const today = srsToday();
    addTask({
      title: 'Revise AC116 variances',
      space: 'uni',
      dueDate: today,
      priority: 'high',
      subtasks: [{ title: 'Step 1' }],
      linkedDeckId: 'deck-ac116',
    });

    const onOpenDeck = vi.fn();
    const onOpenSearch = vi.fn();

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(TodoMode, { decks: mockDecks, onOpenDeck, onOpenSearch }),
        ),
      );
    });

    // Click directly on task title -> inline rename input opens
    const titleSpan = Array.from(container.querySelectorAll('span')).find(
      (el) => el.textContent === 'Revise AC116 variances',
    ) as HTMLSpanElement;
    act(() => {
      titleSpan.click();
    });
    expect(container.querySelector('input[aria-label="Edit task title"]')).not.toBeNull();

    // Click directly on subtask text -> inline rename input opens
    const subSpan = Array.from(container.querySelectorAll('span')).find(
      (el) => el.textContent === 'Step 1',
    ) as HTMLSpanElement;
    act(() => {
      subSpan.click();
    });
    expect(container.querySelector('input[aria-label="Edit subtask title"]')).not.toBeNull();

    // Search icon opens CommandPalette (Ctrl+K)
    const searchBtn = container.querySelector('button[aria-label="Open search"]') as HTMLButtonElement;
    act(() => {
      searchBtn.click();
    });
    expect(onOpenSearch).toHaveBeenCalledTimes(1);

    // Open More options -> Roundup
    const moreBtn = container.querySelector('button[aria-label="More options"]') as HTMLButtonElement;
    act(() => {
      moreBtn.click();
    });
    const roundupBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Roundup'),
    ) as HTMLButtonElement;
    act(() => {
      roundupBtn.click();
    });
    expect(document.body.textContent).toContain('Weekly Roundup');
  });

  it('keeps dateless tasks dateless, uses zero native selects, and shows Completed section', () => {
    const dateless = addTask({ title: 'Read chapter 4', space: 'uni' });
    expect(dateless.dueDate).toBeUndefined();
    expect(dateless.reminderMinutesBefore).toBeNull();

    const completedTask = addTask({ title: 'Finished lab', space: 'uni' });
    toggleTaskDone(completedTask.id, true);

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(TodoMode, { decks: mockDecks, onOpenDeck: vi.fn() }),
        ),
      );
    });

    expect(container.textContent).toContain('Read chapter 4');
    expect(container.querySelector('button[aria-label="Enable notifications"]')).toBeNull();

    const filterBtn = container.querySelector('button[aria-label="Toggle filters"]') as HTMLButtonElement;
    const optionsBtn = container.querySelector('button[aria-label="Task options"]') as HTMLButtonElement;
    act(() => {
      filterBtn.click();
      optionsBtn.click();
    });
    expect(container.querySelectorAll('select').length).toBe(0);

    const completedSection = container.querySelector('[data-testid="completed-tasks-section"]');
    expect(completedSection).not.toBeNull();
    expect(completedSection?.textContent).toContain('Completed (1)');
    expect(completedSection?.textContent).not.toContain('Finished lab');

    // Expanding Completed (1) reveals the completed task
    const toggleCompletedBtn = completedSection?.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
    expect(toggleCompletedBtn).not.toBeNull();
    act(() => {
      toggleCompletedBtn.click();
    });
    expect(completedSection?.textContent).toContain('Finished lab');

    const clearBtn = Array.from(completedSection?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('Clear'),
    ) as HTMLButtonElement;
    act(() => {
      clearBtn.click();
    });
    expect(loadTasks().some((t) => t.id === completedTask.id)).toBe(false);
  });

  it('gives urgent tasks a red outline and priority badge', () => {
    const urgentTask = addTask({ title: 'Submit assignment', priority: 'urgent' });
    const normalTask = addTask({ title: 'Read notes', priority: 'medium' });

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(TodoMode, { decks: mockDecks, onOpenDeck: vi.fn() }),
        ),
      );
    });

    const urgentRow = container.querySelector(`[data-testid="task-row-${urgentTask.id}"]`) as HTMLElement;
    const normalRow = container.querySelector(`[data-testid="task-row-${normalTask.id}"]`) as HTMLElement;

    expect(urgentRow.getAttribute('data-priority')).toBe('urgent');
    expect(urgentRow.className).toContain('border-rose-500/75');
    expect(urgentRow.className).toContain('ring-rose-500/40');
    expect(urgentRow.textContent).toContain('Urgent');

    expect(normalRow.getAttribute('data-priority')).toBe('medium');
    expect(normalRow.className).not.toContain('border-rose-500/75');
  });
});
