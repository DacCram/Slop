import { describe, expect, it } from 'vitest';
import { adjustRecognizedShape, recognizeShape, type Pt } from './shapeRecognizer';

// Deterministic wobble, like a hand: a few px off the ideal path.
function wobble(pts: Pt[], amp = 2.5): Pt[] {
  return pts.map((p, i) => ({ x: p.x + Math.sin(i * 1.7) * amp, y: p.y + Math.cos(i * 2.3) * amp }));
}

function trace(vertices: Pt[], step = 6): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  out.push(vertices[vertices.length - 1]);
  return out;
}

function polygon(n: number, cx: number, cy: number, r: number, rot = -Math.PI / 2): Pt[] {
  const v = Array.from({ length: n }, (_, i) => ({
    x: cx + Math.cos(rot + (i * 2 * Math.PI) / n) * r,
    y: cy + Math.sin(rot + (i * 2 * Math.PI) / n) * r,
  }));
  return [...v, v[0]];
}

function rotate(pts: Pt[], deg: number, c: Pt): Pt[] {
  const a = (deg * Math.PI) / 180;
  return pts.map((p) => ({
    x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
    y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a),
  }));
}

function ellipse(cx: number, cy: number, rx: number, ry: number, deg = 0, closeOver = 1.04): Pt[] {
  const pts = Array.from({ length: 60 }, (_, i) => {
    const a = (i / 59) * Math.PI * 2 * closeOver;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
  return rotate(pts, deg, { x: cx, y: cy });
}

describe('shape recognizer', () => {
  it('lines: levels near-horizontal, snaps near-45, keeps other angles', () => {
    const flat = recognizeShape(wobble(trace([{ x: 0, y: 0 }, { x: 200, y: 12 }])));
    expect(flat?.kind).toBe('line');
    expect(flat!.vertices[1].y).toBeCloseTo(flat!.vertices[0].y, 5);

    const diag = recognizeShape(wobble(trace([{ x: 0, y: 0 }, { x: 150, y: 160 }])));
    expect(diag?.kind).toBe('line');
    const v = diag!.vertices;
    expect(Math.abs(v[1].x - v[0].x)).toBeCloseTo(Math.abs(v[1].y - v[0].y), 3);

    const steep = recognizeShape(trace([{ x: 0, y: 0 }, { x: 100, y: 30 }]));
    expect(steep?.kind).toBe('line');
    expect(steep!.vertices[1].y).not.toBeCloseTo(0, 0);
  });

  it('arrows: shaft then head', () => {
    const arrow = recognizeShape(
      wobble(trace([{ x: 0, y: 100 }, { x: 220, y: 100 }, { x: 196, y: 84 }, { x: 220, y: 100 }, { x: 196, y: 118 }]), 1.5),
    );
    expect(arrow?.kind).toBe('arrow');
    expect(arrow!.vertices[1].y).toBeCloseTo(arrow!.vertices[0].y, 5);
  });

  it('triangles, rectangles, squares (level and rotated), diamonds', () => {
    expect(recognizeShape(wobble(trace([{ x: 100, y: 0 }, { x: 200, y: 160 }, { x: 0, y: 160 }, { x: 100, y: 0 }])))?.kind).toBe('triangle');

    const rect = recognizeShape(wobble(trace([{ x: 0, y: 0 }, { x: 240, y: 4 }, { x: 238, y: 120 }, { x: 2, y: 118 }, { x: 0, y: 0 }])));
    expect(rect?.kind).toBe('rect');
    expect(rect!.label).toBe('Rectangle');
    // Levelled: the top edge is exactly horizontal.
    expect(rect!.vertices[0].y).toBeCloseTo(rect!.vertices[1].y, 5);

    const tilted = recognizeShape(
      wobble(rotate(trace([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }]), 30, { x: 100, y: 50 })),
    );
    expect(tilted?.kind).toBe('rect');
    const [a, b] = tilted!.vertices;
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    expect(Math.abs(((ang % 90) + 90) % 90 - 30)).toBeLessThan(4);

    expect(recognizeShape(wobble(trace([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 146 }, { x: 0, y: 150 }, { x: 0, y: 0 }])))?.label).toBe('Square');
    expect(recognizeShape(wobble(trace([{ x: 100, y: 0 }, { x: 200, y: 90 }, { x: 100, y: 180 }, { x: 0, y: 90 }, { x: 100, y: 0 }])))?.kind).toBe('diamond');
  });

  it('pentagons and hexagons come out regular', () => {
    const pent = recognizeShape(wobble(trace(polygon(5, 200, 200, 110))));
    expect(pent?.label).toBe('Pentagon');
    const hex = recognizeShape(wobble(trace(polygon(6, 200, 200, 110))));
    expect(hex?.label).toBe('Hexagon');
    const sides = hex!.vertices.map((p, i) => {
      const q = hex!.vertices[(i + 1) % 6];
      return Math.hypot(q.x - p.x, q.y - p.y);
    });
    expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.01);
  });

  it('circles and ellipses, rotated ellipses keep their tilt', () => {
    const circle = recognizeShape(wobble(ellipse(200, 200, 80, 76), 2));
    expect(circle?.label).toBe('Circle');
    const level = recognizeShape(wobble(ellipse(200, 200, 140, 70, 4), 2));
    expect(level?.kind).toBe('ellipse');
    expect(level!.ellipse!.angle).toBeCloseTo(0, 5);
    const tilted = recognizeShape(wobble(ellipse(200, 200, 140, 60, 35), 2));
    expect(tilted?.kind).toBe('ellipse');
    expect(Math.abs((tilted!.ellipse!.angle * 180) / Math.PI - 35)).toBeLessThan(5);
  });

  it('leaves scribbles, handwriting-like squiggles and open curves alone', () => {
    const squiggle: Pt[] = Array.from({ length: 80 }, (_, i) => ({ x: i * 4, y: Math.sin(i * 0.9) * 30 + Math.sin(i * 0.23) * 40 }));
    expect(recognizeShape(squiggle)).toBeNull();
    const arc = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 39) * Math.PI;
      return { x: 200 + Math.cos(a) * 100, y: 200 - Math.sin(a) * 100 };
    });
    expect(recognizeShape(arc)).toBeNull();
    const star = trace([
      { x: 100, y: 0 }, { x: 130, y: 90 }, { x: 200, y: 90 }, { x: 145, y: 140 }, { x: 170, y: 220 },
      { x: 100, y: 170 }, { x: 30, y: 220 }, { x: 55, y: 140 }, { x: 0, y: 90 }, { x: 70, y: 90 }, { x: 100, y: 0 },
    ]);
    expect(recognizeShape(star)).toBeNull();
  });

  it('highlighter straighten: lineOnly never returns anything but a line', () => {
    expect(recognizeShape(wobble(ellipse(200, 200, 80, 76)), { lineOnly: true })).toBeNull();
    expect(recognizeShape(trace([{ x: 0, y: 0 }, { x: 200, y: 20 }]), { lineOnly: true, horizontalSnapDeg: 10 })?.kind).toBe('line');
  });

  it('hold and drag: lines follow the pen, closed shapes scale and turn in 15 degree steps', () => {
    const line = recognizeShape(trace([{ x: 0, y: 0 }, { x: 200, y: 0 }]))!;
    const longer = adjustRecognizedShape(line, { x: 200, y: 0 }, { x: 300, y: 3 });
    expect(longer.vertices[1].x).toBeCloseTo(300, 0);
    expect(longer.vertices[1].y).toBeCloseTo(0, 5);

    const sq = recognizeShape(trace([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }]))!;
    const grab = { x: 0, y: 0 };
    const bigger = adjustRecognizedShape(sq, grab, { x: -50, y: -50 });
    const side = Math.hypot(bigger.vertices[1].x - bigger.vertices[0].x, bigger.vertices[1].y - bigger.vertices[0].y);
    expect(side).toBeCloseTo(200, 0);
    // A small wobble in angle does not rotate.
    const jitter = adjustRecognizedShape(sq, grab, { x: -2, y: 3 });
    expect(jitter.vertices[0].y).toBeCloseTo(jitter.vertices[1].y, 5);
  });
});

