import 'dart:math' as math;
import 'dart:ui';

import '../models/ink.dart';
import '../models/workspace.dart';

/// Exponential moving average filter for jitter-free stylus input.
class StrokePointSmoother {
  StrokePointSmoother({
    this.alphaPos = 0.66,
    this.alphaPressure = 0.32,
  });

  final double alphaPos;
  final double alphaPressure;
  InkPoint? _last;

  void reset() => _last = null;

  InkPoint push(InkPoint raw) {
    final prev = _last;
    if (prev == null) {
      _last = raw;
      return raw;
    }
    final next = InkPoint(
      x: prev.x + alphaPos * (raw.x - prev.x),
      y: prev.y + alphaPos * (raw.y - prev.y),
      pressure: prev.pressure + alphaPressure * (raw.pressure - prev.pressure),
      tilt: prev.tilt + 0.3 * (raw.tilt - prev.tilt),
    );
    _last = next;
    return next;
  }
}

class InkEngine {
  /// Corner-preserving handwriting cleanup: smooths micro-jitter while keeping
  /// sharp corners (> 55 degrees) crisp.
  static InkStroke cleanupHandwritingStroke(InkStroke stroke) {
    final pts = stroke.points;
    if (pts.length < 4) return stroke;

    final out = <InkPoint>[pts.first];
    for (var i = 1; i < pts.length - 1; i++) {
      final prev = pts[i - 1];
      final curr = pts[i];
      final next = pts[i + 1];

      final v1x = curr.x - prev.x;
      final v1y = curr.y - prev.y;
      final v2x = next.x - curr.x;
      final v2y = next.y - curr.y;
      final l1 = math.sqrt(v1x * v1x + v1y * v1y);
      final l2 = math.sqrt(v2x * v2x + v2y * v2y);

      var preserveCorner = false;
      if (l1 > 1e-6 && l2 > 1e-6) {
        final dot = ((v1x * v2x + v1y * v2y) / (l1 * l2)).clamp(-1.0, 1.0);
        final angleDeg = math.acos(dot) * 180.0 / math.pi;
        if (angleDeg > 55.0) preserveCorner = true;
      }

      if (preserveCorner) {
        out.add(curr);
      } else {
        out.add(
          InkPoint(
            x: 0.25 * prev.x + 0.5 * curr.x + 0.25 * next.x,
            y: 0.25 * prev.y + 0.5 * curr.y + 0.25 * next.y,
            pressure:
                0.25 * prev.pressure + 0.5 * curr.pressure + 0.25 * next.pressure,
            tilt: curr.tilt,
          ),
        );
      }
    }
    out.add(pts.last);
    return stroke.copyWith(points: out);
  }

  /// Detects a clean line, rectangle, or ellipse when user holds at end of stroke.
  static InkStroke? detectAndSnapShape(InkStroke stroke) {
    final pts = stroke.points;
    if (pts.length < 5) return null;

    final first = pts.first.offset;
    final last = pts.last.offset;
    final bounds = stroke.bounds;
    final diag = math.sqrt(
      bounds.width * bounds.width + bounds.height * bounds.height,
    );
    if (diag < 0.015) return null;

    final endDist = (last - first).distance;
    final isClosed = endDist <= math.max(0.025, diag * 0.26);

    if (!isClosed) {
      // Check straight line deviation.
      final lineLen = endDist;
      if (lineLen < 0.02) return null;
      var maxDev = 0.0;
      for (final p in pts) {
        final d = _distPointToLine(p.offset, first, last);
        if (d > maxDev) maxDev = d;
      }
      if (maxDev <= math.max(0.012, lineLen * 0.14)) {
        return stroke.copyWith(
          points: <InkPoint>[
            pts.first,
            InkPoint(
              x: (first.dx + last.dx) / 2,
              y: (first.dy + last.dy) / 2,
              pressure: pts[pts.length ~/ 2].pressure,
              tilt: 0,
            ),
            pts.last,
          ],
        );
      }
      return null;
    }

    // Closed shape: classify ellipse vs rectangle.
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

      final dxEdge = math.min((p.x - bounds.left).abs(), (p.x - bounds.right).abs());
      final dyEdge = math.min((p.y - bounds.top).abs(), (p.y - bounds.bottom).abs());
      rectErr += math.min(dxEdge, dyEdge) / math.max(rx, ry);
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
      return stroke.copyWith(
        points: <InkPoint>[
          InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.right, y: bounds.top, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.right, y: bounds.bottom, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.left, y: bounds.bottom, pressure: 0.65, tilt: 0),
          InkPoint(x: bounds.left, y: bounds.top, pressure: 0.65, tilt: 0),
        ],
      );
    }

    return null;
  }

  /// Detects rapid back-and-forth scribble gesture for scribble-to-erase.
  static bool detectScribbleToErase(InkStroke stroke) {
    final pts = stroke.points;
    if (pts.length < 12) return false;
    var reversals = 0;
    double? prevDx;
    for (var i = 1; i < pts.length; i++) {
      final dx = pts[i].x - pts[i - 1].x;
      if (dx.abs() < 0.001) continue;
      if (prevDx != null && (dx * prevDx) < 0) {
        reversals++;
      }
      prevDx = dx;
    }
    return reversals >= 4;
  }

  /// Snaps a point onto the ruler's straightedge if within [snapDistance].
  static Offset snapPointToRuler({
    required Offset point,
    required Offset rulerCenter,
    required double angleRad,
    double snapDistance = 24.0,
  }) {
    final dir = Offset(math.cos(angleRad), math.sin(angleRad));
    final rel = point - rulerCenter;
    final normalDist = (rel.dx * -dir.dy + rel.dy * dir.dx).abs();
    if (normalDist > snapDistance) return point;
    final along = rel.dx * dir.dx + rel.dy * dir.dy;
    return rulerCenter + dir * along;
  }

  /// Strict polygon hit-test for Lasso selection: selects ONLY strokes whose
  /// points lie inside the lasso polygon (never grabbing nearby outside items).
  static Set<String> selectStrokesInPolygon({
    required List<InkStroke> strokes,
    required List<Offset> polygon,
  }) {
    if (polygon.length < 3) return const <String>{};
    var minX = polygon.first.dx;
    var maxX = polygon.first.dx;
    var minY = polygon.first.dy;
    var maxY = polygon.first.dy;
    for (final p in polygon.skip(1)) {
      minX = math.min(minX, p.dx);
      maxX = math.max(maxX, p.dx);
      minY = math.min(minY, p.dy);
      maxY = math.max(maxY, p.dy);
    }
    final polyRect = Rect.fromLTRB(minX, minY, maxX, maxY);

    final selected = <String>{};
    for (final s in strokes) {
      if (!polyRect.overlaps(s.bounds)) continue;
      var insideCount = 0;
      for (final pt in s.points) {
        if (pointInPolygon(pt.offset, polygon)) {
          insideCount++;
        }
      }
      if (insideCount > 0 && insideCount >= (s.points.length * 0.5).ceil()) {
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
          (pt.dx <
              (xj - xi) * (pt.dy - yi) / ((yj - yi) == 0 ? 1e-9 : (yj - yi)) +
                  xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  static double _distPointToLine(Offset p, Offset a, Offset b) {
    final ab = b - a;
    final len = ab.distance;
    if (len < 1e-9) return (p - a).distance;
    return ((p.dx - a.dx) * ab.dy - (p.dy - a.dy) * ab.dx).abs() / len;
  }
}
