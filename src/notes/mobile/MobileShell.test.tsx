// @vitest-environment jsdom
// The phone reader used to open from React state only, so the Android back button left the
// PWA and the iOS edge swipe had nothing to pop. It now owns one history entry.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteNotebook, NotePage } from '../data/types';

function makePage(id: string, title: string, updatedWallMs: number): NotePage {
  return {
    id,
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title,
    strokes: [],
    textBoxes: [],
    printouts: [],
    updatedWallMs,
  } as unknown as NotePage;
}

const pages = [makePage('pg_a', 'Lecture 1', 3000), makePage('pg_b', 'Lecture 2', 2000)];
const markPageViewed = vi.fn();
const notesState = {
  activeNotebooks: [{ id: 'nb_1', title: 'AC113', coverColor: '#D97757' } as NoteNotebook],
  activePages: pages,
  recentPages: pages,
  openTodos: 0,
  markPageViewed,
  folders: [] as string[],
  syncStatus: { state: 'synced' },
  isAuthenticated: true,
};

vi.mock('../data/NotesContext', () => ({ useNotes: () => notesState }));
vi.mock('../hooks/useNotesAppearance', () => ({ useNotesAppearance: () => ({ isDark: false }) }));
vi.mock('../hooks/useNotesSearch', () => ({
  useNotesSearch: (q: string) => ({
    notebooks: [],
    pages: q.trim()
      ? [
          {
            pageId: 'pg_b',
            pageTitle: 'Lecture 2',
            notebookTitle: 'AC113',
            sectionTitle: 'Week 2',
            snippet: '…accruals and prepayments…',
            matchSource: 'typed',
          },
        ]
      : [],
  }),
}));
vi.mock('../components/NotesThemePicker', () => ({ NotesThemePicker: () => null }));
vi.mock('../components/PageThumbnail', () => ({ PageThumbnail: () => null }));
vi.mock('../data/idbStore', () => ({
  getNotebookLastPageId: vi.fn(() => null),
  setNotebookLastPageId: vi.fn(),
}));
vi.mock('./MobileReaderView', () => ({
  MobileReaderView: ({ pageId, onBack }: { pageId: string; onBack: () => void }) => (
    <div data-testid="mobile-reader-view" data-page-id={pageId}>
      <button type="button" data-testid="mobile-reader-back" onClick={onBack} />
    </div>
  ),
}));

import { MobileShell, READER_HISTORY_KEY } from './MobileShell';

