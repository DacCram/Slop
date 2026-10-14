// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { applyTheme } from '../../src/lib/theme';

describe('Bug 2: iOS Standalone PWA Top Header & Status Bar Safe Clearance', () => {
  it('detects standalone mode and sets document.documentElement.dataset.standalone', () => {
    // Mock navigator.standalone as true (iOS standalone PWA)
    Object.defineProperty(window.navigator, 'standalone', {
      value: true,
      configurable: true,
    });

    applyTheme('dark', 'editorial', 'default');
    expect(document.documentElement.dataset.standalone).toBe('true');
  });

  it('defines --safe-top and --safe-bottom with standalone fallback rules in src/index.css', () => {
    const cssPath = path.resolve(__dirname, '../../src/index.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');

    expect(cssContent).toContain('--safe-top: env(safe-area-inset-top, 0px);');
    expect(cssContent).toContain('--safe-bottom: env(safe-area-inset-bottom, 0px);');
    expect(cssContent).toContain('@media (display-mode: standalone) and (max-width: 768px)');
    expect(cssContent).toContain(':root[data-standalone="true"]');
    expect(cssContent).toContain('max(env(safe-area-inset-top, 0px), 52px)');
    expect(cssContent).toContain('max(env(safe-area-inset-bottom, 0px), 24px)');
  });

  it('verifies index.html has inline script to set dataset.standalone before first paint', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    expect(html).toContain('document.documentElement.dataset.standalone = \'true\'');
    expect(html).toContain('display-mode: standalone');
  });

  it('verifies GlobalReviewMode uses var(--safe-top) and var(--safe-bottom) and renders header & folder toggle bar', () => {
    const filePath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');
    const code = fs.readFileSync(filePath, 'utf8');

    expect(code).toContain("style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)'");
    expect(code).toContain("style={{ paddingBottom: 'calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)'");
    // Main header and folder toggle bar both present
    expect(code).toContain('{renderFolderToggleBar()}');
  });

  it('verifies ReviewMode, FlashcardMode, MatchMode, and AppHeader use var(--safe-top)', () => {
    const appHeader = fs.readFileSync(path.resolve(__dirname, '../../src/components/AppHeader.tsx'), 'utf8');
    expect(appHeader).toContain('calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)');

    const reviewMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'), 'utf8');
    expect(reviewMode).toContain('calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)');
    expect(reviewMode).toContain('calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)');

    const flashcardMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx'), 'utf8');
    expect(flashcardMode).toContain('calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)');
    expect(flashcardMode).toContain('calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)');

    const matchMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/MatchMode.tsx'), 'utf8');
    expect(matchMode).toContain('calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)');
    expect(matchMode).toContain('calc(var(--safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)');
  });
});
