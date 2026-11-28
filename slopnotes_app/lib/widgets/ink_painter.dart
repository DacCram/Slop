import 'dart:math' as math;

import 'package:flutter/rendering.dart';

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
    _paintStroke(canvas, size, stroke, darkPaper: darkPaper);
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
}) {
  final points = stroke.points;
  if (points.isEmpty) {
    return;
  }

  final isHighlighter = stroke.tool == InkTool.highlighter;
  var color = Color(stroke.colorArgb);
  if (darkPaper && color.toARGB32() == 0xF0141413) {
    color = const Color(0xFFF5F3EF);
  }

  if (isHighlighter) {
    final path = Path();
    path.moveTo(points.first.x * size.width, points.first.y * size.height);
    for (var i = 1; i < points.length; i++) {
      final p0 = points[i - 1];
      final p1 = points[i];
      final midX = (p0.x + p1.x) * 0.5 * size.width;
      final midY = (p0.y + p1.y) * 0.5 * size.height;
      path.quadraticBezierTo(
        p0.x * size.width,
        p0.y * size.height,
        midX,
        midY,
      );
    }
    path.lineTo(points.last.x * size.width, points.last.y * size.height);

    final hlPaint = Paint()
      ..color = color.withValues(alpha: darkPaper ? 0.34 : 0.42)
      ..style = PaintingStyle.stroke
      ..strokeWidth = math.max(4.0, stroke.width * size.width)
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..blendMode = darkPaper ? BlendMode.srcOver : BlendMode.multiply
      ..isAntiAlias = true;
    canvas.drawPath(path, hlPaint);
    return;
  }

  final paint = Paint()
    ..color = color
    ..style = PaintingStyle.stroke
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round
    ..isAntiAlias = true;

  if (points.length == 1) {
    final point = points.first;
    paint.style = PaintingStyle.fill;
    canvas.drawCircle(
      Offset(point.x * size.width, point.y * size.height),
      math.max(0.7, stroke.widthAt(point) * size.width / 2),
      paint,
    );
  } else {
    for (var i = 1; i < points.length; i++) {
      final a = points[i - 1];
      final b = points[i];
      final width = (stroke.widthAt(a) + stroke.widthAt(b)) / 2 * size.width;
      paint.strokeWidth = math.max(0.7, width);
      canvas.drawLine(
        Offset(a.x * size.width, a.y * size.height),
        Offset(b.x * size.width, b.y * size.height),
        paint,
      );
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
        ..color = const Color(0xFF3B82F6)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.4,
    );
  }
}

Color get inkColor => _inkColor;

const Color inkOnPaper = SlopColors.ink;
