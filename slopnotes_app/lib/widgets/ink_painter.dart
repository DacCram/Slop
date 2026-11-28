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
  }) : super(repaint: ink);

  final InkDocument ink;
  final int pageIndex;
  final int revision;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    for (final stroke in ink.strokesForPage(pageIndex)) {
      _paintStroke(canvas, size, stroke);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CommittedInkPainter oldDelegate) {
    return oldDelegate.pageIndex != pageIndex || oldDelegate.revision != revision;
  }
}

class ActiveInkPainter extends CustomPainter {
  ActiveInkPainter({required this.ink, required this.pageIndex})
    : super(repaint: ink.activeListenable);

  final InkDocument ink;
  final int pageIndex;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = ink.activeStroke;
    if (stroke == null || stroke.pageIndex != pageIndex) {
      return;
    }
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    _paintStroke(canvas, size, stroke);
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant ActiveInkPainter oldDelegate) {
    return oldDelegate.pageIndex != pageIndex;
  }
}

void _paintStroke(Canvas canvas, Size size, InkStroke stroke) {
  final points = stroke.points;
  if (points.isEmpty) {
    return;
  }

  final paint = Paint()
    ..color = _inkColor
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
    return;
  }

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

/// A small, fixed-position legend is drawn by the chrome, not by the page.
/// Keeping this constant here makes the ink colour easy to audit.
Color get inkColor => _inkColor;

// The palette is imported to keep this file visually tied to the app theme;
// the ink itself intentionally stays a near-black graphite rather than a
// UI accent.
const Color inkOnPaper = SlopColors.ink;
