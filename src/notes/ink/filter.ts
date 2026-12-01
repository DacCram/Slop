import type { InkPoint } from './types';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Normalizes raw stylus/touch pressure into a responsive [0.04, 1] curve.
 * Supports iPadOS Touch.force (0..1+) and PointerEvent.pressure (0..1).
 */
export function resolveEffectivePressure(
  rawPressure: number,
  pointerType: string,
  velocityPxPerMs: number,
  hasSeenHardwarePressure: boolean,
): number {
  if (pointerType === 'pen' && hasSeenHardwarePressure) {
    const normalized = clamp(rawPressure / 0.85, 0.04, 1);
    return Math.pow(normalized, 0.72);
  }
  const normalizedVel = clamp(velocityPxPerMs / 2.2, 0, 1);
  return 0.82 - normalizedVel * 0.48;
}

export interface RawPointerSample {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  t: number;
  pointerType: string;
}

/** Length (screen px) over which the position filter settles onto the tip. */
const POSITION_SMOOTHING_PX = 1;
/** Pressure smoothing time constant; matches the old per-sample alpha of 0.45 at 60 Hz. */
const PRESSURE_TIME_CONSTANT_MS = 26.8;
/** finish() adds the lift-off point only when the smoothed tail is further than this from it. */
const FINISH_EPSILON = 0.05;

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isHardwarePressureSample(sample: RawPointerSample): boolean {
  return (
    sample.pointerType === 'pen' &&
    sample.pressure > 0 &&
    Math.abs(sample.pressure - 0.5) > 0.002
  );
}

/**
 * Stylus point smoother.
 *
 * Position: an exponential filter over arc length measured in screen px (not per sample), with
 * the exact update for a straight move between samples. It trails the tip by about
 * POSITION_SMOOTHING_PX whatever the input rate (60/120 Hz iPad touch, 240 Hz coalesced pen) and
 * zoom, smooths landing jitter (tiny moves barely move it) and catches up on big jumps at once.
 * Pressure: exponential filter in time. Without hardware pressure, pressure is derived from the
 * speed in screen px/ms, so the width does not change with zoom.
 *
 * Call setViewScale() with the current zoom (screen px per world unit) before a stroke; it
 * defaults to 1. Call finish() at lift-off so the stroke ends exactly where the pen lifted.
 */
export class StrokePointSmoother {
  private readonly minDistance: number;
  private readonly smoothingPx: number;
  private readonly pressureTimeConstantMs: number;
  private viewScale: number;
  private lastRaw: { x: number; y: number; t: number } | null = null;
  private lastOut: InkPoint | null = null;
  private smoothedPressure: number | null = null;
  private seenHardwarePressure = false;

  constructor(options?: {
    /** Minimum raw move (world units) before a new sample is accepted; pen caps it at 0.2. */
    minDistance?: number;
    /** Position smoothing length in screen px. */
    smoothingPx?: number;
    /** Pressure smoothing time constant in ms. */
    pressureTimeConstantMs?: number;
    /** Screen px per world unit (zoom). */
    viewScale?: number;
  }) {
    this.minDistance = options?.minDistance ?? 0.35;
    this.smoothingPx = Math.max(1e-3, options?.smoothingPx ?? POSITION_SMOOTHING_PX);
    this.pressureTimeConstantMs = Math.max(
      1e-3,
      options?.pressureTimeConstantMs ?? PRESSURE_TIME_CONSTANT_MS,
    );
    this.viewScale = 1;
    if (options?.viewScale !== undefined) this.setViewScale(options.viewScale);
  }

  get hasHardwarePressure(): boolean {
    return this.seenHardwarePressure;
  }

  /** Current zoom in screen px per world unit. Ignores non-finite or non-positive values. */
  setViewScale(scale: number): void {
    if (isFiniteNumber(scale) && scale > 0) this.viewScale = clamp(scale, 0.05, 20);
  }

  reset(): void {
    this.lastRaw = null;
    this.lastOut = null;
    this.smoothedPressure = null;
    this.seenHardwarePressure = false;
  }

  push(sample: RawPointerSample, forceAccept = false): InkPoint | null {
    if (isHardwarePressureSample(sample)) {
      this.seenHardwarePressure = true;
    }

    if (!this.lastOut || !this.lastRaw) {
      const p0 = isHardwarePressureSample(sample)
        ? Math.pow(clamp(sample.pressure / 0.85, 0.04, 1), 0.72)
        : 0.62;
      const pt: InkPoint = {
        x: sample.x,
        y: sample.y,
        p: p0,
        tx: sample.tiltX,
        ty: sample.tiltY,
        t: sample.t,
      };
      this.lastRaw = { x: sample.x, y: sample.y, t: sample.t };
      this.lastOut = pt;
      this.smoothedPressure = p0;
      return pt;
    }

    const distRaw = Math.hypot(sample.x - this.lastRaw.x, sample.y - this.lastRaw.y);
    const minDist = sample.pointerType === 'pen' ? Math.min(this.minDistance, 0.2) : this.minDistance;
    if (!forceAccept && distRaw < minDist) {
      return null;
    }
    return this.advance(sample, distRaw, false);
  }

