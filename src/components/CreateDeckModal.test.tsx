// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateDeckModal } from './CreateDeckModal';
import { buildTestApkgArchive } from '../lib/import';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CreateDeckModal Anki .apkg Upload Support', () => {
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
    document.body.innerHTML = '';
  });

  it('uploads and parses an Anki .apkg file with optional scheduling toggle', async () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();

    const apkgBytes = buildTestApkgArchive({
      deckName: 'Corporate Finance::NPV & IRR',
      notes: [
        {
          id: 1,
          front: '<b>Net Present Value (NPV)</b> decision rule?[sound:npv.mp3]',
          back: 'Accept projects with NPV &gt; &pound;0.',
          tags: 'npv cap-budgeting',
        },
      ],
      cards: [
        { id: 50, nid: 1, type: 2, queue: 2, due: 10, ivl: 9, factor: 2450, reps: 3, lapses: 0 },
      ],
    });

    await act(async () => {
      root.render(
        createElement(CreateDeckModal, {
          open: true,
          folders: [],
          onClose,
          onCreate,
        }),
      );
    });

    const fileInput = document.querySelector('[data-testid="create-deck-file-input"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    const file = new File([apkgBytes.buffer as ArrayBuffer], 'NPV_IRR.apkg', {
      type: 'application/octet-stream',
    });

    await act(async () => {
      Object.defineProperty(fileInput!, 'files', { value: [file], configurable: true });
      fileInput!.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    });

    const schedCheckbox = document.querySelector(
      '[data-testid="create-deck-anki-scheduling-checkbox"]',
    ) as HTMLInputElement | null;
    expect(schedCheckbox).not.toBeNull();
    expect(schedCheckbox?.checked).toBe(false);

    const mediaNotice = document.querySelector('[data-testid="create-deck-skipped-media-notice"]');
    expect(mediaNotice).not.toBeNull();
    expect(mediaNotice?.textContent).toContain('1 media');

    // Submit deck creation
    const submitBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create Deck with 1 Card'),
    ) as HTMLButtonElement | undefined;
    expect(submitBtn).toBeDefined();

    await act(async () => {
      submitBtn?.click();
    });

    expect(onCreate).toHaveBeenCalledTimes(1);
    const [createdName, , , initialCards] = onCreate.mock.calls[0];
    expect(createdName).toBe('Corporate Finance - NPV & IRR');
    expect(initialCards).toHaveLength(1);
    expect(initialCards[0].front).toBe('Net Present Value (NPV) decision rule?');
    expect(initialCards[0].back).toBe('Accept projects with NPV > £0.');
  });
});
