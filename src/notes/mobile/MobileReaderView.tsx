import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Plus,
  Share,
  Sun,
  WifiOff,
} from 'lucide-react';
import { SharePdfPopover } from '../components/SharePdfPopover';
import { useNotes } from '../data/NotesContext';
import { loadBlobRecord } from '../data/idbStore';
import { loadDocxDocument, loadXlsxDocument } from '../docs/officeAndImageDocuments';
import { loadPdfFromBuffer } from '../docs/pdfDocument';
import { loadPptxFromBuffer } from '../docs/pptxDocument';
import type { PrintoutDocument } from '../docs/types';
import { useSharePdf } from '../features/useSharePdf';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { drawStroke } from '../ink/renderer';
import type { InkStroke } from '../ink/types';

interface MobileReaderViewProps {
  pageId: string;
  onBack: () => void;
}

const MIN_READER_ZOOM = 1;
const MAX_READER_ZOOM = 2.5;
const READER_ZOOM_STEP = 0.25;
const DOUBLE_TAP_ZOOM = 1.75;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP_PX = 32;
const TAP_MOVE_SLOP_PX = 10;
const PERSIST_THROTTLE_MS = 250;

/** Horizontal safe-area padding, so landscape content clears the notch / Dynamic Island. */
const SAFE_X = 'pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]';

function clampReaderZoom(z: number): number {
  if (!Number.isFinite(z)) return MIN_READER_ZOOM;
  return Math.min(MAX_READER_ZOOM, Math.max(MIN_READER_ZOOM, Number(z.toFixed(2))));
}

function viewportStorageKey(pageId: string): string {
  return `slopnotes.mobileVp.${pageId}`;
}

interface SavedReaderViewport {
  scrollTop: number;
  zoom: number;
}

function readSavedViewport(pageId: string): SavedReaderViewport {
  try {
    const raw = window.localStorage.getItem(viewportStorageKey(pageId));
    if (raw) {
      const parsed = JSON.parse(raw) as { scrollTop?: unknown; zoom?: unknown };
      return {
        scrollTop:
          typeof parsed.scrollTop === 'number' && Number.isFinite(parsed.scrollTop) && parsed.scrollTop > 0
            ? parsed.scrollTop
            : 0,
        zoom: typeof parsed.zoom === 'number' ? clampReaderZoom(parsed.zoom) : MIN_READER_ZOOM,
      };
    }
  } catch {
    /* ignore */
  }
  return { scrollTop: 0, zoom: MIN_READER_ZOOM };
}

/**
 * A point in the content that should stay put across a zoom change. It is held relative to
 * the block (text box, ink preview or printout page) under the point, because the gaps and
 * padding between blocks do not scale with zoom. The scroll-size fractions are a fallback for
 * points that are not over any block.
 */
interface ZoomAnchor {
  block: HTMLElement | null;
  rx: number;
  ry: number;
  fx: number;
  fy: number;
  /** Where the point should land, relative to the scroller's visible top-left corner. */
  ax: number;
  ay: number;
}

function captureZoomAnchor(scroller: HTMLElement, ax: number, ay: number): ZoomAnchor {
  const sr = scroller.getBoundingClientRect();
  const px = sr.left + ax;
  const py = sr.top + ay;
  let block: HTMLElement | null = null;
  let rx = 0;
  let ry = 0;
  let best = Number.POSITIVE_INFINITY;
  const blocks = scroller.querySelectorAll<HTMLElement>('[data-reader-block]');
  for (const el of Array.from(blocks)) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const dist = py < r.top ? r.top - py : py > r.bottom ? py - r.bottom : 0;
    if (dist < best) {
      best = dist;
      block = el;
      rx = (px - r.left) / r.width;
      ry = (py - r.top) / r.height;
      if (dist === 0) break;
    } else if (r.top > py) {
      break; // blocks run top to bottom; nothing further down is closer
    }
  }
  return {
    block,
    rx,
    ry,
    fx: (scroller.scrollLeft + ax) / Math.max(1, scroller.scrollWidth),
    fy: (scroller.scrollTop + ay) / Math.max(1, scroller.scrollHeight),
    ax,
    ay,
  };
}

