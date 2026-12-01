import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

/// A hand-drawn ink underline that writes itself once when it mounts.
class InkUnderline extends StatefulWidget {
  const InkUnderline({
    super.key,
    required this.color,
    this.height = 14,
  });

  final Color color;
  final double height;

  @override
  State<InkUnderline> createState() => _InkUnderlineState();
}

class _InkUnderlineState extends State<InkUnderline>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 700),
    )..forward();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduceMotion = MediaQuery.maybeOf(context)?.disableAnimations ?? false;
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, _) {
        return CustomPaint(
          size: Size(double.infinity, widget.height),
          painter: _InkUnderlinePainter(
            color: widget.color,
            progress: reduceMotion ? 1.0 : Curves.easeOutCubic.transform(_ctrl.value),
          ),
        );
      },
    );
  }
}

class _InkUnderlinePainter extends CustomPainter {
  _InkUnderlinePainter({
    required this.color,
    required this.progress,
  });

  final Color color;
  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.width <= 0 || size.height <= 0 || progress <= 0) return;
    final sx = size.width / 220.0;
    final sy = size.height / 14.0;

    final mainPath = Path()
      ..moveTo(3 * sx, 9.5 * sy)
      ..cubicTo(28 * sx, 5 * sy, 52 * sx, 4.2 * sy, 78 * sx, 6.1 * sy)
      ..cubicTo(105 * sx, 8.0 * sy, 127 * sx, 10.7 * sy, 154 * sx, 8.5 * sy)
      ..cubicTo(176 * sx, 6.7 * sy, 194 * sx, 5.1 * sy, 217 * sx, 7.3 * sy);

    final flickPath = Path()
      ..moveTo(120 * sx, 11.2 * sy)
      ..cubicTo(140 * sx, 9.8 * sy, 164 * sx, 9.3 * sy, 194 * sx, 10.8 * sy);

    final mainPaint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3.0
      ..strokeCap = StrokeCap.round;

    final flickPaint = Paint()
      ..color = color.withValues(alpha: 0.45)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0
      ..strokeCap = StrokeCap.round;

    if (progress >= 0.999) {
      canvas.drawPath(mainPath, mainPaint);
      canvas.drawPath(flickPath, flickPaint);
      return;
    }

    for (final metric in mainPath.computeMetrics()) {
      final sub = metric.extractPath(0, metric.length * progress);
      canvas.drawPath(sub, mainPaint);
    }
    if (progress > 0.45) {
      final flickT = ((progress - 0.45) / 0.55).clamp(0.0, 1.0);
      for (final metric in flickPath.computeMetrics()) {
        final sub = metric.extractPath(0, metric.length * flickT);
        canvas.drawPath(sub, flickPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _InkUnderlinePainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.progress != progress;
}

@immutable
class InkTrailDay {
  const InkTrailDay({
    required this.date,
    required this.label,
    required this.count,
    required this.ratio,
    required this.isToday,
  });

  final String date;
  final String label;
  final int count;
  final double ratio;
  final bool isToday;
}

/// Fourteen days of writing drawn as a single Catmull-Rom spline ink trail.
/// Days with edits get a dot; today gets a highlighted ink drop.
class InkTrail extends StatelessWidget {
  const InkTrail({
    super.key,
    required this.days,
    required this.tokens,
    this.height = 56,
  });

  final List<InkTrailDay> days;
  final SlopTokens tokens;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Writing activity over the last 14 days',
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: CustomPaint(
          painter: _InkTrailPainter(
            days: days,
            accent: tokens.accent,
            surface: tokens.surfaceRaised,
          ),
        ),
      ),
    );
  }
}

class _InkTrailPainter extends CustomPainter {
  _InkTrailPainter({
    required this.days,
    required this.accent,
    required this.surface,
  });

  final List<InkTrailDay> days;
  final Color accent;
  final Color surface;

  @override
  void paint(Canvas canvas, Size size) {
    if (days.isEmpty || size.width <= 0 || size.height <= 0) return;

    const topPad = 8.0;
    final bottomPad = size.height - 8.0;
    final n = math.max(1, days.length - 1);

    final pts = <Offset>[
      for (var i = 0; i < days.length; i++)
        Offset(
          (i / n) * size.width,
          bottomPad -
              (days[i].count > 0 ? days[i].ratio : 0.04) * (bottomPad - topPad),
        ),
    ];

    final line = Path()..moveTo(pts.first.dx, pts.first.dy);
    for (var i = 0; i < pts.length - 1; i++) {
      final p0 = pts[math.max(0, i - 1)];
      final p1 = pts[i];
      final p2 = pts[i + 1];
      final p3 = pts[math.min(pts.length - 1, i + 2)];
      final c1 = Offset(
        p1.dx + (p2.dx - p0.dx) / 6,
        p1.dy + (p2.dy - p0.dy) / 6,
      );
      final c2 = Offset(
        p2.dx - (p3.dx - p1.dx) / 6,
        p2.dy - (p3.dy - p1.dy) / 6,
      );
      line.cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, p2.dx, p2.dy);
    }

    final area = Path.from(line)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();

    canvas.drawPath(
      area,
      Paint()
        ..shader = ui.Gradient.linear(
          Offset.zero,
          Offset(0, size.height),
          <Color>[
            accent.withValues(alpha: 0.28),
            accent.withValues(alpha: 0.0),
          ],
        ),
    );

    canvas.drawPath(
      line,
      Paint()
        ..color = accent
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.2
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );

    for (var i = 0; i < days.length; i++) {
      final d = days[i];
      if (d.count <= 0 && !d.isToday) continue;
      final pt = pts[i];
      if (d.isToday) {
        canvas.drawCircle(
          pt,
          7.0,
          Paint()..color = accent.withValues(alpha: 0.20),
        );
        canvas.drawCircle(pt, 4.2, Paint()..color = accent);
        canvas.drawCircle(
          pt,
          1.6,
          Paint()..color = surface,
        );
      } else {
        canvas.drawCircle(pt, 3.2, Paint()..color = accent);
        canvas.drawCircle(
          pt,
          1.4,
          Paint()..color = surface,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _InkTrailPainter oldDelegate) =>
      oldDelegate.days != days ||
      oldDelegate.accent != accent ||
      oldDelegate.surface != surface;
}
