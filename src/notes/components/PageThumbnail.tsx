import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import {
  getCachedPagePreview,
  loadBlobRecord,
  loadPagePreview,
  readPageViewport,
  savePagePreview,
} from '../data/idbStore';
import type { NotePage } from '../data/types';
import { resolveStrokeRenderColor } from '../ink/geometry';

interface PageThumbnailProps {
  page?: NotePage;
  darkMode?: boolean;
  className?: string;
  framed?: boolean;
  showPrintoutBadge?: boolean;
}

const DEFAULT_LIGHT_PAPER_HEXES = new Set([
  '#ffffff',
  '#fdfcf9',
  '#faf9f5',
  '#fbf6ea',
  '#f1f4ee',
  '#f3f1eb',
]);

function isDefaultLightPaper(color?: string): boolean {
  if (!color) return true;
  const clean = color.trim().toLowerCase();
  if (DEFAULT_LIGHT_PAPER_HEXES.has(clean)) return true;
  const match = clean.match(/^#([0-9a-f]{6})$/i);
  if (!match) return false;
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.85;
}

const inflightPreviewJobs = new Map<string, Promise<string | null>>();
const MAX_CONCURRENT_THUMBNAIL_JOBS = 2;
let activeThumbnailJobs = 0;
const thumbnailJobWaiters: Array<() => void> = [];

async function runWithThumbnailSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeThumbnailJobs >= MAX_CONCURRENT_THUMBNAIL_JOBS) {
    await new Promise<void>((resolve) => thumbnailJobWaiters.push(resolve));
  }
  activeThumbnailJobs++;
  try {
    return await task();
  } finally {
    activeThumbnailJobs--;
    const next = thumbnailJobWaiters.shift();
    if (next) next();
  }
}

function pickPrintoutPageIndexForViewport(page: NotePage, pageCount: number, worldY: number | undefined): number {
  if (typeof worldY !== 'number' || !Number.isFinite(worldY) || pageCount <= 1) {
    return 0;
  }
  const pr = page.printouts[page.printouts.length - 1];
  if (!pr) return 0;
  let curY = pr.y + (pr.offsetY ?? 0);
  const tfs = pr.pageTransforms ?? [];
  for (let i = 0; i < pageCount; i++) {
    const tf = tfs[i];
    const sz = tf?.originalPageSizePt ?? tf?.sourcePageSizePt;
    const estH = sz ? Math.round((sz.height / Math.max(1, sz.width)) * pr.width) : 960;
    if (worldY <= curY + estH * 0.75) {
      return i;
    }
    curY += estH + 36;
  }
  return Math.max(0, pageCount - 1);
}

