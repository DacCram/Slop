import type { PdfRectPt } from '../data/types';
import { computeStrokeBBox } from './geometry';
import type { InkPoint, InkStroke, NormalizedInkPoint, ViewportTransform } from './types';

export interface PlacedPageRect {
  printoutId: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rawWidthPt?: number;
  rawHeightPt?: number;
  /** Textbook/content sub-rect in world coordinates (defaults to x/y/width/height). */
  contentX?: number;
  contentY?: number;
  contentWidth?: number;
  contentHeight?: number;
  sourceWidthPt?: number;
  sourceHeightPt?: number;
  rectPt?: PdfRectPt;
  expandedMinXPt?: number;
  expandedMinYPt?: number;
  expandedWidthPt?: number;
  expandedHeightPt?: number;
  isOriginalBase?: boolean;
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExpandedCanvasMetrics {
  minXPt: number;
  minYPt: number;
  maxXPt: number;
  maxYPt: number;
  expandedWidthPt: number;
  expandedHeightPt: number;
  origOffsetXPt: number;
  origOffsetYPt: number;
  scaleX: number;
  scaleY: number;
}

export function getContentRect(rect: PlacedPageRect): WorldRect {
  return {
    x: rect.contentX ?? rect.x,
    y: rect.contentY ?? rect.y,
    width: rect.contentWidth ?? rect.width,
    height: rect.contentHeight ?? rect.height,
  };
}

/**
 * Relinked original-base pages store normalised ink relative to the detected
 * printout sub-rect (rectPt), while the tile itself renders the whole original
 * PDF page. All normalised coordinates therefore resolve through this rect.
 */
function getStrokeRect(rect: PlacedPageRect): WorldRect {
  const content = getContentRect(rect);
  if (!rect.isOriginalBase || !rect.rectPt || !rect.rawWidthPt || !rect.rawHeightPt) {
    return content;
  }
  return {
    x: content.x + (rect.rectPt.x / rect.rawWidthPt) * content.width,
    y: content.y + (rect.rectPt.y / rect.rawHeightPt) * content.height,
    width: (rect.rectPt.width / rect.rawWidthPt) * content.width,
    height: (rect.rectPt.height / rect.rawHeightPt) * content.height,
  };
}

/** Maps annotation bounds stored relative to rectPt into full original-page UVs. */
export function mapRectUVToPageUV(
  bounds: { uMin: number; vMin: number; uMax: number; vMax: number },
  rectPt: PdfRectPt | undefined,
  originalWidthPt: number,
  originalHeightPt: number,
): { uMin: number; vMin: number; uMax: number; vMax: number } {
  if (!rectPt) return bounds;
  const xMin = rectPt.x + bounds.uMin * rectPt.width;
  const xMax = rectPt.x + bounds.uMax * rectPt.width;
  const yMin = rectPt.y + bounds.vMin * rectPt.height;
  const yMax = rectPt.y + bounds.vMax * rectPt.height;
  const w = Math.max(1, originalWidthPt);
  const h = Math.max(1, originalHeightPt);
  return {
    uMin: xMin / w,
    vMin: yMin / h,
    uMax: xMax / w,
    vMax: yMax / h,
  };
}

/**
 * Inverts pan and zoom FIRST to recover world/page-stage coordinates from pointer client coordinates.
 */
export function screenPointToWorld(
  clientX: number,
  clientY: number,
  stageRect: { left: number; top: number },
  viewport: ViewportTransform,
): { x: number; y: number } {
  const safeScale = Math.max(0.05, viewport.scale);
  return {
    x: (clientX - stageRect.left - viewport.tx) / safeScale,
    y: (clientY - stageRect.top - viewport.ty) / safeScale,
  };
}

/**
 * Converts world coordinates through a printout's content rect into printout-normalised (u, v).
 * Margin points outside 0..1 are preserved without clamping.
 */
export function worldPointToNormalizedUV(
  wx: number,
  wy: number,
  contentRect: WorldRect,
): { u: number; v: number } {
  return {
    u: (wx - contentRect.x) / Math.max(1, contentRect.width),
    v: (wy - contentRect.y) / Math.max(1, contentRect.height),
  };
}

export function screenPointToNormalizedUV(
  clientX: number,
  clientY: number,
  stageRect: { left: number; top: number },
  viewport: ViewportTransform,
  contentRect: WorldRect,
): { u: number; v: number } {
  const world = screenPointToWorld(clientX, clientY, stageRect, viewport);
  return worldPointToNormalizedUV(world.x, world.y, contentRect);
}

export function normalizedUVToWorldPoint(
  u: number,
  v: number,
  contentRect: WorldRect,
): { x: number; y: number } {
  return {
    x: contentRect.x + u * contentRect.width,
    y: contentRect.y + v * contentRect.height,
  };
}

/**
 * Computes expanded canvas bounds around an original PDF page so margin ink (u/v outside 0..1)
 * and locked margin annotations stay outside the original textbook page at proportional scale
 * (`originalWidth / rect.width`, `originalHeight / rect.height`) without clipping or squeezing.
 */
export function computeExpandedCanvasMetrics(params: {
  originalWidthPt: number;
  originalHeightPt: number;
  rectPt?: PdfRectPt;
  strokesForPage?: readonly InkStroke[];
  lockedAnnotationBoundsUV?: { uMin: number; vMin: number; uMax: number; vMax: number };
  padPt?: number;
  extensionPt?: number;
}): ExpandedCanvasMetrics {
  const origW = Math.max(1, params.originalWidthPt);
  const origH = Math.max(1, params.originalHeightPt);
  const pad = params.padPt ?? 16;
  const extension = Math.max(0, params.extensionPt ?? 0);

  let minXPt = -extension;
  let minYPt = -extension;
  let maxXPt = origW + extension;
  let maxYPt = origH + extension;

  for (const s of params.strokesForPage ?? []) {
    if (s.coordSpace === 'normalized-page' && s.normalizedPoints?.length) {
      for (const np of s.normalizedPoints) {
        const px = params.rectPt
          ? params.rectPt.x + np.nx * params.rectPt.width
          : np.nx * origW;
        const py = params.rectPt
          ? params.rectPt.y + np.ny * params.rectPt.height
          : np.ny * origH;
        if (px < 0) minXPt = Math.min(minXPt, px - pad);
        if (px > origW) maxXPt = Math.max(maxXPt, px + pad);
        if (py < 0) minYPt = Math.min(minYPt, py - pad);
        if (py > origH) maxYPt = Math.max(maxYPt, py + pad);
      }
    }
  }

  const lb = params.lockedAnnotationBoundsUV;
  if (lb) {
    if (lb.uMin < 0) minXPt = Math.min(minXPt, lb.uMin * origW - pad);
    if (lb.uMax > 1) maxXPt = Math.max(maxXPt, lb.uMax * origW + pad);
    if (lb.vMin < 0) minYPt = Math.min(minYPt, lb.vMin * origH - pad);
    if (lb.vMax > 1) maxYPt = Math.max(maxYPt, lb.vMax * origH + pad);
  }

  minXPt = Math.floor(minXPt);
  minYPt = Math.floor(minYPt);
  maxXPt = Math.ceil(maxXPt);
  maxYPt = Math.ceil(maxYPt);

  return {
    minXPt,
    minYPt,
    maxXPt,
    maxYPt,
    expandedWidthPt: Math.max(origW, maxXPt - minXPt),
    expandedHeightPt: Math.max(origH, maxYPt - minYPt),
    origOffsetXPt: -minXPt,
    origOffsetYPt: -minYPt,
    scaleX: params.rectPt ? origW / Math.max(1, params.rectPt.width) : 1,
    scaleY: params.rectPt ? origH / Math.max(1, params.rectPt.height) : 1,
  };
}

export function validateSectionPageCountMatch(
  sectionName: string,
  sectionPageCount: number,
  originalPdfPageCount: number,
): { ok: boolean; error?: string } {
  if (sectionPageCount <= 0) {
    return {
      ok: false,
      error: `Section "${sectionName}" has no pages to relink.`,
    };
  }
  if (originalPdfPageCount <= 0) {
    return {
      ok: false,
      error: 'Selected original PDF has 0 pages.',
    };
  }
  if (sectionPageCount !== originalPdfPageCount) {
    return {
      ok: false,
      error: `Page count mismatch: section "${sectionName}" has ${sectionPageCount} page(s), while the selected original PDF has ${originalPdfPageCount} page(s). Only sections whose page count matches the original PDF (e.g. Lesson 1–${originalPdfPageCount}) can be relinked; pages will not be shifted silently.`,
    };
  }
  return { ok: true };
}

function rectIntersectionArea(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number,
): number {
  const ix1 = Math.max(ax1, bx1);
  const iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  return (ix2 - ix1) * (iy2 - iy1);
}

function findBestOverlappingRect(
  stroke: InkStroke,
  placedPages: readonly PlacedPageRect[],
): PlacedPageRect | null {
  if (placedPages.length === 0 || stroke.points.length === 0) return null;

  const pad = 4;
  let bestRect: PlacedPageRect | null = null;
  let bestPointHits = 0;
  let bestArea = 0;

  for (const rect of placedPages) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    const rx1 = rect.x;
    const ry1 = rect.y;
    const rx2 = rect.x + rect.width;
    const ry2 = rect.y + rect.height;

    let pointHits = 0;
    for (const pt of stroke.points) {
      if (pt.x >= rx1 - pad && pt.x <= rx2 + pad && pt.y >= ry1 - pad && pt.y <= ry2 + pad) {
        pointHits++;
      }
    }

    const area = rectIntersectionArea(
      stroke.bbox.minX,
      stroke.bbox.minY,
      stroke.bbox.maxX,
      stroke.bbox.maxY,
      rx1,
      ry1,
      rx2,
      ry2,
    );

    if (pointHits === 0 && area === 0) continue;

    if (
      pointHits > bestPointHits ||
      (pointHits === bestPointHits && area > bestArea)
    ) {
      bestPointHits = pointHits;
      bestArea = area;
      bestRect = rect;
    }
  }

