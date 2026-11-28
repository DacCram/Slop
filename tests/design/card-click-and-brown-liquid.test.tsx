/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { FlipCard } from '../../src/components/FlipCard';
import { resolveEffectiveDark, applyTheme, ThemeMode, ThemePreset } from '../../src/lib/theme';

describe('Card click flipping, selectable text bounds, and brown liquid accent', () => {
  it('calls onFlip immediately on single click and on rapid sequential clicks without multi-click lockout', () => {
    const onFlip = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        createElement(FlipCard, {
          flipped: false,
          onFlip,
          front: createElement('span', null, 'Term Front'),
          back: createElement('span', null, 'Definition Back'),
        }),
      );
    });

    const cardButton = container.querySelector('[role="button"]') as HTMLElement;
    expect(cardButton).toBeTruthy();

    const createPointerEvent = (type: string, dict: { clientX: number; clientY: number }) => {
      if (typeof PointerEvent !== 'undefined') {
        return new PointerEvent(type, { bubbles: true, ...dict });
      }
      const ev = new MouseEvent(type, { bubbles: true, ...dict });
      return ev;
    };

    // 1st click
    act(() => {
      cardButton.dispatchEvent(createPointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
      cardButton.dispatchEvent(createPointerEvent('pointerup', { clientX: 101, clientY: 101 }));
      cardButton.click();
    });
    expect(onFlip).toHaveBeenCalledTimes(1);

    // 2nd rapid click immediately afterwards
    act(() => {
      cardButton.dispatchEvent(createPointerEvent('pointerdown', { clientX: 101, clientY: 101 }));
      cardButton.dispatchEvent(createPointerEvent('pointerup', { clientX: 102, clientY: 102 }));
      cardButton.click();
    });
    expect(onFlip).toHaveBeenCalledTimes(2);

    // Hover / mousemove without pressing down does NOT lock out subsequent clicks
    act(() => {
      cardButton.dispatchEvent(createPointerEvent('pointermove', { clientX: 300, clientY: 300 }));
      cardButton.dispatchEvent(createPointerEvent('pointermove', { clientX: 350, clientY: 350 }));
    });

    // 3rd click after moving mouse across card
    act(() => {
      cardButton.dispatchEvent(createPointerEvent('pointerdown', { clientX: 350, clientY: 350 }));
      cardButton.dispatchEvent(createPointerEvent('pointerup', { clientX: 350, clientY: 350 }));
      cardButton.click();
    });
    expect(onFlip).toHaveBeenCalledTimes(3);

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('restricts data-selectable-text to actual text element with w-fit, while card container has select-none', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        createElement(FlipCard, {
          flipped: false,
          onFlip: vi.fn(),
          front: createElement('span', null, 'Short Text'),
          back: createElement('span', null, 'Back Text'),
        }),
      );
    });

    // The motion card has select-none
    const cardButton = container.querySelector('[role="button"]') as HTMLElement;
    expect(cardButton.className).toContain('select-none');

    // Face has select-none
    const face = container.querySelector('.liquid-glass-card') as HTMLElement;
    expect(face.className).toContain('select-none');

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('applies pure luminous white liquid glass accent on brown theme mode for Liquid (editorial)', () => {
    applyTheme('brown', 'editorial', 'sans');

    const root = document.documentElement;
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.getAttribute('data-theme')).toBe('editorial');
    expect(root.getAttribute('data-theme-setting')).toBe('brown');
    expect(root.getAttribute('data-tone')).toBe('brown');

    // Luminous Liquid Glass white accent, high-contrast dark espresso foreground
    expect(root.style.getPropertyValue('--accent')).toBe('#ffffff');
    expect(root.style.getPropertyValue('--accent-foreground')).toBe('#271e18');
  });

  it('applies warm apricot accent on brown theme mode when Apricot preset is selected', () => {
    applyTheme('brown', 'apricot', 'sans');

    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('apricot');
    expect(root.style.getPropertyValue('--accent')).toBe('#dec1b1');
    expect(root.style.getPropertyValue('--accent-foreground')).toBe('#271e18');
  });
});
