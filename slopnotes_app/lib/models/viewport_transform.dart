import 'dart:ui';

import 'package:flutter/foundation.dart';

/// The only place screen coordinates and document coordinates meet.
///
/// The document is laid out once in "document pixels" (a fit-to-width page
/// stack). Pinch and pan only change [scale] and [offset]. Ink is captured by
/// converting the Pencil's screen position through [screenToDoc] and then into
/// normalized page coordinates, so ink never depends on the current viewport.
@immutable
class ViewportTransform {
  const ViewportTransform({required this.scale, required this.offset});

  static const ViewportTransform identity = ViewportTransform(
    scale: 1,
    offset: Offset.zero,
  );

  static const double minScale = 1;
  static const double maxScale = 4;

  final double scale;
  final Offset offset;

  Offset screenToDoc(Offset screen) => (screen - offset) / scale;

  Offset docToScreen(Offset doc) => doc * scale + offset;

  ViewportTransform copyWith({double? scale, Offset? offset}) {
    return ViewportTransform(
      scale: scale ?? this.scale,
      offset: offset ?? this.offset,
    );
  }

  ViewportTransform clamped({
    required Size viewport,
    required Size document,
  }) {
    return copyWith(
      offset: clampOffset(
        offset,
        scale,
        viewport: viewport,
        document: document,
      ),
    );
  }

  /// Zooms around a screen-space focal point, keeping the document point under
  /// the fingers stationary. The current focal point is used (rather than the
  /// pinch start point) so two-finger translation also works.
  ViewportTransform zoomAt({
    required Offset focal,
    required double targetScale,
    required Size viewport,
    required Size document,
  }) {
    final nextScale = targetScale.clamp(minScale, maxScale);
    final docFocal = screenToDoc(focal);
    final nextOffset = focal - docFocal * nextScale;
    return ViewportTransform(scale: nextScale, offset: nextOffset).clamped(
      viewport: viewport,
      document: document,
    );
  }

  ViewportTransform panBy(
    Offset delta, {
    required Size viewport,
    required Size document,
  }) {
    return copyWith(offset: offset + delta).clamped(
      viewport: viewport,
      document: document,
    );
  }

  ViewportTransform reset({
    required Size viewport,
    required Size document,
  }) {
    return ViewportTransform(
      scale: 1,
      offset: clampOffset(
        Offset.zero,
        1,
        viewport: viewport,
        document: document,
      ),
    );
  }

  static Offset clampOffset(
    Offset offset,
    double scale, {
    required Size viewport,
    required Size document,
  }) {
    final scaledWidth = document.width * scale;
    final scaledHeight = document.height * scale;

    final double x;
    if (scaledWidth <= viewport.width) {
      x = (viewport.width - scaledWidth) / 2;
    } else {
      x = offset.dx.clamp(viewport.width - scaledWidth, 0.0);
    }

    final double y;
    if (scaledHeight <= viewport.height) {
      y = 0;
    } else {
      y = offset.dy.clamp(viewport.height - scaledHeight, 0.0);
    }

    return Offset(x, y);
  }

  @override
  bool operator ==(Object other) {
    return other is ViewportTransform &&
        other.scale == scale &&
        other.offset == offset;
  }

  @override
  int get hashCode => Object.hash(scale, offset);
}
