// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormattedCardText } from './FormattedCardText';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('FormattedCardText Cloze Deletion & Formatting', () => {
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

  it('renders prompt with cloze blank hidden as an accent pill', () => {
    act(() => {
      root.render(
        createElement(FormattedCardText, {
          text: 'The {{c1::mitochondria::organelle}} is the powerhouse of the cell.',
          isAnswer: false,
        }),
      );
    });

    expect(container.textContent).toContain('c1');
    expect(container.textContent).toContain('[...organelle]');
    expect(container.textContent).not.toContain('mitochondria');
  });

  it('renders revealed answer with cloze target text in emerald highlight', () => {
    act(() => {
      root.render(
        createElement(FormattedCardText, {
          text: 'The {{c1::mitochondria::organelle}} is the powerhouse of the cell.',
          isAnswer: true,
        }),
      );
    });

    expect(container.textContent).toContain('c1');
    expect(container.textContent).toContain('mitochondria');
    expect(container.textContent).not.toContain('[...organelle]');
  });

  it('supports cloze without hint', () => {
    act(() => {
      root.render(
        createElement(FormattedCardText, {
          text: 'Cost of Sales = Opening Inventory + {{c1::Purchases}} - Closing Inventory.',
          isAnswer: false,
        }),
      );
    });

    expect(container.textContent).toContain('[...]');
    expect(container.textContent).not.toContain('Purchases');
  });
});
