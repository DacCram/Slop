// Layout class contract for the Dashboard and Library views. These views have no render tests
// (they need the whole notes data layer), so this reads their source and pins the responsive
// decisions a refactor could silently undo: the centred search segment, the large-screen
// growth past 1600px, and safe-area-aware header offsets. Measured in a scratch build with
// headless Chrome at 560-2560px: search centred to 0px from lg, no horizontal overflow.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const VIEWS = path.resolve(process.cwd(), 'src/notes/views');
const dashboard = fs.readFileSync(path.join(VIEWS, 'DashboardView.tsx'), 'utf8');
const library = fs.readFileSync(path.join(VIEWS, 'LibraryView.tsx'), 'utf8');

/** className string of the first JSX element carrying `marker` (e.g. a data-testid). */
function classNameNear(src: string, marker: string): string {
  const at = src.indexOf(marker);
  expect(at, marker).toBeGreaterThanOrEqual(0);
  const tagStart = src.lastIndexOf('<', at);
  const tagEnd = src.indexOf('>', src.indexOf('className=', tagStart));
  const tag = src.slice(tagStart, tagEnd);
  const m = /className="([^"]*)"/.exec(tag);
  expect(m, `className for ${marker}`).not.toBeNull();
  return m![1];
}

const classes = (s: string) => s.split(/\s+/).filter(Boolean);
const count = (src: string, needle: string) => src.split(needle).length - 1;

describe('DashboardView layout contract', () => {
  it('centres the search segment with a 1fr | auto | 1fr grid from lg', () => {
    const search = classes(classNameNear(dashboard, 'data-testid="btn-dashboard-search"'));
    // A soft segment of the glass pill, not a frosted input nested inside it.
    expect(search).not.toContain('lg-input');
    expect(search).toEqual(expect.arrayContaining(['rounded-full', 'bg-[var(--sn-surface-soft)]', 'lg:justify-self-center']));
    // A fixed lg width is what lets the equal side columns centre it exactly.
    expect(search.some((c) => c.startsWith('lg:w-[clamp('))).toBe(true);
    // No 320px floor below lg: it pushed the right orbs out of the pill at 640-768px.
    expect(search).not.toContain('sm:min-w-[320px]');
    // Below sm (iPad Slide Over / narrow windows, which now get the dashboard rather than the
    // phone shell) search is a full-width second row with no 140px floor; the 140px floor
    // only applies from sm, where it fits beside the side groups (measured 560-2560px).
    expect(search).toEqual(expect.arrayContaining(['order-last', 'w-full', 'min-w-0', 'sm:order-none', 'sm:w-auto', 'sm:min-w-[140px]', 'sm:flex-1']));
    expect(search).not.toContain('min-w-[140px]');

    const pillStart = dashboard.lastIndexOf('lg-pill', dashboard.indexOf('btn-dashboard-search'));
    const pill = dashboard.slice(pillStart, dashboard.indexOf('"', pillStart));
    expect(classes(pill)).toEqual(
      expect.arrayContaining(['flex-wrap', 'rounded-[26px]', 'sm:flex-nowrap', 'sm:rounded-full', 'lg:grid', 'lg:grid-cols-[1fr_auto_1fr]']),
    );
    expect(dashboard).toContain('lg:justify-self-start');
    expect(dashboard).toContain('lg:justify-self-end');
    // At 320-399px the brand orb stays but the wordmark gives the four orbs their room.
    expect(classes(classNameNear(dashboard, 'data-testid="slopnotes-wordmark"'))).toEqual(
      expect.arrayContaining(['hidden', 'min-[400px]:inline']),
    );

    // The click handler and the shortcut hint stay.
    const btnStart = dashboard.indexOf('data-testid="btn-dashboard-search"');
    const btn = dashboard.slice(btnStart, dashboard.indexOf('</button>', btnStart));
    expect(btn).toContain('onClick={() => onOpenCommandPalette()}');
    expect(btn).toContain("formatShortcut('K')");
    expect(btn).toContain('<kbd');
  });

  it('grows past 1600px on large screens', () => {
    expect(count(dashboard, 'max-w-[1600px]')).toBe(2);
    expect(count(dashboard, 'min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]')).toBe(2);
    expect(dashboard).toContain('xl:grid-cols-4 2xl:grid-cols-5 min-[2300px]:grid-cols-6');
    expect(dashboard).toContain('xl:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]');
    expect(dashboard).toContain('min-[1800px]:grid-cols-[minmax(0,1fr)_480px]');
    expect(count(dashboard, 'min-[1800px]:col-span-1')).toBe(2);
    expect(classes(classNameNear(dashboard, 'data-testid="dashboard-utilities-popover"'))).toEqual(
      expect.arrayContaining(['w-72', 'xl:w-80']),
    );
  });

  it('clears the standalone status bar and never scrolls sideways', () => {
    const header = classes(classNameNear(dashboard, '<header'));
    expect(header).toContain('pt-[max(1rem,var(--sn-float-top))]');
    // .sn-safe-top/.sn-safe-x lose to Tailwind's sm:/lg: padding, so they must not be relied on.
    expect(header).not.toContain('sn-safe-top');
    expect(header).not.toContain('sn-safe-x');
    expect(classes(classNameNear(dashboard, 'data-testid="dashboard-view"'))).toContain('overflow-x-clip');
  });

  it('opens New Notebook as a bottom sheet on phone widths', () => {
    expect(dashboard).toContain('sn-sheet-host fixed inset-0');
    expect(dashboard).toContain('sn-sheet lg-surface-strong');
  });
});

