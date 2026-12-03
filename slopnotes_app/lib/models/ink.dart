import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/foundation.dart';

/// Focused tool set (Pencil intentionally removed per UX spec).
enum InkTool { pan, lasso, pen, highlighter, eraser, shapes, text }

/// Pen sub-styles for stroke geometry and rendering.
enum PenStyle { pen, fountain, ballpoint, pencil, brush }

/// One sampled Pencil point in normalized page coordinates.
///
/// `x` and `y` are fractions of the page/canvas width and height, so they are
/// independent of zoom, scroll, device size, and orientation. `pressure` and
/// `tilt` are normalized 0..1 where Flutter exposes them.
@immutable
class InkPoint {
  const InkPoint({
    required this.x,
    required this.y,
    required this.pressure,
    required this.tilt,
    this.t = 0,
  });

  final double x;
  final double y;
  final double pressure;
  final double tilt;
  final int t;

  Offset get offset => Offset(x, y);

  InkPoint copyWith({
    double? x,
    double? y,
    double? pressure,
    double? tilt,
    int? t,
  }) {
    return InkPoint(
      x: x ?? this.x,
      y: y ?? this.y,
      pressure: pressure ?? this.pressure,
      tilt: tilt ?? this.tilt,
      t: t ?? this.t,
    );
  }

  List<Object?> toJson() => <Object?>[
    _round(x),
    _round(y),
    _round(pressure),
    _round(tilt),
    if (t != 0) t,
  ];

  static InkPoint? fromJson(Object? value) {
    if (value is! List || value.length < 2) {
      return null;
    }
    final x = _asDouble(value[0]);
    final y = _asDouble(value[1]);
    if (x == null || y == null) {
      return null;
    }
    return InkPoint(
      x: x,
      y: y,
      pressure: _asDouble(value.length > 2 ? value[2] : null) ?? 1,
      tilt: _asDouble(value.length > 3 ? value[3] : null) ?? 0,
      t: (value.length > 4 && value[4] is num) ? (value[4] as num).toInt() : 0,
    );
  }
}

/// A vector stroke on a single page.
class InkStroke {
  InkStroke({
    required this.id,
    required this.pageIndex,
    required this.points,
    this.width = 0.0034,
    this.tool = InkTool.pen,
    this.colorArgb = 0xF0141413,
    this.penStyle = PenStyle.pen,
    this.shapeKind,
  });

  final String id;
  final int pageIndex;
  final List<InkPoint> points;

  /// Base stroke width as a fraction of the page width. Pressure and tilt
  /// modulate this at paint time; the result stays resolution-independent.
  final double width;
  final InkTool tool;
  final int colorArgb;
  final PenStyle penStyle;
  final String? shapeKind;

  double widthAt(InkPoint point) {
    if (tool == InkTool.highlighter) {
      return width;
    }
    final pressure = point.pressure.clamp(0.0, 1.0);
    final tilt = point.tilt.clamp(0.0, 1.0);
    // OneNote-like smooth pressure responsiveness without sudden dropouts.
    final pScale = 0.82 + math.pow(pressure, 0.72) * 0.42;
    return width * pScale * (1 + 0.25 * tilt);
  }

  Rect get bounds {
    if (points.isEmpty) {
      return Rect.zero;
    }
    var minX = points.first.x;
    var maxX = points.first.x;
    var minY = points.first.y;
    var maxY = points.first.y;
    for (final point in points.skip(1)) {
      minX = math.min(minX, point.x);
      maxX = math.max(maxX, point.x);
      minY = math.min(minY, point.y);
      maxY = math.max(maxY, point.y);
    }
    return Rect.fromLTRB(minX, minY, maxX, maxY);
  }

