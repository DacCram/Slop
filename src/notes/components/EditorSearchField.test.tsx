// @vitest-environment jsdom
// The editor's integrated search field: find in the open document with a '3 of 17'
// stepper, contents, all-notes results and commands in one dropdown, and the
// Ctrl/Cmd+F hand-off from the app shell.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage, OutlineEntry } from '../data/types';
import type { PageTextIndex, PrintoutDocument } from '../docs/types';
import type { PlacedPageRect } from '../ink/coordinates';

const notesSearch = vi.fn((query: string, opts?: { enabled?: boolean }) => {
  if (opts?.enabled === false) return { notebooks: [], pages: [] };
  return {
    notebooks: [{ id: 'nb_ac113', title: 'AC113 Financial Reporting', coverColor: '#D97757' }],
    pages: query.trim()
      ? [
          {
            pageId: 'pg_other',
            pageTitle: 'Week 3 ledger',
            notebookTitle: 'AC113',
            sectionTitle: 'Week 3',
            snippet: 'the ledger balances',
            matchSource: 'printout',
          },
        ]
      : [],
  };
});
vi.mock('../hooks/useNotesSearch', () => ({
  useNotesSearch: (query: string, opts?: { enabled?: boolean }) => notesSearch(query, opts),
}));

const { EditorSearchField, EDITOR_SEARCH_EVENT, commandMatches, useEditorSearchOverlayShortcut } = await import(
  './EditorSearchField'
);

const PAGE_H = 1000;
const placed: PlacedPageRect[] = [0, 1, 2].map((i) => ({
  printoutId: 'pr1',
  pageIndex: i,
  x: 0,
  y: i * (PAGE_H + 36),
  width: 800,
  height: PAGE_H,
}));

const texts = ['Accruals and the ledger', 'Nothing here', 'Ledger close and ledger review'];
const doc: PrintoutDocument = {
  id: 'doc',
  name: 'doc.pdf',
  kind: 'pdf',
  pageCount: 3,
  getPageInfo: (index) => ({ index, width: 800, height: PAGE_H }),
  renderPage: async () => {},
  getPageTextIndex: (index) =>
    Promise.resolve<PageTextIndex>({
      text: texts[index],
      spans: [{ start: 0, end: texts[index].length, u: 0.1, v: 0.4, w: 0.8, h: 0.02 }],
    }),
};

const page: NotePage = {
  id: 'pg_find',
  notebookId: 'nb_ac113',
  sectionId: 'sec_1',
  title: 'Find',
  paperTemplate: 'lined',
  paperSize: 'continuous',
  paperOrientation: 'portrait',
  strokes: [],
  textBoxes: [],
  images: [],
  tables: [],
  audioClips: [],
  ocrText: '',
  versions: [],
  printouts: [{ id: 'pr1', blobId: 'b1', fileName: 'doc.pdf', kind: 'pdf', x: 0, y: 0, width: 800 }],
  tags: [],
  order: 0,
  createdAt: 1000,
  updatedAt: '0000000001000-0001-test',
  updatedWallMs: 1000,
};

const outline: OutlineEntry[] = [
  { id: 'o1', title: 'Chapter 1 Accruals', level: 1, pageNumber: 1, yOffset: 0, source: 'heading' },
  { id: 'o2', title: 'Ledger accounts', level: 2, pageNumber: 3, yOffset: 2100, source: 'heading' },
];

let host: HTMLDivElement;
let root: Root;
let wide = true;

function setWide(next: boolean) {
  wide = next;
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  wide = true;
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({
      matches: q.includes('min-width') ? wide : false,
      media: q,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })),
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  notesSearch.mockClear();
});

async function wait(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function q<T extends Element = HTMLElement>(sel: string): T | null {
  return document.querySelector<T>(sel);
}
const byTestId = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`);
const all = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`));

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function key(el: HTMLElement, k: string, init: KeyboardEventInit = {}) {
  let ev!: KeyboardEvent;
  act(() => {
    ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(ev);
  });
  return ev;
}

function mount(over: Partial<Parameters<typeof EditorSearchField>[0]> = {}) {
  const props = {
    variant: 'inline' as const,
    page,
    getPlacedPages: () => placed,
    getDocument: (id: string) => (id === 'pr1' ? doc : null),
    outline,
    onJumpToOutline: vi.fn(),
    commands: [
      { id: 'export-pdf', label: 'Export page as PDF', keywords: ['share', 'download'], run: vi.fn() },
      { id: 'dark', label: 'Dark paper', hint: 'D', keywords: ['night', 'theme'], run: vi.fn() },
    ],
    onHitsChange: vi.fn(),
    onJump: vi.fn(),
    onOpenPage: vi.fn(),
    onOpenNotebook: vi.fn(),
    onRequestClose: vi.fn(),
    ...over,
  };
  act(() => root.render(<EditorSearchField {...props} />));
  return props;
}

