import { describe, expect, it } from 'vitest';
import { cleanupHandwritingStroke } from './cleanup';
import type { InkPoint } from './types';

function pt(x: number, y: number, p = 0.6, t = 0): InkPoint {
  return { x, y, p, tx: 0, ty: 0, t };
}

describe('cleanupHandwritingStroke', () => {
  it('handles empty, single-point, and two-point strokes while preserving exact endpoints', () => {
    expect(cleanupHandwritingStroke([])).toEqual([]);

    const single = [pt(12.3, 45.6, 0.72, 100)];
    const singleOut = cleanupHandwritingStroke(single);
    expect(singleOut).toEqual(single);
    expect(singleOut[0]).not.toBe(single[0]);

    const pair = [pt(10, 20, 0.4, 10), pt(50, 80, 0.85, 40)];
    expect(cleanupHandwritingStroke(pair)).toEqual(pair);
  });

  it('removes micro-jitter (<1.2px steps) while preserving exact start and end points', () => {
    const raw: InkPoint[] = [
      pt(0, 0, 0.5, 0),
      pt(0.4, 0.3, 0.5, 4),
      pt(0.8, -0.2, 0.5, 8),
      pt(10, 0.5, 0.55, 16),
      pt(10.5, 0.7, 0.55, 20),
      pt(20, 0, 0.6, 28),
      pt(20.6, 0.1, 0.6, 32),
      pt(30, 0, 0.65, 40),
    ];

    const cleaned = cleanupHandwritingStroke(raw);
    expect(cleaned.length).toBeLessThan(raw.length);
    expect(cleaned[0]).toEqual(raw[0]);
    expect(cleaned[cleaned.length - 1]).toEqual(raw[raw.length - 1]);
  });

  it('preserves sharp corners (>55 deg turn) such as M / W / A / 7 peaks', () => {
    // Letter M-like zig-zag with sharp reversals > 55 deg
    const mStroke: InkPoint[] = [
      pt(0, 100, 0.5, 0),
      pt(10, 50, 0.6, 10),
      pt(20, 0, 0.7, 20), // sharp peak (>130 deg turn)
      pt(30, 40, 0.6, 30),
      pt(40, 80, 0.65, 40), // sharp valley (>100 deg turn)
      pt(50, 40, 0.6, 50),
      pt(60, 0, 0.7, 60), // sharp peak
      pt(70, 50, 0.6, 70),
      pt(80, 100, 0.5, 80),
    ];

    const cleaned = cleanupHandwritingStroke(mStroke);
    expect(cleaned[0]).toEqual(mStroke[0]);
    expect(cleaned[cleaned.length - 1]).toEqual(mStroke[mStroke.length - 1]);

    // Verify the sharp corner peaks/valley remain crisp at their exact coordinates
    expect(cleaned).toContainEqual(expect.objectContaining({ x: 20, y: 0 }));
    expect(cleaned).toContainEqual(expect.objectContaining({ x: 40, y: 80 }));
    expect(cleaned).toContainEqual(expect.objectContaining({ x: 60, y: 0 }));
  });

  it('stabilizes slight vertical wobble on near-horizontal lines', () => {
    const wobbly: InkPoint[] = [
      pt(0, 100, 0.6, 0),
      pt(15, 102.2, 0.6, 10),
      pt(30, 97.9, 0.6, 20),
      pt(45, 101.8, 0.6, 30),
      pt(60, 98.4, 0.6, 40),
      pt(75, 101.5, 0.6, 50),
      pt(90, 100, 0.6, 60),
    ];

    const cleaned = cleanupHandwritingStroke(wobbly);
    const rawMaxDev = Math.max(...wobbly.map((p) => Math.abs(p.y - 100)));
    const cleanedMaxDev = Math.max(...cleaned.map((p) => Math.abs(p.y - 100)));

    expect(cleanedMaxDev).toBeLessThan(rawMaxDev * 0.25);
    expect(cleaned[0]).toEqual(wobbly[0]);
    expect(cleaned[cleaned.length - 1]).toEqual(wobbly[wobbly.length - 1]);
  });

  it('smooths interior pressure transitions deterministically without changing endpoints', () => {
    const spiky: InkPoint[] = [
      pt(0, 0, 0.3, 0),
      pt(10, 5, 0.32, 10),
      pt(20, 10, 0.98, 20),
      pt(30, 15, 0.34, 30),
      pt(40, 20, 0.36, 40),
    ];

    const run1 = cleanupHandwritingStroke(spiky);
    const run2 = cleanupHandwritingStroke(spiky);

    expect(run1).toEqual(run2);
    expect(run1[0].p).toBe(0.3);
    expect(run1[run1.length - 1].p).toBe(0.36);
    expect(run1[2].p).toBeLessThan(0.98);
    expect(run1[2].p).toBeGreaterThan(0.45);
  });

  // Deterministic pseudo-random tremor so the dense-sampling tests are repeatable.
  function tremor(seed: number): () => number {
    let x = seed;
    return () => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return x / 2147483648 - 0.5;
    };
  }

  /** RMS distance of points from their least-squares line x = a + b*y. */
  function lineResidual(pts: InkPoint[]): number {
    const n = pts.length;
    const my = pts.reduce((a, p) => a + p.y, 0) / n;
    const mx = pts.reduce((a, p) => a + p.x, 0) / n;
    let num = 0;
    let den = 0;
    for (const p of pts) {
      num += (p.y - my) * (p.x - mx);
      den += (p.y - my) ** 2;
    }
    const b = den > 0 ? num / den : 0;
    const a = mx - b * my;
    return Math.sqrt(pts.reduce((acc, p) => acc + (p.x - (a + b * p.y)) ** 2, 0) / n);
  }

  /** An "L" drawn at Pencil sampling density (~0.6px steps) with sub-pixel tremor. */
  function denseL(scale = 1): InkPoint[] {
    const rnd = tremor(7);
    const pts: InkPoint[] = [];
    let t = 0;
    for (let y = 0; y <= 60; y += 0.6) pts.push(pt(rnd() * 1.2, y, 0.6, (t += 4)));
    for (let x = 0.6; x <= 60; x += 0.6) pts.push(pt(x, 60 + rnd() * 1.2, 0.6, (t += 4)));
    return pts.map((p) => ({ ...p, x: p.x / scale, y: p.y / scale }));
  }

  it('keeps a corner crisp and damps tremor on densely sampled Pencil input', () => {
    const raw = denseL();
    const cleaned = cleanupHandwritingStroke(raw);
    // The corner of the L survives (some point stays within 1.5px of (0, 60)).
    const nearCorner = Math.min(...cleaned.map((p) => Math.hypot(p.x - 0, p.y - 60)));
    expect(nearCorner).toBeLessThan(1.5);
    // Tremor on the vertical bar is reduced: residual from the bar's own best-fit line.
    const bar = (pts: InkPoint[]) => pts.filter((p) => p.y > 5 && p.y < 50);
    expect(lineResidual(bar(cleaned))).toBeLessThan(lineResidual(bar(raw)) * 0.5);
  });

  it('behaves the same at any zoom level (thresholds are in screen pixels)', () => {
    const at1 = cleanupHandwritingStroke(denseL(1), { scale: 1 });
    const at2 = cleanupHandwritingStroke(denseL(2), { scale: 2 });
    expect(at2.length).toBe(at1.length);
    at1.forEach((p, i) => {
      expect(at2[i].x * 2).toBeCloseTo(p.x, 6);
      expect(at2[i].y * 2).toBeCloseTo(p.y, 6);
    });
  });

  it('trims a tiny landing hook but keeps the rest of the stroke', () => {
    const raw: InkPoint[] = [
      // nib lands, flicks up-left ~2px, then reverses into the down-stroke
      pt(2, 1, 0.4, 0),
      pt(1, 0.5, 0.45, 4),
      pt(0, 0, 0.5, 8),
      ...Array.from({ length: 40 }, (_, i) => pt(0, (i + 1) * 1.5, 0.6, 12 + i * 4)),
    ];
    const cleaned = cleanupHandwritingStroke(raw);
    expect(cleaned[0]).toEqual(raw[2]);
    expect(cleaned[cleaned.length - 1]).toEqual(raw[raw.length - 1]);
  });

  it('applies stronger smoothing for the explicit Tidy action', () => {
    const raw = denseL();
    const bar = (pts: InkPoint[]) => pts.filter((p) => p.y > 8 && p.y < 48);
    const gentle = lineResidual(bar(cleanupHandwritingStroke(raw)));
    const strong = lineResidual(bar(cleanupHandwritingStroke(raw, { strength: 'strong' })));
    expect(strong).toBeLessThan(gentle);
  });
});
