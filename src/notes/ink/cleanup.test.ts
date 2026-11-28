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
});