const input = () => byTestId<HTMLInputElement>('editor-search-input')!;

describe('commandMatches', () => {
  it('matches every query word against the label, hint and keywords', () => {
    const cmd = { id: 'x', label: 'Export page as PDF', keywords: ['share'], run() {} };
    expect(commandMatches(cmd, 'export pdf')).toBe(true);
    expect(commandMatches(cmd, 'share')).toBe(true);
    expect(commandMatches(cmd, 'export png')).toBe(false);
    expect(commandMatches(cmd, '')).toBe(true);
  });
});

describe('EditorSearchField (inline)', () => {
  it('is a native-feeling search input that does not zoom iOS', () => {
    mount();
    const el = input();
    expect(el.type).toBe('search');
    expect(el.getAttribute('enterkeyhint')).toBe('search');
    expect(el.getAttribute('autocapitalize')).toBe('none');
    expect(el.getAttribute('autocorrect')).toBe('off');
    expect(el.getAttribute('spellcheck')).toBe('false');
    expect(el.className).toContain('text-[16px]');
  });

  it('finds in the document, shows page chips and a counter, and steps with Enter', async () => {
    const props = mount();
    act(() => input().focus());
    typeInto(input(), 'ledger');
    await wait(260);

    expect(byTestId('editor-search-count')!.textContent).toBe('1 of 3');
    const rows = all('editor-search-hit');
    expect(rows.map((r) => r.querySelector('span')!.textContent)).toEqual(['p. 1', 'p. 3', 'p. 3']);
    expect(rows[0].querySelector('mark')!.textContent).toBe('ledger');
    expect(rows[0].getAttribute('data-current')).toBe('true');
    expect(props.onJump).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onJump).mock.calls[0][0].y).toBeCloseTo(0.4 * PAGE_H, 6);
    // The parent gets every hit plus the active index.
    const [hits, active] = vi.mocked(props.onHitsChange).mock.calls.at(-1)!;
    expect(hits).toHaveLength(3);
    expect(active).toBe(0);

    // Contents entries that match are offered too.
    expect(all('editor-search-outline').map((r) => r.textContent)).toEqual(['Ledger accountsp. 3']);

    key(input(), 'Enter');
    expect(byTestId('editor-search-count')!.textContent).toBe('2 of 3');
    expect(vi.mocked(props.onJump).mock.calls.at(-1)![0].y).toBeCloseTo(2 * (PAGE_H + 36) + 0.4 * PAGE_H, 6);
    // Enter closes the list so the match is visible.
    expect(byTestId('editor-search-dropdown')).toBeNull();
    key(input(), 'Enter', { shiftKey: true });
    key(input(), 'Enter', { shiftKey: true });
    expect(byTestId('editor-search-count')!.textContent).toBe('3 of 3');

    act(() => byTestId('editor-search-prev')!.click());
    expect(byTestId('editor-search-count')!.textContent).toBe('2 of 3');
    act(() => byTestId('editor-search-next')!.click());
    expect(byTestId('editor-search-count')!.textContent).toBe('3 of 3');
  });

  it('moves a selection with the arrow keys and runs it with Enter', async () => {
    const props = mount();
    act(() => input().focus());
    typeInto(input(), 'ledger');
    await wait(260);
    key(input(), 'ArrowDown');
    key(input(), 'ArrowDown');
    const selected = document.querySelector('[role="option"][aria-selected="true"]')!;
    expect(selected.getAttribute('data-testid')).toBe('editor-search-hit');
    expect(input().getAttribute('aria-activedescendant')).toBe(selected.id);
    key(input(), 'Enter');
    expect(byTestId('editor-search-count')!.textContent).toBe('2 of 3');

    // Commands are filtered by label and keywords.
    typeInto(input(), 'share');
    await wait(260);
    const cmd = byTestId('editor-search-command-export-pdf')!;
    expect(cmd).not.toBeNull();
    expect(byTestId('editor-search-command-dark')).toBeNull();
    act(() => cmd.click());
    expect(props.commands[0].run).toHaveBeenCalledTimes(1);
    // Running a command clears the field and leaves it.
    expect(input().value).toBe('');
    expect(document.activeElement).not.toBe(input());
  });

  it('shows the contents and commands for an empty query, and jumps to an outline entry', () => {
    const props = mount();
    act(() => input().focus());
    expect(all('editor-search-outline')).toHaveLength(2);
    expect(byTestId('editor-search-command-dark')).not.toBeNull();
    act(() => all('editor-search-outline')[1].click());
    expect(props.onJumpToOutline).toHaveBeenCalledWith(outline[1]);
  });

  it('searches all notes in the All notes scope and opens a page with the query kept', async () => {
    const props = mount();
    act(() => input().focus());
    typeInto(input(), 'ledger');
    await wait(260);
    act(() => byTestId('editor-search-scope-all')!.click());
    expect(notesSearch).toHaveBeenLastCalledWith('ledger', { enabled: true });
    // Three document hits fit; the rest sit behind "Show all".
    expect(all('editor-search-hit')).toHaveLength(3);
    const pageRow = byTestId('editor-search-page')!;
    expect(pageRow.querySelector('mark')!.textContent).toBe('ledger');
    expect(byTestId('editor-search-notebook')).not.toBeNull();
    act(() => pageRow.click());
    expect(props.onOpenPage).toHaveBeenCalledWith('pg_other');
    expect(input().value).toBe('ledger');
  });

  it('Esc clears, then leaves the field, and is not seen by the editor while consumed', async () => {
    const props = mount();
    const editorEsc = vi.fn();
    window.addEventListener('keydown', editorEsc);
    try {
      act(() => input().focus());
      typeInto(input(), 'ledger');
      await wait(260);
      key(input(), 'Escape');
      expect(input().value).toBe('');
      expect(vi.mocked(props.onHitsChange).mock.calls.at(-1)).toEqual([[], -1]);
      expect(document.activeElement).toBe(input());
      key(input(), 'Escape');
      expect(document.activeElement).not.toBe(input());
      expect(editorEsc).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', editorEsc);
    }
  });

  it('claims Ctrl/Cmd+F from the app shell only on wide screens', () => {
    mount();
    const fire = (scope: 'page' | 'all') => {
      const ev = new CustomEvent(EDITOR_SEARCH_EVENT, { cancelable: true, detail: { scope } });
      act(() => {
        window.dispatchEvent(ev);
      });
      return ev;
    };
    const ev = fire('all');
    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(byTestId('editor-search-scope-all')!.getAttribute('aria-checked')).toBe('true');

    act(() => input().blur());
    setWide(false);
    const narrow = fire('page');
    expect(narrow.defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(input());
  });

  it('closes the list and gives up focus when the canvas is touched', () => {
    mount();
    act(() => input().focus());
    expect(byTestId('editor-search-dropdown')).not.toBeNull();
    const canvas = document.createElement('div');
    document.body.appendChild(canvas);
    act(() => {
      canvas.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(byTestId('editor-search-dropdown')).toBeNull();
    expect(document.activeElement).not.toBe(input());
    canvas.remove();
  });
});

describe('EditorSearchField (overlay)', () => {
  it('focuses on mount, claims Ctrl/Cmd+F at any width, and Cancel closes it', async () => {
    setWide(false);
    const props = mount({ variant: 'overlay', autoFocus: true });
    expect(byTestId('editor-search-overlay')).not.toBeNull();
    expect(document.activeElement).toBe(input());
    // The empty overlay lists the contents straight away.
    expect(all('editor-search-outline')).toHaveLength(2);

    const ev = new CustomEvent(EDITOR_SEARCH_EVENT, { cancelable: true, detail: { scope: 'page' } });
    act(() => {
      window.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);

    typeInto(input(), 'ledger');
    await wait(260);
    // Tapping a hit jumps there and drops the keyboard.
    act(() => all('editor-search-hit')[2].click());
    expect(byTestId('editor-search-count')!.textContent).toBe('3 of 3');
    expect(document.activeElement).not.toBe(input());

    act(() => byTestId('editor-search-cancel')!.click());
    expect(props.onRequestClose).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onHitsChange).mock.calls.at(-1)).toEqual([[], -1]);
  });

  it('Esc on an empty overlay asks the parent to close', () => {
    const props = mount({ variant: 'overlay', autoFocus: true });
    key(input(), 'Escape');
    expect(props.onRequestClose).toHaveBeenCalledTimes(1);
  });
});

describe('useEditorSearchOverlayShortcut', () => {
  function Probe({ onOpen }: { onOpen: (scope: 'page' | 'all') => void }) {
    useEditorSearchOverlayShortcut(onOpen);
    return null;
  }

  it('opens the overlay for Ctrl/Cmd+F below 1024px and leaves wide screens to the inline field', () => {
    const onOpen = vi.fn();
    act(() => root.render(<Probe onOpen={onOpen} />));
    const fire = (scope: 'page' | 'all') => {
      const ev = new CustomEvent(EDITOR_SEARCH_EVENT, { cancelable: true, detail: { scope } });
      window.dispatchEvent(ev);
      return ev;
    };
    expect(fire('page').defaultPrevented).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    setWide(false);
    expect(fire('all').defaultPrevented).toBe(true);
    expect(onOpen).toHaveBeenCalledWith('all');
  });
});
