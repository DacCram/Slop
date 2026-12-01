import {
  buildInkOutline,
  resolveStrokeRenderColor,
  stabilizeHighlighterPoints,
  type InkOutline,
} from './geometry';
import type { InkPoint, InkStroke, PaperTemplate, PenTool } from './types';

type GraphiteSource = HTMLCanvasElement;

const GRAPHITE_CACHE_LIMIT = 32;
const graphiteCanvases = new Map<string, GraphiteSource>();

/** The pencil grain bitmap is deterministic per colour, so draw it once per colour. */
function getGraphitePattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  let source = graphiteCanvases.get(color);
  if (!source) {
    source = document.createElement('canvas');
    source.width = 48;
    source.height = 48;
    const pCtx = source.getContext('2d');
    if (!pCtx) return null;
    pCtx.clearRect(0, 0, 48, 48);
    pCtx.fillStyle = color;
    for (let y = 0; y < 48; y += 2) {
      for (let x = 0; x < 48; x += 2) {
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        if (hash > 24) {
          pCtx.globalAlpha = hash > 140 ? 0.98 : 0.82;
          pCtx.fillRect(x, y, 1.8, 1.8);
        }
      }
    }
    pCtx.globalAlpha = 1;
    if (graphiteCanvases.size >= GRAPHITE_CACHE_LIMIT) {
      const oldest = graphiteCanvases.keys().next().value;
      if (oldest !== undefined) graphiteCanvases.delete(oldest);
    }
    graphiteCanvases.set(color, source);
  }
  if (typeof ctx.createPattern !== 'function') return null;
  return ctx.createPattern(source, 'repeat');
}

export interface DrawStrokeOptions {
  darkPaper?: boolean;
  offsetX?: number;
  offsetY?: number;
  /**
   * Reuse the stroke's outline (and a Path2D where available) across repaints. The cache is
   * keyed by the identity of `stroke.points`, so only pass this for committed strokes whose
   * points array is never mutated in place. Never pass it for a live stroke whose points array
   * grows while drawing.
   */
  cacheOutline?: boolean;
}

type PathSink = Pick<CanvasPath, 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'arc' | 'closePath'>;

interface HighlighterGeometry {
  kind: 'highlighter';
  /** Packed x,y pairs of the stabilised centre line (empty when `dot` is set). */
  line: Float64Array;
  width: number;
  dot: { x: number; y: number; r: number } | null;
}

interface FilledGeometry {
  kind: 'fill';
  outline: InkOutline;
}

type StrokeGeometry = HighlighterGeometry | FilledGeometry;

interface CachedGeometry {
  tool: PenTool;
  size: number;
  count: number;
  geometry: StrokeGeometry;
  path: Path2D | null;
  avgTilt: number;
}

/**
 * Committed-stroke geometry cache. Invariant: a committed stroke's points array is never mutated
 * in place (edits, erasing and splitting always create new arrays), so its identity is a safe
 * key. Entries go away with their strokes. The tool, size and length guards are a cheap safety
 * net against accidental reuse.
 */
const geometryCache = new WeakMap<readonly InkPoint[], CachedGeometry>();

function buildHighlighterGeometry(points: readonly InkPoint[], size: number): HighlighterGeometry {
  const half = Math.max(0.4, size / 2);
  const width = half * 2;
  const pts = stabilizeHighlighterPoints(points, half);
  if (pts.length === 0) return { kind: 'highlighter', line: new Float64Array(0), width, dot: null };
  let length = 0;
  for (let i = 1; i < pts.length; i++) {
    length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  if (pts.length === 1 || length < 0.25) {
    return {
      kind: 'highlighter',
      line: new Float64Array(0),
      width,
      dot: { x: pts[0].x, y: pts[0].y, r: half },
    };
  }
  const line = new Float64Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    line[i * 2] = pts[i].x;
    line[i * 2 + 1] = pts[i].y;
  }
  return { kind: 'highlighter', line, width, dot: null };
}

function buildGeometry(stroke: InkStroke): StrokeGeometry {
  if (stroke.tool === 'highlighter') return buildHighlighterGeometry(stroke.points, stroke.size);
  return { kind: 'fill', outline: buildInkOutline(stroke.points, stroke.tool, stroke.size) };
}

