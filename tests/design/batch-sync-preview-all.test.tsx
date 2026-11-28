// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchSyncModal } from '../../src/components/BatchSyncModal';
import type { Deck } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('BatchSyncModal Preview All Cards', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockDeck: Deck = {
    id: 'deck-1',
    name: 'UK Corporate Law',
    folderId: 'folder-1',
    cards: [
      { id: 'c1', front: 'Q1', back: 'A1', difficulty: 'normal', history: [] },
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
    document.body.innerHTML = '';
  });

  it('renders all imported cards in preview without slicing to 5 or truncating', async () => {
    const onClose = vi.fn();
    const onApply = vi.fn();

    await act(async () => {
      root.render(
        createElement(BatchSyncModal, {
          open: true,
          deck: mockDeck,
          onClose,
          onApply,
        }),
      );
    });

    // Switch to paste tab
    const pasteTabBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Paste Text'),
    );
    expect(pasteTabBtn).toBeDefined();

    await act(async () => {
      pasteTabBtn?.click();
    });

    const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();

    // 8 cards pasted
    const csvContent = Array.from({ length: 8 }, (_, i) => `Question ${i + 1},"Answer ${i + 1}"`).join('\n');

    await act(async () => {
      // Simulate input event
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      nativeInputValueSetter?.call(textarea, csvContent);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Verify all 8 rows appear in the preview
    const previewRows = document.querySelectorAll(
      '.max-h-60 div.flex.items-start',
    );
    expect(previewRows.length).toBe(8);

    // Verify "...and X more cards" is not present
    expect(document.body.textContent).not.toContain('more cards');
  });
});