/** Scrolls so the anchored content point sits at (ax, ay) again after a layout change. */
function applyZoomAnchor(scroller: HTMLElement, a: ZoomAnchor): void {
  let cx: number;
  let cy: number;
  if (a.block && a.block.isConnected) {
    const sr = scroller.getBoundingClientRect();
    const r = a.block.getBoundingClientRect();
    cx = r.left - sr.left + scroller.scrollLeft + a.rx * r.width;
    cy = r.top - sr.top + scroller.scrollTop + a.ry * r.height;
  } else {
    cx = a.fx * scroller.scrollWidth;
    cy = a.fy * scroller.scrollHeight;
  }
  scroller.scrollLeft = Math.max(0, Math.round(cx - a.ax));
  scroller.scrollTop = Math.max(0, Math.round(cy - a.ay));
}

function MobilePrintoutTile({
  doc,
  pageIdx,
  label,
  total,
  darkPaper,
}: {
  doc: PrintoutDocument;
  pageIdx: number;
  label: string;
  total: number;
  darkPaper: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const info = doc.getPageInfo(pageIdx);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { rootMargin: '420px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (!isVisible) {
      if (c.width > 0 || c.height > 0) {
        c.width = 0;
        c.height = 0;
      }
      doc.releasePage?.(pageIdx);
      return;
    }
    void doc.renderPage(pageIdx, c, 1.5, { darkPaper }).catch(() => {});
  }, [doc, pageIdx, darkPaper, isVisible]);

  return (
    <div
      ref={containerRef}
      data-reader-block="printout"
      style={{ aspectRatio: `${info.width} / ${info.height}` }}
      className="relative overflow-hidden rounded-[22px] border border-[var(--sn-glass-border)] bg-white shadow-sm"
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          filter: darkPaper ? 'invert(0.92) hue-rotate(180deg)' : undefined,
        }}
        className="block"
      />
      <span className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2.5 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">
        {label} / {total}
      </span>
    </div>
  );
}

function MobileInkPreview({
  strokes,
  darkPaper,
}: {
  strokes: InkStroke[];
  darkPaper: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bounds = useMemo(() => {
    if (strokes.length === 0) return null;
    const minX = Math.max(0, Math.min(...strokes.map((s) => s.bbox.minX)) - 16);
    const minY = Math.max(0, Math.min(...strokes.map((s) => s.bbox.minY)) - 16);
    const maxX = Math.max(minX + 320, Math.max(...strokes.map((s) => s.bbox.maxX)) + 16);
    const maxY = Math.max(minY + 180, Math.max(...strokes.map((s) => s.bbox.maxY)) + 16);
    return { minX, minY, width: maxX - minX, height: maxY - minY };
  }, [strokes]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !bounds) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(bounds.width * dpr);
    c.height = Math.round(bounds.height * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = darkPaper ? '#1A1A19' : '#FDFCF9';
    ctx.fillRect(0, 0, bounds.width, bounds.height);
    for (const s of strokes) {
      drawStroke(ctx, s, { darkPaper, offsetX: -bounds.minX, offsetY: -bounds.minY });
    }
  }, [strokes, bounds, darkPaper]);

  if (!bounds) return null;
  return (
    <div
      data-reader-block="ink"
      className="overflow-hidden rounded-[22px] border border-[var(--sn-glass-border)] shadow-sm"
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: 'auto',
          aspectRatio: `${bounds.width} / ${bounds.height}`,
        }}
        className="block"
      />
    </div>
  );
}

