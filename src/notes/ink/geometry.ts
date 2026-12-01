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

  const taperLen = Math.min(10, totalLength * 0.24);
  let taper = 1;
  if (taperLen > 0.5) {
    const startT = clamp(distanceAlong / taperLen, 0.55, 1);
    const endT = clamp((totalLength - distanceAlong) / taperLen, 0.42, 1);
    taper = Math.min(startT, endT);
  }

  if (tool === 'pencil') {
    const pressureScale = 0.45 + p * 0.7;
    const tiltMag = clamp(Math.hypot(point.tx, point.ty) / 60, 0, 1);
    const tiltMultiplier = 1 + tiltMag * 1.4;
    return Math.max(0.35, half * pressureScale * tiltMultiplier);
  }

  const pressureScale = 0.38 + Math.pow(p, 0.8) * 1.17;
  return Math.max(0.35, half * pressureScale * taper);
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
    let dx = next1.x - prev1.x;
    let dy = next1.y - prev1.y;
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

/* -------------------------------------------------------------------------------------------
 * Render-time ink geometry (v2)
 *
 * Everything below is a pure function of the stored points, so it applies to existing strokes
 * without touching saved data.
 *
 * - Highlighter: `stabilizeHighlighterPoints` cleans the centre line (landing jitter, landing and
 *   lift-off hooks); the renderer strokes it once with round caps and joins. A stroked path is a
 *   union, so no fold in the centre line can ever punch a hole in it.
 * - Pen: `computePenRadii` is a gentle fine-liner width model; `buildInkOutline` offsets the
 *   centre line along tangents taken over an arc window, splits it at corners, cusps and any
 *   place where an offset edge would fold, and gives each piece round caps. Every closed subpath
 *   winds the same way, so one non-zero fill is the union of the pieces: no holes, no seams.
 * ----------------------------------------------------------------------------------------- */

const easeOutCubic = (x: number) => {
  const u = 1 - clamp(x, 0, 1);
  return 1 - u * u * u;
};

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function isFinitePoint(pt: InkPoint | null | undefined): pt is InkPoint {
  return !!pt && Number.isFinite(pt.x) && Number.isFinite(pt.y);
}

function arcLengths(pts: readonly InkPoint[]): number[] {
  const arc = new Array<number>(pts.length).fill(0);
  for (let i = 1; i < pts.length; i++) {
    arc[i] = arc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return arc;
}

function pointAtArcLength(pts: readonly InkPoint[], arc: readonly number[], s: number): Vec2 {
  const n = pts.length;
  if (s <= 0 || n === 1) return { x: pts[0].x, y: pts[0].y };
  if (s >= arc[n - 1]) return { x: pts[n - 1].x, y: pts[n - 1].y };
  let k = 1;
  while (k < n - 1 && arc[k] < s) k++;
  const seg = arc[k] - arc[k - 1];
  const t = seg > 1e-9 ? (s - arc[k - 1]) / seg : 0;
  return {
    x: pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t,
    y: pts[k - 1].y + (pts[k].y - pts[k - 1].y) * t,
  };
}

function turnDeg(a: Vec2, b: Vec2, c: Vec2): number {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-6 || l2 < 1e-6) return 0;
  return (Math.acos(clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1)) * 180) / Math.PI;
}

/**
 * Draw-time clean-up of a highlighter centre line, where `r` is the highlighter's half width.
 * - Drops samples closer than max(0.5, 0.08r) to the previous kept sample (landing jitter).
 * - Trims landing and lift-off hooks no longer than r: any leading (or trailing) part that lies
 *   behind the rearmost (or frontmost) point along the stroke's main direction, or that turns back
 *   by more than 100 degrees, measured over a window of r.
 * - Applies a light arc-length Gaussian (sigma 0.15r) that narrows towards the ends.
 * Pure: the stored points are not changed. The first and last returned points are exact input
 * samples. A clean, evenly sampled stroke comes back unchanged.
 */
