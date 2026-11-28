import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/foundation.dart';

/// A PDF page placed in the fit-to-width document stack.
@immutable
class PageGeometry {
  const PageGeometry({required this.index, required this.rect});

  /// Zero-based page index.
  final int index;

  /// Position and size in document pixels at 100% zoom.
  final Rect rect;

  Offset normalizedPoint(Offset documentPoint) {
    return Offset(
      (documentPoint.dx - rect.left) / rect.width,
      (documentPoint.dy - rect.top) / rect.height,
    );
  }

  Offset clampedNormalizedPoint(Offset documentPoint) {
    final normalized = normalizedPoint(documentPoint);
    return Offset(
      normalized.dx.clamp(0.0, 1.0),
      normalized.dy.clamp(0.0, 1.0),
    );
  }

  Offset documentPoint(Offset normalizedPoint) {
    return Offset(
      rect.left + normalizedPoint.dx * rect.width,
      rect.top + normalizedPoint.dy * rect.height,
    );
  }
}

/// Immutable layout for a PDF document. Page rectangles are in document
/// pixels; the viewport transform maps them to the screen.
@immutable
class DocumentLayout {
  const DocumentLayout({required this.size, required this.pages});

  static const double sideMargin = 32;
  static const double topMargin = 28;
  static const double bottomMargin = 32;
  static const double pageGap = 20;
  static const double maxPageWidth = 920;

  final Size size;
  final List<PageGeometry> pages;

  static DocumentLayout compute({
    required List<Size> pageSizes,
    required Size viewportSize,
  }) {
    final safeViewportWidth = math.max(viewportSize.width, 320.0);
    final available = safeViewportWidth - sideMargin * 2;
    final pageWidth = math.max(200.0, math.min(available, maxPageWidth));
    final left = (safeViewportWidth - pageWidth) / 2;

    final pages = <PageGeometry>[];
    var y = topMargin;

    for (var i = 0; i < pageSizes.length; i++) {
      final source = pageSizes[i];
      final aspect = source.width > 0 && source.height > 0
          ? source.width / source.height
          : 1 / math.sqrt2;
      final height = pageWidth / aspect;
      pages.add(
        PageGeometry(
          index: i,
          rect: Rect.fromLTWH(left, y, pageWidth, height),
        ),
      );
      y += height + pageGap;
    }

    final height = pages.isEmpty
        ? math.max(viewportSize.height, topMargin + bottomMargin)
        : y - pageGap + bottomMargin;

    return DocumentLayout(
      size: Size(safeViewportWidth, height),
      pages: List<PageGeometry>.unmodifiable(pages),
    );
  }

  PageGeometry? pageAt(Offset documentPoint) {
    for (final page in pages) {
      if (page.rect.contains(documentPoint)) {
        return page;
      }
    }
    return null;
  }

  int nearestPageIndex(Offset documentPoint) {
    if (pages.isEmpty) {
      return 0;
    }

    for (final page in pages) {
      if (page.rect.contains(documentPoint)) {
        return page.index;
      }
    }

    var bestIndex = pages.first.index;
    var bestDistance = double.infinity;
    for (final page in pages) {
      final rect = page.rect;
      final dx = documentPoint.dx < rect.left
          ? rect.left - documentPoint.dx
          : documentPoint.dx > rect.right
          ? documentPoint.dx - rect.right
          : 0.0;
      final dy = documentPoint.dy < rect.top
          ? rect.top - documentPoint.dy
          : documentPoint.dy > rect.bottom
          ? documentPoint.dy - rect.bottom
          : 0.0;
      final distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = page.index;
      }
    }
    return bestIndex;
  }

  /// Pages that should exist in the widget tree for the supplied visible
  /// document rectangle. One page of lookahead is kept on each side so a fast
  /// scroll does not flash a blank sheet; every other page is unmounted and its
  /// raster is disposed.
  ({int first, int last}) mountedRange(
    Rect visibleDocumentRect, {
    int lookahead = 1,
  }) {
    if (pages.isEmpty) {
      return (first: 0, last: -1);
    }

    var firstVisible = -1;
    var lastVisible = -1;
    for (final page in pages) {
      if (page.rect.overlaps(visibleDocumentRect)) {
        if (firstVisible == -1) {
          firstVisible = page.index;
        }
        lastVisible = page.index;
      }
    }

    if (firstVisible == -1) {
      final nearest = nearestPageIndex(visibleDocumentRect.center);
      firstVisible = nearest;
      lastVisible = nearest;
    }

    return (
      first: math.max(0, firstVisible - lookahead),
      last: math.min(pages.length - 1, lastVisible + lookahead),
    );
  }
}
