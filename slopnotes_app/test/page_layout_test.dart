import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/page_layout.dart';

void main() {
  const a4 = Size(595, 842);
  const letter = Size(612, 792);

  group('DocumentLayout.compute', () {
    test('fits pages to the viewport width and stacks them with gaps', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, letter],
        viewportSize: const Size(1024, 768),
      );

      expect(layout.pages, hasLength(2));
      final first = layout.pages[0];
      final second = layout.pages[1];

      expect(first.rect.width, DocumentLayout.maxPageWidth);
      expect(first.rect.left, closeTo((1024 - 920) / 2, 1e-9));
      expect(first.rect.top, DocumentLayout.topMargin);
      expect(
        first.rect.height,
        closeTo(920 * a4.height / a4.width, 1e-9),
      );
      expect(
        second.rect.top,
        closeTo(first.rect.bottom + DocumentLayout.pageGap, 1e-9),
      );
      expect(
        layout.size.height,
        closeTo(second.rect.bottom + DocumentLayout.bottomMargin, 1e-9),
      );
      expect(layout.size.width, 1024);
    });

    test('caps page width on very wide viewports', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4],
        viewportSize: const Size(2400, 1800),
      );

      expect(layout.pages.single.rect.width, DocumentLayout.maxPageWidth);
      expect(
        layout.pages.single.rect.left,
        closeTo((2400 - DocumentLayout.maxPageWidth) / 2, 1e-9),
      );
    });

    test('handles an empty document without NaN geometry', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[],
        viewportSize: const Size(1024, 768),
      );

      expect(layout.pages, isEmpty);
      expect(layout.size.width, 1024);
      expect(layout.size.height, greaterThanOrEqualTo(768));
      expect(layout.size.height.isFinite, isTrue);
      expect(layout.mountedRange(const Rect.fromLTWH(0, 0, 1024, 768)).last, -1);
    });
  });

  group('page coordinates', () {
    test('normalized point round-trips through document space', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4],
        viewportSize: const Size(1024, 768),
      );
      final page = layout.pages.single;
      const normalized = Offset(0.25, 0.8);

      final documentPoint = page.documentPoint(normalized);
      final restored = page.normalizedPoint(documentPoint);

      expect(restored.dx, closeTo(normalized.dx, 1e-9));
      expect(restored.dy, closeTo(normalized.dy, 1e-9));
      expect(page.rect.contains(documentPoint), isTrue);
    });

    test('clamps points dragged beyond the page edge', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4],
        viewportSize: const Size(1024, 768),
      );
      final page = layout.pages.single;

      final clamped = page.clampedNormalizedPoint(
        page.rect.topLeft + const Offset(-40, -40),
      );

      expect(clamped, Offset.zero);
    });

    test('finds the page under a point and the nearest page otherwise', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, a4, a4],
        viewportSize: const Size(1024, 768),
      );

      final first = layout.pages[0].rect;
      final third = layout.pages[2].rect;

      expect(layout.pageAt(first.center)!.index, 0);
      expect(layout.pageAt(third.center)!.index, 2);
      expect(
        layout.pageAt(first.bottomLeft + const Offset(0, 5)),
        isNull,
      );
      expect(
        layout.nearestPageIndex(first.bottomLeft + const Offset(0, 5)),
        0,
      );
      expect(
        layout.nearestPageIndex(third.bottomLeft + const Offset(0, 500)),
        2,
      );
    });
  });

  group('mountedRange', () {
    test('keeps one page of lookahead around the visible page', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, a4, a4, a4],
        viewportSize: const Size(1024, 768),
      );

      final firstPage = layout.pages[1].rect;
      final range = layout.mountedRange(firstPage);

      expect(range.first, 0);
      expect(range.last, 2);
    });

    test('unloads distant pages', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, a4, a4, a4, a4, a4],
        viewportSize: const Size(1024, 768),
      );

      final range = layout.mountedRange(layout.pages[4].rect);

      expect(range.first, 3);
      expect(range.last, 5);
    });

    test('clamps at document edges', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, a4],
        viewportSize: const Size(1024, 768),
      );

      expect(layout.mountedRange(layout.pages[0].rect).first, 0);
      expect(layout.mountedRange(layout.pages[1].rect).last, 1);
    });

    test('falls back to the nearest page for a gap-only viewport', () {
      final layout = DocumentLayout.compute(
        pageSizes: const <Size>[a4, a4],
        viewportSize: const Size(1024, 768),
      );
      final gapCenter = Offset(
        layout.pages[0].rect.center.dx,
        layout.pages[0].rect.bottom + DocumentLayout.pageGap / 2,
      );

      final range = layout.mountedRange(
        Rect.fromCenter(center: gapCenter, width: 10, height: 10),
      );

      expect(range.first, 0);
      expect(range.last, 1);
    });
  });
}