describe('shape recognizer: sloppy hands', () => {
  it('a lumpy circle that overshoots its start is still a circle', () => {
    const pts = Array.from({ length: 70 }, (_, i) => {
      const a = (i / 62) * Math.PI * 2;
      const r = 90 * (1 + 0.07 * Math.sin(a * 3) + 0.03 * Math.cos(a * 7));
      return { x: 300 + Math.cos(a) * r, y: 300 + Math.sin(a) * r * 0.97 };
    });
    expect(recognizeShape(pts)?.label).toBe('Circle');
  });

  it('a rectangle with rounded corners and a gap at the end is a rectangle', () => {
    const v = [
      { x: 8, y: 0 }, { x: 190, y: 2 }, { x: 200, y: 10 }, { x: 201, y: 110 }, { x: 192, y: 120 },
      { x: 10, y: 118 }, { x: 0, y: 108 }, { x: -1, y: 18 },
    ];
    expect(recognizeShape(wobble(trace(v), 1.5))?.kind).toBe('rect');
  });

  it('a lopsided triangle keeps its corners', () => {
    const tri = recognizeShape(wobble(trace([{ x: 20, y: 10 }, { x: 260, y: 150 }, { x: 0, y: 170 }, { x: 18, y: 16 }]), 2));
    expect(tri?.kind).toBe('triangle');
    expect(tri!.vertices).toHaveLength(3);
  });
});
