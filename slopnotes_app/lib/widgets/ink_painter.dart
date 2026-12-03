import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import '../ink/ink_geometry.dart';
import '../models/ink.dart';
import '../theme.dart';
import '../theme/slop_theme.dart' show resolveStrokeRenderColor;

const Color _inkColor = Color(0xF0141413);

ui.Image? _graphiteGrainTile;

ui.Image _ensureGraphiteGrainTile() {
  final existing = _graphiteGrainTile;
  if (existing != null) return existing;
  const tileSize = 48;
  final recorder = ui.PictureRecorder();
  final c = Canvas(recorder, const Rect.fromLTWH(0, 0, 48, 48));
  for (var y = 0; y < tileSize; y += 2) {
    for (var x = 0; x < tileSize; x += 2) {
      final hash = ((x * 73856093) ^ (y * 19349663)) & 255;
      if (hash > 24) {
        final alpha = hash > 140 ? 0.98 : 0.82;
        c.drawRect(
          Rect.fromLTWH(x.toDouble(), y.toDouble(), 1.8, 1.8),
          Paint()..color = Color.fromRGBO(255, 255, 255, alpha),
        );
      }
    }
  }
  final pic = recorder.endRecording();
  final img = pic.toImageSync(tileSize, tileSize);
  pic.dispose();
  _graphiteGrainTile = img;
  return img;
}

class CommittedInkPainter extends CustomPainter {
  CommittedInkPainter({
    required this.ink,
    required this.pageIndex,
    required this.revision,
    this.selectedStrokeIds = const <String>{},
    this.darkPaper = false,
    this.coordinateSize,
    this.showLegacySelectionBoxes = false,
  }) : super(repaint: ink);

  final InkDocument ink;
  final int pageIndex;
  final int revision;
  final Set<String> selectedStrokeIds;
  final bool darkPaper;
  final Size? coordinateSize;
  final bool showLegacySelectionBoxes;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    final coordSize = coordinateSize ?? size;
    final strokes = ink.strokesForPage(pageIndex);
    // Paint highlighters underneath pen ink so pen always stays crisp.
    for (final stroke in strokes) {
      if (stroke.tool == InkTool.highlighter) {
        _paintStroke(
          canvas,
          coordSize,
          stroke,
          selected:
              showLegacySelectionBoxes && selectedStrokeIds.contains(stroke.id),
          darkPaper: darkPaper,
          useCache: true,
        );
      }
    }
    for (final stroke in strokes) {
      if (stroke.tool != InkTool.highlighter) {
        _paintStroke(
          canvas,
          coordSize,
          stroke,
          selected:
              showLegacySelectionBoxes && selectedStrokeIds.contains(stroke.id),
          darkPaper: darkPaper,
          useCache: true,
        );
      }
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CommittedInkPainter oldDelegate) {
    return oldDelegate.pageIndex != pageIndex ||
        oldDelegate.revision != revision ||
        oldDelegate.darkPaper != darkPaper ||
        oldDelegate.coordinateSize != coordinateSize ||
        oldDelegate.showLegacySelectionBoxes != showLegacySelectionBoxes ||
        oldDelegate.selectedStrokeIds != selectedStrokeIds;
  }
}

class ActiveInkPainter extends CustomPainter {
  ActiveInkPainter({
    required this.ink,
    required this.pageIndex,
    this.darkPaper = false,
    this.coordinateSize,
  }) : super(repaint: ink.activeListenable);

  final InkDocument ink;
  final int pageIndex;
  final bool darkPaper;
  final Size? coordinateSize;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = ink.activeStroke;
    if (stroke == null || stroke.pageIndex != pageIndex) {
      return;
    }
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    _paintStroke(
      canvas,
      coordinateSize ?? size,
      stroke,
      darkPaper: darkPaper,
      useCache: false,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant ActiveInkPainter oldDelegate) {
    return oldDelegate.pageIndex != pageIndex ||
        oldDelegate.darkPaper != darkPaper ||
        oldDelegate.coordinateSize != coordinateSize;
  }
}

