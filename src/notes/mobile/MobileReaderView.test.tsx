// @vitest-environment jsdom
// The phone reader's scroller never scrolled (the document did), so the header scrolled away,
// the saved position was overwritten with 0 on every unmount, and zooming jumped because
// nothing re-anchored the scroll offset. These tests pin the fixed layout and behaviour.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteNotebook, NotePage } from '../data/types';

const shareMock = {
  state: { phase: 'idle' as const },
  share: vi.fn(),
  prewarm: vi.fn(),
  shareNow: vi.fn(),
  download: vi.fn(),
  dismiss: vi.fn(),
  reset: vi.fn(),
};

const notesState: { activePages: NotePage[]; activeNotebooks: NoteNotebook[] } = {
  activePages: [],
  activeNotebooks: [],
};

vi.mock('../data/NotesContext', () => ({ useNotes: () => notesState }));
vi.mock('../hooks/useNotesAppearance', () => ({ useNotesAppearance: () => ({ isDark: false }) }));
vi.mock('../features/useSharePdf', () => ({ useSharePdf: () => shareMock }));
vi.mock('../components/SharePdfPopover', () => ({ SharePdfPopover: () => null }));
vi.mock('../data/idbStore', () => ({ loadBlobRecord: vi.fn(async () => null) }));
vi.mock('../docs/pdfDocument', () => ({ loadPdfFromBuffer: vi.fn(async () => null) }));
vi.mock('../docs/pptxDocument', () => ({ loadPptxFromBuffer: vi.fn(async () => null) }));
vi.mock('../docs/officeAndImageDocuments', () => ({
  loadDocxDocument: vi.fn(async () => null),
  loadXlsxDocument: vi.fn(async () => null),
}));
vi.mock('../ink/renderer', () => ({ drawStroke: vi.fn() }));

import { MobileReaderView } from './MobileReaderView';

const PAGE_ID = 'pg_reader';
const STORAGE_KEY = `slopnotes.mobileVp.${PAGE_ID}`;

function makePage(): NotePage {
  return {
    id: PAGE_ID,
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Week 3 notes',
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [{ id: 'tb_1', x: 0, y: 0, width: 300, height: 200, text: 'Depreciation' }],
    images: [],
    tables: [],
    audioClips: [],
    ocrText: '',
    versions: [],
    printouts: [],
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  } as unknown as NotePage;
}

/**
 * jsdom has no layout. This gives the scroller and the text block a simple geometry: the
 * scroller is 390x700 at y=100, and the block (366px wide, 3000px tall at zoom 1) sits 16px
 * below the scroller's top and 12px in from its left edge, scaling with the zoom.
 */
function installLayout(scroller: HTMLElement, content: HTMLElement) {
  let scrollTop = 0;
  let scrollLeft = 0;
  const zoomOf = () => parseFloat(content.style.width || '100') / 100;
  const blockW = () => 366 * zoomOf();
  const blockH = () => 3000 * zoomOf();
  const maxTop = () => Math.max(0, 16 + blockH() + 96 - 700);
  const maxLeft = () => Math.max(0, 24 + blockW() - 390);
  Object.defineProperties(scroller, {
    scrollTop: {
      configurable: true,
      get: () => scrollTop,
      set: (v: number) => {
        scrollTop = Math.min(maxTop(), Math.max(0, v));
      },
    },
    scrollLeft: {
      configurable: true,
      get: () => scrollLeft,
      set: (v: number) => {
        scrollLeft = Math.min(maxLeft(), Math.max(0, v));
      },
    },
    clientWidth: { configurable: true, get: () => 390 },
    clientHeight: { configurable: true, get: () => 700 },
    scrollWidth: { configurable: true, get: () => 24 + blockW() },
    scrollHeight: { configurable: true, get: () => 16 + blockH() + 96 },
  });
  scroller.getBoundingClientRect = () => new DOMRect(0, 100, 390, 700);
  const block = content.querySelector<HTMLElement>('[data-reader-block]')!;
  block.getBoundingClientRect = () =>
    new DOMRect(12 - scrollLeft, 100 + 16 - scrollTop, blockW(), blockH());
  /** The block-relative content point under a client point. */
  const contentPointAt = (clientX: number, clientY: number) => {
    const r = block.getBoundingClientRect();
    return { u: (clientX - r.left) / r.width, v: (clientY - r.top) / r.height };
  };
  return { contentPointAt };
}

