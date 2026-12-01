import 'dart:math' as math;
import 'dart:ui';

import '../models/ink.dart';
import '../models/workspace.dart';

double _hypot(double a, double b) => math.sqrt(a * a + b * b);

enum CleanupStrength { gentle, strong }

/// Raw pointer sample fed into [StrokePointSmoother].
class RawInkSample {
  const RawInkSample({
    required this.x,
    required this.y,
    required this.pressure,
    required this.tilt,
    required this.tMs,
    required this.isStylus,
  });

  final double x;
  final double y;
  final double pressure;
  final double tilt;
  final int tMs;
  final bool isStylus;
}

/// Normalizes raw stylus/touch pressure into a responsive `[0.04, 1.0]` curve.
double resolveEffectivePressure({
  required double rawPressure,
  required bool isStylus,
  required double velocityPxPerMs,
  required bool hasSeenHardwarePressure,
}) {
  if (isStylus && hasSeenHardwarePressure) {
    final normalized = (rawPressure / 0.85).clamp(0.04, 1.0);
    return math.pow(normalized, 0.72).toDouble();
  }
  final normalizedVel = (velocityPxPerMs / 2.2).clamp(0.0, 1.0);
  return 0.82 - normalizedVel * 0.48;
}

/// Screen-space arc-length exponential smoother with velocity-based fallback
/// pressure and exact lift-off finishing.
class StrokePointSmoother {
  StrokePointSmoother({
    this.minDistance = 0.00025,
    this.smoothingPx = 1.0,
    this.pressureTimeConstantMs = 26.8,
    double viewScale = 1.0,
    this.referenceWidth = 1480.0,
  }) {
    setViewScale(viewScale);
  }

  final double minDistance;
  final double smoothingPx;
  final double pressureTimeConstantMs;
  final double referenceWidth;

  double _viewScale = 1.0;
  _RawPos? _lastRaw;
  InkPoint? _lastOut;
  double? _smoothedPressure;
  bool _seenHardwarePressure = false;

  static const double _finishEpsilon = 0.00004;

  bool get hasHardwarePressure => _seenHardwarePressure;

  void setViewScale(double scale) {
    if (scale.isFinite && scale > 0) {
      _viewScale = scale.clamp(0.05, 20.0);
    }
  }

  void reset() {
    _lastRaw = null;
    _lastOut = null;
    _smoothedPressure = null;
    _seenHardwarePressure = false;
  }

  bool _isHardwarePressureSample(RawInkSample s) {
    return s.isStylus && s.pressure > 0 && (s.pressure - 0.5).abs() > 0.002;
  }

  InkPoint? push(RawInkSample sample, {bool forceAccept = false}) {
    if (_isHardwarePressureSample(sample)) {
      _seenHardwarePressure = true;
    }

    if (_lastOut == null || _lastRaw == null) {
      final p0 = _isHardwarePressureSample(sample)
          ? math.pow((sample.pressure / 0.85).clamp(0.04, 1.0), 0.72).toDouble()
          : 0.62;
      final pt = InkPoint(
        x: sample.x,
        y: sample.y,
        pressure: p0,
        tilt: sample.tilt,
        t: sample.tMs,
      );
      _lastRaw = _RawPos(sample.x, sample.y, sample.tMs);
      _lastOut = pt;
      _smoothedPressure = p0;
      return pt;
    }

    final distRaw = _hypot(
      sample.x - _lastRaw!.x,
      sample.y - _lastRaw!.y,
    );
    final minDist = sample.isStylus
        ? math.min(minDistance, 0.00014)
        : minDistance;
    if (!forceAccept && distRaw < minDist) {
      return null;
    }
    return _advance(sample, distRaw, exact: false);
  }

  /// Convenience wrapper for callers passing normalized [InkPoint] directly.
  InkPoint pushPoint(InkPoint raw) {
    final res = push(
      RawInkSample(
        x: raw.x,
        y: raw.y,
        pressure: raw.pressure,
        tilt: raw.tilt,
        tMs: raw.t,
        isStylus: true,
      ),
      forceAccept: true,
    );
    return res ?? raw;
  }