  if (bestRect) return bestRect;

  // For relinked original-base printouts, margin strokes outside the original tile boundary
  // vertically aligned with a placed page attach to that page so they trigger expanded canvas export.
  const midX = (stroke.bbox.minX + stroke.bbox.maxX) * 0.5;
  const midY = (stroke.bbox.minY + stroke.bbox.maxY) * 0.5;
  for (const rect of placedPages) {
    if (!rect.isOriginalBase) continue;
    const cr = getContentRect(rect);
    if (
      midY >= rect.y - 24 &&
      midY <= rect.y + rect.height + 24 &&
      midX >= cr.x - cr.width * 1.5 &&
      midX <= cr.x + cr.width * 3.0
    ) {
      return rect;
    }
  }

  return null;
}

/**
 * Attaches resolution-independent printout-normalised (u, v) coordinates when a
 * stroke overlaps a placed printout page rect or its expanded margin zone. For
 * relinked original-base pages the coordinates are relative to the detected
 * printout sub-rect; for other printouts they are relative to the full content
 * rect.
 */
export function attachNormalizedCoordinates(
  stroke: InkStroke,
  placedPages: readonly PlacedPageRect[],
): InkStroke {
  const target = findBestOverlappingRect(stroke, placedPages);
  if (!target) {
    return stroke;
  }

  const strokeRect = getStrokeRect(target);
  const w = Math.max(1, strokeRect.width);
  const h = Math.max(1, strokeRect.height);

  const normalizedPoints: NormalizedInkPoint[] = stroke.points.map((pt) => ({
    nx: (pt.x - strokeRect.x) / w,
    ny: (pt.y - strokeRect.y) / h,
    p: pt.p,
    tx: pt.tx,
    ty: pt.ty,
    t: pt.t,
  }));

  const widthPt =
    target.rawWidthPt && target.rawWidthPt > 0
      ? Number((stroke.size * (target.rawWidthPt / w)).toFixed(4))
      : stroke.size;

  return {
    ...stroke,
    coordSpace: 'normalized-page',
    printoutId: target.printoutId,
    printoutPageIndex: target.pageIndex,
    normalizedPoints,
    widthPt,
  };
}

