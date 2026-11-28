import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/ink.dart';

InkPoint point(double x, double y, {double pressure = 0.5, double tilt = 0}) {
  return InkPoint(x: x, y: y, pressure: pressure, tilt: tilt);
}

void main() {
  group('InkPoint JSON', () {
    test('round-trips through a compact array', () {
      final original = point(0.123456, 0.987654, pressure: 0.25, tilt: 0.75);
      final decoded = InkPoint.fromJson(
        jsonDecode(jsonEncode(original.toJson())),
      );

      expect(decoded, isNotNull);
      expect(decoded!.x, closeTo(original.x, 1e-5));
      expect(decoded.y, closeTo(original.y, 1e-5));
      expect(decoded.pressure, closeTo(original.pressure, 1e-5));
      expect(decoded.tilt, closeTo(original.tilt, 1e-5));
    });

    test('rejects malformed values', () {
      expect(InkPoint.fromJson(null), isNull);
      expect(InkPoint.fromJson(<Object?>[]), isNull);
      expect(InkPoint.fromJson(<Object?>['nope', 0.5]), isNull);
    });

    test('defaults missing pressure and tilt', () {
      final decoded = InkPoint.fromJson(<Object?>[0.1, 0.2]);
      expect(decoded!.pressure, 1);
      expect(decoded.tilt, 0);
    });
  });

  group('InkDocument', () {
    test('stores strokes in page coordinates and survives encode/decode', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 2, point: point(0.1, 0.2));
      ink.appendPoint(point(0.15, 0.25));
      ink.appendPoint(point(0.2, 0.3));
      final committed = ink.endStroke();

      expect(committed, isNotNull);
      expect(ink.totalStrokeCount, 1);
      expect(ink.strokeCountForPage(2), 1);
      expect(ink.activeStroke, isNull);

      final restored = InkDocument.decode(ink.encode());

      expect(restored.totalStrokeCount, 1);
      final strokes = restored.strokesForPage(2);
      expect(strokes, hasLength(1));
      expect(strokes.single.points, hasLength(3));
      expect(strokes.single.points.first.x, closeTo(0.1, 1e-5));
      expect(strokes.single.points.last.y, closeTo(0.3, 1e-5));
      expect(strokes.single.width, closeTo(ink.strokesForPage(2).single.width, 1e-5));
    });

    test('active stroke is not persisted until committed', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.4, 0.4));
      ink.appendPoint(point(0.5, 0.5));

      expect(ink.activeStroke, isNotNull);
      expect(ink.totalStrokeCount, 0);

      final json = ink.toJson();
      expect((json['pages']! as Map).isEmpty, isTrue);

      ink.commitActive();
      expect(ink.totalStrokeCount, 1);
      expect(ink.activeStroke, isNull);
    });

    test('cancelActive drops the partial stroke', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.cancelActive();

      expect(ink.activeStroke, isNull);
      expect(ink.totalStrokeCount, 0);
    });

    test('appends ignore points closer than the minimum distance', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.5, 0.5));
      ink.appendPoint(point(0.500001, 0.500001));
      ink.appendPoint(point(0.501, 0.501));

      expect(ink.activeStroke!.points, hasLength(2));
    });

    test('eraser removes whole strokes near the point only', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.appendPoint(point(0.2, 0.1));
      ink.endStroke();
      ink.beginStroke(pageIndex: 0, point: point(0.8, 0.8));
      ink.appendPoint(point(0.9, 0.8));
      ink.endStroke();
      ink.beginStroke(pageIndex: 1, point: point(0.1, 0.1));
      ink.endStroke();

      final removed = ink.eraseAt(
        pageIndex: 0,
        normalizedPoint: const Offset(0.15, 0.1),
        radius: 0.02,
      );

      expect(removed, 1);
      expect(ink.strokeCountForPage(0), 1);
      expect(ink.strokeCountForPage(1), 1);
    });

    test('eraser misses strokes outside the radius', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.endStroke();

      final removed = ink.eraseAt(
        pageIndex: 0,
        normalizedPoint: const Offset(0.5, 0.5),
        radius: 0.02,
      );

      expect(removed, 0);
      expect(ink.strokeCountForPage(0), 1);
    });

    test('clearPage only clears the requested page', () {
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.endStroke();
      ink.beginStroke(pageIndex: 1, point: point(0.1, 0.1));
      ink.endStroke();

      expect(ink.clearPage(0), 1);
      expect(ink.strokeCountForPage(0), 0);
      expect(ink.strokeCountForPage(1), 1);
      expect(ink.clearPage(0), 0);
    });

    test('revision increments only on committed changes', () {
      final ink = InkDocument();
      final start = ink.revision;
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      expect(ink.revision, start);
      ink.endStroke();
      expect(ink.revision, start + 1);
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.endStroke();
      expect(ink.revision, start + 2);
    });

    test('decode rejects non-object JSON', () {
      expect(() => InkDocument.decode('[]'), throwsFormatException);
      expect(() => InkDocument.decode('not json'), throwsFormatException);
    });

    test('decode tolerates malformed strokes and pages', () {
      final ink = InkDocument.decode(
        '{"version":1,"pages":{"0":[{"p":[[0.1,0.2]]},"bad"],'
        '"x":[{"p":[[0.3,0.3]]}],"2":[]}}',
      );

      expect(ink.totalStrokeCount, 1);
      expect(ink.strokeCountForPage(0), 1);
      expect(ink.strokeCountForPage(2), 0);
    });
  });

  group('InkStroke', () {
    test('pressure and tilt modulate width without changing stored width', () {
      final stroke = InkStroke(
        id: 's',
        pageIndex: 0,
        points: <InkPoint>[
          point(0.1, 0.1, pressure: 0.1, tilt: 0),
          point(0.2, 0.1, pressure: 1, tilt: 0),
          point(0.3, 0.1, pressure: 1, tilt: 1),
        ],
      );

      expect(stroke.widthAt(stroke.points[0]), lessThan(stroke.widthAt(stroke.points[1])));
      expect(stroke.widthAt(stroke.points[1]), lessThan(stroke.widthAt(stroke.points[2])));
      expect(stroke.width, 0.0034);
    });

    test('bounds cover every point', () {
      final stroke = InkStroke(
        id: 's',
        pageIndex: 0,
        points: <InkPoint>[
          point(0.4, 0.6),
          point(0.1, 0.9),
          point(0.7, 0.2),
        ],
      );

      expect(stroke.bounds.left, closeTo(0.1, 1e-9));
      expect(stroke.bounds.top, closeTo(0.2, 1e-9));
      expect(stroke.bounds.right, closeTo(0.7, 1e-9));
      expect(stroke.bounds.bottom, closeTo(0.9, 1e-9));
    });
  });
}
