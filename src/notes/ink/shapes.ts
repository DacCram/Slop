import { computeStrokeBBox, distanceToSegmentSq } from './geometry';
import type { InkPoint, InkStroke, RulerState, ShapeKind } from './types';

function makeUniformPoints(
  coords: Array<{ x: number; y: number }>,
  basePoint: InkPoint,
): InkPoint[] {
  return coords.map((c, idx) => ({
    x: c.x,
    y: c.y,
    p: basePoint.p || 0.65,
    tx: 0,
    ty: 0,
    t: basePoint.t + idx * 4,
  }));
}

function interpolatePolyline(vertices: Array<{ x: number; y: number }>, step = 12): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(2, Math.ceil(dist / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  out.push(vertices[vertices.length - 1]);
  return out;
}

/**
 * Classifies a held freehand stroke into a clean geometric shape
 * (line, arrow, rectangle, circle/ellipse, triangle, or diamond).
 */
export function detectAndSnapShape(
  points: readonly InkPoint[],
  opts?: {
    /** Only ever return a straight line (the held-highlighter straighten). */
    lineOnly?: boolean;
    /** Snap to horizontal/vertical within this many degrees (default 6). */
    horizontalSnapDeg?: number;
  },
): { shapeKind: ShapeKind; points: InkPoint[] } | null {
  if (points.length < 4) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const bbox = computeStrokeBBox(points, 0);
  const w = Math.max(1, bbox.maxX - bbox.minX);
  const h = Math.max(1, bbox.maxY - bbox.minY);
  const diag = Math.hypot(w, h);
  if (diag < 18) return null;

  let pathLen = 0;
  for (let i = 1; i < points.length; i++) {
    pathLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const directDist = Math.hypot(last.x - first.x, last.y - first.y);

  // 1. Line or Arrow: mostly straight from first to last
  if (directDist > 20 && pathLen <= directDist * 1.28) {
    // Snap horizontal/vertical if within 6 degrees
    let x1 = first.x;
    let y1 = first.y;
    let x2 = last.x;
    let y2 = last.y;
    const angle = Math.abs(Math.atan2(y2 - y1, x2 - x1));
    const snap = ((opts?.horizontalSnapDeg ?? 6) * Math.PI) / 180;
    if (angle < snap || Math.abs(angle - Math.PI) < snap) {
      y2 = y1;
    } else if (Math.abs(angle - Math.PI / 2) < snap) {
      x2 = x1;
    }
    return {
      shapeKind: 'line',
      points: makeUniformPoints(interpolatePolyline([{ x: x1, y: y1 }, { x: x2, y: y2 }]), first),
    };
  }

  if (opts?.lineOnly) return null;

  // Check if closed shape (start and end reasonably close)
  const closedDist = Math.hypot(last.x - first.x, last.y - first.y);
  if (closedDist > diag * 0.45) {
    // Could be an arrow (line + short barb at end)
    const threeQuarter = points[Math.floor(points.length * 0.72)];
    const shaftDist = Math.hypot(threeQuarter.x - first.x, threeQuarter.y - first.y);
    if (shaftDist > 30 && closedDist > shaftDist * 0.6) {
      const ang = Math.atan2(threeQuarter.y - first.y, threeQuarter.x - first.x);
      const headLen = Math.min(20, Math.max(10, shaftDist * 0.16));
      const tip = threeQuarter;
      const b1 = {
        x: tip.x - headLen * Math.cos(ang - 0.5),
        y: tip.y - headLen * Math.sin(ang - 0.5),
      };
      const b2 = {
        x: tip.x - headLen * Math.cos(ang + 0.5),
        y: tip.y - headLen * Math.sin(ang + 0.5),
      };
      return {
        shapeKind: 'arrow',
        points: makeUniformPoints(
          interpolatePolyline([{ x: first.x, y: first.y }, tip, b1, tip, b2]),
          first,
        ),
      };
    }
    return null;
  }

  // 2. Closed shape: distinguish Ellipse/Circle vs Rectangle vs Diamond vs Triangle
  const cx = (bbox.minX + bbox.maxX) * 0.5;
  const cy = (bbox.minY + bbox.maxY) * 0.5;
  const rx = w * 0.5;
  const ry = h * 0.5;

  // Measure normalized radial variance for ellipse fit
  let radialErrSum = 0;
  for (const pt of points) {
    const nr = Math.hypot((pt.x - cx) / Math.max(1, rx), (pt.y - cy) / Math.max(1, ry));
    radialErrSum += Math.abs(nr - 1);
  }
  const meanRadialErr = radialErrSum / points.length;

  // Measure corner occupancy for rectangle fit
  let cornerHits = 0;
  const corners = [
    { x: bbox.minX, y: bbox.minY },
    { x: bbox.maxX, y: bbox.minY },
    { x: bbox.maxX, y: bbox.maxY },
    { x: bbox.minX, y: bbox.maxY },
  ];
  for (const c of corners) {
    if (points.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < diag * 0.18)) {
      cornerHits++;
    }
  }

  // Measure midpoint occupancy for diamond fit
  const midpoints = [
    { x: cx, y: bbox.minY },
    { x: bbox.maxX, y: cy },
    { x: cx, y: bbox.maxY },
    { x: bbox.minX, y: cy },
  ];
  let diamondHits = 0;
  for (const m of midpoints) {
    if (points.some((p) => Math.hypot(p.x - m.x, p.y - m.y) < diag * 0.15)) {
      diamondHits++;
    }
  }

  if (meanRadialErr <= 0.16) {
    const circlePts: Array<{ x: number; y: number }> = [];
    const segs = 40;
    const isCircle = Math.abs(w - h) / Math.max(w, h) < 0.22;
    const finalRx = isCircle ? (rx + ry) * 0.5 : rx;
    const finalRy = isCircle ? (rx + ry) * 0.5 : ry;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      circlePts.push({ x: cx + Math.cos(a) * finalRx, y: cy + Math.sin(a) * finalRy });
    }
    return {
      shapeKind: 'ellipse',
      points: makeUniformPoints(circlePts, first),
    };
  }

  if (cornerHits >= 3) {
    return {
      shapeKind: 'rect',
      points: makeUniformPoints(
        interpolatePolyline([
          { x: bbox.minX, y: bbox.minY },
          { x: bbox.maxX, y: bbox.minY },
          { x: bbox.maxX, y: bbox.maxY },
          { x: bbox.minX, y: bbox.maxY },
          { x: bbox.minX, y: bbox.minY },
        ]),
        first,
      ),
    };
  }

  if (diamondHits >= 3 && cornerHits <= 1) {
    return {
      shapeKind: 'diamond',
      points: makeUniformPoints(
        interpolatePolyline([
          { x: cx, y: bbox.minY },
          { x: bbox.maxX, y: cy },
          { x: cx, y: bbox.maxY },
          { x: bbox.minX, y: cy },
          { x: cx, y: bbox.minY },
        ]),
        first,
      ),
    };
  }

  // Fallback to triangle
  return {
    shapeKind: 'triangle',
    points: makeUniformPoints(
      interpolatePolyline([
        { x: cx, y: bbox.minY },
        { x: bbox.maxX, y: bbox.maxY },
        { x: bbox.minX, y: bbox.maxY },
        { x: cx, y: bbox.minY },
      ]),
      first,
    ),
  };
}

