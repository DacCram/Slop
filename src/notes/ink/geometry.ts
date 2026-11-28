import { subdivideStrokePoints } from './filter';
import type { BBox, InkPoint, InkStroke, PenTool } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export interface StrokeOutline {
  left: Vec2[];
  right: Vec2[];
  isDot: boolean;
  dotCenter?: Vec2;
  dotRadius?: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function computeStrokeBBox(points: readonly InkPoint[], pad = 4): BBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

/**
 * Computes half-width radius at a single stroke point based on pen/pencil physics,
 * pressure, Apple Pencil tilt, and subtle entry/exit taper.
 */
export function computePointRadius(
  point: InkPoint,
  tool: PenTool,
  baseSize: number,
  distanceAlong: number,
  totalLength: number,
): number {
  const half = Math.max(0.4, baseSize / 2);
  const p = clamp(point.p, 0.04, 1);

  if (tool === 'highlighter') {
    return half;
  }

  if (tool === 'pencil') {
    const taperLen = Math.min(10, totalLength * 0.24);
    let taper = 1;
    if (taperLen > 0.5) {
      const startT = clamp(distanceAlong / taperLen, 0.55, 1);
      const endT = clamp((totalLength - distanceAlong) / taperLen, 0.42, 1);
      taper = Math.min(startT, endT);
    }
    const pressureScale = 0.45 + p * 0.7;
    const tiltMag = clamp(Math.hypot(point.tx, point.ty) / 60, 0, 1);
    const tiltMultiplier = 1 + tiltMag * 1.4;
    return Math.max(0.35, half * pressureScale * tiltMultiplier * taper);
  }

  // OneNote-style confident, full-bodied solid pen ink with crisp rounded caps
  const taperLen = Math.min(3, totalLength * 0.08);
  let taper = 1;
  if (taperLen > 0.5) {
    const startT = clamp(distanceAlong / taperLen, 0.94, 1);
    const endT = clamp((totalLength - distanceAlong) / taperLen, 0.92, 1);
    taper = Math.min(startT, endT);
  }
  const pressureScale = 0.88 + Math.pow(p, 0.7) * 0.34;
  return Math.max(0.5, half * pressureScale * taper);
}

/**
 * Generates left/right variable-width ribbon contour using Catmull-Rom subdivided points.
 */
export function buildStrokeOutline(
  points: readonly InkPoint[],
  tool: PenTool,
  baseSize: number,
): StrokeOutline {
  if (points.length === 0) {
    return { left: [], right: [], isDot: false };
  }

  if (points.length === 1) {
    const r = computePointRadius(points[0], tool, baseSize, 0, 0);
    return {
      left: [],
      right: [],
      isDot: true,
      dotCenter: { x: points[0].x, y: points[0].y },
      dotRadius: r,
    };
  }

  const smoothPts = tool === 'highlighter' ? points : subdivideStrokePoints(points);

  const cumulative: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < smoothPts.length; i++) {
    totalLength += Math.hypot(
      smoothPts[i].x - smoothPts[i - 1].x,
      smoothPts[i].y - smoothPts[i - 1].y,
    );
    cumulative.push(totalLength);
  }

  if (totalLength < 0.25) {
    const r = computePointRadius(smoothPts[0], tool, baseSize, 0, 0);
    return {
      left: [],
      right: [],
      isDot: true,
      dotCenter: { x: smoothPts[0].x, y: smoothPts[0].y },
      dotRadius: r,
    };
  }

  const left: Vec2[] = [];
  const right: Vec2[] = [];

  for (let i = 0; i < smoothPts.length; i++) {
    const curr = smoothPts[i];
    const prev1 = smoothPts[Math.max(0, i - 1)];
    const next1 = smoothPts[Math.min(smoothPts.length - 1, i + 1)];
    const prev2 = smoothPts[Math.max(0, i - 2)];
    const next2 = smoothPts[Math.min(smoothPts.length - 1, i + 2)];

    let dx = (next1.x - prev1.x) + 0.5 * (next2.x - prev2.x);
    let dy = (next1.y - prev1.y) + 0.5 * (next2.y - prev2.y);
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) {
      dx = 1;
      dy = 0;
    } else {
      dx /= len;
      dy /= len;
    }

    const nx = -dy;
    const ny = dx;
    const radius = computePointRadius(curr, tool, baseSize, cumulative[i], totalLength);

    left.push({ x: curr.x + nx * radius, y: curr.y + ny * radius });
    right.push({ x: curr.x - nx * radius, y: curr.y - ny * radius });
  }

  return { left, right, isDot: false };
}