describe('LibraryView layout contract', () => {
  it('grows past 1600px and adds columns on large screens', () => {
    expect(count(library, 'min-[1800px]:max-w-[1880px] min-[2300px]:max-w-[2240px]')).toBe(2);
    expect(count(library, '2xl:grid-cols-5 min-[2300px]:grid-cols-6')).toBe(2);
  });

  it('keeps the filter input wide on desktop and 16px on touch screens', () => {
    const input = classes(classNameNear(library, 'data-testid="library-search-input"'));
    expect(input).toEqual(expect.arrayContaining(['w-32', 'sm:w-52', 'lg:w-72', '[@media(pointer:coarse)]:text-[16px]']));
    expect(input).not.toContain('text-xs');
    // It fills its row in a narrow window and is the first thing to give way from sm.
    expect(input).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'sm:flex-initial']));
  });

  it('lays the header out in two rows below sm without duplicating visible controls', () => {
    const pillStart = library.lastIndexOf('lg-pill', library.indexOf('aria-label="Back to Notebooks"'));
    const pillCls = classes(library.slice(pillStart, library.indexOf('"', pillStart)));
    expect(pillCls).toEqual(expect.arrayContaining(['flex-wrap', 'rounded-[26px]', 'sm:flex-nowrap', 'sm:rounded-full']));
    // The grid/list toggle sits beside the title below sm and after the sort menu from sm:
    // two slots, exactly one of which is displayed at any width.
    expect(count(library, '{viewToggle}')).toBe(2);
    expect(library).toContain('<div className="sm:hidden">{viewToggle}</div>');
    expect(library).toContain('<div className="hidden shrink-0 sm:block">{viewToggle}</div>');
  });

  it('keeps the tab row on one line in narrow windows without making it a scroller', () => {
    // The tab button's className is a template literal, so match its static part directly.
    const tabAt = library.indexOf('data-testid={`library-tab-${t}`}');
    const tabCls = library.slice(tabAt, library.indexOf('${', library.indexOf('className={`', tabAt) + 12));
    expect(classes(tabCls)).toEqual(expect.arrayContaining(['whitespace-nowrap', 'px-2', 'min-[400px]:px-3', 'sm:px-4']));
    const tablist = classes(classNameNear(library, 'role="tablist"'));
    // LiquidIndicator insets its drop against the visible box, so a sideways-scrolling
    // tablist would squash the drop (measured: 10px wide at 320px).
    expect(tablist.some((c) => c.startsWith('overflow-x-'))).toBe(false);
  });

  it('uses the shared floating top offset for its sticky header', () => {
    const header = classes(classNameNear(library, '<header'));
    expect(header).toEqual(expect.arrayContaining(['sticky', 'top-0', 'pt-[max(1rem,var(--sn-float-top))]']));
    expect(header).not.toContain('sn-safe-top');
  });
});
