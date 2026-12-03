/**
 * Hold-to-snap shape recognition.
 *
 * A held freehand stroke is matched against clean geometry: straight lines (snapped to 0/45/90
 * degrees), arrows, triangles, rectangles and squares (rotated or level), diamonds, other
 * quadrilaterals, pentagons and hexagons, circles and ellipses (rotated or level). The outline
 * is reduced to its corners (Ramer-Douglas-Peucker), then a polygon fit and an ellipse fit are
 * scored against the ink and the closer one wins. When neither fits well the stroke is left as
 * it was drawn: an unsure guess is worse than no snap.
 *
 * The result carries the shape's defining geometry, so the pen can keep holding and drag to
 * resize or rotate it before lifting (see adjustRecognizedShape).
 */

export interface Pt {
  x: number;
  y: number;
}

export type RecognizedKind =
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'polygon';

export interface RecognizedShape {
  kind: RecognizedKind;
  /** The clean outline, densely sampled (closed shapes end where they start). */
  outline: Pt[];
  /** Line/arrow: [start, end]. Polygons: the corners. Ellipse: [] (see ellipse). */
  vertices: Pt[];
  ellipse?: { cx: number; cy: number; rx: number; ry: number; angle: number };
  /** Human label for the banner ("Square", "Hexagon", ...). */
  label: string;
}

const DEG = Math.PI / 180;

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function rdp(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let best = -1;
    let bestD = eps;
    for (let i = s + 1; i < e; i++) {
      const d = pointSegDist(pts[i], pts[s], pts[e]);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Polyline through the vertices, sampled every `step` px. */
export function samplePolyline(vertices: readonly Pt[], step = 10): Pt[] {
  if (vertices.length === 0) return [];
  const out: Pt[] = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  out.push({ ...vertices[vertices.length - 1] });
  return out;
}

export function sampleEllipse(cx: number, cy: number, rx: number, ry: number, angle: number, segs = 56): Pt[] {
  const out: Pt[] = [];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ex = Math.cos(a) * rx;
    const ey = Math.sin(a) * ry;
    out.push({ x: cx + ex * c - ey * s, y: cy + ex * s + ey * c });
  }
  return out;
}

/** Snap an angle (radians) to the nearest multiple of `stepDeg` when within `tolDeg`. */
function snapAngle(angle: number, stepDeg: number, tolDeg: number): number {
  const step = stepDeg * DEG;
  const snapped = Math.round(angle / step) * step;
  return Math.abs(angle - snapped) <= tolDeg * DEG ? snapped : angle;
}

/** End point at `len` from `a` along a direction snapped to 0/90 (and 45 unless levelOnly). */
function snappedEnd(a: Pt, b: Pt, levelTolDeg: number, levelOnly: boolean): Pt {
  const len = dist(a, b);
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  const level = snapAngle(ang, 90, levelTolDeg);
  if (level !== ang) ang = level;
  else if (!levelOnly) ang = snapAngle(ang, 45, 5);
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}

function arrowOutline(start: Pt, tip: Pt, headLen: number): Pt[] {
  const ang = Math.atan2(tip.y - start.y, tip.x - start.x);
  const spread = 28 * DEG;
  const b1 = { x: tip.x - headLen * Math.cos(ang - spread), y: tip.y - headLen * Math.sin(ang - spread) };
  const b2 = { x: tip.x - headLen * Math.cos(ang + spread), y: tip.y - headLen * Math.sin(ang + spread) };
  return samplePolyline([start, tip, b1, tip, b2], 8);
}

function makeLine(start: Pt, end: Pt): RecognizedShape {
  return { kind: 'line', outline: samplePolyline([start, end]), vertices: [start, end], label: 'Line' };
}

function makeArrow(start: Pt, tip: Pt, headLen: number): RecognizedShape {
  return { kind: 'arrow', outline: arrowOutline(start, tip, headLen), vertices: [start, tip], label: 'Arrow' };
}

function makeEllipse(cx: number, cy: number, rx: number, ry: number, angle: number): RecognizedShape {
  const circle = Math.min(rx, ry) / Math.max(rx, ry) > 0.86;
  if (circle) {
    const r = (rx + ry) / 2;
    rx = r;
    ry = r;
    angle = 0;
  } else {
    // Level ellipses stay level; a tilt only sticks when it is clearly meant.
    angle = snapAngle(angle, 90, 10);
  }
  return {
    kind: 'ellipse',
    outline: sampleEllipse(cx, cy, rx, ry, angle),
    vertices: [],
    ellipse: { cx, cy, rx, ry, angle },
    label: circle ? 'Circle' : 'Ellipse',
  };
}

function closedPolygon(kind: RecognizedKind, corners: Pt[], label: string): RecognizedShape {
  return {
    kind,
    outline: samplePolyline([...corners, corners[0]]),
    vertices: corners,
    label,
  };
}

function centroid(pts: readonly Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

/** Principal axis angle and extents of the points about their centroid. */
function principalFrame(pts: readonly Pt[]) {
  const c = centroid(pts);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { c, angle };
}

function toFrame(p: Pt, c: Pt, angle: number): Pt {
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const co = Math.cos(-angle);
  const si = Math.sin(-angle);
  return { x: dx * co - dy * si, y: dx * si + dy * co };
}

function fromFrame(p: Pt, c: Pt, angle: number): Pt {
  const co = Math.cos(angle);
  const si = Math.sin(angle);
  return { x: c.x + p.x * co - p.y * si, y: c.y + p.x * si + p.y * co };
}

/** Mean distance from the ink to a closed polygon, in px. */
function polygonFitError(pts: readonly Pt[], corners: readonly Pt[]): number {
  let sum = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < corners.length; i++) {
      const d = pointSegDist(p, corners[i], corners[(i + 1) % corners.length]);
      if (d < best) best = d;
    }
    sum += best;
  }
  return sum / pts.length;
}