  InkStroke copyWith({
    String? id,
    int? pageIndex,
    List<InkPoint>? points,
    double? width,
    InkTool? tool,
    int? colorArgb,
    PenStyle? penStyle,
    String? shapeKind,
    bool clearShapeKind = false,
  }) {
    return InkStroke(
      id: id ?? this.id,
      pageIndex: pageIndex ?? this.pageIndex,
      points: points ?? this.points,
      width: width ?? this.width,
      tool: tool ?? this.tool,
      colorArgb: colorArgb ?? this.colorArgb,
      penStyle: penStyle ?? this.penStyle,
      shapeKind: clearShapeKind ? null : (shapeKind ?? this.shapeKind),
    );
  }

  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'w': _round(width),
      if (tool != InkTool.pen) 't': tool.name,
      if (penStyle != PenStyle.pen) 'st': penStyle.name,
      if (shapeKind != null) 'sk': shapeKind,
      if (colorArgb != 0xF0141413) 'c': colorArgb,
      'p': <Object?>[for (final point in points) point.toJson()],
    };
  }

  static InkStroke? fromJson(int pageIndex, Object? value) {
    if (value is! Map) {
      return null;
    }
    final rawPoints = value['p'];
    if (rawPoints is! List) {
      return null;
    }
    final points = <InkPoint>[];
    for (final rawPoint in rawPoints) {
      final point = InkPoint.fromJson(rawPoint);
      if (point != null) {
        points.add(point);
      }
    }
    if (points.isEmpty) {
      return null;
    }
    final toolName = value['t']?.toString();
    final tool = toolName == 'highlighter' ? InkTool.highlighter : InkTool.pen;
    final styleName = value['st']?.toString();
    final penStyle = PenStyle.values.firstWhere(
      (s) => s.name == styleName,
      orElse: () => PenStyle.pen,
    );
    final shapeKind = value['sk']?.toString();
    final colorArgb = (value['c'] as num?)?.toInt() ?? 0xF0141413;
    return InkStroke(
      id: value['id']?.toString() ?? _newStrokeId(),
      pageIndex: pageIndex,
      points: points,
      width: _asDouble(value['w']) ?? 0.0034,
      tool: tool,
      colorArgb: colorArgb,
      penStyle: penStyle,
      shapeKind: shapeKind,
    );
  }
}

/// In-memory ink for one page/document with undo/redo history.
class InkDocument extends ChangeNotifier {
  InkDocument({Map<int, List<InkStroke>>? pages}) {
    if (pages != null) {
      for (final entry in pages.entries) {
        if (entry.value.isNotEmpty) {
          _pages[entry.key] = List<InkStroke>.of(entry.value);
        }
      }
    }
  }

  final Map<int, List<InkStroke>> _pages = <int, List<InkStroke>>{};
  final _ActiveNotifier _activeNotifier = _ActiveNotifier();
  final List<Map<int, List<InkStroke>>> _undoStack =
      <Map<int, List<InkStroke>>>[];
  final List<Map<int, List<InkStroke>>> _redoStack =
      <Map<int, List<InkStroke>>>[];

  InkStroke? _active;
  int _revision = 0;

  Listenable get activeListenable => _activeNotifier;

  int get revision => _revision;

  InkStroke? get activeStroke => _active;

  bool get canUndo => _undoStack.isNotEmpty;
  bool get canRedo => _redoStack.isNotEmpty;

  int get totalStrokeCount {
    var total = 0;
    for (final strokes in _pages.values) {
      total += strokes.length;
    }
    return total;
  }

  Iterable<int> get pageIndices => _pages.keys;

  List<InkStroke> strokesForPage(int pageIndex) {
    return _pages[pageIndex] ?? const <InkStroke>[];
  }

  int strokeCountForPage(int pageIndex) => _pages[pageIndex]?.length ?? 0;

  bool _undoGroupOpen = false;
  bool _undoGroupPushed = false;

  /// Groups every change until [endUndoGroup] into ONE undo step (website:
  /// one eraser gesture = one undoable commit).
  void beginUndoGroup() {
    _undoGroupOpen = true;
    _undoGroupPushed = false;
  }

  void endUndoGroup() {
    _undoGroupOpen = false;
    _undoGroupPushed = false;
  }

  void _pushUndoSnapshot() {
    if (_undoGroupOpen) {
      if (_undoGroupPushed) return;
      _undoGroupPushed = true;
    }
    final snap = <int, List<InkStroke>>{
      for (final e in _pages.entries) e.key: List<InkStroke>.of(e.value),
    };
    _undoStack.add(snap);
    if (_undoStack.length > 60) {
      _undoStack.removeAt(0);
    }
    _redoStack.clear();
  }

