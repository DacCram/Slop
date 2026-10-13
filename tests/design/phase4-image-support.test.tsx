// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FaceContent } from '../../src/components/FlipCard';
import { compressImageFile } from '../../src/lib/imageUpload';
import * as fs from 'fs';
import * as path from 'path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 4: Full Image Support in Both Editors & Card Faces + Deck Title Width', () => {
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

  describe('compressImageFile', () => {
    it('rejects files larger than 10MB upfront', async () => {
      const largeFile = new File(['x'.repeat(100)], 'huge.png', { type: 'image/png' });
      Object.defineProperty(largeFile, 'size', { value: 11 * 1024 * 1024 });

      await expect(compressImageFile(largeFile)).rejects.toThrow('Image file is too large (maximum 10MB allowed).');
    });

    it('rejects non-image files', async () => {
      const textFile = new File(['hello'], 'document.pdf', { type: 'application/pdf' });
      await expect(compressImageFile(textFile)).rejects.toThrow('Selected file is not an image.');
    });
  });

  describe('FaceContent Lightbox & Image Rendering', () => {
    it('renders image thumbnail when imageUrl is provided', () => {
      act(() => {
        root.render(
          createElement(FaceContent, {
            label: 'Question',
            text: 'What is EBITDA?',
            imageUrl: 'https://example.com/ebitda.png',
          }),
        );
      });

      const img = container.querySelector('img[alt="Card visual reference"]') as HTMLImageElement;
      expect(img).not.toBeNull();
      expect(img.src).toBe('https://example.com/ebitda.png');
      expect(img.className).toContain('cursor-zoom-in');
    });

    it('clicking image opens Lightbox modal and Escape closes it', () => {
      act(() => {
        root.render(
          createElement(FaceContent, {
            label: 'Question',
            text: 'What is EBITDA?',
            imageUrl: 'https://example.com/ebitda.png',
          }),
        );
      });

      const img = container.querySelector('img[alt="Card visual reference"]') as HTMLImageElement;
      expect(container.querySelector('[role="dialog"][aria-label="Image preview"]')).toBeNull();

      // Click image to open Lightbox
      act(() => {
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      const lightbox = container.querySelector('[role="dialog"][aria-label="Image preview"]');
      expect(lightbox).not.toBeNull();
      const fullImg = lightbox?.querySelector('img[alt="Full resolution visual reference"]') as HTMLImageElement;
      expect(fullImg).not.toBeNull();
      expect(fullImg.src).toBe('https://example.com/ebitda.png');

      // Press Escape to close
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      expect(container.querySelector('[role="dialog"][aria-label="Image preview"]')).toBeNull();
    });

    it('clicking the close button dismisses the Lightbox modal', () => {
      act(() => {
        root.render(
          createElement(FaceContent, {
            label: 'Question',
            text: 'What is EBITDA?',
            imageUrl: 'https://example.com/ebitda.png',
          }),
        );
      });

      const img = container.querySelector('img[alt="Card visual reference"]') as HTMLImageElement;
      act(() => {
        img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      const closeBtn = container.querySelector('button[aria-label="Close image preview"]') as HTMLButtonElement;
      expect(closeBtn).not.toBeNull();

      act(() => {
        closeBtn.click();
      });

      expect(container.querySelector('[role="dialog"][aria-label="Image preview"]')).toBeNull();
    });
  });

  describe('DeckEditorView & EditCardModal code invariants', () => {
    it('DeckEditorView title input has generous flexible width avoiding truncation', () => {
      const filePath = path.resolve(__dirname, '../../src/modes/DeckEditorView.tsx');
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain('min-w-[280px]');
      expect(content).toContain('sm:min-w-[360px]');
      expect(content).toContain('max-w-xl');
      expect(content).toContain('flex-1');
    });

    it('DeckEditorView supports card image thumbnails, inline upload, and paste handlers', () => {
      const filePath = path.resolve(__dirname, '../../src/modes/DeckEditorView.tsx');
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain('compressImageFile');
      expect(content).toContain('onUpdateImageUrl');
      expect(content).toContain('handlePasteImage');
      expect(content).toContain('handleKeyDownWithBold');
      expect(content).toContain('alt="Card reference"');
    });

    it('EditCardModal supports image compression, drag-and-drop, and paste', () => {
      const filePath = path.resolve(__dirname, '../../src/components/EditCardModal.tsx');
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain('compressImageFile');
      expect(content).toContain('onDrop');
      expect(content).toContain('onDragOver');
      expect(content).toContain('handleModalPaste');
    });

    it('Casual Mode invariants in FlashcardMode are preserved exactly', () => {
      const filePath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain('SWIPE_THRESHOLD_PX = 90');
      expect(content).toContain('FLIP_DURATION_MS = 120');
      expect(content).toContain('imageUrl={card.imageUrl}');
    });
  });
});
