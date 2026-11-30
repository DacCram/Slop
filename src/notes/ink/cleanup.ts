import type { InkPoint } from './types';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const SHARP_CORNER_DEG = 55;
const HORIZ_MAX_SLOPE_DEG = 6;

export type HandwritingCleanupStrength = 'gentle' | 'strong';

export interface HandwritingCleanupOptions {
  /**
   * Current zoom (screen px per world unit). Thresholds are defined in screen pixels so the
   * cleanup feels identical at every zoom level. Defaults to 1.
   */
  scale?: number;
  /** 'gentle' is applied live to every stroke; 'strong' is the explicit "Tidy" action. */
  strength?: HandwritingCleanupStrength;
}

interface Params {
  unit: number;
  jitterDist: number;
  cornerWindow: number;
  sigma: number;
  hookLen: number;
  straightenWeight: number;
  lineWeight: number;
}

function resolveParams(opts?: HandwritingCleanupOptions): Params {
  const unit = 1 / clamp(opts?.scale ?? 1, 0.25, 6);
  const strong = opts?.strength === 'strong';
  return {
    unit,
    jitterDist: (strong ? 1.4 : 1.0) * unit,
    cornerWindow: 3.2 * unit,
    sigma: (strong ? 2.6 : 1.5) * unit,
    hookLen: (strong ? 4 : 2.6) * unit,
    straightenWeight: strong ? 0.92 : 0.85,
    lineWeight: strong ? 0.86 : 0.78,
  };
}

function turnAngleDeg(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const v1x = bx - ax;
  const v1y = by - ay;
  const v2x = cx - bx;
  const v2y = cy - by;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-4 || len2 < 1e-4) return 0;
  const cos = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