  bool undo() {
    if (_undoStack.isEmpty) return false;
    final current = <int, List<InkStroke>>{
      for (final e in _pages.entries) e.key: List<InkStroke>.of(e.value),
    };
    _redoStack.add(current);
    final prev = _undoStack.removeLast();
    _pages
      ..clear()
      ..addAll(prev);
    _revision++;
    notifyListeners();
    return true;
  }

  bool redo() {
    if (_redoStack.isEmpty) return false;
    final current = <int, List<InkStroke>>{
      for (final e in _pages.entries) e.key: List<InkStroke>.of(e.value),
    };
    _undoStack.add(current);
    final next = _redoStack.removeLast();
    _pages
      ..clear()
      ..addAll(next);
    _revision++;
    notifyListeners();
    return true;
  }

  void beginStroke({
    required int pageIndex,
    required InkPoint point,
    double width = 0.0034,
    InkTool tool = InkTool.pen,
    int colorArgb = 0xF0141413,
    PenStyle penStyle = PenStyle.pen,
    String? shapeKind,
  }) {
    // A new stroke always starts a fresh undo step.
    endUndoGroup();
    commitActive();
    _active = InkStroke(
      id: _newStrokeId(),
      pageIndex: pageIndex,
      points: <InkPoint>[point],
      width: width,
      tool: tool,
      colorArgb: colorArgb,
      penStyle: penStyle,
      shapeKind: shapeKind,
    );
    _activeNotifier.notify();
  }

  void appendPoint(InkPoint point, {double minDistance = 0.00035}) {
    final active = _active;
    if (active == null || active.points.isEmpty) {
      return;
    }
    final last = active.points.last;
    final dx = point.x - last.x;
    final dy = point.y - last.y;
    if (dx * dx + dy * dy < minDistance * minDistance) {
      return;
    }
    active.points.add(point);
    _activeNotifier.notify();
  }

  InkStroke? endStroke({InkStroke Function(InkStroke raw)? postProcess}) {
    return commitActive(postProcess: postProcess);
  }

  /// Used when the app is backgrounded mid-stroke. The partial stroke is kept
  /// rather than silently discarded.
  InkStroke? commitActive({InkStroke Function(InkStroke raw)? postProcess}) {
    final active = _active;
    if (active == null) {
      return null;
    }
    _active = null;
    if (active.points.isNotEmpty) {
      final finalStroke = postProcess != null ? postProcess(active) : active;
      if (finalStroke.points.isNotEmpty) {
        _pushUndoSnapshot();
        _pages
            .putIfAbsent(finalStroke.pageIndex, () => <InkStroke>[])
            .add(finalStroke);
        _revision++;
        notifyListeners();
        _activeNotifier.notify();
        return finalStroke;
      }
    }
    _activeNotifier.notify();
    return active;
  }

  void cancelActive() {
    if (_active == null) {
      return;
    }
    _active = null;
    _activeNotifier.notify();
  }

  /// Replaces every page's strokes at once (version restore).
  void replaceAllPages(
    Map<int, List<InkStroke>> next, {
    bool recordUndo = true,
  }) {
    if (recordUndo) _pushUndoSnapshot();
    _pages.clear();
    for (final e in next.entries) {
      if (e.value.isNotEmpty) _pages[e.key] = List<InkStroke>.of(e.value);
    }
    _revision++;
    notifyListeners();
  }

  Map<int, List<InkStroke>> snapshotPages() => <int, List<InkStroke>>{
        for (final e in _pages.entries) e.key: List<InkStroke>.of(e.value),
      };

  void replacePageStrokes(
    int pageIndex,
    List<InkStroke> next, {
    bool recordUndo = true,
  }) {
    if (recordUndo) _pushUndoSnapshot();
    if (next.isEmpty) {
      _pages.remove(pageIndex);
    } else {
      _pages[pageIndex] = List<InkStroke>.of(next);
    }
    _revision++;
    notifyListeners();
  }

