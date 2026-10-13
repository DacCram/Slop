// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect } from 'vitest';
import { FlipCard, FaceContent } from '../../src/components/FlipCard';
import * as fs from 'fs';
import * as path from 'path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SRS Flashcard: Drag Safety & Text Selection Bridge', () => {
  it('wraps card question and answer in [data-selectable-text="true"] with user-select: text', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        createElement(FlipCard, {
          flipped: false,
          front: createElement(FaceContent, {
            label: 'Question',
            text: 'What is EBITDA?',
            isAnswer: false,
          }),
          back: createElement(FaceContent, {
            label: 'Answer',
            text: 'Earnings Before Interest, Tax, Depreciation and Amortisation',
            isAnswer: true,
          }),
        }),
      );
    });

    const selectableEls = container.querySelectorAll('[data-selectable-text="true"]');
    expect(selectableEls.length).toBeGreaterThanOrEqual(1);

    const frontSelectable = selectableEls[0] as HTMLElement;
    expect(frontSelectable.style.userSelect).toBe('text');
    expect(frontSelectable.textContent).toContain('What is EBITDA?');

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('verifies GlobalReviewMode and ReviewMode source code implements text selection bridge and safety reset', () => {
    const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');
    const reviewPath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');

    const globalReviewCode = fs.readFileSync(globalReviewPath, 'utf8');
    const reviewCode = fs.readFileSync(reviewPath, 'utf8');

    // Both modes must check for [data-selectable-text="true"] on mouse pointer down
    expect(globalReviewCode).toContain('[data-selectable-text="true"]');
    expect(reviewCode).toContain('[data-selectable-text="true"]');

    // Both modes must use dragListener={false} and dragControls
    expect(globalReviewCode).toContain('dragListener={false}');
    expect(reviewCode).toContain('dragListener={false}');

    // Both modes must listen to window pointerup, pointercancel, blur, mouseup for guaranteed reset
    expect(globalReviewCode).toContain('window.addEventListener(\'pointerup\'');
    expect(globalReviewCode).toContain('window.addEventListener(\'pointercancel\'');
    expect(globalReviewCode).toContain('window.addEventListener(\'blur\'');

    expect(reviewCode).toContain('window.addEventListener(\'pointerup\'');
    expect(reviewCode).toContain('window.addEventListener(\'pointercancel\'');
    expect(reviewCode).toContain('window.addEventListener(\'blur\'');

    // Both modes must include the floating Copy text pill
    expect(globalReviewCode).toContain('Copy text');
    expect(globalReviewCode).toContain('Copied!');
    expect(reviewCode).toContain('Copy text');
    expect(reviewCode).toContain('Copied!');
  });

  it('guarantees zero em dashes and zero Command symbols in modified files', () => {
    const filesToCheck = [
      path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx'),
      path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'),
      path.resolve(__dirname, '../../src/components/FlipCard.tsx'),
    ];

    for (const filePath of filesToCheck) {
      const code = fs.readFileSync(filePath, 'utf8');
      expect(code, `Em dash found in ${filePath}`).not.toMatch(/[\u2014]/);
      expect(code, `Command symbol found in ${filePath}`).not.toContain('\u2318');
    }
  });
});