export function stabilizeHighlighterPoints(points: readonly InkPoint[], r: number): InkPoint[] {
  const radius = Math.max(0.4, Number.isFinite(r) ? r : 0.4);
  const src: InkPoint[] = [];
  for (const pt of points) if (isFinitePoint(pt)) src.push(pt);
  if (src.length <= 2) return src;

  // (a) Landing / lift-off jitter.
  const minStep = Math.max(0.5, 0.08 * radius);
  const kept: InkPoint[] = [src[0]];
  for (let i = 1; i < src.length - 1; i++) {
    const prev = kept[kept.length - 1];
    if (Math.hypot(src[i].x - prev.x, src[i].y - prev.y) >= minStep) kept.push(src[i]);
  }
  const lastSrc = src[src.length - 1];
  const lastKept = kept[kept.length - 1];
  if (kept.length > 1 && Math.hypot(lastSrc.x - lastKept.x, lastSrc.y - lastKept.y) < minStep) {
    kept[kept.length - 1] = lastSrc;
  } else {
    kept.push(lastSrc);
  }

  // (b) Landing and lift-off hooks.
  let pts = kept;
  if (pts.length >= 3) {
    const arc = arcLengths(pts);
    const n = pts.length;
    const total = arc[n - 1];
    if (total >= 3 * radius) {
      const hookLen = Math.min(radius, total * 0.25);

      let start = 0;
      const s0 = pointAtArcLength(pts, arc, Math.min(radius, total * 0.3));
      const s1 = pointAtArcLength(pts, arc, Math.min(3 * radius, total * 0.6));
      const d0x = s1.x - s0.x;
      const d0y = s1.y - s0.y;
      const d0 = Math.hypot(d0x, d0y);
      if (d0 > 1e-6) {
        let best = (pts[0].x * d0x + pts[0].y * d0y) / d0;
        for (let i = 1; i < n - 1 && arc[i] <= hookLen; i++) {
          const q = (pts[i].x * d0x + pts[i].y * d0y) / d0;
          if (q < best - 0.05) {
            best = q;
            start = i;
          }
        }
      }
      for (let i = 1; i < n - 2 && arc[i] <= hookLen; i++) {
        let after = -1;
        for (let k = i + 1; k < n; k++) {
          if (arc[k] - arc[i] >= radius) {
            after = k;
            break;
          }
        }
        if (after < 0) break;
        if (turnDeg(pts[0], pts[i], pts[after]) > 100) start = Math.max(start, i);
      }

      let end = n - 1;
      const e0 = pointAtArcLength(pts, arc, total - Math.min(3 * radius, total * 0.6));
      const e1 = pointAtArcLength(pts, arc, total - Math.min(radius, total * 0.3));
      const d1x = e1.x - e0.x;
      const d1y = e1.y - e0.y;
      const d1 = Math.hypot(d1x, d1y);
      if (d1 > 1e-6) {
        let best = (pts[n - 1].x * d1x + pts[n - 1].y * d1y) / d1;
        for (let i = n - 2; i > start && total - arc[i] <= hookLen; i--) {
          const q = (pts[i].x * d1x + pts[i].y * d1y) / d1;
          if (q > best + 0.05) {
            best = q;
            end = i;
          }
        }
      }
      for (let i = n - 2; i > start + 1 && total - arc[i] <= hookLen; i--) {
        let before = -1;
        for (let k = i - 1; k >= 0; k--) {
          if (arc[i] - arc[k] >= radius) {
            before = k;
            break;
          }
        }
        if (before < 0) break;
        if (turnDeg(pts[before], pts[i], pts[n - 1]) > 100) end = Math.min(end, i);
      }

      if (end > start && (start > 0 || end < n - 1)) pts = pts.slice(start, end + 1);
    }
  }

  // (c) Light arc-length Gaussian; the kernel narrows towards the ends, which stay exact.
  if (pts.length >= 3) {
    const arc = arcLengths(pts);
    const n = pts.length;
    const total = arc[n - 1];
    const sigmaMax = 0.15 * radius;
    const out = pts.slice();
    for (let i = 1; i < n - 1; i++) {
      const sigma = Math.min(sigmaMax, Math.min(arc[i], total - arc[i]) / 2);
      if (sigma < 0.05) continue;
      const reach = sigma * 3;
      const inv2s2 = 1 / (2 * sigma * sigma);
      let wSum = 0;
      let xSum = 0;
      let ySum = 0;
      for (let k = i; k >= 0 && arc[i] - arc[k] <= reach; k--) {
        const d = arc[i] - arc[k];
        const w = Math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += pts[k].x * w;
        ySum += pts[k].y * w;
      }
      for (let k = i + 1; k < n && arc[k] - arc[i] <= reach; k++) {
        const d = arc[k] - arc[i];
        const w = Math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += pts[k].x * w;
        ySum += pts[k].y * w;
      }
      const x = xSum / wSum;
      const y = ySum / wSum;
      if (Math.abs(x - pts[i].x) > 1e-9 || Math.abs(y - pts[i].y) > 1e-9) {
        out[i] = { ...pts[i], x, y };
      }
    }
    pts = out;
  }
  return pts;
}

