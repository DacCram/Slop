import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

/// A hand-drawn ink underline. By default it writes itself once when it
/// mounts; pass `animate: false` to draw it finished straight away (the
/// glass redesign keeps motion for answers to the user only).
class InkUnderline extends StatefulWidget {
  const InkUnderline({
    super.key,
    required this.color,
    this.height = 14,
    this.animate = true,
  });

  final Color color;
  final double height;

  /// When false the stroke is drawn complete with no entrance animation.
  final bool animate;

  @override
  State<InkUnderline> createState() => _InkUnderlineState();
}

class _InkUnderlineState extends State<InkUnderline>
    with SingleTickerProviderStateMixin {
  static const int _totalMs = 1520;
  static const int _mainDelayMs = 180;
  static const int _mainDurationMs = 1100;
  static const int _flickDelayMs = 1000;
  static const int _flickDurationMs = 520;

  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: _totalMs),
    );
    if (widget.animate) {
      _ctrl.forward();
    } else {
      _ctrl.value = 1.0;
    }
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
        final double mainT;
        final double flickT;
        if (reduceMotion || !widget.animate) {
          mainT = 1.0;
          flickT = 1.0;
        } else {
          const curve = Cubic(0.65, 0.0, 0.35, 1.0);
          final elapsedMs = _ctrl.value * _totalMs;
          final rawMain =
              ((elapsedMs - _mainDelayMs) / _mainDurationMs).clamp(0.0, 1.0);
          final rawFlick =
              ((elapsedMs - _flickDelayMs) / _flickDurationMs).clamp(0.0, 1.0);
          mainT = curve.transform(rawMain);
          flickT = curve.transform(rawFlick);
        }
        return CustomPaint(
          size: Size(double.infinity, widget.height),
          painter: _InkUnderlinePainter(
            color: widget.color,
            mainProgress: mainT,
            flickProgress: flickT,
          ),
        );
      },
    );
  }
}

class _InkUnderlinePainter extends CustomPainter {
  _InkUnderlinePainter({
    required this.color,
    required this.mainProgress,
    required this.flickProgress,
  });

