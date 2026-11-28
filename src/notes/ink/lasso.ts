import { computeStrokeBBox, distanceToSegmentSq, hitTestStroke } from './geometry';
import type { TextBoxItem } from '../data/types';
import type { BBox, InkStroke } from './types';

export interface Point2D {
  x: number;
  y: number;
}

export function pointInPolygon(x: number, y: number, polygon: readonly Point2D[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInRect(x: number, y: number, rect: BBox): boolean {
  return x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;
}

export function selectStrokesByPolygon(
  strokes: readonly InkStroke[],
  polygon: readonly Point2D[],
): string[] {
  const selected: string[] = [];
  for (const s of strokes) {
    if (s.points.length === 0) continue;
    const hits = s.points.some((pt) => pointInPolygon(pt.x, pt.y, polygon));
    if (hits) selected.push(s.id);
  }
  return selected;
}

export function computePolygonArea(polygon: readonly Point2D[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += polygon[j].x * polygon[i].y - polygon[i].x * polygon[j].y;
  }
  return Math.abs(sum) * 0.5;
}

export function estimateTightTextBoxRect(tb: TextBoxItem): BBox {
  const lines = (tb.text || '').split(/\r?\n/);
  const maxChars = Math.max(1, ...lines.map((l) => l.length));
  const estW = Math.min(tb.width, Math.max(24, maxChars * tb.fontSize * 0.62 + 16));
  const estH = Math.max(tb.fontSize * 1.6, lines.length * tb.fontSize * 1.45 + 12);
  return {
    minX: tb.x,
    minY: tb.y,
    maxX: tb.x + estW,
    maxY: tb.y + estH,
  };
}

export function selectStrokesByRect(
  strokes: readonly InkStroke[],
  rect: BBox,
): string[] {
  const selected: string[] = [];
  for (const s of strokes) {
    if (s.points.length === 0) continue;
    let insideCount = 0;
    for (const pt of s.points) {
      if (pointInRect(pt.x, pt.y, rect)) insideCount++;
    }
    if (s.points.length <= 2 ? insideCount >= 1 : insideCount / s.points.length >= 0.5) {
      selected.push(s.id);
    }
  }
  return selected;
}

export function selectStrokesByFreeformWithTolerance(
  strokes: readonly InkStroke[],
  path: readonly Point2D[],
  tolerancePx = 10,
): string[] {
  if (path.length === 0) return [];
  if (path.length < 3) {
    const p = path[path.length - 1];
    return strokes.filter((s) => hitTestStroke(s, p.x, p.y, tolerancePx)).map((s) => s.id);
  }
  const area = computePolygonArea(path);
  const isEnclosingLoop = path.length >= 4 && area > 120;
  const tolSq = tolerancePx * tolerancePx;
  const selected: string[] = [];
  for (const s of strokes) {
    if (s.points.length === 0) continue;
    let insideCount = 0;
    for (const pt of s.points) {
      if (pointInPolygon(pt.x, pt.y, path)) insideCount++;
    }
    if (isEnclosingLoop) {
      if (s.points.length <= 2 ? insideCount >= 1 : insideCount / s.points.length >= 0.5) {
        selected.push(s.id);
      }
      continue;
    }
    if (insideCount > 0) {
      selected.push(s.id);
      continue;
    }
    const nearPath = s.points.some((pt) =>
      path.some((lp, idx) =>
        idx > 0
          ? distanceToSegmentSq(pt.x, pt.y, path[idx - 1].x, path[idx - 1].y, lp.x, lp.y) <= tolSq
          : Math.hypot(pt.x - lp.x, pt.y - lp.y) <= tolerancePx,
      ),
    );
    if (nearPath) {
      selected.push(s.id);
      continue;
    }
    const pathNearStroke = path.some((lp) => hitTestStroke(s, lp.x, lp.y, tolerancePx));
    if (pathNearStroke) selected.push(s.id);
  }
  return selected;
}

export function selectStrokeOrTextAtPoint(
  strokes: readonly InkStroke[],
  textBoxes: readonly TextBoxItem[],
  x: number,
  y: number,
  tolerancePx = 14,
): { strokeIds: string[]; textBoxIds: string[] } {
  const hitStroke = strokes.find((s) => hitTestStroke(s, x, y, tolerancePx));
  if (hitStroke) return { strokeIds: [hitStroke.id], textBoxIds: [] };
  const hitBox = textBoxes.find(
    (tb) =>
      x >= tb.x - 6 &&
      x <= tb.x + tb.width + 6 &&
      y >= tb.y - 6 &&
      y <= tb.y + tb.height + 6,
  );
  if (hitBox) return { strokeIds: [], textBoxIds: [hitBox.id] };
  return { strokeIds: [], textBoxIds: [] };
}

export function selectTextBoxesByPolygon(
  textBoxes: readonly TextBoxItem[],
  polygon: readonly Point2D[],
): string[] {
  if (polygon.length === 0) return [];
  const isEnclosingLoop = polygon.length >= 4 && computePolygonArea(polygon) > 120;
  return textBoxes
    .filter((tb) => {
      const tight = estimateTightTextBoxRect(tb);
      if (isEnclosingLoop) {
        const cx = (tight.minX + tight.maxX) * 0.5;
        const cy = (tight.minY + tight.maxY) * 0.5;
        if (pointInPolygon(cx, cy, polygon)) return true;
        const w = tight.maxX - tight.minX;
        const h = tight.maxY - tight.minY;
        let insideCount = 0;
        for (const fx of [0.2, 0.5, 0.8]) {
          for (const fy of [0.2, 0.5, 0.8]) {
            if (pointInPolygon(tight.minX + w * fx, tight.minY + h * fy, polygon)) {
              insideCount++;
            }
          }
        }
        return insideCount >= 5;
      }
      if (polygon.some((pt) => pointInRect(pt.x, pt.y, tight))) return true;
      return false;
    })
    .map((tb) => tb.id);
}

export function selectTextBoxesByRect(
  textBoxes: readonly TextBoxItem[],
  rect: BBox,
): string[] {
  return textBoxes
    .filter((tb) => {
      const tight = estimateTightTextBoxRect(tb);
      const cx = (tight.minX + tight.maxX) * 0.5;
      const cy = (tight.minY + tight.maxY) * 0.5;
      if (pointInRect(cx, cy, rect)) return true;
      const ix = Math.max(0, Math.min(tight.maxX, rect.maxX) - Math.max(tight.minX, rect.minX));
      const iy = Math.max(0, Math.min(tight.maxY, rect.maxY) - Math.max(tight.minY, rect.minY));
      const tightArea = Math.max(1, (tight.maxX - tight.minX) * (tight.maxY - tight.minY));
      return (ix * iy) / tightArea >= 0.35;
    })
    .map((tb) => tb.id);
}

export function computeGroupBBox(strokes: readonly InkStroke[]): BBox | null {
  if (strokes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    if (s.bbox.minX < minX) minX = s.bbox.minX;
    if (s.bbox.minY < minY) minY = s.bbox.minY;
    if (s.bbox.maxX > maxX) maxX = s.bbox.maxX;
    if (s.bbox.maxY > maxY) maxY = s.bbox.maxY;
  }
  return { minX, minY, maxX, maxY };
}

export function translateStrokes(
  strokes: readonly InkStroke[],
  selectedIds: ReadonlySet<string>,
  dx: number,
  dy: number,
): InkStroke[] {
  return strokes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    const nextPts = s.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy }));
    return {
      ...s,
      points: nextPts,
      bbox: computeStrokeBBox(nextPts, Math.max(4, s.size)),
    };
  });
}

