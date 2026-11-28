import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2, Minus, Moon, Plus, Sun, WifiOff } from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import { loadBlobRecord } from '../data/idbStore';
import { loadDocxDocument, loadXlsxDocument } from '../docs/officeAndImageDocuments';
import { loadPdfFromBuffer } from '../docs/pdfDocument';
import { loadPptxFromBuffer } from '../docs/pptxDocument';
import type { PrintoutDocument } from '../docs/types';
import { useNotesAppearance } from '../hooks/useNotesAppearance';
import { drawStroke } from '../ink/renderer';
import type { InkStroke } from '../ink/types';

interface MobileReaderViewProps {
  pageId: string;
  onBack: () => void;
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
    <div className="overflow-hidden rounded-[22px] border border-[var(--sn-glass-border)] shadow-sm">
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

  const [darkPaper, setDarkPaper] = useState(isDark);
  const [fullReadingMode, setFullReadingMode] = useState(false);
  const [zoom, setZoom] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(`slopnotes.mobileVp.${pageId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { zoom?: number };
        if (typeof parsed.zoom === 'number' && Number.isFinite(parsed.zoom)) {
          return Math.min(2.5, Math.max(1, parsed.zoom));
        }
      }
    } catch {
      /* ignore */
    }
    return 1;
  });
  const [docs, setDocs] = useState<Array<{ id: string; doc: PrintoutDocument }>>([]);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    restoredScrollRef.current = false;
  }, [pageId]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || restoredScrollRef.current) return;
    if (page?.printouts.length && docs.length === 0) return;
    restoredScrollRef.current = true;
    try {
      const raw = window.localStorage.getItem(`slopnotes.mobileVp.${pageId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { scrollTop?: number };
        if (typeof parsed.scrollTop === 'number' && parsed.scrollTop > 0) {
          window.requestAnimationFrame(() => {
            el.scrollTop = parsed.scrollTop!;
          });
        }
      }
    } catch {
      /* ignore */
    }
  }, [pageId, page?.printouts.length, docs.length]);

  useEffect(() => {
    const saveMobileVp = () => {
      try {
        window.localStorage.setItem(
          `slopnotes.mobileVp.${pageId}`,
          JSON.stringify({
            scrollTop: scrollContainerRef.current?.scrollTop ?? 0,
            zoom,
          }),
        );
      } catch {
        /* ignore */
      }
    };
    const timer = window.setTimeout(saveMobileVp, 200);
    return () => {
      window.clearTimeout(timer);
      saveMobileVp();
    };
  }, [pageId, zoom]);

  useEffect(() => {
    const onNet = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  useEffect(() => {
    if (!page) return;
    let cancelled = false;
    const loaded: Array<{ id: string; doc: PrintoutDocument }> = [];
    (async () => {
      for (const pr of page.printouts) {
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
      if (!cancelled) setDocs(loaded);
      else loaded.forEach((d) => d.doc.dispose?.());
    })();
    return () => {
      cancelled = true;
      loaded.forEach((d) => d.doc.dispose?.());
    };
  }, [page]);

  if (!page) {
    return (
      <div className="lg-desk-bg flex min-h-[100dvh] flex-col items-center justify-center p-6 text-[var(--sn-ink)]">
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

  return (
    <div
      data-testid="mobile-reader-view"
      className="lg-desk-bg relative flex min-h-[100dvh] w-full flex-col overflow-x-hidden text-[var(--sn-ink)] sn-safe-bottom"
    >
      {/* Floating Liquid Glass Reader Header */}
      {!fullReadingMode && (
        <header className="sticky top-0 z-30 px-3 pt-3 sn-safe-top">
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
          className="lg-orb fixed right-3 top-3 z-40 h-11 w-11 text-[var(--sn-ink)] sn-safe-top"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}

      {/* Scrollable Continuous Read-Only Content */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const st = e.currentTarget.scrollTop;
          try {
            window.localStorage.setItem(
              `slopnotes.mobileVp.${pageId}`,
              JSON.stringify({ scrollTop: st, zoom }),
            );
          } catch {
            /* ignore */
          }
        }}
        className="flex-1 overflow-auto px-3 pb-24 pt-4"
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const d = Math.hypot(
              e.touches[1].clientX - e.touches[0].clientX,
              e.touches[1].clientY - e.touches[0].clientY,
            );
            pinchRef.current = { dist: d, startZoom: zoom };
          } else if (e.touches.length === 1) {
            const now = Date.now();
            if (now - lastTapRef.current < 280) {
              setZoom((z) => (z > 1.1 ? 1 : 1.75));
              lastTapRef.current = 0;
            } else {
              lastTapRef.current = now;
            }
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const d = Math.hypot(
              e.touches[1].clientX - e.touches[0].clientX,
              e.touches[1].clientY - e.touches[0].clientY,
            );
            const ratio = d / Math.max(10, pinchRef.current.dist);
            setZoom(
              Math.min(2.5, Math.max(1, Number((pinchRef.current.startZoom * ratio).toFixed(2)))),
            );
          }
        }}
        onTouchEnd={() => {
          pinchRef.current = null;
        }}
      >
        <div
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
            <div className="lg-surface space-y-2 rounded-[24px] p-4 text-sm leading-relaxed">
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

      {/* Floating Liquid Glass Zoom Pill */}
      {!fullReadingMode && (
        <div className="lg-surface-strong fixed bottom-4 right-4 z-30 flex items-center gap-1 rounded-full p-1 font-mono text-xs sn-safe-bottom">
          <button
            type="button"
            data-testid="mobile-zoom-out"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--sn-surface-soft)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="mobile-zoom-reset"
            onClick={() => setZoom(1)}
            className="h-9 rounded-full px-2.5 text-xs font-medium hover:bg-[var(--sn-surface-soft)]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            data-testid="mobile-zoom-in"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--sn-surface-soft)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
