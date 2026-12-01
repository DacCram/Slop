// @vitest-environment jsdom
// On phones the theme menu lives in the header's glass pill, whose backdrop-filter makes it
// the containing block for `position: fixed` children: the old popover and its backdrop were
// positioned and clipped by the pill. It is now a bottom sheet rendered into <body>.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppearanceProvider } from '../hooks/useNotesAppearance';
import { NotesThemePicker } from './NotesThemePicker';

function mockMatchMedia(phone: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query === '(max-width: 640px)' ? phone : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('NotesThemePicker', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    host.className = 'lg-pill';
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: undefined });
  });

  function renderPicker() {
    act(() =>
      root.render(
        <AppearanceProvider>
          <NotesThemePicker buttonClassName="lg-orb h-10 w-10" />
        </AppearanceProvider>,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>('[data-testid="btn-toggle-appearance"]')!;
    act(() => button.click());
    return button;
  }

  it('opens as a bottom sheet in <body> on phone widths and closes from the backdrop', () => {
    mockMatchMedia(true);
    const button = renderPicker();
    const sheetHost = document.querySelector<HTMLElement>('[data-testid="notes-theme-picker-sheet"]')!;
    expect(sheetHost).not.toBeNull();
    expect(host.contains(sheetHost)).toBe(false);
    expect(sheetHost.parentElement).toBe(document.body);
    expect(sheetHost.className).toContain('sn-sheet-host');
    // Without the sheet CSS it still clears the status bar.
    expect(sheetHost.className).toContain('env(safe-area-inset-top');

    const panel = document.querySelector<HTMLElement>('[data-testid="notes-theme-picker-popover"]')!;
    expect(sheetHost.contains(panel)).toBe(true);
    expect(panel.className).toContain('sn-sheet');
    expect(button.getAttribute('aria-expanded')).toBe('true');

    // Pressing inside the sheet does not count as an outside press.
    act(() => {
      panel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      panel.click();
    });
    expect(document.querySelector('[data-testid="notes-theme-picker-popover"]')).not.toBeNull();

    act(() => sheetHost.click());
    expect(document.querySelector('[data-testid="notes-theme-picker-sheet"]')).toBeNull();
  });

  it('stays an anchored popover beside the button on wider screens', () => {
    mockMatchMedia(false);
    renderPicker();
    expect(document.querySelector('[data-testid="notes-theme-picker-sheet"]')).toBeNull();
    const panel = host.querySelector<HTMLElement>('[data-testid="notes-theme-picker-popover"]')!;
    expect(panel).not.toBeNull();
    expect(panel.className).toContain('absolute');
    expect(panel.className).not.toContain('sn-sheet');
    expect(document.querySelectorAll('[data-testid="notes-theme-picker-popover"]')).toHaveLength(1);
  });
});