/** Fits an ellipse in the ink's principal frame; returns it and its mean error in px. */
function fitEllipse(pts: readonly Pt[]) {
  const { c, angle } = principalFrame(pts);
  let maxX = 0;
  let maxY = 0;
  const local = pts.map((p) => toFrame(p, c, angle));
  // Robust radii: 92nd percentile of |x|, |y| (one overshoot does not inflate the ellipse).
  const xs = local.map((p) => Math.abs(p.x)).sort((a, b) => a - b);
  const ys = local.map((p) => Math.abs(p.y)).sort((a, b) => a - b);
  maxX = xs[Math.floor(xs.length * 0.92)] || xs[xs.length - 1];
  maxY = ys[Math.floor(ys.length * 0.92)] || ys[ys.length - 1];
  const rx = Math.max(4, maxX);
  const ry = Math.max(4, maxY);
  let err = 0;
  for (const p of local) {
    const nr = Math.hypot(p.x / rx, p.y / ry);
    err += Math.abs(nr - 1) * ((rx + ry) / 2);
  }
  return { cx: c.x, cy: c.y, rx, ry, angle, err: err / pts.length };
}

/** Merge corners closer than `minGap`, and drop corners on a nearly straight run. */
function cleanCorners(corners: Pt[], minGap: number): Pt[] {
  let out = corners.slice();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const prev = out[(i - 1 + out.length) % out.length];
      const cur = out[i];
      const next = out[(i + 1) % out.length];
      const a1 = Math.atan2(cur.y - prev.y, cur.x - prev.x);
      const a2 = Math.atan2(next.y - cur.y, next.x - cur.x);
      let turn = Math.abs(a2 - a1);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (dist(prev, cur) < minGap || turn < 22 * DEG) {
        out = out.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}

function interiorAngles(c: readonly Pt[]): number[] {
  return c.map((cur, i) => {
    const prev = c[(i - 1 + c.length) % c.length];
    const next = c[(i + 1) % c.length];
    const a = Math.atan2(prev.y - cur.y, prev.x - cur.x);
    const b = Math.atan2(next.y - cur.y, next.x - cur.x);
    let d = Math.abs(a - b);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  });
}

/** Level any edge within `tolDeg` of horizontal or vertical, keeping the shape closed. */
function levelEdges(c: Pt[], tolDeg: number): Pt[] {
  const out = c.map((p) => ({ ...p }));
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    const b = out[(i + 1) % out.length];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const lv = snapAngle(ang, 90, tolDeg);
    if (lv === ang) continue;
    const horizontal = Math.abs(Math.sin(lv)) < 0.5;
    if (horizontal) {
      const y = (a.y + b.y) / 2;
      a.y = y;
      b.y = y;
    } else {
      const x = (a.x + b.x) / 2;
      a.x = x;
      b.x = x;
    }
  }
  return out;
}