  /// Removes whole strokes touched by the eraser. Returns the number removed.
  int eraseAt({
    required int pageIndex,
    required Offset normalizedPoint,
    required double radius,
  }) {
    final strokes = _pages[pageIndex];
    if (strokes == null || strokes.isEmpty) {
      return 0;
    }

    final kept = <InkStroke>[];
    var removed = 0;
    for (final stroke in strokes) {
      if (_strokeHit(stroke, normalizedPoint, radius)) {
        removed++;
      } else {
        kept.add(stroke);
      }
    }

    if (removed == 0) {
      return 0;
    }
    _pushUndoSnapshot();
    if (kept.isEmpty) {
      _pages.remove(pageIndex);
    } else {
      _pages[pageIndex] = kept;
    }
    _revision++;
    notifyListeners();
    return removed;
  }

  /// Swept-segment eraser supporting both whole-stroke and pixel-split modes.
  int eraseSegment({
    required int pageIndex,
    required Offset from,
    required Offset to,
    required double radius,
    bool pixelMode = false,
  }) {
    final strokes = _pages[pageIndex];
    if (strokes == null || strokes.isEmpty) return 0;

    final kept = <InkStroke>[];
    var changed = 0;

    for (final stroke in strokes) {
      final hit = _strokeHitSegment(stroke, from, to, radius);
      if (!hit) {
        kept.add(stroke);
        continue;
      }
      changed++;
      if (pixelMode && stroke.points.length >= 2) {
        kept.addAll(_splitStrokeByEraser(stroke, from, to, radius));
      }
    }

    if (changed == 0) return 0;
    _pushUndoSnapshot();
    if (kept.isEmpty) {
      _pages.remove(pageIndex);
    } else {
      _pages[pageIndex] = kept;
    }
    _revision++;
    notifyListeners();
    return changed;
  }

  int clearPage(int pageIndex) {
    final existing = _pages[pageIndex];
    if (existing == null || existing.isEmpty) return 0;
    _pushUndoSnapshot();
    final removed = _pages.remove(pageIndex)?.length ?? 0;
    if (removed > 0) {
      _revision++;
      notifyListeners();
    }
    return removed;
  }

  Map<String, Object?> toJson() {
    final pages = <String, Object?>{};
    final pageIndices = _pages.keys.toList()..sort();
    for (final pageIndex in pageIndices) {
      final strokes = _pages[pageIndex];
      if (strokes != null && strokes.isNotEmpty) {
        pages['$pageIndex'] = <Object?>[
          for (final stroke in strokes) stroke.toJson(),
        ];
      }
    }
    return <String, Object?>{'version': 1, 'pages': pages};
  }

  Map<String, Object?> toJsonMap() => toJson();

  String encode() => jsonEncode(toJson());

  static InkDocument fromJson(Map<String, dynamic> json) {
    final pages = <int, List<InkStroke>>{};
    final rawPages = json['pages'];
    if (rawPages is Map) {
      for (final entry in rawPages.entries) {
        final pageIndex = int.tryParse(entry.key.toString());
        final rawStrokes = entry.value;
        if (pageIndex == null || rawStrokes is! List) {
          continue;
        }
        final strokes = <InkStroke>[];
        for (final rawStroke in rawStrokes) {
          final stroke = InkStroke.fromJson(pageIndex, rawStroke);
          if (stroke != null) {
            strokes.add(stroke);
          }
        }
        if (strokes.isNotEmpty) {
          pages[pageIndex] = strokes;
        }
      }
    }
    return InkDocument(pages: pages);
  }

  static InkDocument decode(String source) {
    final decoded = jsonDecode(source);
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('Ink file is not a JSON object');
    }
    return InkDocument.fromJson(decoded);
  }

  static InkDocument fromJsonString(String source) => decode(source);

  @override
  void dispose() {
    _activeNotifier.dispose();
    super.dispose();
  }
}