/**
 * True when a stroke's stored pressure came from real stylus hardware. Without hardware the
 * smoother derives pressure from speed, which always lies in [0.34, 0.82] (first sample 0.62),
 * and imported or synthetic strokes usually carry one constant value.
 */
export function strokeHasHardwarePressure(points: readonly InkPoint[]): boolean {
  let min = Infinity;
  let max = -Infinity;
  for (const pt of points) {
    const p = pt?.p;
    if (!Number.isFinite(p)) continue;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  if (!(max >= min) || max - min < 0.02) return false;
  return min < 0.32 || max > 0.84;
}

/** Packed centre line used by the outline builder. */
interface Centreline {
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  ps: Float64Array;
  ts: Float64Array;
  txs: Float64Array;
  tys: Float64Array;
  cum: Float64Array;
}

function centrelineFromPoints(points: readonly InkPoint[]): Centreline {
  const n = points.length;
  const cl: Centreline = {
    n,
    xs: new Float64Array(n),
    ys: new Float64Array(n),
    ps: new Float64Array(n),
    ts: new Float64Array(n),
    txs: new Float64Array(n),
    tys: new Float64Array(n),
    cum: new Float64Array(n),
  };
  for (let i = 0; i < n; i++) {
    const pt = points[i];
    cl.xs[i] = pt.x;
    cl.ys[i] = pt.y;
    cl.ps[i] = Number.isFinite(pt.p) ? pt.p : 0.5;
    cl.ts[i] = Number.isFinite(pt.t) ? pt.t : 0;
    cl.txs[i] = Number.isFinite(pt.tx) ? pt.tx : 0;
    cl.tys[i] = Number.isFinite(pt.ty) ? pt.ty : 0;
    if (i > 0) cl.cum[i] = cl.cum[i - 1] + Math.hypot(cl.xs[i] - cl.xs[i - 1], cl.ys[i] - cl.ys[i - 1]);
  }
  return cl;
}

/** Finer subdivision near the ends, so eased tapers are resolved even on sparse, fast strokes. */
interface EndRefinement {
  /** Maximum spacing (world units) of centreline samples inside the end zones. */
  step: number;
  /** Arc length from the start that is refined. */
  start: number;
  /** Arc length before the end that is refined. */
  end: number;
}

/**
 * Finite samples, near-duplicates (closer than `minStep`) dropped with the exact last sample
 * kept, then Catmull-Rom subdivided like `subdivideStrokePoints` (1-3 steps by segment length),
 * plus finer steps inside the optional end zones.
 */
function buildCentreline(
  points: readonly InkPoint[],
  minStep: number,
  refine?: EndRefinement,
): Centreline {
  const step = Math.max(1e-4, minStep);
  const kept: InkPoint[] = [];
  for (const pt of points) {
    if (!isFinitePoint(pt)) continue;
    const prev = kept[kept.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= step) kept.push(pt);
  }
  if (kept.length > 0) {
    let last: InkPoint | undefined;
    for (let i = points.length - 1; i >= 0; i--) {
      if (isFinitePoint(points[i])) {
        last = points[i];
        break;
      }
    }
    if (last && kept[kept.length - 1] !== last) {
      if (kept.length > 1) kept[kept.length - 1] = last;
      else if (Math.hypot(last.x - kept[0].x, last.y - kept[0].y) > 1e-4) kept.push(last);
    }
  }
  const m = kept.length;
  if (m < 2 || (m < 3 && !refine)) return centrelineFromPoints(kept);

  const segSteps = new Uint8Array(m - 1);
  let chordTotal = 0;
  for (let i = 0; i < m - 1; i++) {
    chordTotal += Math.hypot(kept[i + 1].x - kept[i].x, kept[i + 1].y - kept[i].y);
  }
  let total = 1;
  let chord = 0;
  for (let i = 0; i < m - 1; i++) {
    const seg = Math.hypot(kept[i + 1].x - kept[i].x, kept[i + 1].y - kept[i].y);
    let steps = seg > 12 ? 3 : seg > 4 ? 2 : 1;
    if (
      refine &&
      refine.step > 0 &&
      seg > refine.step &&
      (chord < refine.start || chord + seg > chordTotal - refine.end)
    ) {
      steps = Math.max(steps, Math.min(16, Math.ceil(seg / refine.step)));
    }
    segSteps[i] = steps;
    total += steps;
    chord += seg;
  }
  const cl: Centreline = {
    n: 0,
    xs: new Float64Array(total),
    ys: new Float64Array(total),
    ps: new Float64Array(total),
    ts: new Float64Array(total),
    txs: new Float64Array(total),
    tys: new Float64Array(total),
    cum: new Float64Array(total),
  };
  const push = (x: number, y: number, p: number, t: number, tx: number, ty: number) => {
    const k = cl.n;
    if (k > 0) {
      const d = Math.hypot(x - cl.xs[k - 1], y - cl.ys[k - 1]);
      if (d < 1e-6) return;
      cl.cum[k] = cl.cum[k - 1] + d;
    }
    cl.xs[k] = x;
    cl.ys[k] = y;
    cl.ps[k] = Number.isFinite(p) ? p : 0.5;
    cl.ts[k] = Number.isFinite(t) ? t : 0;
    cl.txs[k] = Number.isFinite(tx) ? tx : 0;
    cl.tys[k] = Number.isFinite(ty) ? ty : 0;
    cl.n = k + 1;
  };
  const p0 = kept[0];
  push(p0.x, p0.y, p0.p, p0.t, p0.tx, p0.ty);
  for (let i = 0; i < m - 1; i++) {
    const a = kept[Math.max(0, i - 1)];
    const b = kept[i];
    const c = kept[i + 1];
    const d = kept[Math.min(m - 1, i + 2)];
    const steps = segSteps[i];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (s === steps) {
        push(c.x, c.y, c.p, c.t, c.tx, c.ty);
        continue;
      }
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3);
      const y =
        0.5 *
        (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3);
      push(
        x,
        y,
        b.p + (c.p - b.p) * t,
        b.t + (c.t - b.t) * t,
        b.tx + (c.tx - b.tx) * t,
        b.ty + (c.ty - b.ty) * t,
      );
    }
  }
  return cl;
}

