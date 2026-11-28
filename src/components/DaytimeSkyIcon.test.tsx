// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { DaytimeSkyIcon, getSkyPhaseForHour } from './DaytimeSkyIcon';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DaytimeSkyIcon', () => {
  it('maps hours accurately across dawn, morning, noon, dusk, evening, and deep night', () => {
    expect(getSkyPhaseForHour(6)).toBe('dawn');
    expect(getSkyPhaseForHour(9)).toBe('morning');
    expect(getSkyPhaseForHour(13)).toBe('noon');
    expect(getSkyPhaseForHour(17)).toBe('dusk');
    expect(getSkyPhaseForHour(20)).toBe('evening');
    expect(getSkyPhaseForHour(23)).toBe('night');
    expect(getSkyPhaseForHour(2)).toBe('night');
  });

  it('stays locked to the live time-of-day phase on click (hover-animated only, not changeable)', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(createElement(DaytimeSkyIcon, { hour: 21 }));
      });

      const emblem = container.querySelector('[data-testid="daytime-sky-icon"]') as HTMLElement;
      expect(emblem.getAttribute('data-sky-phase')).toBe('evening');
      expect(emblem.className).toContain('sky-emblem');

      act(() => {
        emblem.click();
      });
      expect(emblem.getAttribute('data-sky-phase')).toBe('evening');
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });
});