function classifyPolygon(corners: Pt[]): RecognizedShape {
  const n = corners.length;
  if (n === 3) {
    return closedPolygon('triangle', levelEdges(corners, 6), 'Triangle');
  }
  if (n === 4) {
    // A level diamond: corners near the middles of its bounding box's sides.
    {
      const minX = Math.min(...corners.map((p) => p.x));
      const maxX = Math.max(...corners.map((p) => p.x));
      const minY = Math.min(...corners.map((p) => p.y));
      const maxY = Math.max(...corners.map((p) => p.y));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const diag = Math.hypot(maxX - minX, maxY - minY);
      const mids = [
        { x: cx, y: minY },
        { x: maxX, y: cy },
        { x: cx, y: maxY },
        { x: minX, y: cy },
      ];
      if (mids.every((m) => corners.some((p) => dist(p, m) < diag * 0.1))) {
        return closedPolygon('diamond', mids, 'Diamond');
      }
    }
    const angles = interiorAngles(corners);
    const rightish = angles.every((a) => Math.abs(a - Math.PI / 2) < 16 * DEG);
    if (rightish) {
      // Rectangle in the frame of its longest edge; level when within 7 degrees.
      let longest = 0;
      for (let i = 1; i < 4; i++) {
        if (dist(corners[i], corners[(i + 1) % 4]) > dist(corners[longest], corners[(longest + 1) % 4])) longest = i;
      }
      const e0 = corners[longest];
      const e1 = corners[(longest + 1) % 4];
      const angle = snapAngle(snapAngle(Math.atan2(e1.y - e0.y, e1.x - e0.x), 90, 7), 90, 7);
      const c = centroid(corners);
      const local = corners.map((p) => toFrame(p, c, angle));
      let hw = local.reduce((s, p) => s + Math.abs(p.x), 0) / 4;
      let hh = local.reduce((s, p) => s + Math.abs(p.y), 0) / 4;
      const square = Math.min(hw, hh) / Math.max(hw, hh) > 0.9;
      if (square) {
        const m = (hw + hh) / 2;
        hw = m;
        hh = m;
      }
      const rect = [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh },
        { x: -hw, y: hh },
      ].map((p) => fromFrame(p, c, angle));
      return closedPolygon('rect', rect, square ? 'Square' : 'Rectangle');
    }
    return closedPolygon('polygon', levelEdges(corners, 6), 'Quadrilateral');
  }
  // Pentagon / hexagon: regular when the sides are about equal.
  const sides = corners.map((p, i) => dist(p, corners[(i + 1) % n]));
  const mean = sides.reduce((s, v) => s + v, 0) / n;
  const cv = Math.sqrt(sides.reduce((s, v) => s + (v - mean) ** 2, 0) / n) / mean;
  const label = n === 5 ? 'Pentagon' : 'Hexagon';
  if (cv < 0.28) {
    const c = centroid(corners);
    const r = corners.reduce((s, p) => s + dist(p, c), 0) / n;
    // Orientation from the first corner, then nudged so a flat edge or a point sits on top.
    const step = (2 * Math.PI) / n;
    let start = Math.atan2(corners[0].y - c.y, corners[0].x - c.x);
    start = snapAngle(start + Math.PI / 2, 180 / n, (180 / n) * 0.35) - Math.PI / 2;
    const reg = Array.from({ length: n }, (_, i) => ({
      x: c.x + Math.cos(start + i * step) * r,
      y: c.y + Math.sin(start + i * step) * r,
    }));
    return closedPolygon('polygon', reg, label);
  }
  return closedPolygon('polygon', levelEdges(corners, 6), label);
}

export interface RecognizeOptions {
  /** Only ever return a straight line (the held-highlighter straighten). */
  lineOnly?: boolean;
  /** Level lines within this many degrees of horizontal/vertical (default 6). */
  horizontalSnapDeg?: number;
}