/**
 * Resolves a stroke stored in 'normalized-page' (u, v) coordinates back into world-space
 * InkPoints & bbox for the matching PlacedPageRect's content rect (preserving u/v < 0 or > 1 margins).
 */
export function resolveStrokeToPageRect(
  stroke: InkStroke,
  placedPages: readonly PlacedPageRect[],
): InkStroke {
  if (
    stroke.coordSpace !== 'normalized-page' ||
    !stroke.normalizedPoints ||
    stroke.normalizedPoints.length === 0
  ) {
    return stroke;
  }

  const targetPageIndex = stroke.printoutPageIndex ?? 0;
  const rect = placedPages.find(
    (r) =>
      (stroke.printoutId ? r.printoutId === stroke.printoutId : true) &&
      r.pageIndex === targetPageIndex,
  );
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return stroke;
  }

  const strokeRect = getStrokeRect(rect);
  const cw = Math.max(1, strokeRect.width);
  const ch = Math.max(1, strokeRect.height);

  const points: InkPoint[] = stroke.normalizedPoints.map((np) => ({
    x: strokeRect.x + np.nx * cw,
    y: strokeRect.y + np.ny * ch,
    p: np.p,
    tx: np.tx,
    ty: np.ty,
    t: np.t,
  }));

  const resolvedSize =
    stroke.widthPt && rect.rawWidthPt && rect.rawWidthPt > 0
      ? Math.max(0.5, Number((stroke.widthPt * (cw / rect.rawWidthPt)).toFixed(3)))
      : stroke.size;

  return {
    ...stroke,
    points,
    size: resolvedSize,
    bbox: computeStrokeBBox(points, Math.max(4, resolvedSize)),
  };
}

