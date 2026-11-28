import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/viewport_transform.dart';

void main() {
  const viewport = Size(1024, 768);
  const document = Size(1024, 2400);

  group('screen/document mapping', () {
    test('round-trips a point', () {
      const transform = ViewportTransform(scale: 2, offset: Offset(-100, -250));
      const screen = Offset(410, 620);

      final doc = transform.screenToDoc(screen);

      expect(transform.docToScreen(doc).dx, closeTo(screen.dx, 1e-9));
      expect(transform.docToScreen(doc).dy, closeTo(screen.dy, 1e-9));
    });
  });

  group('clamping', () {
    test('centres a document narrower than the viewport and pins the top', () {
      const transform = ViewportTransform(scale: 1, offset: Offset(300, 200));

      final clamped = transform.clamped(viewport: viewport, document: document);

      expect(clamped.offset.dx, closeTo(0, 1e-9));
      expect(clamped.offset.dy, 0);
    });

    test('clamps a zoomed document to its edges', () {
      const transform = ViewportTransform(
        scale: 2,
        offset: Offset(500, 900),
      );

      final clamped = transform.clamped(viewport: viewport, document: document);

      expect(clamped.offset.dx, 0);
      expect(clamped.offset.dy, 0);

      const pastEnd = ViewportTransform(
        scale: 2,
        offset: Offset(-5000, -9000),
      );
      final end = pastEnd.clamped(viewport: viewport, document: document);
      expect(end.offset.dx, closeTo(1024 - 2048, 1e-9));
      expect(end.offset.dy, closeTo(768 - 4800, 1e-9));
    });
  });

  group('zoomAt', () {
    test('keeps the document point under the focal point stationary', () {
      const transform = ViewportTransform(scale: 1, offset: Offset.zero);
      const focal = Offset(300, 400);

      final before = transform.screenToDoc(focal);
      final zoomed = transform.zoomAt(
        focal: focal,
        targetScale: 2.5,
        viewport: viewport,
        document: document,
      );
      final after = zoomed.screenToDoc(focal);

      expect(zoomed.scale, 2.5);
      expect(after.dx, closeTo(before.dx, 1e-6));
      expect(after.dy, closeTo(before.dy, 1e-6));
    });

    test('clamps to the supported zoom range', () {
      const transform = ViewportTransform(scale: 1, offset: Offset.zero);

      final tooFar = transform.zoomAt(
        focal: const Offset(500, 500),
        targetScale: 100,
        viewport: viewport,
        document: document,
      );
      final tooClose = transform.zoomAt(
        focal: const Offset(500, 500),
        targetScale: 0.1,
        viewport: viewport,
        document: document,
      );

      expect(tooFar.scale, ViewportTransform.maxScale);
      expect(tooClose.scale, ViewportTransform.minScale);
    });
  });

  group('panBy', () {
    test('moves and clamps in one step', () {
      const transform = ViewportTransform(scale: 2, offset: Offset(-100, -100));

      final panned = transform.panBy(
        const Offset(-5000, 40),
        viewport: viewport,
        document: document,
      );

      expect(panned.offset.dx, closeTo(1024 - 2048, 1e-9));
      expect(panned.offset.dy, closeTo(-60, 1e-9));
    });
  });

  group('reset', () {
    test('returns to 100% with the document pinned to the top', () {
      const transform = ViewportTransform(scale: 3, offset: Offset(-400, -900));

      final reset = transform.reset(viewport: viewport, document: document);

      expect(reset.scale, 1);
      expect(reset.offset.dx, closeTo(0, 1e-9));
      expect(reset.offset.dy, 0);
    });
  });
}