  /// Ends the stroke cleanly at the lift-off point so it never trails behind
  /// the nib.
  InkPoint? finish([RawInkSample? sample]) {
    final lastOut = _lastOut;
    final lastRaw = _lastRaw;
    if (lastOut == null || lastRaw == null) return null;

    if (sample != null && sample.x.isFinite && sample.y.isFinite) {
      if (_hypot(sample.x - lastOut.x, sample.y - lastOut.y) <=
          _finishEpsilon) {
        return null;
      }
      final distRaw = _hypot(sample.x - lastRaw.x, sample.y - lastRaw.y);
      final t = math.max(sample.tMs, lastRaw.tMs);
      return _advance(
        RawInkSample(
          x: sample.x,
          y: sample.y,
          pressure: sample.pressure,
          tilt: sample.tilt.isFinite ? sample.tilt : lastOut.tilt,
          tMs: t,
          isStylus: sample.isStylus,
        ),
        distRaw,
        exact: true,
      );
    }

    if (_hypot(lastRaw.x - lastOut.x, lastRaw.y - lastOut.y) <=
        _finishEpsilon) {
      return null;
    }
    final pt = InkPoint(
      x: lastRaw.x,
      y: lastRaw.y,
      pressure: _smoothedPressure ?? lastOut.pressure,
      tilt: lastOut.tilt,
      t: lastRaw.tMs,
    );
    _lastOut = pt;
    return pt;
  }

  InkPoint _advance(
    RawInkSample sample,
    double distRaw, {
    required bool exact,
  }) {
    final lastRaw = _lastRaw!;
    final lastOut = _lastOut!;
    final dtMs = math.max(1, sample.tMs - lastRaw.tMs);
    final distScreen = distRaw * referenceWidth * _viewScale;

    var fx = sample.x;
    var fy = sample.y;
    if (!exact) {
      final h = distScreen / math.max(1e-3, smoothingPx);
      final decay = math.exp(-h);
      final gain = h > 1e-6 ? (1 - decay) / h : 1 - h / 2;
      fx = sample.x -
          (sample.x - lastRaw.x) * gain +
          (lastOut.x - lastRaw.x) * decay;
      fy = sample.y -
          (sample.y - lastRaw.y) * gain +
          (lastOut.y - lastRaw.y) * decay;
    }

    var fp = _smoothedPressure ?? lastOut.pressure;
    if (!(exact && !(sample.pressure > 0))) {
      final targetP = resolveEffectivePressure(
        rawPressure: sample.pressure,
        isStylus: sample.isStylus,
        velocityPxPerMs: distScreen / dtMs,
        hasSeenHardwarePressure: _seenHardwarePressure,
      );
      final alpha = 1 - math.exp(-dtMs / math.max(1e-3, pressureTimeConstantMs));
      fp = _smoothedPressure == null ? targetP : fp + alpha * (targetP - fp);
    }
    _smoothedPressure = fp;

    final pt = InkPoint(
      x: fx,
      y: fy,
      pressure: fp,
      tilt: sample.tilt,
      t: sample.tMs,
    );
    _lastRaw = _RawPos(sample.x, sample.y, sample.tMs);
    _lastOut = pt;
    return pt;
  }
}

class _RawPos {
  const _RawPos(this.x, this.y, this.tMs);
  final double x;
  final double y;
  final int tMs;
}

class InkEngine {
  static const double _sharpCornerDeg = 55.0;
  static const double _horizMaxSlopeDeg = 6.0;

