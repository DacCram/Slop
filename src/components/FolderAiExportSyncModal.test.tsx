// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderAiExportSyncModal } from './FolderAiExportSyncModal';
import { FolderModal } from './FolderModal';
import type { AppData, Deck, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('FolderAiExportSyncModal', () => {
  let container: HTMLDivElement;
  let root: Root;

  const deck1: Deck = {
    id: 'deck-1',
    name: 'Week 1',
    folderId: 'folder-ac116',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: '2026-11-21', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c-learned',
        front: 'Accrual Basis',
        back: 'Old definition',
        reps: 6,
        interval: 21,
        easeFactor: 2.5,
        dueDate: '2026-12-12',
        state: 'review',
        lapses: 0,
        fsrs: {
          stability: 24.5,
          difficulty: 4.2,
          state: 'Review',
          lapses: 0,
          reps: 6,
          due: 1797033600000,
          scheduledDays: 21,
        },
      },
      {
        id: 'c-new',
        front: 'Drop Me',
        back: 'Unused card',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-11-21',
        state: 'new',
      },
    ],
  };

  let repo: ReturnType<typeof createMemoryRepository>;

  beforeEach(() => {
    const initialData: AppData = {
      version: 1,
      decks: [deck1],
      folders: [{ id: 'folder-ac116', name: 'AC116', deckIds: ['deck-1'], createdAt: '2026-01-01' }],
      stats: { days: {} },
    };
    repo = createMemoryRepository(initialData);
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
    vi.restoreAllMocks();
  });

  it('exports folder CSV and applies AI edits/additions/removals without altering learned card SRS progress', async () => {
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FolderAiExportSyncModal, {
              open: true,
              onClose,
              folderId: 'folder-ac116',
              folderName: 'AC116',
              decks: [deck1],
            }),
          ),
        ),
      );
    });

    // Export tab shows download & copy prompt buttons
    expect(document.querySelector('[data-testid="folder-ai-download-csv-btn"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="folder-ai-copy-prompt-btn"]')).not.toBeNull();

    // Switch to Import tab
    const importTab = document.querySelector('[data-testid="folder-ai-tab-import"]') as HTMLButtonElement;
    await act(async () => {
      importTab.click();
    });

    const textarea = document.querySelector('[data-testid="folder-ai-paste-input"]') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();

    const aiResponse = [
      'card_id,deck,front,back,tags',
      'c-learned,Week 1,Accrual Basis of Accounting,"Recognize revenues when earned, not when cash is received.",core',
      ',Week 1,Going Concern,"Assumes the business will continue operating for the foreseeable future.",core',
    ].join('\n');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, aiResponse);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Enable removeMissing (c-new should be removed while c-learned keeps progress)
    const removeCheckbox = document.querySelector(
      '[data-testid="folder-ai-remove-missing-checkbox"]',
    ) as HTMLInputElement;
    await act(async () => {
      removeCheckbox.click();
    });

    const preview = document.querySelector('[data-testid="folder-ai-diff-preview"]');
    expect(preview?.textContent).toContain('+1');
    expect(preview?.textContent).toContain('~1');
    expect(preview?.textContent).toContain('-1');

    // Apply changes
    const applyBtn = document.querySelector('[data-testid="folder-ai-apply-btn"]') as HTMLButtonElement;
    await act(async () => {
      applyBtn.click();
    });

    const updatedDeck = repo.getData().decks.find((d) => d.id === 'deck-1')!;
    expect(updatedDeck.cards).toHaveLength(2);

    const updatedLearned = updatedDeck.cards.find((c) => c.id === 'c-learned')!;
    expect(updatedLearned.front).toBe('Accrual Basis of Accounting');
    expect(updatedLearned.back).toContain('Recognize revenues when earned');
    expect(updatedLearned.reps).toBe(6);
    expect(updatedLearned.interval).toBe(21);
    expect(updatedLearned.dueDate).toBe('2026-12-12');
    expect(updatedLearned.fsrs?.stability).toBe(24.5);

    expect(updatedDeck.cards.some((c) => c.front === 'Going Concern')).toBe(true);
    expect(updatedDeck.cards.some((c) => c.id === 'c-new')).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows all proposed additions in full and lets the user toggle each item before applying', async () => {
    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FolderAiExportSyncModal, {
              open: true,
              onClose: () => {},
              folderId: 'folder-ac116',
              folderName: 'AC116',
              decks: [deck1],
            }),
          ),
        ),
      );
    });

    const importTab = document.querySelector('[data-testid="folder-ai-tab-import"]') as HTMLButtonElement;
    await act(async () => {
      importTab.click();
    });

    const textarea = document.querySelector('[data-testid="folder-ai-paste-input"]') as HTMLTextAreaElement;
    const rows = Array.from({ length: 8 }, (_, idx) =>
      `,Week 1,Added Question ${idx + 1},"Full Answer Detail ${idx + 1}",core`,
    );
    const aiResponse = ['card_id,deck,front,back,tags,hidden', ...rows].join('\n');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, aiResponse);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // All 8 additions (beyond old limit of 6) and their full answers are rendered
    const list = document.querySelector('[data-testid="folder-ai-changes-list"]');
    expect(list?.textContent).toContain('Added Question 8');
    expect(list?.textContent).toContain('Full Answer Detail 8');

    // Uncheck the 2nd addition (`add:1`)
    const cbSecond = document.querySelector('[data-testid="folder-ai-item-checkbox-add:1"]') as HTMLInputElement;
    expect(cbSecond.checked).toBe(true);
    await act(async () => {
      cbSecond.click();
    });
    expect(cbSecond.checked).toBe(false);

    // Apply only the 7 checked additions
    const applyBtn = document.querySelector('[data-testid="folder-ai-apply-btn"]') as HTMLButtonElement;
    await act(async () => {
      applyBtn.click();
    });

    const updatedDeck = repo.getData().decks.find((d) => d.id === 'deck-1')!;
    expect(updatedDeck.cards.some((c) => c.front === 'Added Question 1')).toBe(true);
    expect(updatedDeck.cards.some((c) => c.front === 'Added Question 2')).toBe(false);
    expect(updatedDeck.cards.some((c) => c.front === 'Added Question 8')).toBe(true);
  });

  it('imports unselected cards as hidden when folder-ai-unselected-as-hidden-toggle is enabled', async () => {
    await act(async () => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(FolderAiExportSyncModal, {
              open: true,
              onClose: () => {},
              folderId: 'folder-ac116',
              folderName: 'AC116',
              decks: [deck1],
            }),
          ),
        ),
      );
    });

    const importTab = document.querySelector('[data-testid="folder-ai-tab-import"]') as HTMLButtonElement;
    await act(async () => {
      importTab.click();
    });

    const textarea = document.querySelector('[data-testid="folder-ai-paste-input"]') as HTMLTextAreaElement;
    const aiResponse = [
      'card_id,deck,front,back,tags,hidden',
      ',Week 1,Checked Active Card,"Active answer",core,',
      ',Week 1,Unchecked Hidden Card,"Should become hidden",core,',
    ].join('\n');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, aiResponse);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Uncheck the 2nd addition (`add:1`)
    const cbSecond = document.querySelector('[data-testid="folder-ai-item-checkbox-add:1"]') as HTMLInputElement;
    await act(async () => {
      cbSecond.click();
    });
    expect(cbSecond.checked).toBe(false);

    // Enable "Import unselected cards as Hidden"
    const unselectedHiddenToggle = document.querySelector(
      '[data-testid="folder-ai-unselected-as-hidden-toggle"]',
    ) as HTMLInputElement;
    expect(unselectedHiddenToggle).not.toBeNull();
    await act(async () => {
      unselectedHiddenToggle.click();
    });
    expect(unselectedHiddenToggle.checked).toBe(true);

    // Verify ADD AS HIDDEN badge is shown for the unchecked card
    const hiddenBadge = document.querySelector('[data-testid="folder-ai-item-hidden-badge-add:1"]');
    expect(hiddenBadge?.textContent).toContain('ADD AS HIDDEN');

    // Apply changes
    const applyBtn = document.querySelector('[data-testid="folder-ai-apply-btn"]') as HTMLButtonElement;
    expect(applyBtn.textContent).toContain('1 unselected as Hidden');
    await act(async () => {
      applyBtn.click();
    });

    const updatedDeck = repo.getData().decks.find((d) => d.id === 'deck-1')!;
    const checkedCard = updatedDeck.cards.find((c) => c.front === 'Checked Active Card')!;
    const uncheckedCard = updatedDeck.cards.find((c) => c.front === 'Unchecked Hidden Card')!;

    expect(checkedCard).toBeDefined();
    expect(Boolean(checkedCard.hidden)).toBe(false);

    expect(uncheckedCard).toBeDefined();
    expect(uncheckedCard.hidden).toBe(true);
  });

  it('renders folder-modal-export-csv-btn directly in FolderModal without needing a More options toggle', async () => {
    const folder: Folder = {
      id: 'folder-ac116',
      name: 'AC116',
      deckIds: ['deck-1'],
      createdAt: '2026-01-01',
    };
    const onOpenAiExport = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        createElement(FolderModal, {
          open: true,
          folder,
          onClose,
          onSave: () => {},
          onOpenAiExport,
        }),
      );
    });

    expect(document.querySelector('[data-testid="folder-modal-advanced-toggle"]')).toBeNull();
    const exportBtn = document.querySelector('[data-testid="folder-modal-export-csv-btn"]') as HTMLButtonElement;
    expect(exportBtn).not.toBeNull();

    await act(async () => {
      exportBtn.click();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenAiExport).toHaveBeenCalledWith(folder);
  });
});
