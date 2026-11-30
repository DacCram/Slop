import { cleanupHandwritingStroke } from './cleanup';
import { resolveStrokeToPageRect, type PlacedPageRect } from './coordinates';
import { computeStrokeBBox } from './geometry';
import type { InkPoint, InkStroke, NormalizedInkPoint } from './types';

/** Least-squares scale/offset for one axis from (normalised, resolved) sample pairs. */
function fitAxis(norm: number[], world: number[]): { scale: number; offset: number } | null {
  const n = norm.length;
  if (n < 2) return null;
  const mn = norm.reduce((a, v) => a + v, 0) / n;
  const mw = world.reduce((a, v) => a + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (norm[i] - mn) * (world[i] - mw);
    den += (norm[i] - mn) ** 2;
  }
  if (den < 1e-12) return null;
  const scale = num / den;
  if (!Number.isFinite(scale) || Math.abs(scale) < 1e-6) return null;
  return { scale, offset: mw - scale * mn };
}

/**
 * The explicit "Tidy" action for a lasso selection: applies strong handwriting cleanup to a pen
 * stroke after the fact. Strokes anchored to a document page (normalised coordinates) are
 * cleaned in page space and written back as normalised points so they stay pinned to the page.
 * Highlighter strokes, snapped shapes and anything that cannot be resolved are returned as-is.
 */
export function tidyStroke(
  stroke: InkStroke,
  placedPages: readonly PlacedPageRect[],
  scale: number,
): InkStroke {
  if (stroke.tool !== 'pen' || stroke.shapeKind || stroke.points.length < 3) return stroke;

  if (stroke.coordSpace === 'normalized-page' && stroke.normalizedPoints?.length) {
    const resolved = resolveStrokeToPageRect(stroke, placedPages);
    const np = stroke.normalizedPoints;
    const rp = resolved.points;
    if (resolved === stroke || rp.length !== np.length || np.length < 3) return stroke;
    const fx = fitAxis(
      np.map((p) => p.nx),
      rp.map((p) => p.x),
    );
    const fy = fitAxis(
      np.map((p) => p.ny),
      rp.map((p) => p.y),
    );
    if (!fx && !fy) return stroke;
    const ax = fx ?? { scale: fy!.scale, offset: rp[0].x - fy!.scale * np[0].nx };
    const ay = fy ?? { scale: fx!.scale, offset: rp[0].y - fx!.scale * np[0].ny };
    const cleaned = cleanupHandwritingStroke(rp, { scale, strength: 'strong' });
    const normalizedPoints: NormalizedInkPoint[] = cleaned.map((p) => ({
      nx: (p.x - ax.offset) / ax.scale,
      ny: (p.y - ay.offset) / ay.scale,
      p: p.p,
      tx: p.tx,
      ty: p.ty,
      t: p.t,
    }));
    const next: InkStroke = { ...stroke, normalizedPoints };
    const reResolved = resolveStrokeToPageRect(next, placedPages);
    const points: InkPoint[] = reResolved.points;
    return { ...next, points, bbox: computeStrokeBBox(points, Math.max(4, stroke.size)) };
  }

  const cleaned = cleanupHandwritingStroke(stroke.points, { scale, strength: 'strong' });
  return { ...stroke, points: cleaned, bbox: computeStrokeBBox(cleaned, Math.max(4, stroke.size)) };
}
