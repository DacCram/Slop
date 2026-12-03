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
    final hookCornerWindow = 3.2 * unit;
    final cornerWindow = 7.5 * unit;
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
    var work = _trimHooks(decimated, hookLen, hookCornerWindow);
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
      var maxDev = 0.0;
      for (var k = a + 1; k < b; k++) {
        final d = _distPointToLine(smoothed[k].offset, start.offset, end.offset);
        if (d > maxDev) maxDev = d;
      }
      if (segArc > direct * 1.14 &&
          maxDev > math.max(6.5 * unit, direct * 0.08)) {
        continue;
      }
      if (maxDev <= math.max(6.5 * unit, direct * 0.08)) {
        final slopeDeg =
            (math.atan2((end.y - start.y).abs(), (end.x - start.x).abs()) * 180) /
                math.pi;
        final isFlatHoriz =
            slopeDeg <= _horizMaxSlopeDeg &&
            (end.y - start.y).abs() <= 8.0 * unit;
        final isHoriz = slopeDeg <= _horizMaxSlopeDeg;
        if (isFlatHoriz && a == 0 && b == n - 1) {
          // Single truly flat horizontal run: center all points (including
          // endpoints) toward the run's mean Y so endpoint jitter doesn't kink.
          var sumY = 0.0;
          for (var k = a; k <= b; k++) {
            sumY += smoothed[k].y;
          }
          final meanY = sumY / (b - a + 1);
          smoothed[a] = smoothed[a].copyWith(
            y: smoothed[a].y + (meanY - smoothed[a].y) * straightenWeight,
          );
          smoothed[b] = smoothed[b].copyWith(
            y: smoothed[b].y + (meanY - smoothed[b].y) * straightenWeight,
          );
          for (var k = a + 1; k < b; k++) {
            final t = (arc[k] - arc[a]) / math.max(1e-9, segArc);
            final lx = start.x + (end.x - start.x) * t;
            smoothed[k] = smoothed[k].copyWith(
              x: smoothed[k].x + (lx - smoothed[k].x) * straightenWeight,
              y: smoothed[k].y + (meanY - smoothed[k].y) * straightenWeight,
            );
          }
        } else {
          final targetEndY = isFlatHoriz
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
      if (arc[i] < window || (arc[n - 1] - arc[i]) < window) {
        continue;
      }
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

  /// Detects a clean line, arrow, ellipse, rect, diamond, or triangle when user
  /// holds at end of stroke.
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

    var pathLen = 0.0;
    for (var i = 1; i < pts.length; i++) {
      pathLen += _hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }

    final endDist = (last - first).distance;
    final isClosed = !lineOnly && endDist <= math.max(0.025, diag * 0.42);

    if (!isClosed) {
      // 1. Straight line check
      if (endDist >= 0.02 && pathLen <= endDist * 1.28) {
        var maxDev = 0.0;
        for (final p in pts) {
          final d = _distPointToLine(p.offset, first, last);
          if (d > maxDev) maxDev = d;
        }
        if (maxDev <= math.max(0.012, endDist * 0.14)) {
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
            shapeKind: 'line',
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
      }

      // 2. Arrow check (shaft + barb turnaround near 72% index)
      if (!lineOnly && pts.length >= 6 && endDist > diag * 0.42) {
        final tipIdx = (pts.length * 0.72).floor().clamp(2, pts.length - 2);
        final tip = pts[tipIdx].offset;
        final shaftDist = (tip - first).distance;
        if (shaftDist > 0.025 && endDist > shaftDist * 0.55) {
          var tailDev = 0.0;
          for (var i = tipIdx + 1; i < pts.length; i++) {
            final d = _distPointToLine(pts[i].offset, first, tip);
            if (d > tailDev) tailDev = d;
          }
          if (tailDev > math.max(0.005, shaftDist * 0.05)) {
            final angle = math.atan2(tip.dy - first.dy, tip.dx - first.dx);
            final barbLen = (shaftDist * 0.16).clamp(0.01, 0.035);
            final b1 = Offset(
              tip.dx - math.cos(angle - 0.5) * barbLen,
              tip.dy - math.sin(angle - 0.5) * barbLen,
            );
            final b2 = Offset(
              tip.dx - math.cos(angle + 0.5) * barbLen,
              tip.dy - math.sin(angle + 0.5) * barbLen,
            );
            return stroke.copyWith(
              shapeKind: 'arrow',
              points: <InkPoint>[
                pts.first,
                InkPoint(x: tip.dx, y: tip.dy, pressure: 0.65, tilt: 0),
                InkPoint(x: b1.dx, y: b1.dy, pressure: 0.65, tilt: 0),
                InkPoint(x: tip.dx, y: tip.dy, pressure: 0.65, tilt: 0),
                InkPoint(x: b2.dx, y: b2.dy, pressure: 0.65, tilt: 0),
              ],
            );
          }
        }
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

    var segMidEllipseErr = 0.0;
    for (var i = 1; i < pts.length; i++) {
      final mx = ((pts[i - 1].x + pts[i].x) * 0.5 - cx) / rx;
      final my = ((pts[i - 1].y + pts[i].y) * 0.5 - cy) / ry;
      segMidEllipseErr += (math.sqrt(mx * mx + my * my) - 1.0).abs();
    }
    segMidEllipseErr /= math.max(1, pts.length - 1);
    final effectiveEllipseErr = math.max(ellipseErr, segMidEllipseErr);

    // Count corner & diamond midpoint hits
    final cornerTargets = <Offset>[
      bounds.topLeft,
      bounds.topRight,
      bounds.bottomRight,
      bounds.bottomLeft,
    ];
    var cornerHits = 0;
    final cornerTol = diag * 0.18;
    for (final c in cornerTargets) {
      if (pts.any((p) => (p.offset - c).distance <= cornerTol)) {
        cornerHits++;
      }
    }

    final diamondTargets = <Offset>[
      Offset(cx, bounds.top),
      Offset(bounds.right, cy),
      Offset(cx, bounds.bottom),
      Offset(bounds.left, cy),
    ];
    var diamondHits = 0;
    final diamondTol = diag * 0.16;
    for (final d in diamondTargets) {
      if (pts.any((p) => (p.offset - d).distance <= diamondTol)) {
        diamondHits++;
      }
    }

    if (diamondHits >= 3 && cornerHits <= 1 && effectiveEllipseErr > 0.08) {
      return stroke.copyWith(
        shapeKind: 'diamond',
        points: <InkPoint>[
          InkPoint(x: cx, y: bounds.top, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.right, y: cy, pressure: 0.65, tilt: 0),
          InkPoint(x: cx, y: bounds.bottom, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.left, y: cy, pressure: 0.65, tilt: 0),
          InkPoint(x: cx, y: bounds.top, pressure: 0.65, tilt: 0),
        ],
      );
    }

    if (ellipseErr <= 0.18 && ellipseErr <= rectErr) {
      final isNearCircle =
          (bounds.width - bounds.height).abs() /
                  math.max(1e-6, math.max(bounds.width, bounds.height)) <
              0.22;
      final erx = isNearCircle ? (rx + ry) * 0.5 : rx;
      final ery = isNearCircle ? (rx + ry) * 0.5 : ry;
      final circlePts = <InkPoint>[];
      const steps = 40;
      for (var i = 0; i <= steps; i++) {
        final a = (i / steps) * math.pi * 2;
        circlePts.add(
          InkPoint(
            x: cx + math.cos(a) * erx,
            y: cy + math.sin(a) * ery,
            pressure: 0.65,
            tilt: 0,
          ),
        );
      }
      return stroke.copyWith(points: circlePts, shapeKind: 'ellipse');
    }

    if (cornerHits >= 3) {
      final rectPts = <InkPoint>[
        InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.right, y: bounds.top, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.right, y: bounds.bottom, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.left, y: bounds.bottom, pressure: 0.65, tilt: 0),
        InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
      ];
      return stroke.copyWith(points: rectPts, shapeKind: 'rect');
    }

    if (diag >= 0.022 && (cornerHits >= 2 || ellipseErr < 0.36)) {
      // Fallback closed shape: triangle
      return stroke.copyWith(
        shapeKind: 'triangle',
        points: <InkPoint>[
          InkPoint(x: cx, y: bounds.top, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.right, y: bounds.bottom, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.left, y: bounds.bottom, pressure: 0.65, tilt: 0),
          InkPoint(x: cx, y: bounds.top, pressure: 0.65, tilt: 0),
        ],
      );
    }

    return null;
  }

  /// Detects a rapid back-and-forth scribble gesture (any axis) used to erase ink.
  static bool detectScribbleToErase(InkStroke stroke) {
    if (stroke.tool != InkTool.pen || stroke.shapeKind != null) return false;
    final pts = stroke.points;
    if (pts.length < 5) return false;
    final bounds = stroke.bounds;
    final diag = _hypot(bounds.width, bounds.height);
    if (bounds.width > 0.52 || bounds.height > 0.52 || diag < 0.012) {
      return false;
    }

    var reversals = 0;
    var anchor = pts.first.offset;
    double? prevDx;
    double? prevDy;
    const strideMin = 0.005;
    for (var i = 1; i < pts.length; i++) {
      final dx = pts[i].x - anchor.dx;
      final dy = pts[i].y - anchor.dy;
      if (_hypot(dx, dy) < strideMin) continue;
      if (prevDx != null && prevDy != null) {
        if (dx * prevDx + dy * prevDy < 0) {
          reversals++;
        }
      }
      prevDx = dx;
      prevDy = dy;
      anchor = pts[i].offset;
    }
    return reversals >= 3;
  }

  /// Finds strokes intersected by a scribble polyline (normalized coordinates).
  static Set<String> findScribbleHitStrokeIds({
    required InkStroke scribble,
    required List<InkStroke> candidates,
    double hitRadius = 0.018,
  }) {
    final sPts = scribble.points;
    if (sPts.isEmpty) return const <String>{};
    final sBounds = scribble.bounds.inflate(hitRadius);
    final hitIds = <String>{};
    for (final c in candidates) {
      if (c.id == scribble.id) continue;
      if (!c.bounds.inflate(hitRadius + c.width).overlaps(sBounds)) continue;
      final cPts = c.points;
      if (cPts.isEmpty) continue;
      final r = hitRadius + c.width * 0.5;
      var matched = false;
      if (cPts.length == 1) {
        for (var i = 1; i < sPts.length; i++) {
          if (_distPointToSegment(cPts.first.offset, sPts[i - 1].offset, sPts[i].offset) <= r) {
            matched = true;
            break;
          }
        }
      } else {
        for (var i = 1; i < sPts.length && !matched; i++) {
          for (var j = 1; j < cPts.length; j++) {
            if (_distBetweenSegments(
                  sPts[i - 1].offset,
                  sPts[i].offset,
                  cPts[j - 1].offset,
                  cPts[j].offset,
                ) <=
                r) {
              matched = true;
              break;
            }
          }
        }
      }
      if (matched) hitIds.add(c.id);
    }
    return hitIds;
  }

  /// Snaps a point onto the active ruler's top or bottom physical edge
  /// (`±rulerHalfHeight`) if within [snapDistance] and along `[±0.56 * rulerLength]`.
  static Offset snapPointToRuler({
    required Offset point,
    required Offset rulerCenter,
    required double angleRad,
    double snapDistance = 26.0,
    double rulerLength = 520.0,
    double rulerHalfHeight = 32.0,
    int? lockedEdge,
    void Function(int edge)? onEdgeLocked,
  }) {
    final ux = math.cos(angleRad);
    final uy = math.sin(angleRad);
    final nx = -uy;
    final ny = ux;
    final dx = point.dx - rulerCenter.dx;
    final dy = point.dy - rulerCenter.dy;
    final along = dx * ux + dy * uy;
    final perp = dx * nx + dy * ny;
    if (along.abs() > rulerLength * 0.56) {
      return point;
    }
    final edge = lockedEdge ?? (perp < 0 ? -1 : 1);
    final edgeOffset = edge * rulerHalfHeight;
    if (lockedEdge != null || (perp - edgeOffset).abs() <= snapDistance) {
      onEdgeLocked?.call(edge);
      return Offset(
        rulerCenter.dx + ux * along + nx * edgeOffset,
        rulerCenter.dy + uy * along + ny * edgeOffset,
      );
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
        continue;
      }
      var hits = 0;
      for (final fx in const <double>[0.2, 0.5, 0.8]) {
        for (final fy in const <double>[0.2, 0.5, 0.8]) {
          if (pointInPolygon(
            Offset(tb.x + tb.width * fx, tb.y + tb.height * fy),
            polygon,
          )) {
            hits++;
          }
        }
      }
      if (hits >= 5) {
        selected.add(tb.id);
      }
    }
    return selected;
  }

  static Set<String> selectVectorShapesInPolygon({
    required List<VectorShapeItem> shapes,
    required List<Offset> polygon,
  }) {
    if (polygon.length < 3) return const <String>{};
    final selected = <String>{};
    for (final s in shapes) {
      final center = Offset(s.x + s.width / 2, s.y + s.height / 2);
      if (pointInPolygon(center, polygon)) {
        selected.add(s.id);
      }
    }
    return selected;
  }

  static Set<String> selectAccountingShapesInPolygon({
    required List<AccountingShapeItem> shapes,
    required List<Offset> polygon,
  }) {
    if (polygon.length < 3) return const <String>{};
    final selected = <String>{};
    for (final s in shapes) {
      final center = Offset(s.x + s.width / 2, s.y + s.height / 2);
      if (pointInPolygon(center, polygon)) {
        selected.add(s.id);
      }
    }
    return selected;
  }

  static Set<String> selectStrokesInRect({
    required List<InkStroke> strokes,
    required Rect rect,
  }) {
    final selected = <String>{};
    for (final s in strokes) {
      if (!s.bounds.overlaps(rect)) continue;
      var inside = 0;
      for (final pt in s.points) {
        if (rect.contains(pt.offset)) inside++;
      }
      final threshold = s.points.length <= 2 ? 1 : (s.points.length * 0.5).ceil();
      if (inside >= threshold) selected.add(s.id);
    }
    return selected;
  }

  static Set<String> selectTextBoxesInRect({
    required List<TextBoxItem> textBoxes,
    required Rect rect,
  }) {
    final selected = <String>{};
    for (final tb in textBoxes) {
      final boxRect = Rect.fromLTWH(tb.x, tb.y, tb.width, tb.height);
      final inter = boxRect.intersect(rect);
      if (rect.contains(boxRect.center) ||
          (!inter.isEmpty &&
              inter.width * inter.height >=
                  boxRect.width * boxRect.height * 0.35)) {
        selected.add(tb.id);
      }
    }
    return selected;
  }

  static Set<String> selectVectorShapesInRect({
    required List<VectorShapeItem> shapes,
    required Rect rect,
  }) {
    if (rect.isEmpty) return const <String>{};
    final rc = rect.center;
    final rhw = rect.width * 0.5;
    final rhh = rect.height * 0.5;
    final selected = <String>{};
    for (final s in shapes) {
      final cx = s.x + s.width * 0.5;
      final cy = s.y + s.height * 0.5;
      final center = Offset(cx, cy);
      if (rect.contains(center)) {
        selected.add(s.id);
        continue;
      }
      final hw = s.width * 0.5;
      final hh = s.height * 0.5;
      final rad = s.rotationDeg * math.pi / 180.0;
      final c = math.cos(rad);
      final sn = math.sin(rad);
      final ac = c.abs();
      final asn = sn.abs();
      final dx = cx - rc.dx;
      final dy = cy - rc.dy;

      // Separating Axis Theorem: OBB vs AABB across 4 unique edge normals
      if (dx.abs() >= hw * ac + hh * asn + rhw) continue;
      if (dy.abs() >= hw * asn + hh * ac + rhh) continue;
      final projU = (dx * c + dy * sn).abs();
      if (projU >= hw + rhw * ac + rhh * asn) continue;
      final projV = (-dx * sn + dy * c).abs();
      if (projV >= hh + rhw * asn + rhh * ac) continue;

      selected.add(s.id);
    }
    return selected;
  }

  static Set<String> selectAccountingShapesInRect({
    required List<AccountingShapeItem> shapes,
    required Rect rect,
  }) {
    final selected = <String>{};
    for (final s in shapes) {
      final r = Rect.fromLTWH(s.x, s.y, s.width, s.height);
      if (rect.contains(r.center)) {
        selected.add(s.id);
      }
    }
    return selected;
  }

  static Set<String> selectStrokesByOpenPath({
    required List<InkStroke> strokes,
    required List<Offset> pathNorm,
    double toleranceNorm = 0.008,
  }) {
    if (pathNorm.isEmpty) return const <String>{};
    final selected = <String>{};
    for (final s in strokes) {
      final tol = toleranceNorm + s.width * 0.6;
      var hit = false;
      for (final p in pathNorm) {
        if (!s.bounds.inflate(tol).contains(p)) continue;
        if (s.points.length == 1) {
          if ((s.points.first.offset - p).distance <= tol) {
            hit = true;
            break;
          }
        } else {
          for (var i = 1; i < s.points.length; i++) {
            if (_distPointToSegment(p, s.points[i - 1].offset, s.points[i].offset) <=
                tol) {
              hit = true;
              break;
            }
          }
        }
        if (hit) break;
      }
      if (hit) selected.add(s.id);
    }
    return selected;
  }

  static List<InkStroke> translateStrokes(
    List<InkStroke> strokes,
    Set<String> selectedIds,
    double dxNorm,
    double dyNorm,
  ) {
    return <InkStroke>[
      for (final s in strokes)
        selectedIds.contains(s.id)
            ? s.copyWith(
                points: <InkPoint>[
                  for (final pt in s.points)
                    pt.copyWith(x: pt.x + dxNorm, y: pt.y + dyNorm),
                ],
              )
            : s,
    ];
  }

  static List<InkStroke> scaleStrokesAroundCenter(
    List<InkStroke> strokes,
    Set<String> selectedIds,
    Offset centerNorm,
    double sx,
    double sy,
  ) {
    return <InkStroke>[
      for (final s in strokes)
        selectedIds.contains(s.id)
            ? s.copyWith(
                points: <InkPoint>[
                  for (final pt in s.points)
                    pt.copyWith(
                      x: centerNorm.dx + (pt.x - centerNorm.dx) * sx,
                      y: centerNorm.dy + (pt.y - centerNorm.dy) * sy,
                    ),
                ],
              )
            : s,
    ];
  }

  static List<InkStroke> rotateStrokesAroundCenter(
    List<InkStroke> strokes,
    Set<String> selectedIds,
    Offset centerWorld,
    double angleRad,
    Size pageSize,
  ) {
    final c = math.cos(angleRad);
    final sn = math.sin(angleRad);
    final w = math.max(1.0, pageSize.width);
    final h = math.max(1.0, pageSize.height);
    return <InkStroke>[
      for (final s in strokes)
        selectedIds.contains(s.id)
            ? s.copyWith(
                points: <InkPoint>[
                  for (final pt in s.points)
                    () {
                      final wx = pt.x * w - centerWorld.dx;
                      final wy = pt.y * h - centerWorld.dy;
                      final rx = centerWorld.dx + wx * c - wy * sn;
                      final ry = centerWorld.dy + wx * sn + wy * c;
                      return pt.copyWith(x: rx / w, y: ry / h);
                    }(),
                ],
              )
            : s,
    ];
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

  static double _distPointToSegment(Offset p, Offset a, Offset b) {
    final l2 = (b - a).distanceSquared;
    if (l2 <= 1e-12) return (p - a).distance;
    final t = (((p.dx - a.dx) * (b.dx - a.dx) + (p.dy - a.dy) * (b.dy - a.dy)) / l2)
        .clamp(0.0, 1.0);
    final proj = Offset(a.dx + t * (b.dx - a.dx), a.dy + t * (b.dy - a.dy));
    return (p - proj).distance;
  }

  static double _distBetweenSegments(Offset a, Offset b, Offset c, Offset d) {
    var minD = _distPointToSegment(a, c, d);
    minD = math.min(minD, _distPointToSegment(b, c, d));
    minD = math.min(minD, _distPointToSegment(c, a, b));
    minD = math.min(minD, _distPointToSegment(d, a, b));
    return minD;
  }
}