/* Pen width model constants (world units are CSS px at 100% zoom). */
const PEN_PRESSURE_BASE = 0.66;
const PEN_PRESSURE_GAIN = 0.5;
const PEN_PRESSURE_GAMMA = 0.9;
const PEN_VELOCITY_THIN = 0.2;
const PEN_VELOCITY_WINDOW = 3;
const PEN_WIDTH_SMOOTHING = 1.5;
const PEN_START_FLOOR = 0.55;
const PEN_END_FLOOR_SLOW = 0.7;
const PEN_END_FLOOR_FAST = 0.22;
const PEN_END_SPEED_WINDOW = 2;

/** Pressure part of the pen width: 0.66 + 0.5 * p^0.9, i.e. about 0.69x-1.16x of half the size. */
export function penPressureWidthFactor(p: number): number {
  const pc = clamp(Number.isFinite(p) ? p : 0.5, 0.04, 1);
  return PEN_PRESSURE_BASE + PEN_PRESSURE_GAIN * Math.pow(pc, PEN_PRESSURE_GAMMA);
}

/** Speed in world units per ms over a trailing arc window, for every sample. */
function windowedVelocity(cl: Centreline): Float64Array {
  const { n, cum, ts } = cl;
  const v = new Float64Array(n);
  if (n < 2) return v;
  let j = 0;
  for (let i = 1; i < n; i++) {
    while (j < i - 1 && cum[i] - cum[j + 1] >= PEN_VELOCITY_WINDOW) j++;
    const ds = cum[i] - cum[j];
    const dt = Math.max(4, ts[i] - ts[j]);
    v[i] = ds / dt;
  }
  v[0] = v[1];
  return v;
}