  final Color color;
  final double mainProgress;
  final double flickProgress;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.width <= 0 || size.height <= 0 || mainProgress <= 0) return;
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
      ..strokeWidth = 3.2
      ..strokeCap = StrokeCap.round;

    final flickPaint = Paint()
      ..color = color.withValues(alpha: 0.45)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0
      ..strokeCap = StrokeCap.round;

    if (mainProgress >= 0.999) {
      canvas.drawPath(mainPath, mainPaint);
    } else {
      for (final metric in mainPath.computeMetrics()) {
        final sub = metric.extractPath(0, metric.length * mainProgress);
        canvas.drawPath(sub, mainPaint);
      }
    }

    if (flickProgress > 0) {
      if (flickProgress >= 0.999) {
        canvas.drawPath(flickPath, flickPaint);
      } else {
        for (final metric in flickPath.computeMetrics()) {
          final sub = metric.extractPath(0, metric.length * flickProgress);
          canvas.drawPath(sub, flickPaint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _InkUnderlinePainter oldDelegate) =>
      oldDelegate.color != color ||
      oldDelegate.mainProgress != mainProgress ||
      oldDelegate.flickProgress != flickProgress;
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

@immutable
class SlopFolioSectionTab {
  const SlopFolioSectionTab({
    required this.label,
    required this.color,
    this.onTap,
  });

  final String label;
  final Color color;
  final VoidCallback? onTap;
}

/// Sculpted Liquid Glass Folio vessel matching `.sn-folio` + `.sn-folio-spine`
/// + `.sn-index-tabs` in `ca6c104:notes.css` & `deskSurfaces.css`.
class SlopFolio extends StatelessWidget {
  const SlopFolio({
    super.key,
    required this.tokens,
    required this.child,
    this.spineColor,
    this.spineWidth = 7.0,
    this.borderRadius = 28.0,
    this.padding = const EdgeInsets.all(14),
    this.sectionTabs = const <SlopFolioSectionTab>[],
    this.onTap,
    this.enableBlur = false,
  });

  final SlopTokens tokens;
  final Widget child;
  final Color? spineColor;
  final double spineWidth;
  final double borderRadius;
  final EdgeInsetsGeometry padding;
  final List<SlopFolioSectionTab> sectionTabs;
  final VoidCallback? onTap;
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    final effectiveSpine = spineColor ?? tokens.accent;
    final body = SlopGlassSurface(
      tokens: tokens,
      borderRadius: borderRadius,
      padding: EdgeInsets.zero,
      enableBlur: enableBlur,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 14, 0, 14),
              child: Container(
                width: spineWidth,
                decoration: BoxDecoration(
                  color: effectiveSpine,
                  borderRadius: BorderRadius.circular(999),
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: const <double>[0.0, 0.35, 1.0],
                    colors: <Color>[
                      Color.alphaBlend(
                        Colors.white.withValues(alpha: 0.34),
                        effectiveSpine,
                      ),
                      Color.alphaBlend(
                        Colors.white.withValues(alpha: 0.06),
                        effectiveSpine,
                      ),
                      Color.alphaBlend(
                        Colors.black.withValues(alpha: 0.16),
                        effectiveSpine,
                      ),
                    ],
                  ),
                ),
              ),
            ),
            Expanded(
              child: Padding(
                padding: padding,
                child: child,
              ),
            ),
          ],
        ),
      ),
    );

    final interactive = onTap == null
        ? body
        : Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: onTap,
              borderRadius: BorderRadius.circular(borderRadius),
              child: body,
            ),
          );

    if (sectionTabs.isEmpty) return interactive;

    final visibleTabs = math.min(sectionTabs.length, 4);
    final minStackHeight =
        26.0 + visibleTabs * 22.0 + (visibleTabs - 1) * 5.0 + 8.0;

    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.only(right: 11),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: minStackHeight),
            child: interactive,
          ),
        ),
        Positioned(
          top: 26,
          right: 0,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              for (var i = 0; i < visibleTabs; i++)
                Padding(
                  padding: EdgeInsets.only(
                    bottom: i < visibleTabs - 1 ? 5.0 : 0.0,
                  ),
                  child: Tooltip(
                    message: sectionTabs[i].label,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: sectionTabs[i].onTap,
                      child: Container(
                        width: 11,
                        height: 22,
                        decoration: BoxDecoration(
                          color: sectionTabs[i].color,
                          borderRadius: const BorderRadius.horizontal(
                            right: Radius.circular(9),
                          ),
                          boxShadow: <BoxShadow>[
                            BoxShadow(
                              color: Colors.black.withValues(alpha: 0.25),
                              blurRadius: 6,
                              offset: const Offset(2, 2),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A sheet of ruled paper lying on the desk: opaque paper, faint ruling, a
/// soft margin line and one ambient shadow. Content, not chrome, so no glass.
class RuledSheet extends StatelessWidget {
  const RuledSheet({
    super.key,
    required this.tokens,
    this.width = 140,
    this.height = 176,
    this.radius = 16,
    this.lineGap = 16,
    this.showMargin = true,
    this.child,
  });

  final SlopTokens tokens;
  final double width;
  final double height;
  final double radius;
  final double lineGap;
  final bool showMargin;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: tokens.glassBorder),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadow,
            blurRadius: 24,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: CustomPaint(
          painter: _RuledSheetPainter(
            line: tokens.text.withValues(alpha: tokens.isDark ? 0.10 : 0.07),
            margin: tokens.accent.withValues(alpha: 0.22),
            gap: lineGap,
            showMargin: showMargin,
          ),
          child: child == null ? null : Center(child: child),
        ),
      ),
    );
  }
}

class _RuledSheetPainter extends CustomPainter {
  _RuledSheetPainter({
    required this.line,
    required this.margin,
    required this.gap,
    required this.showMargin,
  });

  final Color line;
  final Color margin;
  final double gap;
  final bool showMargin;

  @override
  void paint(Canvas canvas, Size size) {
    if (gap <= 0) return;
    final rule = Paint()
      ..color = line
      ..strokeWidth = 1;
    for (var y = gap * 1.75; y < size.height - gap * 0.5; y += gap) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), rule);
    }
    if (showMargin) {
      final x = math.min(28.0, size.width * 0.2);
      canvas.drawLine(
        Offset(x, 0),
        Offset(x, size.height),
        Paint()
          ..color = margin
          ..strokeWidth = 1,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _RuledSheetPainter oldDelegate) =>
      oldDelegate.line != line ||
      oldDelegate.margin != margin ||
      oldDelegate.gap != gap ||
      oldDelegate.showMargin != showMargin;
}