bool _strokeHit(InkStroke stroke, Offset point, double radius) {
  final expanded = stroke.bounds.inflate(radius + stroke.width);
  if (!expanded.contains(point)) {
    return false;
  }

  final points = stroke.points;
  if (points.length == 1) {
    final center = points.first.offset;
    return (center - point).distance <=
        radius + stroke.widthAt(points.first) / 2;
  }

  for (var i = 1; i < points.length; i++) {
    final a = points[i - 1].offset;
    final b = points[i].offset;
    final segmentRadius =
        radius + (stroke.widthAt(points[i - 1]) + stroke.widthAt(points[i])) / 4;
    if (_distanceToSegment(point, a, b) <= segmentRadius) {
      return true;
    }
  }
  return false;
}

bool _strokeHitSegment(InkStroke stroke, Offset eA, Offset eB, double radius) {
  final rect = Rect.fromPoints(eA, eB).inflate(radius + stroke.width);
  if (!rect.overlaps(stroke.bounds.inflate(stroke.width))) {
    return false;
  }
  final pts = stroke.points;
  if (pts.length == 1) {
    return _distanceToSegment(pts.first.offset, eA, eB) <=
        radius + stroke.widthAt(pts.first) / 2;
  }
  for (var i = 1; i < pts.length; i++) {
    final a = pts[i - 1].offset;
    final b = pts[i].offset;
    final r = radius + stroke.width * 0.5;
    if (_distanceBetweenSegments(a, b, eA, eB) <= r) {
      return true;
    }
  }
  return false;
}

List<InkStroke> _splitStrokeByEraser(
  InkStroke stroke,
  Offset eA,
  Offset eB,
  double radius,
) {
  final pts = stroke.points;
  if (pts.length < 2) return const <InkStroke>[];

  final r = radius + stroke.width * 0.5;
  final out = <InkStroke>[];
  var current = <InkPoint>[];

  void flushCurrent() {
    if (current.length >= 2) {
      out.add(
        stroke.copyWith(
          id: _newStrokeId(),
          points: List<InkPoint>.of(current),
        ),
      );
    }
    current = <InkPoint>[];
  }

  InkPoint lerpPt(InkPoint a, InkPoint b, double t) => InkPoint(
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        pressure: a.pressure + (b.pressure - a.pressure) * t,
        tilt: a.tilt + (b.tilt - a.tilt) * t,
        t: (a.t + (b.t - a.t) * t).round(),
      );

  for (var i = 1; i < pts.length; i++) {
    final a = pts[i - 1];
    final b = pts[i];
    final segHit = _distanceBetweenSegments(a.offset, b.offset, eA, eB) <= r;
    if (!segHit) {
      if (i == 1) {
        current.add(a);
      }
      current.add(b);
      continue;
    }

    final hitInterval = _capsuleSegmentHitInterval(a.offset, b.offset, eA, eB, r);
    final t0 = hitInterval.$1;
    final t1 = hitInterval.$2;

    if (i == 1 && t0 > 0.0) {
      current.add(a);
    }
    if (t0 > 1e-6) {
      current.add(lerpPt(a, b, t0));
    }
    flushCurrent();
    if (t1 < 1.0 - 1e-6) {
      current.add(lerpPt(a, b, t1));
      current.add(b);
    }
  }

  flushCurrent();
  return out;
}

