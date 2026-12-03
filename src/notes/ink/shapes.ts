import { computeStrokeBBox, distanceToSegmentSq } from './geometry';
import type { InkPoint, InkStroke, RulerState, ShapeKind } from './types';
import { recognizeShape, type RecognizedShape, type RecognizeOptions } from './shapeRecognizer';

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


/**
 * Classifies a held freehand stroke into clean geometry (see shapeRecognizer.ts): a line,
 * arrow, triangle, rectangle/square, diamond, polygon, or circle/ellipse; null when unsure.
 */
export function detectAndSnapShape(
  points: readonly InkPoint[],
  opts?: RecognizeOptions,
): { shapeKind: ShapeKind; points: InkPoint[]; recognized: RecognizedShape } | null {
  const recognized = recognizeShape(points, opts);
  if (!recognized) return null;
  return {
    shapeKind: recognized.kind,
    points: makeUniformPoints(recognized.outline, points[0]),
    recognized,
  };
}

/** Ink points for an (adjusted) recognized shape, styled like the stroke that drew it. */
export function recognizedShapeToInk(shape: RecognizedShape, basePoint: InkPoint): InkPoint[] {
  return makeUniformPoints(shape.outline, basePoint);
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