async function generatePrintoutThumbnail(page: NotePage): Promise<string | null> {
  if (typeof document === 'undefined') return null;

  // Prefer the last printout or image (most recently added)
  const lastPrintout = page.printouts[page.printouts.length - 1];
  const lastImage = page.images[page.images.length - 1];

  try {
    if (lastPrintout) {
      const targetBlobId = lastPrintout.canonicalPdfBlobId ?? lastPrintout.blobId;
      const rec = await loadBlobRecord(targetBlobId);
      if (rec) {
        const isPdf =
          lastPrintout.kind === 'pdf' ||
          Boolean(lastPrintout.canonicalPdfBlobId) ||
          rec.mimeType === 'application/pdf' ||
          rec.name.toLowerCase().endsWith('.pdf');

        if (isPdf) {
          // Loaded on demand so pdfjs stays off the dashboard's startup path. Same
          // module instance as the editor's static import, so the doc cache is shared.
          const { loadPdfFromBuffer } = await import('../docs/pdfDocument');
          const doc = await loadPdfFromBuffer(rec.bytes, rec.name, lastPrintout.pageRange, {
            cacheKey: targetBlobId,
            knownTransforms: lastPrintout.pageTransforms,
            fast: true,
          });
          try {
            const vp = readPageViewport(page.id);
            const targetIdx = pickPrintoutPageIndexForViewport(page, doc.pageCount, vp?.worldY);
            const info = doc.getPageInfo(targetIdx);
            const thumbW = 480;
            const thumbH = 284;
            const srcCanvas = document.createElement('canvas');
            await doc.renderPage(targetIdx, srcCanvas, 1.25);

            const outCanvas = document.createElement('canvas');
            outCanvas.width = thumbW;
            outCanvas.height = thumbH;
            const ctx = outCanvas.getContext('2d');
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, thumbW, thumbH);
              const drawH = Math.max(thumbH, Math.round((srcCanvas.height / Math.max(1, srcCanvas.width)) * thumbW));
              const cropY = Math.min(Math.max(0, Math.round((drawH - thumbH) * 0.12)), Math.max(0, drawH - thumbH));
              ctx.drawImage(srcCanvas, 0, -cropY, thumbW, drawH);

              // Overlay nearby strokes on that page if any
              const estPageWorldY = lastPrintout.y + targetIdx * (info.height + 36);
              const worldScale = thumbW / Math.max(1, lastPrintout.width);
              for (const s of page.strokes.slice(-24)) {
                if (s.bbox.maxY < estPageWorldY - 40 || s.bbox.minY > estPageWorldY + info.height + 40) {
                  continue;
                }
                ctx.save();
                ctx.strokeStyle = resolveStrokeRenderColor(s.color, s.tool, false);
                ctx.lineWidth = Math.max(1.5, s.size * worldScale);
                ctx.globalAlpha = s.tool === 'highlighter' ? 0.42 : 0.92;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                s.points.forEach((pt, idx) => {
                  const px = (pt.x - lastPrintout.x) * worldScale;
                  const py = (pt.y - estPageWorldY) * worldScale - cropY;
                  if (idx === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                });
                ctx.stroke();
                ctx.restore();
              }

              const dataUrl = outCanvas.toDataURL('image/webp', 0.9);
              await savePagePreview(page.id, dataUrl);
              return dataUrl;
            }
          } finally {
            doc.dispose?.();
          }
        } else if (lastPrintout.kind === 'image' || rec.mimeType.startsWith('image/')) {
          const blob = new Blob([rec.bytes], { type: rec.mimeType || 'image/png' });
          const url = URL.createObjectURL(blob);
          try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image();
              el.onload = () => resolve(el);
              el.onerror = reject;
              el.src = url;
            });
            const canvas = document.createElement('canvas');
            canvas.width = 960;
            canvas.height = 568;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.fillStyle = page.paperColor ?? '#FDFCF9';
              ctx.fillRect(0, 0, 960, 568);
              const scale = Math.min(960 / Math.max(1, img.width), 568 / Math.max(1, img.height));
              const dw = img.width * scale;
              const dh = img.height * scale;
              ctx.drawImage(img, (960 - dw) / 2, (568 - dh) / 2, dw, dh);
              const dataUrl = canvas.toDataURL('image/webp', 0.9);
              await savePagePreview(page.id, dataUrl);
              return dataUrl;
            }
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      }
    }

    if (lastImage) {
      const rec = await loadBlobRecord(lastImage.blobId);
      if (rec) {
        const blob = new Blob([rec.bytes], { type: rec.mimeType || 'image/png' });
        const url = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = url;
          });
          const canvas = document.createElement('canvas');
          canvas.width = 960;
          canvas.height = 568;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.fillStyle = page.paperColor ?? '#FDFCF9';
            ctx.fillRect(0, 0, 960, 568);
            const scale = Math.min(960 / Math.max(1, img.width), 568 / Math.max(1, img.height));
            const dw = img.width * scale;
            const dh = img.height * scale;
            ctx.drawImage(img, (960 - dw) / 2, (568 - dh) / 2, dw, dh);
            const dataUrl = canvas.toDataURL('image/webp', 0.9);
            await savePagePreview(page.id, dataUrl);
            return dataUrl;
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    }
  } catch {
    // fallback to SVG preview
  }
  return null;
}

/**
 * Lightweight live thumbnail rendering a saved viewport snapshot of the last edited region,
 * or lazily generating a PDF/image printout preview, with an SVG fallback for ink, text, shapes & tables.
 */