  /**
   * Ends the stroke exactly at the lift-off point: `sample` (the pointerup / touchend position)
   * when given, otherwise the last raw sample. Returns the point to append, or null when the
   * smoothed stroke already ends there (or nothing was pushed since the last reset). Pressure
   * keeps its smoothed value when the lift sample reports none.
   */
  finish(sample?: RawPointerSample): InkPoint | null {
    const lastOut = this.lastOut;
    const lastRaw = this.lastRaw;
    if (!lastOut || !lastRaw) return null;
    if (sample && isFiniteNumber(sample.x) && isFiniteNumber(sample.y)) {
      if (Math.hypot(sample.x - lastOut.x, sample.y - lastOut.y) <= FINISH_EPSILON) return null;
      const distRaw = Math.hypot(sample.x - lastRaw.x, sample.y - lastRaw.y);
      const t = isFiniteNumber(sample.t) ? Math.max(sample.t, lastRaw.t) : lastRaw.t;
      return this.advance(
        {
          ...sample,
          t,
          tiltX: isFiniteNumber(sample.tiltX) ? sample.tiltX : lastOut.tx,
          tiltY: isFiniteNumber(sample.tiltY) ? sample.tiltY : lastOut.ty,
        },
        distRaw,
        true,
      );
    }
    if (Math.hypot(lastRaw.x - lastOut.x, lastRaw.y - lastOut.y) <= FINISH_EPSILON) return null;
    const pt: InkPoint = {
      x: lastRaw.x,
      y: lastRaw.y,
      p: this.smoothedPressure ?? lastOut.p,
      tx: lastOut.tx,
      ty: lastOut.ty,
      t: lastRaw.t,
    };
    this.lastOut = pt;
    return pt;
  }

  private advance(sample: RawPointerSample, distRaw: number, exact: boolean): InkPoint {
    const lastRaw = this.lastRaw!;
    const lastOut = this.lastOut!;
    const dtMs = Math.max(1, sample.t - lastRaw.t);
    const distScreen = distRaw * this.viewScale;

    let fx = sample.x;
    let fy = sample.y;
    if (!exact) {
      // Exponential filter over screen-space arc length, exact for a straight move from the
      // previous raw sample: h -> 0 keeps the output still, a big jump lands on the tip.
      const h = distScreen / this.smoothingPx;
      const decay = Math.exp(-h);
      const gain = h > 1e-6 ? (1 - decay) / h : 1 - h / 2;
      fx = sample.x - (sample.x - lastRaw.x) * gain + (lastOut.x - lastRaw.x) * decay;
      fy = sample.y - (sample.y - lastRaw.y) * gain + (lastOut.y - lastRaw.y) * decay;
    }

    let fp = this.smoothedPressure ?? lastOut.p;
    if (!(exact && !(sample.pressure > 0))) {
      const targetP = resolveEffectivePressure(
        sample.pressure,
        sample.pointerType,
        distScreen / dtMs,
        this.seenHardwarePressure,
      );
      const alpha = 1 - Math.exp(-dtMs / this.pressureTimeConstantMs);
      fp = this.smoothedPressure === null ? targetP : fp + alpha * (targetP - fp);
    }
    this.smoothedPressure = fp;

    const pt: InkPoint = {
      x: fx,
      y: fy,
      p: fp,
      tx: sample.tiltX,
      ty: sample.tiltY,
      t: sample.t,
    };
    this.lastRaw = { x: sample.x, y: sample.y, t: sample.t };
    this.lastOut = pt;
    return pt;
  }
}

/**
 * Catmull-Rom spline subdivision for silky smooth vector ink curves without sharp corners.
 */
export function subdivideStrokePoints(points: readonly InkPoint[]): InkPoint[] {
  if (points.length < 3) return [...points];
  const out: InkPoint[] = [points[0]];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const steps = segLen > 12 ? 3 : segLen > 4 ? 2 : 1;

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const catmull = (v0: number, v1: number, v2: number, v3: number) =>
        0.5 *
        (2 * v1 +
          (-v0 + v2) * t +
          (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
          (-v0 + 3 * v1 - 3 * v2 + v3) * t3);

      out.push({
        x: catmull(p0.x, p1.x, p2.x, p3.x),
        y: catmull(p0.y, p1.y, p2.y, p3.y),
        p: p1.p + (p2.p - p1.p) * t,
        tx: p1.tx + (p2.tx - p1.tx) * t,
        ty: p1.ty + (p2.ty - p1.ty) * t,
        t: p1.t + (p2.t - p1.t) * t,
      });
    }
  }
  return out;
}
