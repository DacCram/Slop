import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/foundation.dart';

enum InkTool { pen, eraser }

/// One sampled Pencil point in normalized page coordinates.
///
/// `x` and `y` are fractions of the PDF page's width and height, so they are
/// independent of zoom, scroll, device size, and orientation. `pressure` and
/// `tilt` are normalized 0..1 where Flutter exposes them.
@immutable
class InkPoint {
  const InkPoint({
    required this.x,
    required this.y,
    required this.pressure,
    required this.tilt,
  });

  final double x;
  final double y;
  final double pressure;
  final double tilt;

  Offset get offset => Offset(x, y);

  List<Object?> toJson() => <Object?>[
    _round(x),
    _round(y),
    _round(pressure),
    _round(tilt),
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
    );
  }
}

/// A vector stroke on a single PDF page.
class InkStroke {
  InkStroke({
    required this.id,
    required this.pageIndex,
    required this.points,
    this.width = 0.0034,
  });

  final String id;
  final int pageIndex;
  final List<InkPoint> points;

  /// Base stroke width as a fraction of the page width. Pressure and tilt
  /// modulate this at paint time; the result stays resolution-independent.
  final double width;

  double widthAt(InkPoint point) {
    final pressure = point.pressure.clamp(0.0, 1.0);
    final tilt = point.tilt.clamp(0.0, 1.0);
    return width * (0.42 + 0.58 * pressure) * (1 + 0.38 * tilt);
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

  Map<String, Object?> toJson() {
    return <String, Object?>{
      'id': id,
      'w': _round(width),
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
    return InkStroke(
      id: value['id']?.toString() ?? _newStrokeId(),
      pageIndex: pageIndex,
      points: points,
      width: _asDouble(value['w']) ?? 0.0034,
    );
  }
}

/// In-memory ink for one PDF.
///
/// Committed changes notify [InkDocument] listeners. The in-progress stroke is
/// exposed through [activeListenable] so the active-stroke painter can repaint
/// without forcing every committed stroke on the page through the rasterizer.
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
  InkStroke? _active;
  int _revision = 0;

  Listenable get activeListenable => _activeNotifier;

  int get revision => _revision;

  InkStroke? get activeStroke => _active;

  int get totalStrokeCount {
    var total = 0;
    for (final strokes in _pages.values) {
      total += strokes.length;
    }
    return total;
  }

  List<InkStroke> strokesForPage(int pageIndex) {
    return _pages[pageIndex] ?? const <InkStroke>[];
  }

  int strokeCountForPage(int pageIndex) => _pages[pageIndex]?.length ?? 0;

  void beginStroke({required int pageIndex, required InkPoint point}) {
    commitActive();
    _active = InkStroke(
      id: _newStrokeId(),
      pageIndex: pageIndex,
      points: <InkPoint>[point],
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

  InkStroke? endStroke() {
    final stroke = commitActive();
    return stroke;
  }

  /// Used when the app is backgrounded mid-stroke. The partial stroke is kept
  /// rather than silently discarded.
  InkStroke? commitActive() {
    final active = _active;
    if (active == null) {
      return null;
    }
    _active = null;
    if (active.points.isNotEmpty) {
      _pages.putIfAbsent(active.pageIndex, () => <InkStroke>[]).add(active);
      _revision++;
      notifyListeners();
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
    if (kept.isEmpty) {
      _pages.remove(pageIndex);
    } else {
      _pages[pageIndex] = kept;
    }
    _revision++;
    notifyListeners();
    return removed;
  }

  int clearPage(int pageIndex) {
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
    return (center - point).distance <= radius + stroke.widthAt(points.first) / 2;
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