export function recognizeShape(input: readonly Pt[], opts?: RecognizeOptions): RecognizedShape | null {
  if (input.length < 4) return null;
  const pts = input.map((p) => ({ x: p.x, y: p.y }));
  const first = pts[0];
  const last = pts[pts.length - 1];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 18) return null;
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) pathLen += dist(pts[i - 1], pts[i]);
  const chord = dist(first, last);
  const levelTol = opts?.horizontalSnapDeg ?? 6;

  // 1. Straight line: short detour and every point near the chord.
  if (chord > 20 && pathLen <= chord * 1.2) {
    let maxDev = 0;
    for (const p of pts) maxDev = Math.max(maxDev, pointSegDist(p, first, last));
    if (maxDev <= Math.max(7, chord * 0.08)) {
      return makeLine(first, snappedEnd(first, last, levelTol, Boolean(opts?.lineOnly)));
    }
  }
  if (opts?.lineOnly) return null;

  const closed = chord < Math.max(24, diag * 0.28);

  if (!closed) {
    // 2. Arrow: a long straight shaft, then a short head (one V, or a barb and back).
    const simple = rdp(pts, Math.max(4, diag * 0.05));
    if (simple.length >= 3 && simple.length <= 6) {
      const shaftLen = dist(simple[0], simple[1]);
      const rest = pathLen - shaftLen;
      // The shaft itself must be straight.
      let shaftDev = 0;
      const tipIdx = pts.findIndex((p) => p === simple[1] || (p.x === simple[1].x && p.y === simple[1].y));
      for (let i = 0; i <= Math.max(0, tipIdx); i++) shaftDev = Math.max(shaftDev, pointSegDist(pts[i], simple[0], simple[1]));
      if (shaftLen > 40 && rest > 8 && rest < shaftLen * 0.9 && shaftDev <= Math.max(8, shaftLen * 0.08)) {
        const tip = snappedEnd(simple[0], simple[1], levelTol, false);
        const barbs = simple.slice(2);
        const headLen = Math.max(10, Math.min(32, barbs.reduce((m, b) => Math.max(m, dist(b, simple[1])), 0)));
        return makeArrow(simple[0], tip, headLen);
      }
    }
    return null;
  }

  // 3. Closed: corners vs ellipse.
  const ring = pts.slice();
  // Close the ring so RDP sees the last edge, and start it at the sharpest turn region by
  // rotating to the point farthest from the centroid (a corner, for polygons).
  const c0 = centroid(ring);
  let far = 0;
  for (let i = 1; i < ring.length; i++) if (dist(ring[i], c0) > dist(ring[far], c0)) far = i;
  const rotated = [...ring.slice(far), ...ring.slice(0, far), ring[far]];
  const simplified = rdp(rotated, Math.max(5, diag * 0.075));
  const rawCorners = simplified.slice(0, -1);
  const corners = cleanCorners(rawCorners, diag * 0.12);

  const ellipse = fitEllipse(pts);
  const ellipseErr = ellipse.err / diag;
  let polygon: RecognizedShape | null = null;
  let polyErr = Infinity;
  if (corners.length >= 3 && corners.length <= 6) {
    polygon = classifyPolygon(corners);
    polyErr = polygonFitError(pts, polygon.vertices) / diag;
  }

  // Corners must clearly beat the ellipse (a wobbly circle has "corners" too); more corners
  // need a clearer win, since a hexagon is closer to a circle than a triangle is.
  const polyMargin = polygon && polygon.vertices.length >= 5 ? 0.6 : 0.8;
  if (polygon && polyErr < 0.05 && polyErr < ellipseErr * polyMargin) return polygon;
  // An ellipse's ink runs about once around it: a star or a zig-zag loop runs much further.
  const e = ellipse;
  const perimeter = Math.PI * (3 * (e.rx + e.ry) - Math.sqrt((3 * e.rx + e.ry) * (e.rx + 3 * e.ry)));
  const loopRatio = pathLen / Math.max(1, perimeter);
  if (ellipseErr < 0.05 && loopRatio > 0.75 && loopRatio < 1.4) {
    return makeEllipse(e.cx, e.cy, e.rx, e.ry, e.angle);
  }
  if (polygon && polyErr < 0.05) return polygon;
  return null;
}

/**
 * Keep holding after a snap and drag: lines and arrows follow the pen with their far end
 * (angle-snapped); closed shapes scale about their centre and rotate in 15 degree steps.
 * `grab` is where the pen was when the shape snapped.
 */
export function adjustRecognizedShape(shape: RecognizedShape, grab: Pt, pen: Pt): RecognizedShape {
  if (shape.kind === 'line' || shape.kind === 'arrow') {
    const start = shape.vertices[0];
    if (dist(start, pen) < 6) return shape;
    const end = snappedEnd(start, pen, 6, false);
    if (shape.kind === 'line') return makeLine(start, end);
    const oldLen = dist(shape.vertices[0], shape.vertices[1]);
    const headLen = Math.max(10, Math.min(32, (oldLen * 0.16 + 20) / 2));
    return makeArrow(start, end, headLen);
  }
  const c = shape.ellipse ? { x: shape.ellipse.cx, y: shape.ellipse.cy } : centroid(shape.vertices);
  const r0 = dist(c, grab);
  const r1 = dist(c, pen);
  if (r0 < 4) return shape;
  const k = Math.max(0.15, Math.min(8, r1 / r0));
  const rawTurn = Math.atan2(pen.y - c.y, pen.x - c.x) - Math.atan2(grab.y - c.y, grab.x - c.x);
  const turn = Math.round(Math.atan2(Math.sin(rawTurn), Math.cos(rawTurn)) / (15 * DEG)) * 15 * DEG;
  const map = (p: Pt) => {
    const dx = (p.x - c.x) * k;
    const dy = (p.y - c.y) * k;
    return {
      x: c.x + dx * Math.cos(turn) - dy * Math.sin(turn),
      y: c.y + dx * Math.sin(turn) + dy * Math.cos(turn),
    };
  };
  if (shape.ellipse) {
    const e = shape.ellipse;
    const angle = e.angle + turn;
    return {
      ...shape,
      outline: sampleEllipse(e.cx, e.cy, e.rx * k, e.ry * k, angle),
      ellipse: { ...e, rx: e.rx * k, ry: e.ry * k, angle },
    };
  }
  const corners = shape.vertices.map(map);
  return { ...shape, vertices: corners, outline: samplePolyline([...corners, corners[0]]) };
}