function penSize(baseSize: number): number {
  return Math.max(0.2, Number.isFinite(baseSize) ? baseSize : 2);
}

/** Nominal eased taper lengths of a pen stroke (before scaling down on short strokes). */
function penTaperLengths(size: number): { start: number; end: number } {
  return { start: clamp(1.5 * size, 1.5, 6), end: clamp(2.5 * size, 2, 10) };
}

function penRadii(cl: Centreline, baseSize: number, hardware: boolean): Float64Array {
  const { n, cum, ps, ts } = cl;
  const size = penSize(baseSize);
  const half = size / 2;
  const radii = new Float64Array(n);
  if (n === 0) return radii;
  const total = cum[n - 1];
  const timed = ts[n - 1] > ts[0];
  const vel = timed ? windowedVelocity(cl) : null;

  // Body width: gentle pressure response, plus mild speed thinning for real stylus pressure.
  const body = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let w = penPressureWidthFactor(ps[i]);
    if (hardware && vel) w *= 1 - PEN_VELOCITY_THIN * smoothstep(0.2, 1.6, vel[i]);
    body[i] = half * w;
  }
  // Forward then backward arc-length smoothing removes beading without shifting the profile.
  for (let i = 1; i < n; i++) {
    const k = 1 - Math.exp(-(cum[i] - cum[i - 1]) / PEN_WIDTH_SMOOTHING);
    body[i] = body[i - 1] + k * (body[i] - body[i - 1]);
  }
  for (let i = n - 2; i >= 0; i--) {
    const k = 1 - Math.exp(-(cum[i + 1] - cum[i]) / PEN_WIDTH_SMOOTHING);
    body[i] = body[i + 1] + k * (body[i] - body[i + 1]);
  }

  // Eased tapers. Short strokes (dots, commas) keep their full width.
  const strength = smoothstep(0.8 * size, 4 * size, total);
  const lengths = penTaperLengths(size);
  let startLen = lengths.start;
  let endLen = lengths.end;
  if (startLen + endLen > total * 0.8 && total > 0) {
    const f = (total * 0.8) / (startLen + endLen);
    startLen *= f;
    endLen *= f;
  }
  // Lift-off speed: the fastest windowed speed over the last 2 units, so a lift sample that
  // arrives a few ms late (pointerup / touchend) does not make a flick look like a slow stop.
  let vEnd = 0.6;
  if (vel) {
    vEnd = 0;
    for (let i = n - 1; i >= 0 && total - cum[i] <= PEN_END_SPEED_WINDOW; i--) {
      if (vel[i] > vEnd) vEnd = vel[i];
    }
  }
  const endFloor =
    PEN_END_FLOOR_SLOW + (PEN_END_FLOOR_FAST - PEN_END_FLOOR_SLOW) * smoothstep(0.25, 1.1, vEnd);
  const minR = Math.min(0.3, half * 0.6);
  for (let i = 0; i < n; i++) {
    let taper = 1;
    if (strength > 0 && startLen > 1e-6 && endLen > 1e-6) {
      const fs = PEN_START_FLOOR + (1 - PEN_START_FLOOR) * easeOutCubic(cum[i] / startLen);
      const fe = endFloor + (1 - endFloor) * easeOutCubic((total - cum[i]) / endLen);
      taper = 1 - strength * (1 - fs * fe);
    }
    radii[i] = Math.max(minR, body[i] * taper);
  }
  return radii;
}

/**
 * Half widths of a pen stroke along its (already smoothed or subdivided) samples: pressure
 * factor 0.66 + 0.5 * p^0.9, speed thinning (up to 20%) only for hardware pressure, arc-length
 * smoothing (no beading), an eased start taper and an eased end taper whose floor depends on
 * the lift-off speed (slow stops end blunt, flicks end sharp).
 */