/// Computes the contiguous parameter interval `[t0, t1] ⊆ [0, 1]` where
/// segment `(a, b)` lies within `r` of capsule segment `(eA, eB)`.
(double, double) _capsuleSegmentHitInterval(
  Offset a,
  Offset b,
  Offset eA,
  Offset eB,
  double r,
) {
  final ab = b - a;
  final abLenSq = ab.dx * ab.dx + ab.dy * ab.dy;
  if (abLenSq <= 1e-18) {
    return (0.0, 1.0);
  }

  double distAt(double t) => _distanceToSegment(a + ab * t, eA, eB);

  // Collect all critical candidate t values where min distance can occur:
  // endpoints 0, 1; projections of eA and eB onto (a, b); and segment crossing.
  final candidates = <double>[
    0.0,
    1.0,
    (((eA.dx - a.dx) * ab.dx + (eA.dy - a.dy) * ab.dy) / abLenSq)
        .clamp(0.0, 1.0),
    (((eB.dx - a.dx) * ab.dx + (eB.dy - a.dy) * ab.dy) / abLenSq)
        .clamp(0.0, 1.0),
  ];

  final eDir = eB - eA;
  final eLenSq = eDir.dx * eDir.dx + eDir.dy * eDir.dy;
  if (eLenSq > 1e-18) {
    final rVec = a - eA;
    final bDot = ab.dx * eDir.dx + ab.dy * eDir.dy;
    final denom = abLenSq * eLenSq - bDot * bDot;
    if (denom.abs() > 1e-18) {
      final c = ab.dx * rVec.dx + ab.dy * rVec.dy;
      final f = eDir.dx * rVec.dx + eDir.dy * rVec.dy;
      candidates.add(((bDot * f - c * eLenSq) / denom).clamp(0.0, 1.0));
    }
  }

  var tStar = 0.0;
  var minDist = distAt(0.0);
  for (var k = 1; k < candidates.length; k++) {
    final t = candidates[k];
    final d = distAt(t);
    if (d < minDist) {
      minDist = d;
      tStar = t;
    }
  }

  double t0;
  if (distAt(0.0) <= r) {
    t0 = 0.0;
  } else {
    var lo = 0.0;
    var hi = tStar;
    for (var step = 0; step < 50; step++) {
      final mid = 0.5 * (lo + hi);
      if (distAt(mid) <= r) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    t0 = lo;
  }

  double t1;
  if (distAt(1.0) <= r) {
    t1 = 1.0;
  } else {
    var lo = tStar;
    var hi = 1.0;
    for (var step = 0; step < 50; step++) {
      final mid = 0.5 * (lo + hi);
      if (distAt(mid) <= r) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    t1 = hi;
  }

  return (t0, t1);
}

double _distanceToSegment(Offset point, Offset a, Offset b) {
  final ab = b - a;
  final lengthSquared = ab.dx * ab.dx + ab.dy * ab.dy;
  if (lengthSquared <= 1e-12) {
    return (point - a).distance;
  }
  final ap = point - a;
  final t = ((ap.dx * ab.dx + ap.dy * ab.dy) / lengthSquared).clamp(0.0, 1.0);
  final projection = a + ab * t;
  return (point - projection).distance;
}

bool _segmentsIntersect(Offset a, Offset b, Offset c, Offset d) {
  double cross(Offset o, Offset p, Offset q) =>
      (p.dx - o.dx) * (q.dy - o.dy) - (p.dy - o.dy) * (q.dx - o.dx);
  bool onSeg(Offset p, Offset q, Offset r) =>
      q.dx >= math.min(p.dx, r.dx) - 1e-9 &&
      q.dx <= math.max(p.dx, r.dx) + 1e-9 &&
      q.dy >= math.min(p.dy, r.dy) - 1e-9 &&
      q.dy <= math.max(p.dy, r.dy) + 1e-9;

  final d1 = cross(c, d, a);
  final d2 = cross(c, d, b);
  final d3 = cross(a, b, c);
  final d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
      ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (d1.abs() <= 1e-9 && onSeg(c, a, d)) return true;
  if (d2.abs() <= 1e-9 && onSeg(c, b, d)) return true;
  if (d3.abs() <= 1e-9 && onSeg(a, c, b)) return true;
  if (d4.abs() <= 1e-9 && onSeg(a, d, b)) return true;
  return false;
}

double _distanceBetweenSegments(Offset a, Offset b, Offset c, Offset d) {
  if (_segmentsIntersect(a, b, c, d)) {
    return 0.0;
  }
  var minD = _distanceToSegment(a, c, d);
  minD = math.min(minD, _distanceToSegment(b, c, d));
  minD = math.min(minD, _distanceToSegment(c, a, b));
  minD = math.min(minD, _distanceToSegment(d, a, b));
  return minD;
}

double _round(double value) {
  if (!value.isFinite) {
    return 0;
  }
  return (value * 100000).round() / 100000;
}

double? _asDouble(Object? value) {
  if (value is num) {
    return value.toDouble();
  }
  if (value is String) {
    return double.tryParse(value);
  }
  return null;
}

int _idCounter = 0;

String _newStrokeId() {
  _idCounter++;
  return '${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}-$_idCounter';
}

class _ActiveNotifier extends ChangeNotifier {
  void notify() => notifyListeners();
}
