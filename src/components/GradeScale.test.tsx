// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GradeScale } from './GradeScale';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function tap(el: Element, x = 0) {
  const opts = { bubbles: true, clientX: x, clientY: 10, button: 0 };
  el.dispatchEvent(new MouseEvent('pointerdown', opts));
  el.dispatchEvent(new MouseEvent('pointerup', opts));
}

describe('GradeScale two-step grading', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onRate = vi.fn();

  beforeEach(() => {
    onRate.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(GradeScale, {
          labels: { 1: '10m', 2: '1d', 3: '3d', 4: '8d' },
          previewFor: () => '3d',
          onRate,
        }),
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('first tap only picks; a second tap on the same spot rates', () => {
    const track = container.querySelector('[role="slider"]')!;
    act(() => tap(track));
    expect(onRate).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).toContain('Good');

    act(() => tap(track));
    expect(onRate).toHaveBeenCalledWith(3, undefined);
  });

  it('the confirm bubble also rates the pick', () => {
    const track = container.querySelector('[role="slider"]')!;
    act(() => tap(track));
    act(() => {
      (container.querySelector('[data-testid="grade-scale-confirm"]') as HTMLButtonElement).click();
    });
    expect(onRate).toHaveBeenCalledTimes(1);
  });
});