export function scaleStrokesAroundCenter(
  strokes: readonly InkStroke[],
  selectedIds: ReadonlySet<string>,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
): InkStroke[] {
  return strokes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    const nextPts = s.points.map((pt) => ({
      ...pt,
      x: cx + (pt.x - cx) * sx,
      y: cy + (pt.y - cy) * sy,
    }));
    return {
      ...s,
      points: nextPts,
      bbox: computeStrokeBBox(nextPts, Math.max(4, s.size)),
    };
  });
}

export function rotateStrokesAroundCenter(
  strokes: readonly InkStroke[],
  selectedIds: ReadonlySet<string>,
  cx: number,
  cy: number,
  angleRad: number,
): InkStroke[] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return strokes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    const nextPts = s.points.map((pt) => {
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      return {
        ...pt,
        x: cx + dx * cos - dy * sin,
        y: cy + dx * sin + dy * cos,
      };
    });
    return {
      ...s,
      points: nextPts,
      bbox: computeStrokeBBox(nextPts, Math.max(4, s.size)),
    };
  });
}

export function recolorSelectedStrokes(
  strokes: readonly InkStroke[],
  selectedIds: ReadonlySet<string>,
  color: string,
): InkStroke[] {
  return strokes.map((s) => (selectedIds.has(s.id) ? { ...s, color } : s));
}

export function duplicateSelectedStrokes(
  strokes: readonly InkStroke[],
  selectedIds: ReadonlySet<string>,
  offset = 24,
): { all: InkStroke[]; newIds: string[] } {
  const dupes: InkStroke[] = [];
  const newIds: string[] = [];
  for (const s of strokes) {
    if (!selectedIds.has(s.id)) continue;
    const newId = `${s.id}_dup_${Math.random().toString(36).slice(2, 6)}`;
    newIds.push(newId);
    const nextPts = s.points.map((pt) => ({ ...pt, x: pt.x + offset, y: pt.y + offset }));
    dupes.push({
      ...s,
      id: newId,
      createdAt: Date.now(),
      points: nextPts,
      bbox: computeStrokeBBox(nextPts, Math.max(4, s.size)),
    });
  }
  return { all: [...strokes, ...dupes], newIds };
}