export function computePenRadii(points: readonly InkPoint[], baseSize: number): number[] {
  const finite = points.filter(isFinitePoint);
  const cl = centrelineFromPoints(finite);
  return Array.from(penRadii(cl, baseSize, strokeHasHardwarePressure(finite)));
}

export interface InkOutlineCap {
  x: number;
  y: number;
  r: number;
}

/**
 * One closed ribbon of an ink outline: the left edge runs start to end, the right edge is
 * stored start to end too, and both ends get a round cap of the given centre and radius.
 * `left`/`right` are packed x,y pairs.
 */
export interface InkOutlinePiece {
  left: Float64Array;
  right: Float64Array;
  start: InkOutlineCap;
  end: InkOutlineCap;
}

export interface InkOutline {
  pieces: InkOutlinePiece[];
  dot?: InkOutlineCap;
}

const COS_SPLIT = Math.cos((65 * Math.PI) / 180);
const MIN_TANGENT_DOT = 0.17; // about 80 degrees

/** Finds segment index k (lo <= k < hi) with cum[k] <= s <= cum[k + 1], starting from a hint. */
function locate(cum: Float64Array, lo: number, hi: number, s: number, hint: number): number {
  let k = clamp(hint, lo, hi - 1);
  while (k > lo && cum[k] > s) k--;
  while (k < hi - 1 && cum[k + 1] < s) k++;
  return k;
}

function computeSplitFlags(cl: Centreline, radii: Float64Array): Uint8Array {
  const { n, xs, ys, cum } = cl;
  const flags = new Uint8Array(n);
  if (n === 0) return flags;
  flags[0] = 1;
  flags[n - 1] = 1;
  if (n < 3) return flags;
  const total = cum[n - 1];
  const cosTurn = new Float64Array(n).fill(1);
  const win = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const w = Math.max(1.2 * radii[i], 1);
    win[i] = w;
    const sb = Math.max(0, cum[i] - w);
    const sf = Math.min(total, cum[i] + w);
    const kb = locate(cum, 0, n - 1, sb, i - 1);
    const kf = locate(cum, 0, n - 1, sf, i);
    const segB = cum[kb + 1] - cum[kb];
    const tb = segB > 1e-12 ? (sb - cum[kb]) / segB : 0;
    const bx = xs[kb] + (xs[kb + 1] - xs[kb]) * tb;
    const by = ys[kb] + (ys[kb + 1] - ys[kb]) * tb;
    const segF = cum[kf + 1] - cum[kf];
    const tf = segF > 1e-12 ? (sf - cum[kf]) / segF : 0;
    const fx = xs[kf] + (xs[kf + 1] - xs[kf]) * tf;
    const fy = ys[kf] + (ys[kf + 1] - ys[kf]) * tf;
    const v1x = xs[i] - bx;
    const v1y = ys[i] - by;
    const v2x = fx - xs[i];
    const v2y = fy - ys[i];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 > 1e-6 && l2 > 1e-6) cosTurn[i] = (v1x * v2x + v1y * v2y) / (l1 * l2);
  }
  // Keep only the sharpest sample of each corner (non-maximum suppression over the window).
  for (let i = 1; i < n - 1; i++) {
    const c = cosTurn[i];
    if (c >= COS_SPLIT) continue;
    let isMax = true;
    for (let k = i - 1; k >= 1 && cum[i] - cum[k] < win[i]; k--) {
      if (cosTurn[k] < c) {
        isMax = false;
        break;
      }
    }
    if (isMax) {
      for (let k = i + 1; k < n - 1 && cum[k] - cum[i] < win[i]; k++) {
        if (cosTurn[k] <= c) {
          isMax = false;
          break;
        }
      }
    }
    if (isMax) flags[i] = 1;
  }
  return flags;
}