void _paintStroke(
  Canvas canvas,
  Size size,
  InkStroke stroke, {
  bool selected = false,
  bool darkPaper = false,
  required bool useCache,
}) {
  final points = stroke.points;
  if (points.isEmpty) {
    return;
  }

  final isHighlighter = stroke.tool == InkTool.highlighter;
  final color = resolveStrokeRenderColor(
    Color(stroke.colorArgb),
    isHighlighter: isHighlighter,
    darkPaper: darkPaper,
  );

  if (isHighlighter) {
    final halfPx = math.max(2.0, stroke.width * size.width / 2);
    final Path hlPath;
    if (useCache) {
      hlPath = getOrBuildCommittedStrokePath(stroke, size);
    } else {
      final stabilized = stabilizeHighlighterPoints(points, halfPx, size);
      hlPath = Path();
      if (stabilized.length == 1) {
        hlPath.addOval(
          Rect.fromCircle(center: stabilized.first, radius: halfPx),
        );
      } else if (stabilized.length > 1) {
        hlPath.moveTo(stabilized.first.dx, stabilized.first.dy);
        for (var i = 1; i < stabilized.length - 1; i++) {
          final p0 = stabilized[i];
          final p1 = stabilized[i + 1];
          hlPath.quadraticBezierTo(
            p0.dx,
            p0.dy,
            (p0.dx + p1.dx) * 0.5,
            (p0.dy + p1.dy) * 0.5,
          );
        }
        hlPath.lineTo(stabilized.last.dx, stabilized.last.dy);
      }
    }

    final isSingleDot = points.length <= 1;
    final hlPaint = Paint()
      ..color = color.withValues(alpha: darkPaper ? 0.42 : 0.58)
      ..style = isSingleDot ? PaintingStyle.fill : PaintingStyle.stroke
      ..strokeWidth = halfPx * 2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..blendMode = darkPaper ? BlendMode.screen : BlendMode.multiply
      ..isAntiAlias = true;
    canvas.drawPath(hlPath, hlPaint);
  } else {
    final Path penPath = useCache
        ? getOrBuildCommittedStrokePath(stroke, size)
        : buildPenInkPath(points, stroke.width, size, penStyle: stroke.penStyle);
    if (stroke.penStyle == PenStyle.pencil) {
      var tiltSum = 0.0;
      for (final p in points) {
        tiltSum += p.tilt.clamp(0.0, 1.0);
      }
      final avgTilt = tiltSum / points.length;
      final tiltSoftening = math.min(0.16, avgTilt * 0.16);
      final baseAlpha = math.max(0.76, 0.90 - tiltSoftening);
      canvas.drawPath(
        penPath,
        Paint()
          ..color = color.withValues(alpha: baseAlpha * 0.55)
          ..style = PaintingStyle.fill
          ..isAntiAlias = true,
      );
      final grainTile = _ensureGraphiteGrainTile();
      final grainPaint = Paint()
        ..shader = ui.ImageShader(
          grainTile,
          TileMode.repeated,
          TileMode.repeated,
          Float64List.fromList(<double>[
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            0, 0, 0, 1,
          ]),
        )
        ..colorFilter = ColorFilter.mode(
          color.withValues(alpha: math.min(1.0, baseAlpha * 1.05)),
          BlendMode.srcIn,
        )
        ..style = PaintingStyle.fill
        ..isAntiAlias = true;
      canvas.drawPath(penPath, grainPaint);
    } else {
      final opacityScale = stroke.penStyle == PenStyle.ballpoint ? 0.94 : 1.0;
      final penPaint = Paint()
        ..color = opacityScale < 1.0
            ? color.withValues(alpha: color.a * opacityScale)
            : color
        ..style = PaintingStyle.fill
        ..isAntiAlias = true;
      canvas.drawPath(penPath, penPaint);
    }
  }

  if (selected) {
    final b = stroke.bounds;
    final rect = Rect.fromLTRB(
      b.left * size.width - 4,
      b.top * size.height - 4,
      b.right * size.width + 4,
      b.bottom * size.height + 4,
    );
    canvas.drawRect(
      rect,
      Paint()
        ..color = const Color(0xFF2747C9)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4,
    );
  }
}

Color get inkColor => _inkColor;

const Color inkOnPaper = SlopColors.ink;