function touchEvent(type: string, points: Array<{ x: number; y: number }>) {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', {
    value: points.map((p) => ({ clientX: p.x, clientY: p.y })),
  });
  return ev;
}

describe('MobileReaderView', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'Date',
      ],
    });
    window.localStorage.clear();
    notesState.activePages = [makePage()];
    notesState.activeNotebooks = [{ id: 'nb_1', title: 'AC113' } as unknown as NoteNotebook];
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => {
      root.render(<MobileReaderView pageId={PAGE_ID} onBack={() => {}} />);
    });
    const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return {
      q,
      view: q('mobile-reader-view')!,
      scroller: q('mobile-reader-scroller')!,
      content: q('mobile-reader-content')!,
    };
  }

  function saved() {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as { scrollTop: number; zoom: number }) : null;
  }

  it('uses a fixed-height root with an inner scroller, so the header never scrolls away', async () => {
    const { q, view, scroller } = await mount();
    const rootClasses = view.className.split(/\s+/);
    expect(rootClasses).toEqual(expect.arrayContaining(['h-[100dvh]', 'overflow-hidden', 'flex-col']));
    expect(rootClasses).not.toContain('min-h-[100dvh]');
    expect(rootClasses).not.toContain('overflow-x-hidden');

    const header = view.querySelector('header')!;
    expect(header.className).toContain('shrink-0');
    expect(header.className).not.toContain('sticky');
    expect(header.className).toContain('pl-[max(0.75rem,env(safe-area-inset-left))]');
    // Clears the status bar (and its scrim) itself rather than via a padding class that
    // overrode its own pt-3 in a browser tab.
    expect(header.className).toContain('env(safe-area-inset-top');
    expect(header.className).not.toContain('sn-safe-top');
    expect(header.contains(q('mobile-reader-back'))).toBe(true);
    expect(scroller.contains(header)).toBe(false);

    // The share status sits above the zoom pill, never on top of it.
    const shareStatus = q('mobile-reader-share-status')!;
    expect(shareStatus.className).toContain('bottom-[calc(72px+env(safe-area-inset-bottom,0px))]');

    expect(scroller.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['min-h-0', 'flex-1', 'overflow-auto']),
    );
    expect(scroller.className).toContain('env(safe-area-inset-bottom');

    // Floating controls are placed with offsets, never padded by the safe area.
    const pill = q('mobile-zoom-pill')!;
    expect(pill.className).toContain('sn-safe-float-br');
    expect(pill.className).not.toContain('sn-safe-bottom');
    expect(pill.contains(q('mobile-zoom-in'))).toBe(true);

    act(() => q('mobile-reading-mode-toggle')!.click());
    const exit = q('mobile-exit-reading-mode')!;
    expect(exit.className).toContain('sn-float-top');
    expect(exit.className).not.toContain('sn-safe-top');
    expect(view.querySelector('header')).toBeNull();
  });

  it('shares the page as a PDF: prewarm on pointerdown, share on click', async () => {
    const { q } = await mount();
    const orb = q('mobile-reader-share')!;
    expect(orb.getAttribute('aria-label')).toMatch(/share/i);
    act(() => {
      orb.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    act(() => orb.click());
    expect(shareMock.prewarm).toHaveBeenCalledTimes(1);
    expect(shareMock.share).toHaveBeenCalledTimes(1);
    const [pages, name] = shareMock.share.mock.calls[0];
    expect((pages as NotePage[]).map((p) => p.id)).toEqual([PAGE_ID]);
    expect(name).toBe('Week 3 notes');
  });

  it('restores the saved scroll position and never overwrites it with 0 on unmount', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ scrollTop: 640, zoom: 1 }));
    const { scroller, content } = await mount();
    installLayout(scroller, content);
    await act(async () => {
      vi.advanceTimersByTime(50); // restore runs in a frame
    });
    expect(scroller.scrollTop).toBe(640);
    act(() => root.unmount());
    expect(saved()?.scrollTop).toBe(640);
    root = createRoot(host);
  });

  it('keeps the saved position when the reader closes before anything scrolled', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ scrollTop: 640, zoom: 1.5 }));
    await mount();
    act(() => root.unmount());
    expect(saved()).toEqual({ scrollTop: 640, zoom: 1.5 });
    root = createRoot(host);
  });

  it('persists the scroll position (throttled) and keeps it after unmount', async () => {
    const { scroller, content } = await mount();
    installLayout(scroller, content);
    for (const top of [100, 180, 260]) {
      scroller.scrollTop = top;
      act(() => {
        scroller.dispatchEvent(new Event('scroll'));
      });
    }
    // Throttled: nothing written mid-scroll, the latest value once the timer fires.
    expect(saved()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(saved()).toEqual({ scrollTop: 260, zoom: 1 });

    scroller.scrollTop = 280;
    act(() => {
      scroller.dispatchEvent(new Event('scroll'));
    });
    act(() => root.unmount()); // flushes the pending write with the last value
    expect(saved()).toEqual({ scrollTop: 280, zoom: 1 });
    root = createRoot(host);
  });

  it('zoom buttons keep the content under the centre of the reader in place', async () => {
    const { q, scroller, content } = await mount();
    const layout = installLayout(scroller, content);
    scroller.scrollTop = 200;
    const centre = { x: 195, y: 100 + 350 };
    const before = layout.contentPointAt(centre.x, centre.y);

    act(() => q('mobile-zoom-in')!.click());
    expect(q('mobile-zoom-reset')!.textContent).toBe('125%');
    expect(content.style.width).toBe('125%');
    let after = layout.contentPointAt(centre.x, centre.y);
    expect(after.u).toBeCloseTo(before.u, 2);
    expect(after.v).toBeCloseTo(before.v, 2);
    expect(scroller.scrollTop).toBeGreaterThan(200);
    expect(scroller.scrollLeft).toBeGreaterThan(0);

    act(() => q('mobile-zoom-in')!.click());
    after = layout.contentPointAt(centre.x, centre.y);
    expect(after.v).toBeCloseTo(before.v, 2);

    act(() => q('mobile-zoom-out')!.click());
    after = layout.contentPointAt(centre.x, centre.y);
    expect(q('mobile-zoom-reset')!.textContent).toBe('125%');
    expect(after.v).toBeCloseTo(before.v, 2);

    // The zoom is saved with the (re-anchored) scroll position.
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(saved()).toEqual({ scrollTop: scroller.scrollTop, zoom: 1.25 });
  });

  it('double-tap zooms around the tapped point, and back out', async () => {
    const { q, scroller, content } = await mount();
    const layout = installLayout(scroller, content);
    scroller.scrollTop = 150;
    const tap = { x: 300, y: 520 };
    const before = layout.contentPointAt(tap.x, tap.y);

    const tapOnce = () => {
      act(() => {
        scroller.dispatchEvent(touchEvent('touchstart', [tap]));
        scroller.dispatchEvent(touchEvent('touchend', []));
      });
    };
    tapOnce();
    vi.advanceTimersByTime(120);
    let second: Event | null = null;
    act(() => {
      second = touchEvent('touchstart', [tap]);
      scroller.dispatchEvent(second);
    });
    expect((second as unknown as Event).defaultPrevented).toBe(true);
    expect(q('mobile-zoom-reset')!.textContent).toBe('175%');
    const after = layout.contentPointAt(tap.x, tap.y);
    expect(after.u).toBeCloseTo(before.u, 2);
    expect(after.v).toBeCloseTo(before.v, 2);

    act(() => {
      scroller.dispatchEvent(touchEvent('touchend', []));
    });
    vi.advanceTimersByTime(400);
    tapOnce();
    vi.advanceTimersByTime(100);
    act(() => {
      scroller.dispatchEvent(touchEvent('touchstart', [tap]));
    });
    expect(q('mobile-zoom-reset')!.textContent).toBe('100%');
  });

  it('pinch zooms around the midpoint between the fingers', async () => {
    const { q, scroller, content } = await mount();
    const layout = installLayout(scroller, content);
    scroller.scrollTop = 120;
    const mid = { x: 200, y: 400 };
    const before = layout.contentPointAt(mid.x, mid.y);

    act(() => {
      scroller.dispatchEvent(
        touchEvent('touchstart', [
          { x: 150, y: 400 },
          { x: 250, y: 400 },
        ]),
      );
    });
    let move: Event | null = null;
    act(() => {
      move = touchEvent('touchmove', [
        { x: 100, y: 400 },
        { x: 300, y: 400 },
      ]);
      scroller.dispatchEvent(move);
    });
    expect((move as unknown as Event).defaultPrevented).toBe(true);
    expect(q('mobile-zoom-reset')!.textContent).toBe('200%');
    const after = layout.contentPointAt(mid.x, mid.y);
    expect(after.u).toBeCloseTo(before.u, 2);
    expect(after.v).toBeCloseTo(before.v, 2);
  });
});