  /// Deterministic local handwriting stroke cleanup:
  /// - Removes micro-jitter and trims tiny Pencil landing/lift-off hooks
  /// - Preserves sharp corners (> 55 deg) via arc-length windowed NMS
  /// - Smooths tremor with an arc-length Gaussian fading towards corners
  /// - Stabilises near-straight and near-horizontal runs
  static InkStroke cleanupHandwritingStroke(
    InkStroke stroke, {
    double scale = 1.0,
    double referenceWidth = 1480.0,
    CleanupStrength strength = CleanupStrength.gentle,
  }) {
    final pts = stroke.points;
    if (pts.length < 4) return stroke;

    final pxScale = (scale.clamp(0.25, 6.0)) * math.max(200.0, referenceWidth);
    final unit = 1.0 / pxScale;
    final strong = strength == CleanupStrength.strong;
    final jitterDist = (strong ? 1.4 : 1.0) * unit;
    final cornerWindow = 3.2 * unit;
    final sigma = (strong ? 2.6 : 1.5) * unit;
    final hookLen = (strong ? 4.0 : 2.6) * unit;
    final straightenWeight = strong ? 0.92 : 0.85;
    final lineWeight = strong ? 0.86 : 0.78;

    // 1. Micro-jitter decimation
    final decimated = <InkPoint>[pts.first];
    for (var i = 1; i < pts.length - 1; i++) {
      final prev = decimated.last;
      if (_hypot(pts[i].x - prev.x, pts[i].y - prev.y) >= jitterDist) {
        decimated.add(pts[i]);
      }
    }
    decimated.add(pts.last);
    if (decimated.length < 4) return stroke;

    // 2. Trim Pencil landing/lift-off hooks
    var work = _trimHooks(decimated, hookLen, cornerWindow);
    if (work.length < 3) {
      return stroke.copyWith(points: work);
    }

    // 3. Arc-length corner detection with NMS
    final arc = _cumulativeArc(work);
    final isCorner = _detectCorners(work, arc, cornerWindow);

    // 4. Arc-length Gaussian smoothing fading to 0 at corners
    final n = work.length;
    final smoothed = List<InkPoint>.of(work);
    final reach = sigma * 3.0;
    final inv2s2 = 1.0 / (2.0 * sigma * sigma);

    for (var i = 1; i < n - 1; i++) {
      if (isCorner[i]) continue;
      // Find nearest corner distance to fade smoothing cleanly
      var nearestCornerDist = double.infinity;
      for (var k = i - 1; k >= 0; k--) {
        if (isCorner[k]) {
          nearestCornerDist = math.min(nearestCornerDist, arc[i] - arc[k]);
          break;
        }
      }
      for (var k = i + 1; k < n; k++) {
        if (isCorner[k]) {
          nearestCornerDist = math.min(nearestCornerDist, arc[k] - arc[i]);
          break;
        }
      }
      final cornerBlend = (nearestCornerDist / (cornerWindow * 1.1)).clamp(0.0, 1.0);
      if (cornerBlend <= 0.05) continue;

      var wSum = 0.0;
      var xSum = 0.0;
      var ySum = 0.0;
      for (var k = i; k >= 0 && arc[i] - arc[k] <= reach; k--) {
        final d = arc[i] - arc[k];
        final w = math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += work[k].x * w;
        ySum += work[k].y * w;
        if (isCorner[k]) break;
      }
      for (var k = i + 1; k < n && arc[k] - arc[i] <= reach; k++) {
        final d = arc[k] - arc[i];
        final w = math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += work[k].x * w;
        ySum += work[k].y * w;
        if (isCorner[k]) break;
      }
      if (wSum > 0) {
        final gx = xSum / wSum;
        final gy = ySum / wSum;
        smoothed[i] = work[i].copyWith(
          x: work[i].x + (gx - work[i].x) * cornerBlend,
          y: work[i].y + (gy - work[i].y) * cornerBlend,
        );
      }
    }

    // 5. Stabilize near-straight / near-horizontal runs between corners
    final cornerIndices = <int>[];
    for (var i = 0; i < n; i++) {
      if (isCorner[i]) cornerIndices.add(i);
    }
    for (var c = 0; c < cornerIndices.length - 1; c++) {
      final a = cornerIndices[c];
      final b = cornerIndices[c + 1];
      if (b - a < 3) continue;
      final start = smoothed[a];
      final end = smoothed[b];
      final direct = _hypot(end.x - start.x, end.y - start.y);
      if (direct < 8 * unit) continue;
      final segArc = arc[b] - arc[a];
      if (segArc > direct * 1.14) continue;

      var maxDev = 0.0;
      for (var k = a + 1; k < b; k++) {
        final d = _distPointToLine(smoothed[k].offset, start.offset, end.offset);
        if (d > maxDev) maxDev = d;
      }
      if (maxDev <= math.max(3.5 * unit, direct * 0.04)) {
        final slopeDeg =
            (math.atan2((end.y - start.y).abs(), (end.x - start.x).abs()) * 180) /
                math.pi;
        final isHoriz = slopeDeg <= _horizMaxSlopeDeg;
        final targetEndY = isHoriz
            ? start.y + (end.y - start.y) * (1 - straightenWeight)
            : end.y;
        final w = isHoriz ? straightenWeight : lineWeight;
        for (var k = a + 1; k < b; k++) {
          final t = (arc[k] - arc[a]) / math.max(1e-9, segArc);
          final lx = start.x + (end.x - start.x) * t;
          final ly = start.y + (targetEndY - start.y) * t;
          smoothed[k] = smoothed[k].copyWith(
            x: smoothed[k].x + (lx - smoothed[k].x) * w,
            y: smoothed[k].y + (ly - smoothed[k].y) * w,
          );
        }
      }
    }

    return stroke.copyWith(points: smoothed);
  }