export function distanceToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function getSafeBBox(stroke: InkStroke): BBox {
  const b = stroke.bbox;
  if (
    b &&
    Number.isFinite(b.minX) &&
    Number.isFinite(b.minY) &&
    Number.isFinite(b.maxX) &&
    Number.isFinite(b.maxY)
  ) {
    return b;
  }
  return computeStrokeBBox(Array.isArray(stroke.points) ? stroke.points : [], Math.max(4, stroke.size || 2));
}

export function hitTestStroke(
  stroke: InkStroke,
  x: number,
  y: number,
  eraserRadius: number,
): boolean {
  const pts = stroke?.points;
  if (!Array.isArray(pts) || pts.length === 0) return false;
  const bbox = getSafeBBox(stroke);
  const r = eraserRadius + (stroke.size || 2) * 0.6;
  if (
    x < bbox.minX - r ||
    x > bbox.maxX + r ||
    y < bbox.minY - r ||
    y > bbox.maxY + r
  ) {
    return false;
  }
  const rSq = r * r;
  if (pts.length === 1) {
    const dx = x - pts[0].x;
    const dy = y - pts[0].y;
    return dx * dx + dy * dy <= rSq;
  }
  for (let i = 1; i < pts.length; i++) {
    if (distanceToSegmentSq(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= rSq) {
      return true;
    }
  }
  return false;
}

/**
 * Swept capsule hit-test between consecutive eraser points (ax, ay) -> (bx, by)
 * so fast eraser drags never skip strokes.
 */
export function hitTestStrokeSegment(
  stroke: InkStroke,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  eraserRadius: number,
): boolean {
  const pts = stroke?.points;
  if (!Array.isArray(pts) || pts.length === 0) return false;
  const bbox = getSafeBBox(stroke);
  const r = eraserRadius + (stroke.size || 2) * 0.6;
  const segMinX = Math.min(ax, bx) - r;
  const segMaxX = Math.max(ax, bx) + r;
  const segMinY = Math.min(ay, by) - r;
  const segMaxY = Math.max(ay, by) + r;
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(ay) ||
    !Number.isFinite(bx) ||
    !Number.isFinite(by) ||
    bbox.maxX < segMinX ||
    bbox.minX > segMaxX ||
    bbox.maxY < segMinY ||
    bbox.minY > segMaxY
  ) {
    return false;
  }
  const segLen = Math.hypot(bx - ax, by - ay);
  if (segLen <= Math.max(2, eraserRadius * 0.5)) {
    return hitTestStroke(stroke, bx, by, eraserRadius);
  }
  const step = Math.max(4, eraserRadius * 0.65);
  const steps = Math.min(32, Math.max(1, Math.ceil(segLen / step)));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    if (hitTestStroke(stroke, sx, sy, eraserRadius)) {
      return true;
    }
  }
  return false;
}