/** Unit tangents for samples a..b, each taken over an arc window of max(r, 0.8) within the piece. */
function pieceTangents(
  cl: Centreline,
  radii: Float64Array,
  a: number,
  b: number,
  outX: Float64Array,
  outY: Float64Array,
): void {
  const { xs, ys, cum } = cl;
  const sa = cum[a];
  const sb = cum[b];
  for (let i = a; i <= b; i++) {
    const h = Math.max(radii[i], 0.8);
    const s0 = Math.max(sa, cum[i] - h);
    const s1 = Math.min(sb, cum[i] + h);
    const k0 = locate(cum, a, b, s0, i - 1);
    const k1 = locate(cum, a, b, s1, i);
    const seg0 = cum[k0 + 1] - cum[k0];
    const t0 = seg0 > 1e-12 ? (s0 - cum[k0]) / seg0 : 0;
    const seg1 = cum[k1 + 1] - cum[k1];
    const t1 = seg1 > 1e-12 ? (s1 - cum[k1]) / seg1 : 0;
    let dx = xs[k1] + (xs[k1 + 1] - xs[k1]) * t1 - (xs[k0] + (xs[k0 + 1] - xs[k0]) * t0);
    let dy = ys[k1] + (ys[k1 + 1] - ys[k1]) * t1 - (ys[k0] + (ys[k0 + 1] - ys[k0]) * t0);
    let len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      const j = i < b ? i : i - 1;
      dx = xs[j + 1] - xs[j];
      dy = ys[j + 1] - ys[j];
      len = Math.hypot(dx, dy);
    }
    const o = i - a;
    if (len < 1e-12) {
      outX[o] = 1;
      outY[o] = 0;
    } else {
      outX[o] = dx / len;
      outY[o] = dy / len;
    }
  }
}

/**
 * True when the quad between samples k and k+1 would not be a properly wound part of the
 * ribbon: a tangent more than ~80 degrees off the segment, or an offset edge running backwards
 * (the edge folds, which would leave a winding-0 hole under a non-zero fill).
 */
function segmentFolds(
  cl: Centreline,
  radii: Float64Array,
  k: number,
  t0x: number,
  t0y: number,
  t1x: number,
  t1y: number,
): boolean {
  const { xs, ys } = cl;
  const ux = xs[k + 1] - xs[k];
  const uy = ys[k + 1] - ys[k];
  const len = Math.hypot(ux, uy);
  if (len < 1e-12) return false;
  if ((t0x * ux + t0y * uy) / len < MIN_TANGENT_DOT) return true;
  if ((t1x * ux + t1y * uy) / len < MIN_TANGENT_DOT) return true;
  const r0 = radii[k];
  const r1 = radii[k + 1];
  // left edge = c + n r, n = (-ty, tx); right edge = c - n r
  const dlx = ux + (-t1y * r1 + t0y * r0);
  const dly = uy + (t1x * r1 - t0x * r0);
  if (dlx * ux + dly * uy <= 1e-9) return true;
  const drx = ux - (-t1y * r1 + t0y * r0);
  const dry = uy - (t1x * r1 - t0x * r0);
  return drx * ux + dry * uy <= 1e-9;
}

function buildOutlineFromCentreline(cl: Centreline, radii: Float64Array): InkOutlinePiece[] {
  const n = cl.n;
  const flags = computeSplitFlags(cl, radii);
  const tx = new Float64Array(n);
  const ty = new Float64Array(n);

  const forEachPiece = (fn: (a: number, b: number) => void) => {
    let a = 0;
    for (let i = 1; i < n; i++) {
      if (flags[i]) {
        fn(a, i);
        a = i;
      }
    }
  };

  // Split at folds until every piece is a properly wound ribbon. A two-sample piece (a capsule)
  // can never fold, so this always terminates; long pathological runs give up early and fall
  // back to capsules.
  for (let iter = 0; iter < 8; iter++) {
    let changed = false;
    forEachPiece((a, b) => {
      if (b - a < 2) return;
      pieceTangents(cl, radii, a, b, tx.subarray(a), ty.subarray(a));
      for (let k = a; k < b; k++) {
        if (segmentFolds(cl, radii, k, tx[k], ty[k], tx[k + 1], ty[k + 1])) {
          flags[k] = 1;
          flags[k + 1] = 1;
          changed = true;
        }
      }
    });
    if (!changed) break;
    if (iter === 7) {
      forEachPiece((a, b) => {
        if (b - a < 2) return;
        pieceTangents(cl, radii, a, b, tx.subarray(a), ty.subarray(a));
        let bad = false;
        for (let k = a; k < b && !bad; k++) {
          bad = segmentFolds(cl, radii, k, tx[k], ty[k], tx[k + 1], ty[k + 1]);
        }
        if (bad) for (let k = a; k <= b; k++) flags[k] = 1;
      });
    }
  }

  const pieces: InkOutlinePiece[] = [];
  const { xs, ys } = cl;
  forEachPiece((a, b) => {
    const m = b - a + 1;
    pieceTangents(cl, radii, a, b, tx.subarray(a), ty.subarray(a));
    const left = new Float64Array(m * 2);
    const right = new Float64Array(m * 2);
    for (let i = a; i <= b; i++) {
      const o = (i - a) * 2;
      const r = radii[i];
      const nx = -ty[i] * r;
      const ny = tx[i] * r;
      left[o] = xs[i] + nx;
      left[o + 1] = ys[i] + ny;
      right[o] = xs[i] - nx;
      right[o + 1] = ys[i] - ny;
    }
    pieces.push({
      left,
      right,
      start: { x: xs[a], y: ys[a], r: radii[a] },
      end: { x: xs[b], y: ys[b], r: radii[b] },
    });
  });
  return pieces;
}