  static List<double> _cumulativeArc(List<InkPoint> pts) {
    final arc = List<double>.filled(pts.length, 0.0);
    for (var i = 1; i < pts.length; i++) {
      arc[i] = arc[i - 1] + _hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    return arc;
  }

  static double _turnAngleDeg(
    double ax,
    double ay,
    double bx,
    double by,
    double cx,
    double cy,
  ) {
    final v1x = bx - ax;
    final v1y = by - ay;
    final v2x = cx - bx;
    final v2y = cy - by;
    final l1 = _hypot(v1x, v1y);
    final l2 = _hypot(v2x, v2y);
    if (l1 < 1e-6 || l2 < 1e-6) return 0.0;
    final cos = ((v1x * v2x + v1y * v2y) / (l1 * l2)).clamp(-1.0, 1.0);
    return math.acos(cos) * 180.0 / math.pi;
  }

  static List<InkPoint> _trimHooks(
    List<InkPoint> pts,
    double hookLen,
    double cornerWindow,
  ) {
    if (pts.length < 5) return pts;
    final arc = _cumulativeArc(pts);
    final total = arc.last;
    if (total < hookLen * 4) return pts;

    var start = 0;
    for (var i = 1; i < pts.length - 2 && arc[i] <= hookLen; i++) {
      var after = -1;
      for (var k = i + 1; k < pts.length; k++) {
        if (arc[k] - arc[i] >= cornerWindow) {
          after = k;
          break;
        }
      }
      if (after < 0) break;
      if (_turnAngleDeg(
            pts[0].x,
            pts[0].y,
            pts[i].x,
            pts[i].y,
            pts[after].x,
            pts[after].y,
          ) >
          100.0) {
        start = i;
      }
    }

    var end = pts.length - 1;
    for (var i = pts.length - 2; i > start + 1 && total - arc[i] <= hookLen; i--) {
      var before = -1;
      for (var k = i - 1; k >= 0; k--) {
        if (arc[i] - arc[k] >= cornerWindow) {
          before = k;
          break;
        }
      }
      if (before < 0) break;
      final last = pts.last;
      if (_turnAngleDeg(
            pts[before].x,
            pts[before].y,
            pts[i].x,
            pts[i].y,
            last.x,
            last.y,
          ) >
          100.0) {
        end = i;
      }
    }

    if (start == 0 && end == pts.length - 1) return pts;
    return pts.sublist(start, end + 1);
  }

  static List<bool> _detectCorners(
    List<InkPoint> pts,
    List<double> arc,
    double window,
  ) {
    final n = pts.length;
    final isCorner = List<bool>.filled(n, false);
    if (n == 0) return isCorner;
    isCorner[0] = true;
    isCorner[n - 1] = true;
    if (n < 3) return isCorner;

    final turn = List<double>.filled(n, 0.0);
    var back = 0;
    var fwd = 0;
    for (var i = 1; i < n - 1; i++) {
      while (back < i - 1 && arc[i] - arc[back + 1] >= window) {
        back++;
      }
      if (fwd < i + 1) fwd = i + 1;
      while (fwd < n - 1 && arc[fwd] - arc[i] < window) {
        fwd++;
      }
      turn[i] = _turnAngleDeg(
        pts[back].x,
        pts[back].y,
        pts[i].x,
        pts[i].y,
        pts[fwd].x,
        pts[fwd].y,
      );
    }

    for (var i = 1; i < n - 1; i++) {
      if (turn[i] <= _sharpCornerDeg) continue;
      var isMax = true;
      for (var k = i - 1; k >= 1 && arc[i] - arc[k] < window; k--) {
        if (turn[k] > turn[i]) {
          isMax = false;
          break;
        }
      }
      if (isMax) {
        for (var k = i + 1; k < n - 1 && arc[k] - arc[i] < window; k++) {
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

  /// Detects a clean line, rectangle, or ellipse when user holds at end of stroke.
  /// When [lineOnly] is true (used for held highlighter), only straight lines
  /// are snapped, with horizontal/vertical snapping within [horizontalSnapDeg].
  static InkStroke? detectAndSnapShape(
    InkStroke stroke, {
    bool lineOnly = false,
    double horizontalSnapDeg = 6.0,
  }) {
    final pts = stroke.points;
    if (pts.length < 4) return null;

    final first = pts.first.offset;
    final last = pts.last.offset;
    final bounds = stroke.bounds;
    final diag = math.sqrt(
      bounds.width * bounds.width + bounds.height * bounds.height,
    );
    if (diag < 0.015) return null;

    final endDist = (last - first).distance;
    final isClosed = !lineOnly && endDist <= math.max(0.025, diag * 0.26);

    if (!isClosed) {
      final lineLen = endDist;
      if (lineLen < 0.02) return null;
      var maxDev = 0.0;
      for (final p in pts) {
        final d = _distPointToLine(p.offset, first, last);
        if (d > maxDev) maxDev = d;
      }
      if (maxDev <= math.max(0.012, lineLen * 0.14)) {
        var x2 = last.dx;
        var y2 = last.dy;
        final angle = math.atan2(y2 - first.dy, x2 - first.dx).abs();
        final snapRad = horizontalSnapDeg * math.pi / 180.0;
        if (angle < snapRad || (angle - math.pi).abs() < snapRad) {
          y2 = first.dy;
        } else if ((angle - math.pi / 2).abs() < snapRad) {
          x2 = first.dx;
        }
        return stroke.copyWith(
          points: <InkPoint>[
            pts.first,
            InkPoint(
              x: (first.dx + x2) / 2,
              y: (first.dy + y2) / 2,
              pressure: pts[pts.length ~/ 2].pressure,
              tilt: 0,
              t: pts[pts.length ~/ 2].t,
            ),
            InkPoint(
              x: x2,
              y: y2,
              pressure: pts.last.pressure,
              tilt: pts.last.tilt,
              t: pts.last.t,
            ),
          ],
        );
      }
      return null;
    }

    final cx = bounds.center.dx;
    final cy = bounds.center.dy;
    final rx = math.max(0.005, bounds.width / 2);
    final ry = math.max(0.005, bounds.height / 2);

    var ellipseErr = 0.0;
    var rectErr = 0.0;
    for (final p in pts) {
      final nx = (p.x - cx) / rx;
      final ny = (p.y - cy) / ry;
      ellipseErr += (math.sqrt(nx * nx + ny * ny) - 1.0).abs();

      final dxEdge = math.min((p.x - bounds.left).abs(), (bounds.right - p.x).abs());
      final dyEdge = math.min((p.y - bounds.top).abs(), (bounds.bottom - p.y).abs());
      rectErr += math.min(dxEdge / rx, dyEdge / ry);
    }
    ellipseErr /= pts.length;
    rectErr /= pts.length;

    if (ellipseErr < rectErr && ellipseErr < 0.28) {
      final circlePts = <InkPoint>[];
      const steps = 40;
      for (var i = 0; i <= steps; i++) {
        final a = (i / steps) * math.pi * 2;
        circlePts.add(
          InkPoint(
            x: cx + math.cos(a) * rx,
            y: cy + math.sin(a) * ry,
            pressure: 0.65,
            tilt: 0,
          ),
        );
      }
      return stroke.copyWith(points: circlePts);
    }

    if (rectErr < 0.26) {
      final rectPts = <InkPoint>[
        InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.right, y: bounds.top, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.right, y: bounds.bottom, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.left, y: bounds.bottom, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
      ];
      return stroke.copyWith(points: rectPts);
    }

    return null;
  }

  /// Detects a rapid back-and-forth scribble gesture used to erase ink.
  static bool detectScribbleToErase(InkStroke stroke) {
    final pts = stroke.points;
    if (pts.length < 12) return false;
    var reversals = 0;
    var lastSign = 0;
    for (var i = 1; i < pts.length; i++) {
      final dx = pts[i].x - pts[i - 1].x;
      if (dx.abs() < 0.001) continue;
      final sign = dx > 0 ? 1 : -1;
      if (lastSign != 0 && sign != lastSign) reversals++;
      lastSign = sign;
    }
    return reversals >= 4;
  }

  /// Snaps a world point onto the active ruler edge if within snap distance.
  static Offset snapPointToRuler({
    required Offset point,
    required Offset rulerCenter,
    required double angleRad,
    double snapDistance = 24.0,
  }) {
    final ux = math.cos(angleRad);
    final uy = math.sin(angleRad);
    final dx = point.dx - rulerCenter.dx;
    final dy = point.dy - rulerCenter.dy;
    final along = dx * ux + dy * uy;
    final perp = -dx * uy + dy * ux;
    if (perp.abs() <= snapDistance) {
      return Offset(rulerCenter.dx + ux * along, rulerCenter.dy + uy * along);
    }
    return point;
  }

  /// Selects strokes whose points fall mostly inside the lasso polygon.
  static Set<String> selectStrokesInPolygon({
    required List<InkStroke> strokes,
    required List<Offset> polygon,
  }) {
    if (polygon.length < 3) return const <String>{};
    var minX = double.infinity;
    var minY = double.infinity;
    var maxX = -double.infinity;
    var maxY = -double.infinity;
    for (final p in polygon) {
      if (p.dx < minX) minX = p.dx;
      if (p.dy < minY) minY = p.dy;
      if (p.dx > maxX) maxX = p.dx;
      if (p.dy > maxY) maxY = p.dy;
    }
    final polyBounds = Rect.fromLTRB(minX, minY, maxX, maxY);

    final selected = <String>{};
    for (final s in strokes) {
      if (!s.bounds.overlaps(polyBounds)) continue;
      var insideCount = 0;
      for (final pt in s.points) {
        if (pointInPolygon(pt.offset, polygon)) insideCount++;
      }
      if (insideCount >= (s.points.length * 0.5).ceil()) {
        selected.add(s.id);
      }
    }
    return selected;
  }

  static Set<String> selectTextBoxesInPolygon({
    required List<TextBoxItem> textBoxes,
    required List<Offset> polygon,
  }) {
    if (polygon.length < 3) return const <String>{};
    final selected = <String>{};
    for (final tb in textBoxes) {
      final center = Offset(tb.x + tb.width / 2, tb.y + tb.height / 2);
      if (pointInPolygon(center, polygon)) {
        selected.add(tb.id);
      }
    }
    return selected;
  }

  static bool pointInPolygon(Offset pt, List<Offset> polygon) {
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      final xi = polygon[i].dx;
      final yi = polygon[i].dy;
      final xj = polygon[j].dx;
      final yj = polygon[j].dy;

      final intersect = ((yi > pt.dy) != (yj > pt.dy)) &&
          (pt.dx < (xj - xi) * (pt.dy - yi) / ((yj - yi) == 0 ? 1e-9 : (yj - yi)) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  static double _distPointToLine(Offset p, Offset a, Offset b) {
    final l2 = (b - a).distanceSquared;
    if (l2 == 0) return (p - a).distance;
    final t = ((p.dx - a.dx) * (b.dx - a.dx) + (p.dy - a.dy) * (b.dy - a.dy)) / l2;
    final proj = Offset(a.dx + t * (b.dx - a.dx), a.dy + t * (b.dy - a.dy));
    return (p - proj).distance;
  }
}