/** Centre line as midpoint quadratics, like the outline edges. */
function traceCentreline(sink: PathSink, line: Float64Array): void {
  const m = line.length / 2;
  if (m < 2) return;
  sink.moveTo(line[0], line[1]);
  for (let i = 1; i < m - 1; i++) {
    const o = i * 2;
    sink.quadraticCurveTo(
      line[o],
      line[o + 1],
      (line[o] + line[o + 2]) * 0.5,
      (line[o + 1] + line[o + 3]) * 0.5,
    );
  }
  sink.lineTo(line[m * 2 - 2], line[m * 2 - 1]);
}

/**
 * Every piece is traced the same way round (left edge forwards, round cap around the front,
 * right edge backwards, round cap around the back), so a single non-zero fill gives the union.
 */
function traceOutline(sink: PathSink, outline: InkOutline): void {
  const dot = outline.dot;
  if (dot) {
    sink.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
    return;
  }
  for (const piece of outline.pieces) {
    const L = piece.left;
    const R = piece.right;
    const m = L.length / 2;
    if (m < 2) continue;
    sink.moveTo(L[0], L[1]);
    for (let i = 1; i < m - 1; i++) {
      const o = i * 2;
      sink.quadraticCurveTo(L[o], L[o + 1], (L[o] + L[o + 2]) * 0.5, (L[o + 1] + L[o + 3]) * 0.5);
    }
    const lx = L[m * 2 - 2];
    const ly = L[m * 2 - 1];
    sink.lineTo(lx, ly);
    const end = piece.end;
    if (end.r > 1e-3) {
      const a = Math.atan2(ly - end.y, lx - end.x);
      sink.arc(end.x, end.y, end.r, a, a + Math.PI, true);
    } else {
      sink.lineTo(R[m * 2 - 2], R[m * 2 - 1]);
    }
    for (let i = m - 2; i >= 1; i--) {
      const o = i * 2;
      sink.quadraticCurveTo(R[o], R[o + 1], (R[o] + R[o - 2]) * 0.5, (R[o + 1] + R[o - 1]) * 0.5);
    }
    sink.lineTo(R[0], R[1]);
    const start = piece.start;
    if (start.r > 1e-3) {
      const a = Math.atan2(R[1] - start.y, R[0] - start.x);
      sink.arc(start.x, start.y, start.r, a, a + Math.PI, true);
    }
    sink.closePath();
  }
}

function averageTilt(points: readonly InkPoint[]): number {
  let sum = 0;
  for (const pt of points) {
    const t = Math.hypot(pt.tx, pt.ty);
    if (Number.isFinite(t)) sum += t;
  }
  return sum / Math.max(1, points.length);
}

function buildPath2D(geometry: StrokeGeometry): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  const path = new Path2D();
  if (geometry.kind === 'highlighter') {
    if (geometry.dot) path.arc(geometry.dot.x, geometry.dot.y, geometry.dot.r, 0, Math.PI * 2);
    else traceCentreline(path, geometry.line);
  } else {
    traceOutline(path, geometry.outline);
  }
  return path;
}

function getCachedGeometry(stroke: InkStroke): CachedGeometry {
  const points = stroke.points;
  const hit = geometryCache.get(points);
  if (hit && hit.tool === stroke.tool && hit.size === stroke.size && hit.count === points.length) {
    return hit;
  }
  const geometry = buildGeometry(stroke);
  const entry: CachedGeometry = {
    tool: stroke.tool,
    size: stroke.size,
    count: points.length,
    geometry,
    path: buildPath2D(geometry),
    avgTilt: stroke.tool === 'pencil' ? averageTilt(points) : 0,
  };
  geometryCache.set(points, entry);
  return entry;
}

