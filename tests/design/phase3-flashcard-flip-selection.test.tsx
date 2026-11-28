// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FlipCard, FaceContent } from '../../src/components/FlipCard';
import { toggleKeyTermHighlight, FormattedCardText } from '../../src/components/FormattedCardText';
import * as fs from 'fs';
import * as path from 'path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 3: Fast Flip, Intentional Selection, Key Term Bolding & Kbd Contrast', () => {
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

  describe('toggleKeyTermHighlight pure logic', () => {
    it('wraps an unbolded term in **...** markers', () => {
      const full = 'Depreciation is an expense representing cost allocation.';
      const res = toggleKeyTermHighlight(full, 'cost allocation');
      expect(res).toBe('Depreciation is an expense representing **cost allocation**.');
    });

    it('unwraps an already bolded term from **...** markers', () => {
      const full = 'Depreciation is an expense representing **cost allocation**.';
      const res = toggleKeyTermHighlight(full, 'cost allocation');
      expect(res).toBe('Depreciation is an expense representing cost allocation.');
    });

    it('unwraps when user selects the phrase including ** boundaries', () => {
      const full = 'The **matching principle** dictates expenses follow revenues.';
      const res = toggleKeyTermHighlight(full, '**matching principle**');
      expect(res).toBe('The matching principle dictates expenses follow revenues.');
    });

    it('handles empty or whitespace strings gracefully without altering text', () => {
      const full = 'Simple card text';
      expect(toggleKeyTermHighlight(full, '')).toBe(full);
      expect(toggleKeyTermHighlight(full, '   ')).toBe(full);
    });
  });

  describe('FlipCard rapid click vs drag interaction', () => {
    it('rapid clicks (<6px drag) trigger onFlip immediately and prevent detail > 1 default', () => {
      const onFlip = vi.fn();
      act(() => {
        root.render(
          createElement(FlipCard, {
            flipped: false,
            onFlip,
            front: createElement(FaceContent, { label: 'Term', text: 'Accrual Accounting' }),
            back: createElement(FaceContent, { label: 'Definition', text: 'Revenues recognized when earned' }),
          })
        );
      });

      const cardBtn = container.querySelector('[role="button"]') as HTMLElement;
      expect(cardBtn).not.toBeNull();

      // Test mouseDown event detail > 1
      const defaultPreventedEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 });
      act(() => {
        cardBtn.dispatchEvent(defaultPreventedEvent);
      });
      expect(defaultPreventedEvent.defaultPrevented).toBe(true);

      // Tap (< 6px drag)
      act(() => {
        cardBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
        cardBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 102, clientY: 101 }));
      });
      expect(onFlip).toHaveBeenCalledTimes(1);
    });

    it('intentional drag (>=6px) does NOT flip and displays floating toolbar', () => {
      const onFlip = vi.fn();
      const onToggleHighlight = vi.fn();

      act(() => {
        root.render(
          createElement(FlipCard, {
            flipped: false,
            onFlip,
            onToggleHighlight,
            front: createElement(FaceContent, { label: 'Term', text: 'Depreciation' }),
            back: createElement(FaceContent, { label: 'Def', text: 'Cost allocation' }),
          })
        );
      });

      const cardBtn = container.querySelector('[role="button"]') as HTMLElement;
      expect(cardBtn).not.toBeNull();

      // Mock window.getSelection to return "Depreciation"
      const originalGetSelection = window.getSelection;
      window.getSelection = () =>
        ({
          toString: () => 'Depreciation',
          removeAllRanges: vi.fn(),
        } as unknown as Selection);

      try {
        // Drag >= 6px
        act(() => {
          cardBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
          cardBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 120, clientY: 100 }));
        });

        // onFlip must NOT be called on intentional drag
        expect(onFlip).not.toHaveBeenCalled();

        // Floating pill toolbar should be visible
        expect(container.textContent).toContain('Highlight Key Term');
        expect(container.textContent).toContain('Copy');

        // Click Highlight Key Term button
        const highlightBtn = Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Highlight Key Term')
        );
        expect(highlightBtn).toBeDefined();

        act(() => {
          highlightBtn?.click();
        });

        expect(onToggleHighlight).toHaveBeenCalledWith('Depreciation');
      } finally {
        window.getSelection = originalGetSelection;
      }
    });
  });

  describe('Uniform Card Typography & Key Term Styling', () => {
    it('applies standardized clamp font scales and uniform font-normal', () => {
      // Short card (< 100 chars)
      act(() => {
        root.render(createElement(FormattedCardText, { text: 'What is EBITDA?' }));
      });
      const elShort = container.firstElementChild as HTMLElement;
      expect(elShort.className).toContain('text-[clamp(1.45rem,2.5vw,1.95rem)]');
      expect(elShort.className).toContain('font-normal');

      // Medium card (100-240 chars)
      const mediumText = 'A'.repeat(150);
      act(() => {
        root.render(createElement(FormattedCardText, { text: mediumText }));
      });
      const elMed = container.firstElementChild as HTMLElement;
      expect(elMed.className).toContain('text-[clamp(1.25rem,2.1vw,1.6rem)]');
      expect(elMed.className).toContain('font-normal');

      // Long card (> 240 chars)
      const longText = 'B'.repeat(300);
      act(() => {
        root.render(createElement(FormattedCardText, { text: longText }));
      });
      const elLong = container.firstElementChild as HTMLElement;
      expect(elLong.className).toContain('text-[clamp(1.08rem,1.6vw,1.32rem)]');
      expect(elLong.className).toContain('font-normal');
    });

    it('styles **bold terms** with high-polish contrast and decoration-[var(--accent)]/40', () => {
      act(() => {
        root.render(createElement(FormattedCardText, { text: 'Key is **materiality** in reporting.' }));
      });
      const strongEl = container.querySelector('strong');
      expect(strongEl).not.toBeNull();
      expect(strongEl?.className).toContain('font-semibold');
      expect(strongEl?.className).toContain('underline');
      expect(strongEl?.className).toContain('decoration-[var(--accent)]/40');
    });
  });

  describe('Kbd badge contrast', () => {
    it('verifies Space and navigation hint kbd badges have specular border-white/20 styling', () => {
      const flashcardPath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
      const reviewPath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');
      const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');

      const flashcardCode = fs.readFileSync(flashcardPath, 'utf8');
      const reviewCode = fs.readFileSync(reviewPath, 'utf8');
      const globalReviewCode = fs.readFileSync(globalReviewPath, 'utf8');

      expect(flashcardCode).toContain('border-white/20');
      expect(reviewCode).toContain('border-white/20');
      expect(globalReviewCode).toContain('border-white/20');
    });

    it('renders ONE button set for the visible face only without duplicate covered back-face buttons', () => {
      const flashcardPath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
      const flashcardCode = fs.readFileSync(flashcardPath, 'utf8');

      // Front FaceContent only renders tools when !flipped
      expect(flashcardCode).toContain('topRight={!flipped ? renderTools(backFirst && showingBack) : null}');
      // Back FaceContent only renders tools when flipped
      expect(flashcardCode).toContain('topRight={flipped ? renderTools(!backFirst && showingBack) : null}');
    });
  });
});