describe('MobileShell', () => {
  let host: HTMLDivElement;
  let root: Root;
  let scrollTo: ReturnType<typeof vi.fn>;
  let pushSpy: ReturnType<typeof vi.spyOn>;
  let backSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.history.replaceState(null, '');
    scrollTo = vi.fn();
    Object.defineProperty(window, 'scrollTo', { configurable: true, value: scrollTo });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0, writable: true });
    pushSpy = vi.spyOn(window.history, 'pushState');
    // jsdom would traverse asynchronously; the tests deliver popstate themselves.
    backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    markPageViewed.mockClear();
  });

  const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function render() {
    act(() => root.render(<MobileShell onOpenSettings={() => {}} />));
  }

  function popTo(state: unknown) {
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state }));
    });
  }

  it('opening a page pushes exactly one history entry, even on a double tap', () => {
    render();
    const card = q('mobile-continue-reading')!;
    act(() => {
      card.click();
      card.click();
    });
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(window.history.state).toEqual({ [READER_HISTORY_KEY]: 'pg_a' });
    expect(q('mobile-reader-view')?.dataset.pageId).toBe('pg_a');
    expect(q('mobile-shell')).toBeNull();
    expect(markPageViewed).toHaveBeenCalledWith('pg_a');
  });

  it('the in-app back button goes back through history; popstate closes the reader', () => {
    render();
    (window as { scrollY: number }).scrollY = 480;
    act(() => q('mobile-continue-reading')!.click());
    act(() => q('mobile-reader-back')!.click());
    expect(backSpy).toHaveBeenCalledTimes(1);
    // Still open until the browser pops the entry.
    expect(q('mobile-reader-view')).not.toBeNull();

    window.history.replaceState(null, '');
    popTo(null);
    expect(q('mobile-reader-view')).toBeNull();
    expect(q('mobile-shell')).not.toBeNull();
    // Back on the list where the reader was opened from.
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
  });

  it('Android back / iOS swipe (popstate) closes it, and forward reopens it', () => {
    render();
    act(() => q('mobile-continue-reading')!.click());
    popTo(null);
    expect(q('mobile-reader-view')).toBeNull();

    popTo({ [READER_HISTORY_KEY]: 'pg_a' });
    expect(q('mobile-reader-view')?.dataset.pageId).toBe('pg_a');

    // A forward entry for a page that no longer exists does not open a reader.
    popTo(null);
    popTo({ [READER_HISTORY_KEY]: 'pg_deleted' });
    expect(q('mobile-reader-view')).toBeNull();
  });

  it('after a reload the reader reopens, and its back button closes it without leaving the app', () => {
    window.history.replaceState({ other: 1, [READER_HISTORY_KEY]: 'pg_b' }, '');
    render();
    expect(q('mobile-reader-view')?.dataset.pageId).toBe('pg_b');

    act(() => q('mobile-reader-back')!.click());
    // This document did not push that entry, so history.back() could leave or reload the app.
    expect(backSpy).not.toHaveBeenCalled();
    expect(q('mobile-reader-view')).toBeNull();
    expect(window.history.state).toEqual({ other: 1 });
  });

  it('drops a stale reader marker whose page is gone', () => {
    window.history.replaceState({ [READER_HISTORY_KEY]: 'pg_deleted' }, '');
    render();
    expect(q('mobile-reader-view')).toBeNull();
    expect(window.history.state).toEqual({});
  });

  it('marks the current tab, scrolls a new tab to the top, and re-tap scrolls to top', () => {
    render();
    expect(q('mobile-nav-desk')!.getAttribute('aria-current')).toBe('page');
    expect(q('mobile-nav-library')!.hasAttribute('aria-current')).toBe(false);

    act(() => q('mobile-nav-library')!.click());
    expect(q('mobile-nav-library')!.getAttribute('aria-current')).toBe('page');
    expect(q('mobile-nav-desk')!.hasAttribute('aria-current')).toBe(false);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    act(() => q('mobile-nav-library')!.click());
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('search uses a native search field and opens results in the reader', () => {
    render();
    act(() => q('mobile-nav-search')!.click());
    const input = q('mobile-search-input') as HTMLInputElement;
    expect(input.type).toBe('search');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
    expect(input.getAttribute('autocapitalize')).toBe('none');
    expect(input.getAttribute('autocorrect')).toBe('off');
    expect(input.className).toContain('text-base');

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(input, 'accruals');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const result = q('mobile-search-result-pg_b')!;
    expect(result.textContent).toContain('accruals and prepayments');
    act(() => result.click());
    expect(q('mobile-reader-view')?.dataset.pageId).toBe('pg_b');
  });

  it('pads the header, main and tab bar for landscape safe areas', () => {
    render();
    const safeX = 'pl-[max(1rem,env(safe-area-inset-left,0px))]';
    const header = q('mobile-shell-header')!;
    expect(header.className).toContain('sticky');
    expect(header.className).toContain(safeX);
    expect(host.querySelector('main')!.className).toContain(safeX);
    expect(host.querySelector('main')!.className).toContain('env(safe-area-inset-bottom');
    expect(q('mobile-bottom-nav')!.parentElement!.className).toContain(safeX);
    // overflow-x: hidden would make the root a scroll container and break sticky.
    expect(q('mobile-shell')!.className).toContain('overflow-x-clip');
    expect(q('mobile-shell')!.className).not.toContain('overflow-x-hidden');
  });
});
