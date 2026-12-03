import type { PageShapeItem, VectorShapeKind } from '../data/types';

/**
 * One source of truth for vector shape geometry: the editor, the PNG/SVG/PDF exports and the
 * page thumbnails all draw from these outlines, so a shape looks the same everywhere.
 *
 * Closed shapes fill their box (x, y, width, height) and turn about its centre by rotationDeg.
 * Lines and arrows run between `from` and `to` when set; older ones (box + rotation only) run
 * across the middle of the box, turned by rotationDeg.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface ShapePath {
  pts: Pt[];
  closed: boolean;
}

export interface ShapeGeometry {
  /** The outline(s): fill closed ones when the shape has a fill. */
  paths: ShapePath[];
  /** Arrowheads: open polylines, stroked only. */
  heads: Pt[][];
  fillable: boolean;
}

export const LINEAR_KINDS: ReadonlySet<VectorShapeKind> = new Set(['line', 'arrow']);

export function isLinearShape(sh: Pick<PageShapeItem, 'kind'>): boolean {
  return LINEAR_KINDS.has(sh.kind);
}

function rotateAbout(p: Pt, c: Pt, rad: number): Pt {
  if (!rad) return p;
  const co = Math.cos(rad);
  const si = Math.sin(rad);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * co - dy * si, y: c.y + dx * si + dy * co };
}

/** World endpoints of a line or arrow. */
export function lineEndpoints(sh: PageShapeItem): { from: Pt; to: Pt } {
  if (sh.from && sh.to) return { from: sh.from, to: sh.to };
  const c = { x: sh.x + sh.width / 2, y: sh.y + sh.height / 2 };
  const rad = ((sh.rotationDeg ?? 0) * Math.PI) / 180;
  return {
    from: rotateAbout({ x: sh.x, y: c.y }, c, rad),
    to: rotateAbout({ x: sh.x + sh.width, y: c.y }, c, rad),
  };
}

/** Box that encloses a line between two points (padded so it is never zero-sized). */
export function boxForLine(from: Pt, to: Pt): Pick<PageShapeItem, 'x' | 'y' | 'width' | 'height'> {
  const pad = 12;
  const minX = Math.min(from.x, to.x) - pad;
  const minY = Math.min(from.y, to.y) - pad;
  return {
    x: minX,
    y: minY,
    width: Math.abs(to.x - from.x) + pad * 2,
    height: Math.abs(to.y - from.y) + pad * 2,
  };
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, segs: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((a1 - a0) * i) / segs;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

function roundedRect(w: number, h: number, r: number): Pt[] {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const q = Math.PI / 2;
  return [
    ...arc(w - rr, rr, rr, -q, 0, 6),
    ...arc(w - rr, h - rr, rr, 0, q, 6),
    ...arc(rr, h - rr, rr, q, 2 * q, 6),
    ...arc(rr, rr, rr, 2 * q, 3 * q, 6),
  ];
}

/** Closed outline in box-local coordinates (0..w, 0..h), before rotation. */
export function localOutline(kind: VectorShapeKind, w: number, h: number): Pt[] {
  switch (kind) {
    case 'rounded-rect':
      return roundedRect(w, h, Math.min(18, w * 0.2, h * 0.2));
    case 'ellipse': {
      const n = 64;
      return Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return { x: w / 2 + (Math.cos(a) * w) / 2, y: h / 2 + (Math.sin(a) * h) / 2 };
      });
    }
    case 'triangle':
      return [
        { x: w / 2, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ];
    case 'diamond':
      return [
        { x: w / 2, y: 0 },
        { x: w, y: h / 2 },
        { x: w / 2, y: h },
        { x: 0, y: h / 2 },
      ];
    case 'hexagon': {
      const inset = w * 0.25;
      return [
        { x: inset, y: 0 },
        { x: w - inset, y: 0 },
        { x: w, y: h / 2 },
        { x: w - inset, y: h },
        { x: inset, y: h },
        { x: 0, y: h / 2 },
      ];
    }
    case 'parallelogram': {
      const skew = Math.min(w * 0.22, h * 0.6);
      return [
        { x: skew, y: 0 },
        { x: w, y: 0 },
        { x: w - skew, y: h },
        { x: 0, y: h },
      ];
    }
    case 'star': {
      const pts: Pt[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 1 : 0.42;
        pts.push({ x: w / 2 + (Math.cos(a) * r * w) / 2, y: h / 2 + (Math.sin(a) * r * h) / 2 + h * 0.04 });
      }
      return pts;
    }
    case 'speech': {
      // A rounded bubble on the top 80%, with a tail from the lower left.
      const bh = h * 0.8;
      const body = roundedRect(w, bh, Math.min(16, w * 0.18, bh * 0.3));
      // Insert the tail along the bottom edge (between the bottom-right and bottom-left arcs).
      const bottomLeftStart = body.findIndex((p, i) => i > 0 && p.y >= bh - 0.01 && p.x < w / 2);
      const tail = [
        { x: w * 0.36, y: bh },
        { x: w * 0.16, y: h },
        { x: w * 0.24, y: bh },
      ];
      const cut = bottomLeftStart > 0 ? bottomLeftStart : Math.floor(body.length / 2);
      return [...body.slice(0, cut), ...tail, ...body.slice(cut)];
    }
    case 'rect':
    default:
      return [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ];
  }
}

export function arrowHeadLength(len: number, strokeWidth: number): number {
  return Math.max(9, Math.min(24, len * 0.18, Math.max(9, strokeWidth * 4.5)));
}

