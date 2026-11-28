import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/foundation.dart';

import 'workspace.dart';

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

/// Validates a persisted viewport against the current viewport and world bounds.
///
/// If [saved] is null, contains NaN/Infinity, has an out-of-range scale, or
/// places the world offscreen (insufficient overlap with the viewport), returns
/// a clean fit-width transform so the editor never opens blank.
ViewportTransform sanitizeViewportTransform({
  PersistedViewport? saved,
  required Size viewportSize,
  required double worldWidth,
  required double worldHeight,
  required bool hasPrintouts,
  double? firstPrintoutWidth,
  double leftGutter = 220.0,
}) {
  final vw = viewportSize.width.isFinite && viewportSize.width > 0
      ? viewportSize.width
      : 1024.0;
  final vh = viewportSize.height.isFinite && viewportSize.height > 0
      ? viewportSize.height
      : 768.0;
  final safeWorldW = worldWidth.isFinite && worldWidth > 0 ? worldWidth : 1480.0;
  final safeWorldH =
      worldHeight.isFinite && worldHeight > 0 ? worldHeight : 2200.0;

  ViewportTransform fitDefault() {
    final targetW = hasPrintouts
        ? (firstPrintoutWidth ?? 680.0) + 180.0
        : 920.0;
    final fitScale = (vw / math.max(320.0, targetW)).clamp(0.45, 2.0);
    final fitTx = hasPrintouts
        ? -(leftGutter * 0.55) * fitScale
        : ((vw - safeWorldW * fitScale) * 0.5).clamp(-400.0, 120.0);
    return ViewportTransform(
      scale: fitScale,
      offset: Offset(fitTx, 76.0),
    );
  }

  if (saved == null || !saved.isValid) {
    return fitDefault();
  }

  final s = saved.scale.clamp(0.4, 3.5);
  final tx = saved.tx;
  final ty = saved.ty;
  if (!tx.isFinite || !ty.isFinite || !s.isFinite) {
    return fitDefault();
  }

  final worldScreenRect = Rect.fromLTWH(
    tx,
    ty,
    safeWorldW * s,
    safeWorldH * s,
  );
  final screenRect = Rect.fromLTWH(0, 0, vw, vh);
  final overlap = worldScreenRect.intersect(screenRect);
  final minW = math.min(120.0, vw * 0.25);
  final minH = math.min(120.0, vh * 0.25);

  if (overlap.width < minW || overlap.height < minH) {
    return fitDefault();
  }

  return ViewportTransform(scale: s, offset: Offset(tx, ty));
}