function strokeDotRadius(points: readonly InkPoint[], tool: PenTool, baseSize: number): number {
  if (tool !== 'pen') return computePointRadius(points[0], tool, baseSize, 0, 0);
  let pSum = 0;
  for (const pt of points) pSum += clamp(Number.isFinite(pt.p) ? pt.p : 0.5, 0.04, 1);
  const half = penSize(baseSize) / 2;
  return Math.max(Math.min(0.3, half * 0.6), half * penPressureWidthFactor(pSum / points.length));
}

/**
 * Cusp-safe filled outline for pen-like tools (everything except the highlighter). The pen uses
 * the v2 width model (`computePenRadii`); the pencil and the other tools keep
 * `computePointRadius`. Each piece is a ribbon with round caps; all pieces wind the same way,
 * so the renderer fills them together once with the non-zero rule.
 */
export function buildInkOutline(
  points: readonly InkPoint[],
  tool: PenTool,
  baseSize: number,
): InkOutline {
  const finite = points.filter(isFinitePoint);
  if (finite.length === 0) return { pieces: [] };
  if (finite.length === 1) {
    return {
      pieces: [],
      dot: { x: finite[0].x, y: finite[0].y, r: strokeDotRadius(finite, tool, baseSize) },
    };
  }
  let cl: Centreline;
  if (tool === 'pen') {
    const size = penSize(baseSize);
    const lengths = penTaperLengths(size);
    cl = buildCentreline(finite, clamp(size * 0.08, 0.05, 0.3), {
      step: clamp(size * 0.3, 0.3, 1.5),
      start: lengths.start,
      end: lengths.end,
    });
  } else {
    cl = buildCentreline(finite, 1e-4);
  }
  if (cl.n < 2 || cl.cum[cl.n - 1] < 0.25) {
    return {
      pieces: [],
      dot: { x: finite[0].x, y: finite[0].y, r: strokeDotRadius(finite, tool, baseSize) },
    };
  }
  let radii: Float64Array;
  if (tool === 'pen') {
    radii = penRadii(cl, baseSize, strokeHasHardwarePressure(finite));
  } else {
    radii = new Float64Array(cl.n);
    const total = cl.cum[cl.n - 1];
    for (let i = 0; i < cl.n; i++) {
      radii[i] = computePointRadius(
        { x: cl.xs[i], y: cl.ys[i], p: cl.ps[i], tx: cl.txs[i], ty: cl.tys[i], t: cl.ts[i] },
        tool,
        baseSize,
        cl.cum[i],
        total,
      );
    }
  }
  return { pieces: buildOutlineFromCentreline(cl, radii) };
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
  const r = eraserRadius + stroke.size * 0.6;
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
  const r = eraserRadius + stroke.size * 0.6;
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

  const r = eraserRadius + stroke.size * 0.45;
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

export function computeSafeBackingScale(pageWidth: number, pageHeight: number): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const clampedDpr = Math.min(3, Math.max(2, dpr));
  const area = Math.max(1, pageWidth * pageHeight);
  return Math.max(1, Math.min(clampedDpr, Math.sqrt(12_000_000 / area)));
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