function head(tip: Pt, tail: Pt, len: number): Pt[] {
  const ang = Math.atan2(tip.y - tail.y, tip.x - tail.x);
  const spread = (28 * Math.PI) / 180;
  return [
    { x: tip.x - len * Math.cos(ang - spread), y: tip.y - len * Math.sin(ang - spread) },
    tip,
    { x: tip.x - len * Math.cos(ang + spread), y: tip.y - len * Math.sin(ang + spread) },
  ];
}

export function hasArrowEnd(sh: PageShapeItem): boolean {
  return sh.arrowEnd ?? sh.kind === 'arrow';
}

export function hasArrowStart(sh: PageShapeItem): boolean {
  return sh.arrowStart ?? false;
}

/** The shape's outline and arrowheads in world coordinates. */
export function shapeGeometry(sh: PageShapeItem): ShapeGeometry {
  if (isLinearShape(sh)) {
    const { from, to } = lineEndpoints(sh);
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    const hl = arrowHeadLength(len, sh.strokeWidth || 2);
    const heads: Pt[][] = [];
    if (hasArrowEnd(sh) && len > 2) heads.push(head(to, from, hl));
    if (hasArrowStart(sh) && len > 2) heads.push(head(from, to, hl));
    return { paths: [{ pts: [from, to], closed: false }], heads, fillable: false };
  }
  const w = Math.max(1, sh.width);
  const h = Math.max(1, sh.height);
  const c = { x: sh.x + w / 2, y: sh.y + h / 2 };
  const rad = ((sh.rotationDeg ?? 0) * Math.PI) / 180;
  const pts = localOutline(sh.kind, w, h).map((p) => rotateAbout({ x: sh.x + p.x, y: sh.y + p.y }, c, rad));
  return { paths: [{ pts, closed: true }], heads: [], fillable: true };
}

function fmt(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

export function pointsToSvgPath(pts: readonly Pt[], closed: boolean, map?: (p: Pt) => Pt): string {
  if (pts.length === 0) return '';
  const m = map ?? ((p: Pt) => p);
  const parts = pts.map((p, i) => {
    const q = m(p);
    return `${i === 0 ? 'M' : 'L'}${fmt(q.x)} ${fmt(q.y)}`;
  });
  return parts.join(' ') + (closed ? ' Z' : '');
}

/** SVG path data for the outline only (no heads). */
export function shapeOutlineSvgPath(g: ShapeGeometry, map?: (p: Pt) => Pt): string {
  return g.paths.map((p) => pointsToSvgPath(p.pts, p.closed, map)).join(' ');
}

/** SVG path data for the arrowheads only. */
export function shapeHeadsSvgPath(g: ShapeGeometry, map?: (p: Pt) => Pt): string {
  return g.heads.map((hd) => pointsToSvgPath(hd, false, map)).join(' ');
}

/** Dash pattern for a stroke width, or null for solid. */
export function shapeDashArray(sh: Pick<PageShapeItem, 'dash' | 'strokeWidth'>, scale = 1): number[] | null {
  const sw = Math.max(1, sh.strokeWidth || 2) * scale;
  if (sh.dash === 'dashed') return [sw * 3.2, sw * 2.4];
  if (sh.dash === 'dotted') return [0.01, sw * 2.2];
  return null;
}

/** World-space bounds of everything the shape draws. */
export function shapeBounds(sh: PageShapeItem): { minX: number; minY: number; maxX: number; maxY: number } {
  const g = shapeGeometry(sh);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of [...g.paths.map((p) => p.pts), ...g.heads]) {
    for (const p of path) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Draw a shape onto a 2D canvas in world coordinates (exports, previews). */
export function drawShapeOnCanvas(ctx: CanvasRenderingContext2D, sh: PageShapeItem, color?: string): void {
  const g = shapeGeometry(sh);
  ctx.save();
  ctx.strokeStyle = color ?? (sh.strokeColor || '#141413');
  ctx.lineWidth = Math.max(1, sh.strokeWidth || 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dash = shapeDashArray(sh);
  for (const path of g.paths) {
    ctx.beginPath();
    path.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    if (path.closed) ctx.closePath();
    if (path.closed && sh.fillColor) {
      ctx.fillStyle = sh.fillColor;
      ctx.fill();
    }
    if (dash && typeof ctx.setLineDash === 'function') ctx.setLineDash(dash);
    ctx.stroke();
    if (dash && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  }
  for (const hd of g.heads) {
    ctx.beginPath();
    hd.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  if (sh.label && !isLinearShape(sh)) {
    const fontSize = sh.labelSize ?? 15;
    ctx.fillStyle = sh.labelColor ?? (sh.strokeColor || '#141413');
    ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapLabel(sh.label, sh.width - 16, (t) => ctx.measureText(t).width);
    const cx = sh.x + sh.width / 2;
    const cy = sh.y + (sh.kind === 'speech' ? sh.height * 0.4 : sh.height / 2);
    const rad = ((sh.rotationDeg ?? 0) * Math.PI) / 180;
    ctx.translate(sh.x + sh.width / 2, sh.y + sh.height / 2);
    ctx.rotate(rad);
    ctx.translate(-(sh.x + sh.width / 2), -(sh.y + sh.height / 2));
    const lh = fontSize * 1.25;
    lines.forEach((line, i) => ctx.fillText(line, cx, cy + (i - (lines.length - 1) / 2) * lh));
  }
  ctx.restore();
}

/** Greedy word wrap for shape labels (explicit newlines kept). */
export function wrapLabel(text: string, maxWidth: number, measure: (t: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = words[0];
    for (const word of words.slice(1)) {
      const next = `${line} ${word}`;
      if (measure(next) <= maxWidth) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}