export function MobileReaderView({ pageId, onBack }: MobileReaderViewProps) {
  const { activePages, activeNotebooks } = useNotes();
  const { isDark } = useNotesAppearance();
  const page = useMemo(
    () => activePages.find((p) => p.id === pageId) ?? activePages[0],
    [activePages, pageId],
  );
  const notebook = useMemo(
    () => activeNotebooks.find((n) => n.id === page?.notebookId),
    [activeNotebooks, page?.notebookId],
  );
  const sharePdf = useSharePdf();

  const [saved] = useState(() => readSavedViewport(pageId));
  const [darkPaper, setDarkPaper] = useState(isDark);
  const [fullReadingMode, setFullReadingMode] = useState(false);
  const [zoom, setZoom] = useState<number>(saved.zoom);
  const [docs, setDocs] = useState<Array<{ id: string; doc: PrintoutDocument }>>([]);
  const [docsReady, setDocsReady] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(saved.zoom);
  // Last known scroll offset. Starts at the saved value so leaving before the restore has run
  // keeps it, and is read on unmount instead of the (by then detached) DOM node.
  const scrollTopRef = useRef(saved.scrollTop);
  const dirtyRef = useRef(false);
  const persistTimerRef = useRef<number | null>(null);
  const restoredScrollRef = useRef(false);
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);

  const persistNow = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    try {
      window.localStorage.setItem(
        viewportStorageKey(pageId),
        JSON.stringify({ scrollTop: Math.round(scrollTopRef.current), zoom: zoomRef.current }),
      );
    } catch {
      /* ignore */
    }
  }, [pageId]);

  // Throttled: at most one write per PERSIST_THROTTLE_MS while scrolling, always with the latest
  // values (the write reads the refs when it fires).
  const schedulePersist = useCallback(() => {
    dirtyRef.current = true;
    if (persistTimerRef.current !== null) return;
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      persistNow();
    }, PERSIST_THROTTLE_MS);
  }, [persistNow]);

  // Flush on unmount and when the PWA is backgrounded or closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') persistNow();
    };
    window.addEventListener('pagehide', persistNow);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', persistNow);
      document.removeEventListener('visibilitychange', onHide);
      persistNow();
    };
  }, [persistNow]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // If the reader scrolls before the saved position was restored, their scroll wins.
    restoredScrollRef.current = true;
    scrollTopRef.current = el.scrollTop;
    schedulePersist();
  }, [schedulePersist]);

  // Restore the saved scroll position once the content has its final height (printout pages
  // are laid out with their aspect ratio as soon as the documents load).
  const hasPrintouts = (page?.printouts.length ?? 0) > 0;
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || restoredScrollRef.current) return;
    if (hasPrintouts && !docsReady) return;
    const target = saved.scrollTop;
    if (target <= 0) {
      restoredScrollRef.current = true;
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      if (restoredScrollRef.current) return;
      restoredScrollRef.current = true;
      el.scrollTop = target;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [hasPrintouts, docsReady, saved.scrollTop]);

  /** Zooms keeping the content under (clientX, clientY), or under the centre, in place. */
  const changeZoom = useCallback(
    (next: number | ((z: number) => number), client?: { x: number; y: number }) => {
      const cur = zoomRef.current;
      const target = clampReaderZoom(typeof next === 'function' ? next(cur) : next);
      if (target === cur) return;
      const sc = scrollContainerRef.current;
      if (sc) {
        const sr = sc.getBoundingClientRect();
        const ax = client ? client.x - sr.left : sc.clientWidth / 2;
        const ay = client ? client.y - sr.top : sc.clientHeight / 2;
        zoomAnchorRef.current = captureZoomAnchor(sc, ax, ay);
      }
      zoomRef.current = target;
      setZoom(target);
    },
    [],
  );

  // After the content re-lays out at the new zoom, scroll the anchored point back under the
  // centre (buttons), the tap point (double-tap) or the fingers (pinch).
  const zoomLaidOutRef = useRef(false);
  useLayoutEffect(() => {
    if (!zoomLaidOutRef.current) {
      zoomLaidOutRef.current = true; // first layout: nothing to re-anchor or save yet
      return;
    }
    const a = zoomAnchorRef.current;
    const sc = scrollContainerRef.current;
    zoomAnchorRef.current = null;
    if (a && sc) {
      applyZoomAnchor(sc, a);
      scrollTopRef.current = sc.scrollTop;
      restoredScrollRef.current = true;
    }
    schedulePersist();
    // Only zoom changes move the anchor; the persist callback is stable per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // Pinch and double-tap. Native listeners so a two-finger move can preventDefault (React's
  // touchmove is passive) and the scroller does not pan underneath the pinch.
  const pageExists = Boolean(page);
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    let pinch: { dist: number; startZoom: number; anchor: ZoomAnchor } | null = null;
    let touch: { t: number; x: number; y: number; moved: boolean } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;

    const dist = (a: Touch, b: Touch) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    const mid = (a: Touch, b: Touch) => ({
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    });

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const [a, b] = [e.touches[0], e.touches[1]];
        const m = mid(a, b);
        const sr = sc.getBoundingClientRect();
        pinch = {
          dist: dist(a, b),
          startZoom: zoomRef.current,
          anchor: captureZoomAnchor(sc, m.x - sr.left, m.y - sr.top),
        };
        touch = null;
        lastTap = null;
        return;
      }
      if (e.touches.length !== 1) return;
      const t0 = e.touches[0];
      const now = Date.now();
      if (
        lastTap &&
        now - lastTap.t < DOUBLE_TAP_MS &&
        Math.hypot(t0.clientX - lastTap.x, t0.clientY - lastTap.y) < DOUBLE_TAP_SLOP_PX
      ) {
        lastTap = null;
        touch = null;
        if (e.cancelable) e.preventDefault();
        changeZoom((z) => (z > 1.1 ? MIN_READER_ZOOM : DOUBLE_TAP_ZOOM), {
          x: t0.clientX,
          y: t0.clientY,
        });
        return;
      }
      touch = { t: now, x: t0.clientX, y: t0.clientY, moved: false };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch) {
        if (e.cancelable) e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const m = mid(a, b);
        const sr = sc.getBoundingClientRect();
        const anchor = { ...pinch.anchor, ax: m.x - sr.left, ay: m.y - sr.top };
        const next = clampReaderZoom(pinch.startZoom * (dist(a, b) / Math.max(10, pinch.dist)));
        if (next === zoomRef.current) {
          // Clamped at a zoom limit: keep the content under the fingers as they pan.
          applyZoomAnchor(sc, anchor);
          return;
        }
        zoomAnchorRef.current = anchor;
        zoomRef.current = next;
        setZoom(next);
        return;
      }
      if (touch && e.touches.length === 1) {
        const t0 = e.touches[0];
        if (Math.hypot(t0.clientX - touch.x, t0.clientY - touch.y) > TAP_MOVE_SLOP_PX) {
          touch.moved = true;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0 && touch) {
        const now = Date.now();
        lastTap = !touch.moved && now - touch.t < 250 ? { t: now, x: touch.x, y: touch.y } : null;
        touch = null;
      }
    };

    sc.addEventListener('touchstart', onTouchStart, { passive: false });
    sc.addEventListener('touchmove', onTouchMove, { passive: false });
    sc.addEventListener('touchend', onTouchEnd);
    sc.addEventListener('touchcancel', onTouchEnd);
    return () => {
      sc.removeEventListener('touchstart', onTouchStart);
      sc.removeEventListener('touchmove', onTouchMove);
      sc.removeEventListener('touchend', onTouchEnd);
      sc.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [pageExists, changeZoom]);

  useEffect(() => {
    const onNet = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  // Reload documents only when the printouts themselves change, not on every sync that hands
  // the page a new object identity.
  const printoutsKey = useMemo(
    () =>
      JSON.stringify(
        (page?.printouts ?? []).map((pr) => [pr.id, pr.blobId, pr.kind, pr.pageRange ?? null]),
      ),
    [page?.printouts],
  );
  const printoutsRef = useRef(page?.printouts ?? []);
  printoutsRef.current = page?.printouts ?? [];

  useEffect(() => {
    const printouts = printoutsRef.current;
    let cancelled = false;
    const loaded: Array<{ id: string; doc: PrintoutDocument }> = [];
    (async () => {
      for (const pr of printouts) {
        const blob = await loadBlobRecord(pr.blobId);
        if (!blob || cancelled) continue;
        try {
          let doc: PrintoutDocument | null = null;
          if (pr.kind === 'pdf') doc = await loadPdfFromBuffer(blob.bytes, pr.fileName, pr.pageRange);
          else if (pr.kind === 'pptx') doc = await loadPptxFromBuffer(blob.bytes, pr.fileName);
          else if (pr.kind === 'docx') doc = await loadDocxDocument(blob.bytes, pr.fileName);
          else if (pr.kind === 'xlsx') doc = await loadXlsxDocument(blob.bytes, pr.fileName);
          if (doc) loaded.push({ id: pr.id, doc });
        } catch {
          // ignore malformed doc
        }
      }
      if (!cancelled) {
        setDocs(loaded);
        setDocsReady(true);
      } else {
        loaded.forEach((d) => d.doc.dispose?.());
      }
    })();
    return () => {
      cancelled = true;
      loaded.forEach((d) => d.doc.dispose?.());
    };
  }, [printoutsKey]);

  if (!page) {
    return (
      <div className="lg-desk-bg flex h-[100dvh] flex-col items-center justify-center p-6 text-[var(--sn-ink)]">
        <p className="text-sm text-[var(--sn-muted)]">Page not found.</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 min-h-[44px] rounded-full bg-[var(--sn-active-bg)] px-6 py-2 text-xs font-semibold text-[var(--sn-active-ink)]"
        >
          Back
        </button>
      </div>
    );
  }

  const shareName = page.title.trim() || 'SlopNotes page';

  return (
    <div
      data-testid="mobile-reader-view"
      className="lg-desk-bg relative flex h-[100dvh] w-full flex-col overflow-hidden text-[var(--sn-ink)]"
    >
      {/* Liquid Glass Reader Header: outside the scroller, so it never scrolls away */}
      {!fullReadingMode && (
        <header
          className={`relative z-30 shrink-0 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.5rem))] ${SAFE_X}`}
        >
          <div className="lg-pill flex items-center justify-between gap-2 px-2 py-1.5">
            <button
              type="button"
              data-testid="mobile-reader-back"
              onClick={onBack}
              className="lg-orb h-10 w-10 shrink-0 text-[var(--sn-ink)]"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <div className="min-w-0 flex-1 px-1">
              <div className="truncate text-sm font-semibold">{page.title}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--sn-muted)]">
                <span className="truncate">{notebook?.title ?? 'Notebook'}</span>
                {isOffline && (
                  <span className="inline-flex items-center gap-1 text-amber-500">
                    <WifiOff className="h-3 w-3" /> Offline
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="mobile-reader-share"
                onPointerDown={() => sharePdf.prewarm([page], shareName)}
                onClick={() => sharePdf.share([page], shareName)}
                aria-label="Share as PDF"
                aria-busy={sharePdf.state.phase === 'preparing'}
                className="lg-orb h-10 w-10 text-[var(--sn-muted)]"
              >
                <Share className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setDarkPaper((d) => !d)}
                aria-label="Toggle dark paper"
                className="lg-orb h-10 w-10 text-[var(--sn-muted)]"
              >
                {darkPaper ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                data-testid="mobile-reading-mode-toggle"
                onClick={() => setFullReadingMode(true)}
                aria-label="Full-screen reading mode"
                className="lg-orb h-10 w-10 text-[var(--sn-muted)]"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {fullReadingMode && (
        <button
          type="button"
          data-testid="mobile-exit-reading-mode"
          onClick={() => setFullReadingMode(false)}
          aria-label="Exit reading mode"
          style={{ right: 'calc(12px + env(safe-area-inset-right, 0px))' }}
          className="lg-orb fixed z-40 h-11 w-11 text-[var(--sn-ink)] sn-float-top"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}

      {/* Scrollable Continuous Read-Only Content */}
      <div
        ref={scrollContainerRef}
        data-testid="mobile-reader-scroller"
        onScroll={handleScroll}
        className={`min-h-0 flex-1 overflow-auto overscroll-contain pb-[calc(6rem+env(safe-area-inset-bottom,0px))] ${SAFE_X} ${
          fullReadingMode ? 'pt-[calc(1rem+env(safe-area-inset-top,0px))]' : 'pt-4'
        }`}
      >
        <div
          data-testid="mobile-reader-content"
          style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '100%' : undefined }}
          className="space-y-4"
        >
          {page.textBoxes.length === 0 &&
            page.strokes.length === 0 &&
            page.printouts.length === 0 && (
              <div className="lg-surface rounded-[26px] p-6 text-center text-xs text-[var(--sn-muted)]">
                This page is blank.
              </div>
            )}

          {/* Typed Text Boxes */}
          {page.textBoxes.map((tb) => (
            <div
              key={tb.id}
              data-reader-block="text"
              className="lg-surface rounded-[24px] p-4 text-base leading-relaxed text-[var(--sn-ink)]"
            >
              <p className="whitespace-pre-wrap">{tb.text || '(Empty note)'}</p>
            </div>
          ))}

          {/* Handwritten Ink Layer */}
          <MobileInkPreview strokes={page.strokes} darkPaper={darkPaper} />

          {/* Continuous Printouts */}
          {docs.map(({ id, doc }) => (
            <div key={id} className="space-y-3">
              {Array.from({ length: doc.pageCount }, (_, i) => {
                const info = doc.getPageInfo(i);
                return (
                  <MobilePrintoutTile
                    key={`${id}_${i}`}
                    doc={doc}
                    pageIdx={i}
                    label={info.label ?? `Page ${i + 1}`}
                    total={doc.pageCount}
                    darkPaper={darkPaper}
                  />
                );
              })}
            </div>
          ))}

          {/* Printout / OCR Extracted Text Fallback */}
          {docs.length === 0 && page.printouts.length > 0 && (
            <div
              data-reader-block="text"
              className="lg-surface space-y-2 rounded-[24px] p-4 text-sm leading-relaxed"
            >
              {page.printouts.map((pr) => (
                <div key={pr.id}>
                  <div className="font-mono text-xs text-[var(--sn-accent)]">{pr.fileName}</div>
                  <p className="mt-1 whitespace-pre-wrap text-[var(--sn-muted)]">
                    {pr.extractedText || 'Printout cached locally.'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Floating Liquid Glass Zoom Pill: lifted by the home-indicator inset, never padded */}
      {!fullReadingMode && (
        <div
          data-testid="mobile-zoom-pill"
          className="lg-surface-strong fixed z-30 flex items-center gap-1 rounded-full p-1 font-mono text-xs sn-safe-float-br"
        >
          <button
            type="button"
            data-testid="mobile-zoom-out"
            aria-label="Zoom out"
            onClick={() => changeZoom((z) => z - READER_ZOOM_STEP)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--sn-surface-soft)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="mobile-zoom-reset"
            aria-label="Reset zoom to 100%"
            onClick={() => changeZoom(MIN_READER_ZOOM)}
            className="h-9 rounded-full px-2.5 text-xs font-medium hover:bg-[var(--sn-surface-soft)]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            data-testid="mobile-zoom-in"
            aria-label="Zoom in"
            onClick={() => changeZoom((z) => z + READER_ZOOM_STEP)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--sn-surface-soft)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Share-as-PDF status (renders nothing while idle). Bottom-centre in thumb reach, lifted
          above the zoom pill (16px + 44px + a 12px gap) so it never covers the zoom controls. */}
      <div
        data-testid="mobile-reader-share-status"
        className={`pointer-events-none fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom,0px))] z-50 flex justify-center ${SAFE_X}`}
      >
        <SharePdfPopover
          state={sharePdf.state}
          onShareNow={sharePdf.shareNow}
          onDownload={sharePdf.download}
          onCancel={sharePdf.reset}
          className="pointer-events-auto max-w-full"
        />
      </div>
    </div>
  );
}
