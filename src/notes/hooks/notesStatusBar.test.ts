// @vitest-environment jsdom
// setDocumentTopBarColor feeds --sn-statusbar-bg, which the standalone status-bar scrim
// (.sn-statusbar-scrim in notes.css) paints behind the translucent iOS clock. The editor calls
// it with the page surface; applying the app theme (e.g. when the editor unmounts) resets it.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyNotesTheme, setDocumentTopBarColor } from './notesTheme';

describe('status-bar colour (--sn-statusbar-bg)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('style');
    document.head.innerHTML =
      '<meta name="theme-color" content="#000000">' +
      '<meta name="apple-mobile-web-app-status-bar-style" content="default">';
  });

  it('mirrors the top-bar colour into --sn-statusbar-bg alongside theme-color', () => {
    setDocumentTopBarColor('  #FDFCF9 ', false);
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--sn-statusbar-bg')).toBe('#FDFCF9');
    expect(root.style.backgroundColor).not.toBe('');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#fdfcf9');
    expect(
      document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')!.getAttribute('content'),
    ).toBe('black-translucent');
    expect(root.dataset.statusBarInk).toBe('dark');
  });

  it('follows the editor surface and is reset by applying the app theme', () => {
    const root = document.documentElement;
    setDocumentTopBarColor('#1A1A19', true);
    expect(root.style.getPropertyValue('--sn-statusbar-bg')).toBe('#1A1A19');
    expect(root.dataset.statusBarInk).toBe('light');

    applyNotesTheme('sepia', 'terracotta', 'sans', 0);
    const afterTheme = root.style.getPropertyValue('--sn-statusbar-bg');
    expect(afterTheme).toMatch(/^#[0-9a-f]{6}$/);
    expect(afterTheme).not.toBe('#1A1A19');
    // The scrim colour is always the same colour as the html background behind it.
    const probe = document.createElement('div');
    probe.style.backgroundColor = afterTheme;
    expect(root.style.backgroundColor).toBe(probe.style.backgroundColor);
  });
});