/**
 * Converts legacy world/pixel-coordinate strokes drawn over a known page rectangle
 * (0..oldWidth, 0..oldHeight) into resolution-independent normalised coordinates.
 */
export function convertLegacyPixelStrokesToNormalized(
  strokes: readonly InkStroke[],
  oldWidth: number,
  oldHeight: number,
  printoutId?: string,
  printoutPageIndex?: number,
): InkStroke[] {
  const safeW = Math.max(1, oldWidth);
  const safeH = Math.max(1, oldHeight);

  return strokes.map((stroke) => {
    if (stroke.coordSpace === 'normalized-page' && stroke.normalizedPoints?.length) {
      return {
        ...stroke,
        printoutId: stroke.printoutId ?? printoutId,
        printoutPageIndex: stroke.printoutPageIndex ?? printoutPageIndex ?? 0,
      };
    }

    const normalizedPoints: NormalizedInkPoint[] = stroke.points.map((pt) => ({
      nx: pt.x / safeW,
      ny: pt.y / safeH,
      p: pt.p,
      tx: pt.tx,
      ty: pt.ty,
      t: pt.t,
    }));

    return {
      ...stroke,
      coordSpace: 'normalized-page',
      printoutId: printoutId ?? stroke.printoutId,
      printoutPageIndex: printoutPageIndex ?? stroke.printoutPageIndex ?? 0,
      normalizedPoints,
      widthPt: stroke.widthPt ?? stroke.size,
    };
  });
}