function isEmptyGeometry(geometry: StrokeGeometry): boolean {
  if (geometry.kind === 'highlighter') return !geometry.dot && geometry.line.length < 4;
  return !geometry.outline.dot && geometry.outline.pieces.length === 0;
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  options?: DrawStrokeOptions,
): void {
  if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) return;
  const darkPaper = options?.darkPaper ?? false;
  const ox = options?.offsetX ?? 0;
  const oy = options?.offsetY ?? 0;
  const color = resolveStrokeRenderColor(stroke.color, stroke.tool, darkPaper);

  let geometry: StrokeGeometry;
  let path: Path2D | null = null;
  let avgTilt = 0;
  if (options?.cacheOutline) {
    const cached = getCachedGeometry(stroke);
    geometry = cached.geometry;
    path = cached.path;
    avgTilt = cached.avgTilt;
  } else {
    geometry = buildGeometry(stroke);
    if (stroke.tool === 'pencil') avgTilt = averageTilt(stroke.points);
  }
  if (isEmptyGeometry(geometry)) return;

  ctx.save();
  if (ox !== 0 || oy !== 0) {
    ctx.translate(ox, oy);
  }

  if (geometry.kind === 'highlighter') {
    // Full opacity here: the stage applies the highlighter opacity and blend once per layer.
    ctx.globalAlpha = 1;
    if (geometry.dot) {
      ctx.fillStyle = color;
      if (path) {
        ctx.fill(path);
      } else {
        ctx.beginPath();
        ctx.arc(geometry.dot.x, geometry.dot.y, geometry.dot.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // One round-capped, round-joined stroke: its coverage is a union, so however the
      // centre line curls at landing or lift-off there is never a hole or a notch.
      ctx.strokeStyle = color;
      ctx.lineWidth = geometry.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (path) {
        ctx.stroke(path);
      } else {
        ctx.beginPath();
        traceCentreline(ctx, geometry.line);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  let alpha = stroke.opacity;
  if (stroke.tool === 'pencil') {
    const tiltSoftening = Math.min(0.16, (avgTilt / 60) * 0.16);
    alpha = Math.max(0.76, stroke.opacity - tiltSoftening);
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;

  if (path) {
    ctx.fill(path);
  } else {
    ctx.beginPath();
    traceOutline(ctx, geometry.outline);
    ctx.fill();
  }
  if (stroke.tool === 'pencil') {
    const pattern = getGraphitePattern(ctx, color);
    if (pattern) {
      ctx.globalAlpha = Math.min(1, alpha * 1.15);
      ctx.fillStyle = pattern;
      if (path) ctx.fill(path);
      else ctx.fill();
    }
  }
  ctx.restore();
}

export function drawStrokesLayer(
  ctx: CanvasRenderingContext2D,
  strokes: readonly InkStroke[],
  width: number,
  height: number,
  backingScale: number,
  options?: DrawStrokeOptions,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Math.ceil(width * backingScale), Math.ceil(height * backingScale));
  ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
  for (const stroke of strokes) {
    drawStroke(ctx, stroke, options);
  }
  ctx.restore();
}

export interface PaperRenderOptions {
  paperColor?: string;
  lineColor?: string;
  darkPaper?: boolean;
}

export function drawPaperTemplate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  template: PaperTemplate,
  darkPaper: boolean,
  backingScale: number,
  options?: PaperRenderOptions,
): void {
  ctx.save();
  ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
  const bg = options?.paperColor ?? (darkPaper ? '#1A1A19' : '#FDFCF9');
  ctx.fillStyle = darkPaper ? '#1A1A19' : bg;
  ctx.fillRect(0, 0, width, height);

  const lineColor =
    options?.lineColor ?? (darkPaper ? 'rgba(245, 243, 238, 0.08)' : 'rgba(28, 27, 25, 0.085)');
  const marginColor = darkPaper ? 'rgba(224, 130, 98, 0.24)' : 'rgba(217, 119, 87, 0.22)';

  if (template === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 76; y < height - 24; y += 28) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = marginColor;
    ctx.beginPath();
    ctx.moveTo(72.5, 0);
    ctx.lineTo(72.5, height);
    ctx.stroke();
  } else if (template === 'grid') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 24) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 24; y < height; y += 24) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = darkPaper ? 'rgba(245, 243, 238, 0.2)' : 'rgba(28, 27, 25, 0.2)';
    for (let y = 24; y < height - 16; y += 24) {
      for (let x = 24; x < width - 16; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}
