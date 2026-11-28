// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormattedOptionText } from './FormattedOptionText';

describe('FormattedOptionText', () => {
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

  it('renders flat text without numbers simply', () => {
    act(() => {
      root.render(createElement(FormattedOptionText, { text: 'Assets = Liabilities + Equity' }));
    });
    expect(container.textContent).toBe('Assets = Liabilities + Equity');
    expect(container.querySelector('.space-y-2\\.5')).toBeNull();
  });

  it('breaks inline sequential numbered points into spaced blocks and preserves punctuation', () => {
    const text =
      '1. The agent can claim back his expenses from the principal; 2. The agent is assumed to have authority to deal with the goods and any third party purchasing them gets good title.';
    act(() => {
      root.render(createElement(FormattedOptionText, { text }));
    });

    const items = container.querySelectorAll('.flex.items-start');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('1.');
    expect(items[0].textContent).toContain('The agent can claim back his expenses from the principal;');
    expect(items[1].textContent).toContain('2.');
    expect(items[1].textContent).toContain('The agent is assumed to have authority');
  });

  it('handles parenthesized inline numbered points: 1) ... 2) ...', () => {
    const text = '1) First point; 2) Second point.';
    act(() => {
      root.render(createElement(FormattedOptionText, { text }));
    });
    const items = container.querySelectorAll('.flex.items-start');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('1.');
    expect(items[0].textContent).toContain('First point;');
    expect(items[1].textContent).toContain('2.');
    expect(items[1].textContent).toContain('Second point.');
  });

  it('handles newline separated numbered points', () => {
    const text = '1. First item\n2. Second item';
    act(() => {
      root.render(createElement(FormattedOptionText, { text }));
    });
    const items = container.querySelectorAll('.flex.items-start');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('First item');
    expect(items[1].textContent).toContain('Second item');
  });

  it('renders inline and multiline numbered markers as clean rail numerals without pill borders and keeps text wrappable', () => {
    const cases = [
      '1. First inline item; 2. Second inline item with SupercalifragilisticexpialidociousLongToken.',
      '1. First multiline item\n2. Second multiline item',
    ];

    for (const text of cases) {
      act(() => {
        root.render(createElement(FormattedOptionText, { text }));
      });

      const wrapper = container.firstElementChild;
      expect(wrapper?.classList.contains('space-y-1.5')).toBe(true);
      expect(wrapper?.classList.contains('space-y-2.5')).toBe(false);

      const items = container.querySelectorAll('.flex.items-start');
      expect(items).toHaveLength(2);

      items.forEach((row) => {
        const [marker, body] = row.querySelectorAll(':scope > span');
        expect(marker).toBeTruthy();
        expect(body).toBeTruthy();

        expect(marker.classList.contains('border')).toBe(false);
        expect(marker.classList.contains('rounded-md')).toBe(false);
        expect(marker.classList.contains('bg-[var(--surface-inset)]')).toBe(false);
        expect(marker.classList.contains('px-1.5')).toBe(false);
        expect(marker.classList.contains('py-0.5')).toBe(false);
        expect(marker.classList.contains('mt-0.5')).toBe(false);
        expect(marker.classList.contains('min-w-[1.25rem]')).toBe(true);
        expect(marker.classList.contains('text-right')).toBe(true);

        expect(body.classList.contains('min-w-0')).toBe(true);
        expect(body.classList.contains('break-words')).toBe(true);
      });
    }
  });

  it('applies min-w-0 and break-words to plain non-numbered lines in multiline options', () => {
    const text = 'Unnumbered summary line\n1. Numbered detail\nClosing unnumbered note';
    act(() => {
      root.render(createElement(FormattedOptionText, { text }));
    });

    const wrapper = container.firstElementChild;
    expect(wrapper?.classList.contains('space-y-1.5')).toBe(true);

    const children = Array.from(wrapper?.children ?? []);
    expect(children).toHaveLength(3);

    expect(children[0].classList.contains('min-w-0')).toBe(true);
    expect(children[0].classList.contains('break-words')).toBe(true);

    expect(children[1].classList.contains('flex')).toBe(true);
    expect(children[1].classList.contains('items-start')).toBe(true);

    expect(children[2].classList.contains('min-w-0')).toBe(true);
    expect(children[2].classList.contains('break-words')).toBe(true);
  });
});