function cumulativeArc(pts: readonly InkPoint[]): number[] {
  const arc = new Array<number>(pts.length).fill(0);
  for (let i = 1; i < pts.length; i++) {
    arc[i] = arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return arc;
}

/**
 * Pencil strokes often start or end with a tiny flick ("hook") as the nib lands or lifts.
 * Trim a hook only when it is very short (a few screen px) and doubles back sharply.
 */
function trimHooks(pts: InkPoint[], p: Params): InkPoint[] {
  if (pts.length < 5) return pts;
  const arc = cumulativeArc(pts);
  const total = arc[arc.length - 1];
  if (total < p.hookLen * 4) return pts;

  let start = 0;
  for (let i = 1; i < pts.length - 2 && arc[i] <= p.hookLen; i++) {
    const after = pts.findIndex((_q, k) => k > i && arc[k] - arc[i] >= p.cornerWindow);
    if (after < 0) break;
    if (turnAngleDeg(pts[0].x, pts[0].y, pts[i].x, pts[i].y, pts[after].x, pts[after].y) > 100) start = i;
  }
  let end = pts.length - 1;
  for (let i = pts.length - 2; i > start + 1 && total - arc[i] <= p.hookLen; i--) {
    let before = -1;
    for (let k = i - 1; k >= 0; k--) {
      if (arc[i] - arc[k] >= p.cornerWindow) {
        before = k;
        break;
      }
    }
    if (before < 0) break;
    const last = pts[pts.length - 1];
    if (turnAngleDeg(pts[before].x, pts[before].y, pts[i].x, pts[i].y, last.x, last.y) > 100) end = i;
  }
  return start === 0 && end === pts.length - 1 ? pts : pts.slice(start, end + 1);
}

/**
 * Corner detection measured over arc length rather than neighbouring samples, so it is stable
 * at 240 Hz Pencil sampling (where neighbour-to-neighbour angles are mostly noise) and still
 * finds a corner that is spread across several samples. Keeps only the sharpest point of each
 * corner (non-maximum suppression).
 */
function detectCorners(pts: readonly InkPoint[], arc: readonly number[], window: number): boolean[] {
  const n = pts.length;
  const isCorner = new Array<boolean>(n).fill(false);
  if (n === 0) return isCorner;
  isCorner[0] = true;
  isCorner[n - 1] = true;
  if (n < 3) return isCorner;

  const turn = new Array<number>(n).fill(0);
  let back = 0;
  let fwd = 0;
  for (let i = 1; i < n - 1; i++) {
    while (back < i - 1 && arc[i] - arc[back + 1] >= window) back++;
    if (fwd < i + 1) fwd = i + 1;
    while (fwd < n - 1 && arc[fwd] - arc[i] < window) fwd++;
    const a = pts[back];
    const b = pts[i];
    const c = pts[fwd];
    turn[i] = turnAngleDeg(a.x, a.y, b.x, b.y, c.x, c.y);
  }

  for (let i = 1; i < n - 1; i++) {
    if (turn[i] <= SHARP_CORNER_DEG) continue;
    let isMax = true;
    for (let k = i - 1; k >= 1 && arc[i] - arc[k] < window; k--) {
      if (turn[k] > turn[i]) {
        isMax = false;
        break;
      }
    }
    if (isMax) {
      for (let k = i + 1; k < n - 1 && arc[k] - arc[i] < window; k++) {
        if (turn[k] >= turn[i]) {
          isMax = false;
          break;
        }
      }
    }
    if (isMax) isCorner[i] = true;
  }
  return isCorner;
}

/**
 * Deterministic local handwriting stroke cleanup:
 * - Removes micro-jitter (sub-pixel steps) and trims tiny Pencil landing/lift-off hooks
 * - Preserves sharp corners so letters like M/W/A/7 stay crisp
 * - Smooths tremor with an arc-length Gaussian that fades out towards corners
 * - Stabilises slight wobble on near-straight and near-horizontal runs (underlines, bars)
 * - Smooths interior pressure transitions
 * Thresholds are in screen pixels (see `scale`), so results don't change with zoom.
 */
export function cleanupHandwritingStroke(
  points: readonly InkPoint[],
  opts?: HandwritingCleanupOptions,
): InkPoint[] {
  const count = points.length;
  if (count === 0) return [];
  if (count === 1) return [{ ...points[0] }];
  if (count === 2) return [{ ...points[0] }, { ...points[1] }];

  const p = resolveParams(opts);

  // 1. Drop micro-jitter samples (keep the exact first and last point).
  const deduped: InkPoint[] = [{ ...points[0] }];
  for (let i = 1; i < count - 1; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = points[i];
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) >= p.jitterDist) deduped.push({ ...curr });
  }
  const exactEnd = { ...points[count - 1] };
  if (deduped.length > 1) {
    const last = deduped[deduped.length - 1];
    if (Math.hypot(exactEnd.x - last.x, exactEnd.y - last.y) < p.jitterDist) deduped.pop();
  }
  deduped.push(exactEnd);
  if (deduped.length <= 2) {
    return [{ ...points[0] }, { ...points[count - 1] }];
  }

  // 2. Trim landing / lift-off hooks.
  const trimmed = trimHooks(deduped, p);
  const n = trimmed.length;
  if (n <= 2) return trimmed.map((pt) => ({ ...pt }));
  const startPt = { ...trimmed[0] };
  const endPt = { ...trimmed[n - 1] };

  // 3. Corners (arc-length window + non-maximum suppression).
  const arc = cumulativeArc(trimmed);
  const isCorner = detectCorners(trimmed, arc, p.cornerWindow);
  const cornerIdx: number[] = [];
  for (let i = 0; i < n; i++) if (isCorner[i]) cornerIdx.push(i);

  // 4. Corner-respecting Gaussian smoothing in arc length. Each point is averaged only with
  //    points of its own corner-to-corner run, and the kernel narrows near the run's ends so
  //    corners and endpoints stay exactly where they were drawn.
  const spatial = trimmed.map((pt) => ({ ...pt }));
  for (let c = 0; c < cornerIdx.length - 1; c++) {
    const s0 = cornerIdx[c];
    const s1 = cornerIdx[c + 1];
    for (let i = s0 + 1; i < s1; i++) {
      const distToAnchor = Math.min(arc[i] - arc[s0], arc[s1] - arc[i]);
      const sigma = Math.min(p.sigma, distToAnchor / 2);
      if (sigma < 0.05 * p.unit) continue;
      const reach = sigma * 3;
      const inv2s2 = 1 / (2 * sigma * sigma);
      let wSum = 0;
      let xSum = 0;
      let ySum = 0;
      for (let k = i; k >= s0 && arc[i] - arc[k] <= reach; k--) {
        const d = arc[i] - arc[k];
        const w = Math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += trimmed[k].x * w;
        ySum += trimmed[k].y * w;
      }
      for (let k = i + 1; k <= s1 && arc[k] - arc[i] <= reach; k++) {
        const d = arc[k] - arc[i];
        const w = Math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += trimmed[k].x * w;
        ySum += trimmed[k].y * w;
      }
      if (wSum > 0) {
        spatial[i].x = xSum / wSum;
        spatial[i].y = ySum / wSum;
      }
    }
  }

  // 5. Stabilise wobble on near-straight runs between corners.
  for (let c = 0; c < cornerIdx.length - 1; c++) {
    const startIdx = cornerIdx[c];
    const endIdx = cornerIdx[c + 1];
    if (endIdx - startIdx < 2) continue;

    const a = spatial[startIdx];
    const b = spatial[endIdx];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    const absDx = Math.abs(dx);
    if (segLen < 16 * p.unit) continue;

    const slopeDeg = (Math.atan2(Math.abs(dy), absDx) * 180) / Math.PI;
    const isNearHorizontal = absDx >= 16 * p.unit && slopeDeg <= HORIZ_MAX_SLOPE_DEG;

    let maxPerpDev = 0;
    let maxVertDev = 0;
    for (let k = startIdx + 1; k < endIdx; k++) {
      const px = spatial[k].x - a.x;
      const py = spatial[k].y - a.y;
      maxPerpDev = Math.max(maxPerpDev, Math.abs(px * dy - py * dx) / segLen);
      if (absDx > 0) {
        const t = clamp(px / dx, 0, 1);
        maxVertDev = Math.max(maxVertDev, Math.abs(spatial[k].y - (a.y + dy * t)));
      }
    }

    if (isNearHorizontal && maxVertDev <= Math.max(4.5 * p.unit, absDx * 0.08)) {
      for (let k = startIdx + 1; k < endIdx; k++) {
        const t = clamp((spatial[k].x - a.x) / dx, 0, 1);
        const lineY = a.y + dy * t;
        spatial[k].y += (lineY - spatial[k].y) * p.straightenWeight;
      }
    } else if (segLen >= 28 * p.unit && maxPerpDev <= Math.max(6 * p.unit, segLen * 0.06)) {
      for (let k = startIdx + 1; k < endIdx; k++) {
        const px = spatial[k].x - a.x;
        const py = spatial[k].y - a.y;
        const t = clamp((px * dx + py * dy) / (segLen * segLen), 0, 1);
        spatial[k].x += (a.x + dx * t - spatial[k].x) * p.lineWeight;
        spatial[k].y += (a.y + dy * t - spatial[k].y) * p.lineWeight;
      }
    }
  }

  // 6. Smooth pressure transitions on interior points.
  let pressures = spatial.map((pt) => clamp(pt.p, 0.04, 1));
  for (let pass = 0; pass < 2; pass++) {
    const nextP = [...pressures];
    for (let i = 1; i < n - 1; i++) {
      nextP[i] = clamp(0.25 * pressures[i - 1] + 0.5 * pressures[i] + 0.25 * pressures[i + 1], 0.04, 1);
    }
    pressures = nextP;
  }
  for (let i = 1; i < n - 1; i++) spatial[i].p = pressures[i];

  // Exact (post-hook-trim) start and end points.
  spatial[0] = startPt;
  spatial[n - 1] = endPt;
  return spatial;
}
