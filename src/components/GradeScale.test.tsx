// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dueDayHint, GradeScale, gradeToPct, pctToGrade } from './GradeScale';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function pointer(type: string, x: number, pointerType = 'touch', y = 10) {
  const ev = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(ev, 'pointerType', { value: pointerType });
  Object.defineProperty(ev, 'pointerId', { value: 1 });
  return ev;
}

function tap(el: Element, x = 0, pointerType = 'touch') {
  el.dispatchEvent(pointer('pointerdown', x, pointerType));
  el.dispatchEvent(pointer('pointerup', x, pointerType));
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

  function setTrackRect(track: Element) {
    (track as HTMLElement).getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 60, right: 400, bottom: 60, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  }
  // Grade g sits at 12.5% + (g - 1) / 3 * 75% of the 400px track
  const xFor = (g: number) => (12.5 + ((g - 1) / 3) * 75) * 4;

  it('a tap on a preset grade rates straight away', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    act(() => tap(track, xFor(3)));
    expect(onRate).toHaveBeenCalledWith(3, undefined);
  });

  it('an in-between tap only picks; a second tap on the same spot rates it', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    act(() => tap(track, xFor(3.5)));
    expect(onRate).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).toMatch(/Easy|Good/);

    act(() => tap(track, xFor(3.5)));
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate.mock.calls[0][1]).toBeCloseTo(3.5, 1);
  });

  it('the Rate bubble also confirms an in-between pick', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    act(() => tap(track, xFor(2.5)));
    act(() => {
      (container.querySelector('[data-testid="grade-scale-confirm"]') as HTMLButtonElement).click();
    });
    expect(onRate).toHaveBeenCalledTimes(1);
  });

  it('with a mouse, hovering shows the time and a single click rates an in-between point', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    act(() => {
      track.dispatchEvent(pointer('pointermove', xFor(3.5), 'mouse'));
    });
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).toContain('3d');
    expect(onRate).not.toHaveBeenCalled();

    act(() => tap(track, xFor(3.5), 'mouse'));
    expect(onRate).toHaveBeenCalledTimes(1);
    expect(onRate.mock.calls[0][1]).toBeCloseTo(3.5, 1);
  });

  it('sliding the finger up off the track scrubs at a finer speed', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    // Start on Good, slide up 60px (half speed), then move 40px right: lands 20px right of Good
    act(() => track.dispatchEvent(pointer('pointerdown', xFor(3))));
    act(() => track.dispatchEvent(pointer('pointermove', xFor(3), 'touch', -60)));
    act(() => track.dispatchEvent(pointer('pointermove', xFor(3) + 40, 'touch', -60)));
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).toContain('Fine');
    act(() => track.dispatchEvent(pointer('pointerup', xFor(3) + 40, 'touch', -60)));
    expect(onRate).not.toHaveBeenCalled();
    act(() => (container.querySelector('[data-testid="grade-scale-confirm"]') as HTMLButtonElement).click());
    expect(onRate.mock.calls[0][1]).toBeCloseTo(pctToGrade((xFor(3) + 20) / 4), 2);
  });

  it('Escape cancels the hover preview and a pending pick', () => {
    const track = container.querySelector('[role="slider"]')!;
    setTrackRect(track);
    act(() => {
      track.dispatchEvent(pointer('pointermove', xFor(3.5), 'mouse'));
    });
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).toContain('3d');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).not.toContain('3d');

    // Still muted while the mouse stays on the slider
    act(() => {
      track.dispatchEvent(pointer('pointermove', xFor(3.4), 'mouse'));
    });
    expect(container.querySelector('[data-testid="grade-scale-confirm"]')?.textContent).not.toContain('3d');

    // A touch pick is also cancelled
    act(() => tap(track, xFor(2.5)));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    act(() => {
      (container.querySelector('[data-testid="grade-scale-confirm"]') as HTMLButtonElement).click();
    });
    expect(onRate).not.toHaveBeenCalled();
  });
});

describe('GradeScale position mapping', () => {
  it('is continuous and monotonic across the whole track (no jump at a detent edge)', () => {
    let prev = pctToGrade(0);
    for (let i = 1; i <= 1000; i++) {
      const g = pctToGrade(i / 10);
      expect(g).toBeGreaterThanOrEqual(prev);
      // 0.1% of track is well under a pixel on a phone; the grade may move at most ~0.02 per step
      expect(g - prev).toBeLessThanOrEqual(0.02);
      prev = g;
    }
  });

  it('whole grades have a small detent at their label, and positions round-trip', () => {
    expect(pctToGrade(gradeToPct(2))).toBe(2);
    expect(pctToGrade(gradeToPct(2) - 1)).toBe(2);
    expect(pctToGrade(gradeToPct(2) + 1)).toBe(2);
    for (const g of [1.25, 1.9, 2.5, 3.37, 3.99]) {
      expect(pctToGrade(gradeToPct(g))).toBeCloseTo(g, 2);
    }
  });
});

describe('dueDayHint', () => {
  const now = new Date(2026, 11, 3, 10, 0).getTime(); // Thu 3 Dec, 10:00
  const H = 3_600_000;
  it('stays quiet for same-day times', () => {
    expect(dueDayHint(now + 6 * H, now)).toBe('');
    expect(dueDayHint(null, now)).toBe('');
  });
  it('names tomorrow, then weekdays, then dates', () => {
    expect(dueDayHint(now + 24 * H, now)).toBe('Tmrw');
    expect(dueDayHint(now + 4 * 24 * H, now)).toBe(new Date(now + 4 * 24 * H).toLocaleDateString(undefined, { weekday: 'short' }));
    expect(dueDayHint(now + 16 * 24 * H, now)).toMatch(/19/);
  });
});