export const PageThumbnail = React.memo(function PageThumbnail({
  page,
  darkMode = false,
  className = '',
  framed = true,
  showPrintoutBadge = true,
}: PageThumbnailProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState<boolean>(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(() =>
    page ? getCachedPagePreview(page.id) : null,
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: '120px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!page) {
      setPreviewUrl(null);
      return;
    }
    if (!isNearViewport) return;

    let cancelled = false;
    const syncCached = getCachedPagePreview(page.id);
    if (syncCached) {
      setPreviewUrl(syncCached);
    }

    const onPreviewUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ pageId?: string }>).detail;
      if (detail?.pageId === page.id) {
        const fresh = getCachedPagePreview(page.id);
        if (fresh && !cancelled) setPreviewUrl(fresh);
      }
    };
    window.addEventListener('slopnotes:preview-updated', onPreviewUpdated);

    void (async () => {
      const stored = await loadPagePreview(page.id);
      if (cancelled) return;
      if (stored) {
        setPreviewUrl(stored);
        return;
      }

      if (page.printouts.length === 0 && page.images.length === 0) {
        setPreviewUrl(null);
        return;
      }

      let job = inflightPreviewJobs.get(page.id);
      if (!job) {
        job = runWithThumbnailSlot(() => generatePrintoutThumbnail(page)).finally(() => {
          inflightPreviewJobs.delete(page.id);
        });
        inflightPreviewJobs.set(page.id, job);
      }
      const generated = await job;
      if (!cancelled && generated) {
        setPreviewUrl(generated);
      }
    })();

    return () => {
      cancelled = true;
      window.removeEventListener('slopnotes:preview-updated', onPreviewUpdated);
    };
  }, [page?.id, page?.updatedWallMs, page?.printouts.length, page?.images.length, isNearViewport]);

  const {
    bg,
    lineStroke,
    marginStroke,
    strokesSvg,
    shapesSvg,
    tablesSvg,
    textLines,
    hasPrintout,
    isBlankStationery,
  } = useMemo(() => {
    const adaptForDark = darkMode && isDefaultLightPaper(page?.paperColor);
    const paperBg = adaptForDark ? '#21201E' : (page?.paperColor ?? '#FDFCF9');
    const ruleColor = adaptForDark
      ? 'rgba(245, 243, 238, 0.085)'
      : 'rgba(20, 20, 19, 0.085)';
    const marginColor = adaptForDark
      ? 'rgba(224, 130, 98, 0.28)'
      : 'rgba(217, 119, 87, 0.26)';

    if (!page) {
      return {
        bg: paperBg,
        lineStroke: ruleColor,
        marginStroke: marginColor,
        strokesSvg: [] as Array<{ id: string; pointsAttr: string; color: string; width: number; opacity: number }>,
        shapesSvg: [] as Array<{
          id: string;
          kind: string;
          x: number;
          y: number;
          w: number;
          h: number;
          color: string;
          fill?: string;
        }>,
        tablesSvg: [] as Array<{ id: string; x: number; y: number; w: number; h: number; rows: number; cols: number }>,
        textLines: [] as string[],
        hasPrintout: false,
        isBlankStationery: true,
      };
    }

    const pageShapes = page.shapes ?? [];
    const pageTables = page.tables ?? [];
    const pageAccounting = page.accountingShapes ?? [];
    const savedVp = readPageViewport(page.id);
    const vpY = savedVp?.worldY;
    const nearbyStrokes =
      typeof vpY === 'number'
        ? page.strokes.filter((s) => s.bbox.maxY >= vpY - 120 && s.bbox.minY <= vpY + 680)
        : [];
    const recentStrokes =
      nearbyStrokes.length > 0 ? nearbyStrokes.slice(-30) : page.strokes.slice(-30);

    let minX = 0;
    let minY = 0;
    let maxX = 840;
    let maxY = 560;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;

    if (recentStrokes.length > 0) {
      const anchorY =
        typeof vpY === 'number' ? vpY : recentStrokes[recentStrokes.length - 1].bbox.minY;
      const nearby = recentStrokes.filter((s) => Math.abs(s.bbox.minY - anchorY) <= 520);
      const targetStrokes = nearby.length > 0 ? nearby : recentStrokes;
      for (const s of targetStrokes) {
        cMinX = Math.min(cMinX, s.bbox.minX);
        cMinY = Math.min(cMinY, s.bbox.minY);
        cMaxX = Math.max(cMaxX, s.bbox.maxX);
        cMaxY = Math.max(cMaxY, s.bbox.maxY);
      }
    }
    for (const sh of pageShapes.slice(0, 12)) {
      cMinX = Math.min(cMinX, sh.x);
      cMinY = Math.min(cMinY, sh.y);
      cMaxX = Math.max(cMaxX, sh.x + sh.width);
      cMaxY = Math.max(cMaxY, sh.y + sh.height);
    }
    for (const tb of pageTables.slice(0, 4)) {
      const tbH = Math.max(40, (tb.rows?.length || 2) * 32);
      cMinX = Math.min(cMinX, tb.x);
      cMinY = Math.min(cMinY, tb.y);
      cMaxX = Math.max(cMaxX, tb.x + tb.width);
      cMaxY = Math.max(cMaxY, tb.y + tbH);
    }
    for (const ac of pageAccounting.slice(0, 4)) {
      cMinX = Math.min(cMinX, ac.x);
      cMinY = Math.min(cMinY, ac.y);
      cMaxX = Math.max(cMaxX, ac.x + ac.width);
      cMaxY = Math.max(cMaxY, ac.y + (ac.height ?? 240));
    }
    for (const tbox of page.textBoxes.slice(0, 8)) {
      if (!tbox.text.trim()) continue;
      cMinX = Math.min(cMinX, tbox.x);
      cMinY = Math.min(cMinY, tbox.y);
      cMaxX = Math.max(cMaxX, tbox.x + tbox.width);
      cMaxY = Math.max(cMaxY, tbox.y + Math.max(40, tbox.height || 44));
    }

    if (Number.isFinite(cMinX)) {
      minX = Math.max(0, cMinX - 24);
      minY = Math.max(0, cMinY - 24);
      maxX = Math.max(minX + 360, cMaxX + 24);
      maxY = Math.max(minY + 240, cMaxY + 24);
    }

    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const viewW = 240;
    const viewH = 140;
    const scale = Math.min(viewW / spanX, viewH / spanY);
    const ox = (viewW - spanX * scale) * 0.5;
    const oy = (viewH - spanY * scale) * 0.5;

    const mapped = recentStrokes.map((s) => {
      const step = Math.max(1, Math.ceil(s.points.length / 22));
      const pts: string[] = [];
      for (let i = 0; i < s.points.length; i += step) {
        const p = s.points[i];
        const px = ox + (p.x - minX) * scale;
        const py = oy + (p.y - minY) * scale;
        pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      if (s.points.length > 1) {
        const last = s.points[s.points.length - 1];
        pts.push(
          `${(ox + (last.x - minX) * scale).toFixed(1)},${(oy + (last.y - minY) * scale).toFixed(1)}`,
        );
      }
      return {
        id: s.id,
        pointsAttr: pts.join(' '),
        color: resolveStrokeRenderColor(s.color, s.tool, adaptForDark),
        width: Math.max(1.2, Math.min(6, s.size * scale * 1.1)),
        opacity: s.tool === 'highlighter' ? 0.42 : 0.92,
      };
    });

    const mappedShapes = pageShapes.slice(0, 12).map((sh) => ({
      id: sh.id,
      kind: sh.kind,
      x: ox + (sh.x - minX) * scale,
      y: oy + (sh.y - minY) * scale,
      w: Math.max(6, sh.width * scale),
      h: Math.max(6, sh.height * scale),
      color: resolveStrokeRenderColor(sh.strokeColor, 'pen', adaptForDark),
      fill: sh.fillColor,
    }));

    const mappedTables = pageTables.slice(0, 4).map((tb) => ({
      id: tb.id,
      x: ox + (tb.x - minX) * scale,
      y: oy + (tb.y - minY) * scale,
      w: Math.max(36, tb.width * scale),
      h: Math.max(20, Math.min(64, (tb.rows?.length || 2) * 14)),
      rows: Math.min(4, Math.max(2, tb.rows?.length || 2)),
      cols: Math.min(4, Math.max(2, tb.colWidths?.length || 2)),
    }));

    const rawText =
      page.textBoxes
        .map((tb) => tb.text.trim())
        .filter(Boolean)
        .join('\n') ||
      page.printouts[page.printouts.length - 1]?.extractedText?.trim() ||
      '';
    const textLines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 4)
      .map((l) => (l.length > 34 ? `${l.slice(0, 33)}…` : l));

    const isBlank =
      mapped.length === 0 &&
      mappedShapes.length === 0 &&
      mappedTables.length === 0 &&
      textLines.length === 0 &&
      page.printouts.length === 0 &&
      page.images.length === 0;

    return {
      bg: paperBg,
      lineStroke: ruleColor,
      marginStroke: marginColor,
      strokesSvg: mapped,
      shapesSvg: mappedShapes,
      tablesSvg: mappedTables,
      textLines,
      hasPrintout: page.printouts.length > 0,
      isBlankStationery: isBlank,
    };
  }, [page, darkMode]);

  const template = page?.paperTemplate ?? 'lined';

  return (
    <div
      ref={containerRef}
      style={previewUrl && framed ? undefined : { backgroundColor: bg }}
      className={`relative overflow-hidden ${
        previewUrl && framed ? 'sn-mat p-1.5' : 'border border-[var(--sn-border)]'
      } ${className}`}
    >
      {previewUrl ? (
        <img
          src={previewUrl}
          alt={page?.title ? `${page.title} preview` : 'Page preview'}
          className={`block h-full w-full object-cover object-center ${
            framed ? 'rounded-[10px] shadow-sm ring-1 ring-black/10' : ''
          } ${darkMode ? 'brightness-[0.92] contrast-[1.03]' : ''}`}
        />
      ) : (
        <svg viewBox="0 0 240 140" className="block h-full w-full" preserveAspectRatio="xMidYMid slice">
          {template === 'lined' && (
            <g stroke={lineStroke} strokeWidth="1">
              {[24, 42, 60, 78, 96, 114, 132].map((y) => (
                <line key={y} x1="0" y1={y} x2="240" y2={y} />
              ))}
              <line x1="28" y1="0" x2="28" y2="140" stroke={marginStroke} strokeWidth="1" />
            </g>
          )}
          {template === 'grid' && (
            <g stroke={lineStroke} strokeWidth="0.9">
              {[24, 48, 72, 96, 120, 144, 168, 192, 216].map((x) => (
                <line key={`x${x}`} x1={x} y1="0" x2={x} y2="140" />
              ))}
              {[24, 48, 72, 96, 120].map((y) => (
                <line key={`y${y}`} x1="0" y1={y} x2="240" y2={y} />
              ))}
            </g>
          )}
          {template === 'dotted' && (
            <g fill={lineStroke}>
              {[24, 48, 72, 96, 120].map((y) =>
                [24, 54, 84, 114, 144, 174, 204].map((x) => (
                  <circle key={`${x}_${y}`} cx={x} cy={y} r="1.2" />
                )),
              )}
            </g>
          )}

          {isBlankStationery && page?.title && (
            <g>
              <line x1="36" y1="20" x2="128" y2="20" stroke={marginStroke} strokeWidth="1.2" />
              <text
                x="36"
                y="37"
                fill={darkMode ? 'rgba(245,243,238,0.28)' : 'rgba(20,20,19,0.28)'}
                fontSize="10.5"
                fontFamily="Newsreader, Georgia, serif"
                fontStyle="italic"
              >
                {page.title.length > 26 ? `${page.title.slice(0, 25)}…` : page.title}
              </text>
            </g>
          )}

          {tablesSvg.map((tb) => (
            <g key={tb.id} stroke={lineStroke} strokeWidth="1" fill="none">
              <rect x={tb.x} y={tb.y} width={tb.w} height={tb.h} rx="2" />
              {Array.from({ length: tb.rows - 1 }).map((_, rIdx) => (
                <line
                  key={`r${rIdx}`}
                  x1={tb.x}
                  y1={tb.y + ((rIdx + 1) * tb.h) / tb.rows}
                  x2={tb.x + tb.w}
                  y2={tb.y + ((rIdx + 1) * tb.h) / tb.rows}
                />
              ))}
              {Array.from({ length: tb.cols - 1 }).map((_, cIdx) => (
                <line
                  key={`c${cIdx}`}
                  x1={tb.x + ((cIdx + 1) * tb.w) / tb.cols}
                  y1={tb.y}
                  x2={tb.x + ((cIdx + 1) * tb.w) / tb.cols}
                  y2={tb.y + tb.h}
                />
              ))}
            </g>
          ))}

          {shapesSvg.map((sh) => {
            const fill = sh.fill ?? 'none';
            if (sh.kind === 'ellipse') {
              return (
                <ellipse
                  key={sh.id}
                  cx={sh.x + sh.w / 2}
                  cy={sh.y + sh.h / 2}
                  rx={sh.w / 2}
                  ry={sh.h / 2}
                  stroke={sh.color}
                  strokeWidth="1.4"
                  fill={fill}
                />
              );
            }
            if (sh.kind === 'triangle') {
              return (
                <polygon
                  key={sh.id}
                  points={`${sh.x + sh.w / 2},${sh.y} ${sh.x + sh.w},${sh.y + sh.h} ${sh.x},${sh.y + sh.h}`}
                  stroke={sh.color}
                  strokeWidth="1.4"
                  fill={fill}
                />
              );
            }
            if (sh.kind === 'diamond') {
              return (
                <polygon
                  key={sh.id}
                  points={`${sh.x + sh.w / 2},${sh.y} ${sh.x + sh.w},${sh.y + sh.h / 2} ${sh.x + sh.w / 2},${sh.y + sh.h} ${sh.x},${sh.y + sh.h / 2}`}
                  stroke={sh.color}
                  strokeWidth="1.4"
                  fill={fill}
                />
              );
            }
            if (sh.kind === 'line' || sh.kind === 'arrow') {
              return (
                <line
                  key={sh.id}
                  x1={sh.x}
                  y1={sh.y + sh.h / 2}
                  x2={sh.x + sh.w}
                  y2={sh.y + sh.h / 2}
                  stroke={sh.color}
                  strokeWidth="1.5"
                />
              );
            }
            return (
              <rect
                key={sh.id}
                x={sh.x}
                y={sh.y}
                width={sh.w}
                height={sh.h}
                rx={sh.kind === 'rounded-rect' ? 4 : 1}
                stroke={sh.color}
                strokeWidth="1.4"
                fill={fill}
              />
            );
          })}

          {textLines.length > 0 && (
            <g
              fill={darkMode ? 'rgba(245,243,238,0.72)' : 'rgba(20,20,19,0.70)'}
              fontSize="10"
              fontFamily="system-ui, -apple-system, sans-serif"
              opacity={strokesSvg.length >= 8 ? 0.45 : 1}
            >
              {textLines.map((line, i) => (
                <text
                  key={i}
                  x="36"
                  y={32 + i * 20}
                  fontWeight={i === 0 ? '600' : '400'}
                  opacity={i === 0 ? 0.92 : 0.65}
                >
                  {line}
                </text>
              ))}
            </g>
          )}

          {strokesSvg.map((s) => (
            <polyline
              key={s.id}
              fill="none"
              points={s.pointsAttr}
              stroke={s.color}
              strokeWidth={s.width}
              strokeOpacity={s.opacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      )}

      {showPrintoutBadge && hasPrintout && (
        <span
          title="Contains attached printout"
          className="absolute bottom-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--sn-glass-strong)] text-[var(--sn-accent)] shadow-sm ring-1 ring-[var(--sn-border)]"
        >
          <FileText className="h-3 w-3" />
        </span>
      )}
    </div>
  );
});
