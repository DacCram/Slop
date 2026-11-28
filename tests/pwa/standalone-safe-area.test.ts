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

  it('defines --safe-top and --safe-bottom with full-screen edge-to-edge rules in index.html and src/index.css', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const htmlContent = fs.readFileSync(htmlPath, 'utf8');
    expect(htmlContent).toContain('viewport-fit=cover');
    expect(htmlContent).toContain('name="theme-color"');
    expect(htmlContent).toContain('black-translucent');

    const cssPath = path.resolve(__dirname, '../../src/index.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');

    expect(cssContent).toContain('--safe-top: env(safe-area-inset-top, 0px);');
    expect(cssContent).toContain('--safe-bottom: env(safe-area-inset-bottom, 0px);');
    expect(cssContent).not.toContain('--safe-bottom: 0px;');
    expect(cssContent).not.toContain('-webkit-fill-available');
    expect(cssContent).toContain('padding-bottom: max(0.25rem, env(safe-area-inset-bottom, 0px));');
  });

  it('verifies index.html loads external CSP-safe pre-paint script to set dataset.standalone before first paint', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const initScriptPath = path.resolve(__dirname, '../../public/theme-init.js');
    const initScript = fs.readFileSync(initScriptPath, 'utf8');

    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(initScript).toContain("dataset.standalone = 'true'");
    expect(initScript).toContain('display-mode: standalone');
  });

  it('verifies GlobalReviewMode uses var(--safe-top) and var(--safe-bottom) and renders header & folder toggle bar', () => {
    const filePath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');
    const code = fs.readFileSync(filePath, 'utf8');

    expect(code).toContain("style={{ paddingTop: 'var(--safe-top, env(safe-area-inset-top, 0px))'");
    expect(code).toContain("style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.375rem)'");
    // Main header and folder toggle bar both present
    expect(code).toContain('{renderFolderToggleBar()}');
  });

  it('verifies ReviewMode, FlashcardMode, MatchMode, and AppHeader use tight var(--safe-top) without top blur', () => {
    const appHeader = fs.readFileSync(path.resolve(__dirname, '../../src/components/AppHeader.tsx'), 'utf8');
    expect(appHeader).toContain('var(--safe-top, env(safe-area-inset-top, 0px))');
    expect(appHeader).toContain('app-header-surface transition-colors duration-200');

    const reviewMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'), 'utf8');
    expect(reviewMode).toContain('var(--safe-top, env(safe-area-inset-top, 0px))');
    expect(reviewMode).toContain('calc(var(--safe-bottom, 0px) + 0.375rem)');

    const flashcardMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx'), 'utf8');
    expect(flashcardMode).toContain('var(--safe-top, env(safe-area-inset-top, 0px))');
    expect(flashcardMode).toContain('calc(var(--safe-bottom, 0px) + 0.375rem)');

    const matchMode = fs.readFileSync(path.resolve(__dirname, '../../src/modes/MatchMode.tsx'), 'utf8');
    expect(matchMode).toContain('var(--safe-top, env(safe-area-inset-top, 0px))');
    expect(matchMode).toContain('calc(var(--safe-bottom, 0px) + 0.375rem)');
  });
});