/**
 * Detects a rapid back-and-forth scribble gesture and returns IDs of overlapped strokes to erase.
 */
export function detectScribbleToErase(
  points: readonly InkPoint[],
  existingStrokes: readonly InkStroke[],
): string[] {
  if (points.length < 5 || existingStrokes.length === 0) return [];
  const bbox = computeStrokeBBox(points, 12);
  const w = bbox.maxX - bbox.minX;
  const h = bbox.maxY - bbox.minY;
  if (w > 520 || h > 520 || Math.hypot(w, h) < 16) return [];

  // Stride-window directional reversal detector (works on smooth curved zig-zags too)
  let reversals = 0;
  let anchor = points[0];
  let prevDx = 0;
  let prevDy = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - anchor.x;
    const dy = points[i].y - anchor.y;
    if (Math.hypot(dx, dy) < 10) continue;
    if (prevDx !== 0 || prevDy !== 0) {
      const dot = dx * prevDx + dy * prevDy;
      if (dot < 0) reversals++;
    }
    prevDx = dx;
    prevDy = dy;
    anchor = points[i];
  }

  if (reversals < 3) return [];

  const hitIds: string[] = [];
  for (const s of existingStrokes) {
    const overlapsBox =
      s.bbox.maxX >= bbox.minX &&
      s.bbox.minX <= bbox.maxX &&
      s.bbox.maxY >= bbox.minY &&
      s.bbox.minY <= bbox.maxY;
    if (!overlapsBox) continue;

    const hit =
      s.points.some((sp) =>
        points.some((qp, idx) =>
          idx > 0
            ? distanceToSegmentSq(sp.x, sp.y, points[idx - 1].x, points[idx - 1].y, qp.x, qp.y) <
              324
            : false,
        ),
      ) ||
      points.some((qp) =>
        s.points.some((sp, idx) =>
          idx > 0
            ? distanceToSegmentSq(qp.x, qp.y, s.points[idx - 1].x, s.points[idx - 1].y, sp.x, sp.y) <
              324
            : false,
        ),
      );
    if (hit) hitIds.push(s.id);
  }
  return hitIds;
}

/**
 * Checks if a stroke forms a closed loop around existing content (for circle-to-lasso).
 */
export function isClosedLoopGesture(points: readonly InkPoint[]): boolean {
  if (points.length < 14) return false;
  const first = points[0];
  const last = points[points.length - 1];
  const bbox = computeStrokeBBox(points, 0);
  const diag = Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
  if (diag < 40) return false;
  return Math.hypot(last.x - first.x, last.y - first.y) < diag * 0.25;
}

export const RULER_HALF_HEIGHT = 32;

/**
 * Snaps a point to the nearest physical straightedge of the active ruler (top or bottom edge).
 */
export function snapPointToRuler(
  x: number,
  y: number,
  ruler: RulerState,
  snapDist = 26,
  lockedEdge?: -1 | 1,
): { x: number; y: number; snapped: boolean; edge?: -1 | 1 } {
  if (!ruler.visible) return { x, y, snapped: false };
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;

  const dx = x - ruler.cx;
  const dy = y - ruler.cy;
  const along = dx * ux + dy * uy;
  const perp = dx * nx + dy * ny;

  if (Math.abs(along) <= ruler.length * 0.56) {
    const edge: -1 | 1 = lockedEdge ?? (perp < 0 ? -1 : 1);
    const edgeOffset = edge * RULER_HALF_HEIGHT;
    if (lockedEdge !== undefined || Math.abs(perp - edgeOffset) <= snapDist) {
      return {
        x: ruler.cx + along * ux + edgeOffset * nx,
        y: ruler.cy + along * uy + edgeOffset * ny,
        snapped: true,
        edge,
      };
    }
  }
  return { x, y, snapped: false };
}
