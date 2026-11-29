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

/**
 * Zero-lag 3-point weighted smoother that tracks the stylus tip immediately
 * without straight-line startup lag, while smoothing micro-jitter.
 */
export class StrokePointSmoother {
  private readonly minDistance: number;
  private readonly alphaPos: number;
  private readonly alphaPressure: number;
  private lastRaw: { x: number; y: number; t: number } | null = null;
  private lastOut: InkPoint | null = null;
  private smoothedPressure: number | null = null;
  private seenHardwarePressure = false;

  constructor(options?: {
    minDistance?: number;
    alphaPos?: number;
    alphaPressure?: number;
  }) {
    this.minDistance = options?.minDistance ?? 0.35;
    this.alphaPos = options?.alphaPos ?? 0.62;
    this.alphaPressure = options?.alphaPressure ?? 0.45;
  }

  get hasHardwarePressure(): boolean {
    return this.seenHardwarePressure;
  }

  reset(): void {
    this.lastRaw = null;
    this.lastOut = null;
    this.smoothedPressure = null;
    this.seenHardwarePressure = false;
  }

  push(sample: RawPointerSample, forceAccept = false): InkPoint | null {
    if (
      sample.pointerType === 'pen' &&
      sample.pressure > 0 &&
      Math.abs(sample.pressure - 0.5) > 0.002
    ) {
      this.seenHardwarePressure = true;
    }

    if (!this.lastOut || !this.lastRaw) {
      const p0 =
        sample.pointerType === 'pen' && sample.pressure > 0 && Math.abs(sample.pressure - 0.5) > 0.002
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

    const dtMs = Math.max(1, sample.t - this.lastRaw.t);
    const velocity = distRaw / dtMs;

    // Responsive exponential smoothing directly toward stylus tip (no multi-frame lag)
    const fx = this.lastOut.x + this.alphaPos * (sample.x - this.lastOut.x);
    const fy = this.lastOut.y + this.alphaPos * (sample.y - this.lastOut.y);

    const targetP = resolveEffectivePressure(
      sample.pressure,
      sample.pointerType,
      velocity,
      this.seenHardwarePressure,
    );
    const fp =
      this.smoothedPressure === null
        ? targetP
        : this.smoothedPressure + this.alphaPressure * (targetP - this.smoothedPressure);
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
