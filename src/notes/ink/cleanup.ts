import type { InkPoint } from './types';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const MIN_JITTER_DIST = 1.2;
const SHARP_CORNER_DEG = 55;
const HORIZ_MAX_SLOPE_DEG = 6;

function turnAngleDeg(prev: InkPoint, curr: InkPoint, next: InkPoint): number {
  const v1x = curr.x - prev.x;
  const v1y = curr.y - prev.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-4 || len2 < 1e-4) return 0;
  const cos = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

function detectCorners(pts: readonly InkPoint[]): boolean[] {
  const n = pts.length;
  const isCorner = new Array<boolean>(n).fill(false);
  if (n < 3) return isCorner;
  isCorner[0] = true;
  isCorner[n - 1] = true;

  for (let i = 1; i < n - 1; i++) {
    // Compare both immediate neighbors and a 2-step window (if available) to catch
    // crisp turns even when one adjacent segment is short.
    const deg1 = turnAngleDeg(pts[i - 1], pts[i], pts[i + 1]);
    if (deg1 > SHARP_CORNER_DEG) {
      isCorner[i] = true;
      continue;
    }
    if (i >= 2 && i <= n - 3) {
      const deg2 = turnAngleDeg(pts[i - 2], pts[i], pts[i + 2]);
      if (deg2 > SHARP_CORNER_DEG + 8 && deg1 > SHARP_CORNER_DEG * 0.65) {
        isCorner[i] = true;
      }
    }
  }
  return isCorner;
}

/**
 * Deterministic local handwriting stroke cleanup:
 * - Removes micro-jitter (<1.2px steps & sub-pixel perpendicular tremor)
 * - Preserves sharp corners (>55 deg turn) so letters like M/W/A/7 remain crisp
 * - Stabilizes slight vertical wobble on near-horizontal lines/bars
 * - Smooths interior pressure transitions while preserving exact start and end points
 */
export function cleanupHandwritingStroke(points: readonly InkPoint[]): InkPoint[] {
  const count = points.length;
  if (count === 0) return [];
  if (count === 1) return [{ ...points[0] }];
  if (count === 2) return [{ ...points[0] }, { ...points[1] }];

  // 1. Remove micro-jitter points closer than 1.2px unless they form a sharp corner
  const deduped: InkPoint[] = [{ ...points[0] }];
  for (let i = 1; i < count - 1; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const angle = turnAngleDeg(prev, curr, next);
    if (dist >= MIN_JITTER_DIST || angle > SHARP_CORNER_DEG) {
      deduped.push({ ...curr });
    }
  }

  // If the last kept interior point is within <1.2px of the exact endpoint and isn't a sharp corner,
  // drop it so the endpoint connects cleanly without a micro-stub.
  const exactEnd = { ...points[count - 1] };
  if (deduped.length > 2) {
    const penult = deduped[deduped.length - 1];
    const beforePenult = deduped[deduped.length - 2];
    const distToEnd = Math.hypot(exactEnd.x - penult.x, exactEnd.y - penult.y);
    if (
      distToEnd < MIN_JITTER_DIST &&
      turnAngleDeg(beforePenult, penult, exactEnd) <= SHARP_CORNER_DEG
    ) {
      deduped.pop();
    }
  }
  deduped.push(exactEnd);

  const n = deduped.length;
  if (n <= 2) {
    return [{ ...points[0] }, { ...points[count - 1] }];
  }

  // 2. Corner detection (>55 deg angle turn)
  const isCorner = detectCorners(deduped);

  // 3. Corner-preserving spatial smoothing (3 weighted passes) to damp micro-tremor
  let spatial = deduped.map((pt) => ({ ...pt }));
  for (let pass = 0; pass < 3; pass++) {
    const nextArr = spatial.map((pt) => ({ ...pt }));
    for (let i = 1; i < n - 1; i++) {
      if (isCorner[i]) continue;
      const prev = spatial[i - 1];
      const curr = spatial[i];
      const next = spatial[i + 1];
      nextArr[i].x = 0.2 * prev.x + 0.6 * curr.x + 0.2 * next.x;
      nextArr[i].y = 0.2 * prev.y + 0.6 * curr.y + 0.2 * next.y;
    }
    spatial = nextArr;
  }

  // 4. Stabilize wobble on near-straight segments (horizontal, vertical, or straight strokes) between corners
  const cornerIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (isCorner[i]) cornerIndices.push(i);
  }

  for (let c = 0; c < cornerIndices.length - 1; c++) {
    const startIdx = cornerIndices[c];
    const endIdx = cornerIndices[c + 1];
    if (endIdx - startIdx < 2) continue;

    const a = spatial[startIdx];
    const b = spatial[endIdx];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    const absDx = Math.abs(dx);
    if (segLen < 16) continue;

    const slopeDeg = (Math.atan2(Math.abs(dy), absDx) * 180) / Math.PI;
    const isNearHorizontal = absDx >= 16 && slopeDeg <= HORIZ_MAX_SLOPE_DEG;

    let maxPerpDev = 0;
    let maxVertDev = 0;
    for (let k = startIdx + 1; k < endIdx; k++) {
      const px = spatial[k].x - a.x;
      const py = spatial[k].y - a.y;
      const cross = Math.abs(px * dy - py * dx) / segLen;
      maxPerpDev = Math.max(maxPerpDev, cross);
      if (absDx > 0) {
        const t = clamp(px / dx, 0, 1);
        maxVertDev = Math.max(maxVertDev, Math.abs(spatial[k].y - (a.y + dy * t)));
      }
    }

    if (isNearHorizontal && maxVertDev <= Math.max(4.5, absDx * 0.08)) {
      const stabilizeWeight = 0.85;
      for (let k = startIdx + 1; k < endIdx; k++) {
        const t = clamp((spatial[k].x - a.x) / dx, 0, 1);
        const lineY = a.y + dy * t;
        spatial[k].y = spatial[k].y + (lineY - spatial[k].y) * stabilizeWeight;
      }
    } else if (segLen >= 28 && maxPerpDev <= Math.max(6, segLen * 0.06)) {
      const stabilizeWeight = 0.78;
      for (let k = startIdx + 1; k < endIdx; k++) {
        const px = spatial[k].x - a.x;
        const py = spatial[k].y - a.y;
        const t = clamp((px * dx + py * dy) / (segLen * segLen), 0, 1);
        const projX = a.x + dx * t;
        const projY = a.y + dy * t;
        spatial[k].x = spatial[k].x + (projX - spatial[k].x) * stabilizeWeight;
        spatial[k].y = spatial[k].y + (projY - spatial[k].y) * stabilizeWeight;
      }
    }
  }

  // 5. Smooth pressure transitions on interior points (2 weighted passes)
  let pressures = spatial.map((pt) => clamp(pt.p, 0.04, 1));
  for (let pass = 0; pass < 2; pass++) {
    const nextP = [...pressures];
    for (let i = 1; i < n - 1; i++) {
      nextP[i] = clamp(
        0.25 * pressures[i - 1] + 0.5 * pressures[i] + 0.25 * pressures[i + 1],
        0.04,
        1,
      );
    }
    pressures = nextP;
  }

  for (let i = 1; i < n - 1; i++) {
    spatial[i].p = pressures[i];
  }

  // Guarantee exact start & end points
  spatial[0] = { ...points[0] };
  spatial[n - 1] = { ...points[count - 1] };

  return spatial;
}
