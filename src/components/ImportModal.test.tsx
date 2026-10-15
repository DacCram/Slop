// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ImportModal } from './ImportModal';
import type { AppData } from '../types';
import { setRepository, getRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider, useStore } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { clearImportHistory } from '../lib/import';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ImportModal & Store addDeck Idempotency (Single Deck Creation on CSV Import)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const initialData: AppData = {
    version: 1,
    decks: [],
    folders: [
      {
        id: 'folder-ac116',
        name: 'AC116',
        color: 'indigo',
        deckIds: [],
        createdAt: '2026-10-01',
      },
    ],
    stats: { days: {} },
  };

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit(initialData);
    setRepository(memoryRepo);
    clearImportHistory();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
  });

  it('creates strictly 1 deck when importing CSV text and guards against double-click / concurrent commit', async () => {
    const onImported = vi.fn();
    const onClose = vi.fn();

    const csvSeed = {
      text: 'What is Audit Risk?,"The risk that the auditor expresses an inappropriate audit opinion."\nWhat is Materiality?,"Misstatements that could reasonably influence economic decisions."',
      fileName: 'AC116_Audit_Basics.csv',
      size: 185,
      nonce: 101,
    };

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(ImportModal, {
              open: true,
              onClose,
              seed: csvSeed,
              onPickFile: vi.fn(),
              onImported,
              defaultFolderId: 'folder-ac116',
            }),
          ),
        ),
      );
    });

    // Wait for async parser debounce (60ms) to finish
    await act(async () => {
      await new Promise((r) => setTimeout(r, 140));
    });

    const commitBtn = document.querySelector('[data-testid="import-commit-button"]') as HTMLButtonElement | null;
    expect(commitBtn).not.toBeNull();
    expect(commitBtn?.disabled).toBe(false);

    // Simulate rapid double-click on the import button
    await act(async () => {
      commitBtn?.click();
      commitBtn?.click();
    });

    const repoData = getRepository().getData();
    expect(repoData.decks).toHaveLength(1);
    expect(repoData.decks[0].name).toBe('AC116 Audit Basics');
    expect(repoData.decks[0].cards).toHaveLength(2);
    expect(onImported).toHaveBeenCalledTimes(1);
  });

  it('store.addDeck idempotency guard prevents duplicate deck creation on identical back-to-back calls', () => {
    let storeRef: ReturnType<typeof useStore> | null = null;
    function GrabStore() {
      storeRef = useStore();
      return null;
    }

    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(StoreProvider, null, createElement(GrabStore)),
        ),
      );
    });

    const cards = [
      { front: 'Dr Cash £500', back: 'Cr Sales £500', tags: [] },
      { front: 'What is ISA 315?', back: 'Identifying and assessing the risks of material misstatement', tags: [] },
    ];

    let deck1Id = '';
    let deck2Id = '';
    act(() => {
      const d1 = storeRef!.addDeck('ISA 315 Set', cards, 'Pasted Text', 'folder-ac116');
      const d2 = storeRef!.addDeck('ISA 315 Set', cards, 'Pasted Text', 'folder-ac116');
      deck1Id = d1.id;
      deck2Id = d2.id;
    });

    expect(deck1Id).toBe(deck2Id);
    const repoData = getRepository().getData();
    expect(repoData.decks).toHaveLength(1);
    expect(repoData.decks[0].cards).toHaveLength(2);
  });
});