export function splitStrokeByEraser(
  stroke: InkStroke,
  x: number,
  y: number,
  eraserRadius: number,
): InkStroke[] {
  const pts = stroke?.points;
  if (!Array.isArray(pts) || pts.length === 0) return [];
  if (!hitTestStroke(stroke, x, y, eraserRadius)) {
    return [stroke];
  }

  const r = eraserRadius + (stroke.size || 2) * 0.45;
  const rSq = r * r;

  if (pts.length === 1) {
    const dx = pts[0].x - x;
    const dy = pts[0].y - y;
    return dx * dx + dy * dy <= rSq ? [] : [stroke];
  }

  const runs: InkPoint[][] = [];
  let current: InkPoint[] = [];

  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const dx = pt.x - x;
    const dy = pt.y - y;
    const hitPoint = dx * dx + dy * dy <= rSq;
    const prevPt = i > 0 ? pts[i - 1] : null;
    const hitPrevSeg =
      prevPt !== null &&
      Number.isFinite(prevPt.x) &&
      Number.isFinite(prevPt.y) &&
      distanceToSegmentSq(x, y, prevPt.x, prevPt.y, pt.x, pt.y) <= rSq;

    if (hitPoint || hitPrevSeg) {
      if (current.length >= 2) {
        runs.push(current);
      }
      current = hitPoint ? [] : [pt];
    } else {
      current.push(pt);
    }
  }

  if (current.length >= 2) {
    runs.push(current);
  }

  return runs.map((run, idx) => ({
    ...stroke,
    id:
      runs.length === 1
        ? stroke.id
        : `${stroke.id}_f${idx}_${Math.random().toString(36).slice(2, 6)}`,
    points: run,
    bbox: computeStrokeBBox(run, Math.max(4, stroke.size || 2)),
    // Clear stale normalized-page fields so commit re-normalizes cleanly from world points
    coordSpace: undefined,
    printoutId: undefined,
    printoutPageIndex: undefined,
    normalizedPoints: undefined,
    widthPt: undefined,
  }));
}

export function splitStrokeByEraserSegment(
  stroke: InkStroke,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  eraserRadius: number,
): InkStroke[] {
  if (!hitTestStrokeSegment(stroke, ax, ay, bx, by, eraserRadius)) {
    return [stroke];
  }
  const segLen = Math.hypot(bx - ax, by - ay);
  if (segLen <= Math.max(2, eraserRadius * 0.5)) {
    return splitStrokeByEraser(stroke, bx, by, eraserRadius);
  }
  const step = Math.max(4, eraserRadius * 0.6);
  const steps = Math.min(24, Math.max(1, Math.ceil(segLen / step)));
  let fragments: InkStroke[] = [stroke];
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    const nextFragments: InkStroke[] = [];
    for (const frag of fragments) {
      nextFragments.push(...splitStrokeByEraser(frag, sx, sy, eraserRadius));
    }
    fragments = nextFragments;
    if (fragments.length === 0) break;
  }
  return fragments;
}

export function computeSafeBackingScale(
  pageWidth: number,
  pageHeight: number,
  zoom: number,
  dpr: number,
): number {
  const safeW = Math.max(1, pageWidth);
  const safeH = Math.max(1, pageHeight);
  const desired = Math.min(Math.max(1, zoom * Math.max(1, dpr)), 4);
  const maxDimScale = Math.min(4096 / safeW, 4096 / safeH);
  const maxAreaScale = Math.sqrt(12_000_000 / (safeW * safeH));
  return Math.max(0.5, Math.min(desired, maxDimScale, maxAreaScale));
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 3 && clean.length !== 6) return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return null;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function relativeLum(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Inverts dark ink colours for crisp legibility on dark paper mode while preserving
 * highlighter hues and already-light inks. Pure #000000 becomes pure #ffffff.
 */
export function resolveStrokeRenderColor(
  hex: string,
  tool: PenTool,
  darkPaper: boolean,
): string {
  if (!darkPaper || tool === 'highlighter') return hex;
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;

  const lum = relativeLum(rgb.r, rgb.g, rgb.b);
  if (lum < 0.06) {
    return '#ffffff';
  }
  if (lum < 0.24) {
    const lift = 0.56;
    const r = Math.round(rgb.r + (255 - rgb.r) * lift);
    const g = Math.round(rgb.g + (255 - rgb.g) * lift);
    const b = Math.round(rgb.b + (255 - rgb.b) * lift);
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  return hex;
}
