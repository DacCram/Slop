import 'dart:math' as math;

import 'package:flutter/rendering.dart';

import '../ink/ink_geometry.dart';
import '../models/ink.dart';
import '../theme.dart';

const Color _inkColor = Color(0xF0141413);

class CommittedInkPainter extends CustomPainter {
  CommittedInkPainter({
    required this.ink,
    required this.pageIndex,
    required this.revision,
    this.selectedStrokeIds = const <String>{},
    this.darkPaper = false,
  }) : super(repaint: ink);

  final InkDocument ink;
  final int pageIndex;
  final int revision;
  final Set<String> selectedStrokeIds;
  final bool darkPaper;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    final strokes = ink.strokesForPage(pageIndex);
    // Paint highlighters underneath pen ink so pen always stays crisp.
    for (final stroke in strokes) {
      if (stroke.tool == InkTool.highlighter) {
        _paintStroke(
          canvas,
          size,
          stroke,
          selected: selectedStrokeIds.contains(stroke.id),
          darkPaper: darkPaper,
          useCache: true,
        );
      }
    }
    for (final stroke in strokes) {
      if (stroke.tool != InkTool.highlighter) {
        _paintStroke(
          canvas,
          size,
          stroke,
          selected: selectedStrokeIds.contains(stroke.id),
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
        oldDelegate.selectedStrokeIds != selectedStrokeIds;
  }
}

class ActiveInkPainter extends CustomPainter {
  ActiveInkPainter({
    required this.ink,
    required this.pageIndex,
    this.darkPaper = false,
  }) : super(repaint: ink.activeListenable);

  final InkDocument ink;
  final int pageIndex;
  final bool darkPaper;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = ink.activeStroke;
    if (stroke == null || stroke.pageIndex != pageIndex) {
      return;
    }
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    _paintStroke(canvas, size, stroke, darkPaper: darkPaper, useCache: false);
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant ActiveInkPainter oldDelegate) {
    return oldDelegate.pageIndex != pageIndex ||
        oldDelegate.darkPaper != darkPaper;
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
  var color = Color(stroke.colorArgb);
  if (darkPaper && color.computeLuminance() < 0.08) {
    color = const Color(0xFFF5F3EF);
  }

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
      ..color = color.withValues(alpha: darkPaper ? 0.34 : 0.42)
      ..style = isSingleDot ? PaintingStyle.fill : PaintingStyle.stroke
      ..strokeWidth = halfPx * 2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..blendMode = darkPaper ? BlendMode.srcOver : BlendMode.multiply
      ..isAntiAlias = true;
    canvas.drawPath(hlPath, hlPaint);
  } else {
    final Path penPath = useCache
        ? getOrBuildCommittedStrokePath(stroke, size)
        : buildPenInkPath(points, stroke.width, size);
    final penPaint = Paint()
      ..color = color
      ..style = PaintingStyle.fill
      ..isAntiAlias = true;
    canvas.drawPath(penPath, penPaint);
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
        ..color = const Color(0xFF3B82F6)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4,
    );
  }
}

Color get inkColor => _inkColor;

const Color inkOnPaper = SlopColors.ink;
