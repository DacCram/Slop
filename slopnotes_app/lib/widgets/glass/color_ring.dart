import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';
import 'glass_pressable.dart';

/// Radial ring of colour circles laid out around a centre point: the pen
/// colour picker that opens around the colour orb in the tool rail.
///
/// The widget is a square of [diameterFor] size whose centre is the ring
/// centre, so position it with its centre on the orb's centre (e.g. in an
/// Overlay: `left = orbCenter.dx - diameter / 2`). Use [sweepAngle] < 2*pi
/// for a partial arc when the orb sits against a screen edge.
class ColorRing extends StatelessWidget {
  const ColorRing({
    super.key,
    required this.tokens,
    required this.colors,
    required this.selected,
    required this.onSelected,
    this.radius = 64,
    this.swatchSize = 36,
    this.startAngle = -math.pi / 2,
    this.sweepAngle = 2 * math.pi,
    this.center,
    this.customSlot,
    this.labels,
    this.showTrack = true,
    this.minTapTarget,
  });

  final SlopTokens tokens;
  final List<Color> colors;

  /// Currently selected colour (compared by RGB); null selects nothing.
  final Color? selected;
  final ValueChanged<Color> onSelected;

  /// Distance from the centre to each swatch centre.
  final double radius;
  final double swatchSize;

  /// Angle of the first swatch (radians, 0 = right, -pi/2 = top).
  final double startAngle;

  /// Angle covered by the swatches. 2*pi = full ring.
  final double sweepAngle;

  /// Widget drawn at the centre (e.g. a size preview or the orb itself).
  final Widget? center;

  /// Extra circle placed after the colours (use [CustomColorSwatch]).
  final Widget? customSlot;

  /// Screen-reader names per colour (falls back to the hex value).
  final List<String>? labels;

  /// Draw a glass band behind the swatches.
  final bool showTrack;

  /// Minimum hit size per swatch; null = 44 on touch.
  final double? minTapTarget;

  static const double _trackPad = 8;

  /// Total square size needed for a ring with these dimensions.
  static double diameterFor({double radius = 64, double swatchSize = 36}) =>
      2 * (radius + swatchSize / 2 + _trackPad) +
      math.max(0, GlassMetrics.minTouchTarget - swatchSize);

  /// Swatch centre offsets relative to the ring centre.
  static List<Offset> slotOffsets({
    required int count,
    required double radius,
    double startAngle = -math.pi / 2,
    double sweepAngle = 2 * math.pi,
  }) {
    if (count <= 0) return const <Offset>[];
    final full = sweepAngle >= 2 * math.pi - 1e-6;
    final step = count == 1
        ? 0.0
        : (full ? sweepAngle / count : sweepAngle / (count - 1));
    return <Offset>[
      for (var i = 0; i < count; i++)
        Offset(
          radius * math.cos(startAngle + step * i),
          radius * math.sin(startAngle + step * i),
        ),
    ];
  }

  static bool _sameColor(Color a, Color? b) =>
      b != null && (a.toARGB32() & 0xFFFFFF) == (b.toARGB32() & 0xFFFFFF);

  @override
  Widget build(BuildContext context) {
    final count = colors.length + (customSlot != null ? 1 : 0);
    final offsets = slotOffsets(
      count: count,
      radius: radius,
      startAngle: startAngle,
      sweepAngle: sweepAngle,
    );
    final hit = math.max(
      swatchSize,
      minTapTarget ?? GlassMetrics.minTapTargetFor(context),
    );
    final diameter = diameterFor(radius: radius, swatchSize: swatchSize);
    final c = diameter / 2;
    final full = sweepAngle >= 2 * math.pi - 1e-6;
    final halfStep = count <= 1
        ? 0.3
        : (full ? 0.0 : sweepAngle / (count - 1) / 2);

    return SizedBox.square(
      dimension: diameter,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          if (showTrack && count > 0)
            Positioned.fill(
              child: IgnorePointer(
                child: _RingTrack(
                  tokens: tokens,
                  inner: radius - swatchSize / 2 - _trackPad,
                  outer: radius + swatchSize / 2 + _trackPad,
                  startAngle: startAngle - halfStep,
                  sweepAngle: full ? 2 * math.pi : sweepAngle + 2 * halfStep,
                ),
              ),
            ),
          if (center != null)
            Positioned.fill(child: Center(child: center)),
          for (var i = 0; i < colors.length; i++)
            Positioned(
              left: c + offsets[i].dx - hit / 2,
              top: c + offsets[i].dy - hit / 2,
              width: hit,
              height: hit,
              child: _Swatch(
                key: ValueKey<String>('color-ring-swatch-$i'),
                tokens: tokens,
                color: colors[i],
                size: swatchSize,
                selected: _sameColor(colors[i], selected),
                label: (labels != null && i < labels!.length)
                    ? labels![i]
                    : colorToHex(colors[i]),
                onTap: () => onSelected(colors[i]),
              ),
            ),
          if (customSlot != null)
            Positioned(
              left: c + offsets.last.dx - hit / 2,
              top: c + offsets.last.dy - hit / 2,
              width: hit,
              height: hit,
              child: Center(
                child: KeyedSubtree(
                  key: const ValueKey<String>('color-ring-custom'),
                  child: customSlot!,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Swatch extends StatelessWidget {
  const _Swatch({
    super.key,
    required this.tokens,
    required this.color,
    required this.size,
    required this.selected,
    required this.label,
    required this.onTap,
  });

  final SlopTokens tokens;
  final Color color;
  final double size;
  final bool selected;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      onPressed: onTap,
      semanticLabel: label,
      selected: selected,
      builder: (context, state) => Center(
        child: ColorSwatchCircle(
          tokens: tokens,
          color: color,
          size: size,
          selected: selected,
          focused: state.focused,
        ),
      ),
    );
  }
}

/// A single colour circle with the selected ring (2px ink-blue ring with a
/// paper-coloured gap). Reusable outside the ring (size presets, palettes).
class ColorSwatchCircle extends StatelessWidget {
  const ColorSwatchCircle({
    super.key,
    required this.tokens,
    required this.color,
    this.size = 36,
    this.selected = false,
    this.focused = false,
  });

  final SlopTokens tokens;
  final Color color;
  final double size;
  final bool selected;
  final bool focused;

  @override
  Widget build(BuildContext context) {
    final ring = selected || focused;
    return Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(ring ? 3 : 0),
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: ring ? tokens.paper : null,
        border: ring ? Border.all(color: tokens.accent, width: 2) : null,
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          // A swatch close to the surface tone (black on the dark theme,
          // white on the light one) gets a visible outline.
          border: Border.all(
            color: (color.computeLuminance() -
                            tokens.paper.computeLuminance())
                        .abs() <
                    0.18
                ? tokens.textSubtle
                : tokens.glassBorderStrong,
          ),
        ),
      ),
    );
  }
}

/// Rainbow circle for "custom colour". Shows [color] in its centre when a
/// custom colour is active, otherwise a plus glyph.
class CustomColorSwatch extends StatelessWidget {
  const CustomColorSwatch({
    super.key,
    required this.tokens,
    required this.onPressed,
    this.color,
    this.selected = false,
    this.size = 36,
    this.tooltip = 'Custom colour',
  });

  final SlopTokens tokens;
  final VoidCallback? onPressed;
  final Color? color;
  final bool selected;
  final double size;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      onPressed: onPressed,
      tooltip: tooltip,
      selected: selected,
      builder: (context, state) => Container(
        width: size,
        height: size,
        padding: const EdgeInsets.all(2.5),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: selected || state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
          gradient: const SweepGradient(
            colors: <Color>[
              Color(0xFFFF4D4D),
              Color(0xFFFFC23D),
              Color(0xFF6EE36E),
              Color(0xFF3DD5FF),
              Color(0xFF5B6CFF),
              Color(0xFFE05BFF),
              Color(0xFFFF4D4D),
            ],
          ),
        ),
        child: Container(
          margin: const EdgeInsets.all(3),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: color ?? tokens.paper,
          ),
          alignment: Alignment.center,
          child: color == null
              ? Icon(Icons.add_rounded, size: size * 0.42, color: tokens.text)
              : null,
        ),
      ),
    );
  }
}

class _RingTrack extends StatelessWidget {
  const _RingTrack({
    required this.tokens,
    required this.inner,
    required this.outer,
    required this.startAngle,
    required this.sweepAngle,
  });

  final SlopTokens tokens;
  final double inner;
  final double outer;
  final double startAngle;
  final double sweepAngle;

  @override
  Widget build(BuildContext context) {
    final sigma = GlassMetrics.clampBlur(tokens.blurSigmaStrong);
    final clipper = _BandClipper(
      inner: inner,
      outer: outer,
      startAngle: startAngle,
      sweepAngle: sweepAngle,
    );
    return CustomPaint(
      painter: _BandShadowPainter(clipper: clipper, color: tokens.glassShadowColor),
      foregroundPainter: _BandBorderPainter(
        clipper: clipper,
        border: tokens.glassBorderStrong,
      ),
      child: ClipPath(
        clipper: clipper,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
          child: ColoredBox(color: tokens.glassStrong),
        ),
      ),
    );
  }
}

class _BandClipper extends CustomClipper<Path> {
  const _BandClipper({
    required this.inner,
    required this.outer,
    required this.startAngle,
    required this.sweepAngle,
  });

  final double inner;
  final double outer;
  final double startAngle;
  final double sweepAngle;

  @override
  Path getClip(Size size) {
    final c = size.center(Offset.zero);
    final outerRect = Rect.fromCircle(center: c, radius: outer);
    final innerRect = Rect.fromCircle(center: c, radius: math.max(0, inner));
    if (sweepAngle >= 2 * math.pi - 1e-6) {
      return Path()
        ..fillType = PathFillType.evenOdd
        ..addOval(outerRect)
        ..addOval(innerRect);
    }
    final capR = (outer - inner) / 2;
    final end = startAngle + sweepAngle;
    final band = Path()
      ..arcTo(outerRect, startAngle, sweepAngle, true)
      ..arcToPoint(
        c + Offset(inner * math.cos(end), inner * math.sin(end)),
        radius: Radius.circular(capR),
      )
      ..arcTo(innerRect, end, -sweepAngle, false)
      ..arcToPoint(
        c + Offset(outer * math.cos(startAngle), outer * math.sin(startAngle)),
        radius: Radius.circular(capR),
      )
      ..close();
    return band;
  }

  @override
  bool shouldReclip(covariant _BandClipper old) =>
      old.inner != inner ||
      old.outer != outer ||
      old.startAngle != startAngle ||
      old.sweepAngle != sweepAngle;
}

class _BandShadowPainter extends CustomPainter {
  const _BandShadowPainter({required this.clipper, required this.color});

  final _BandClipper clipper;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final path = clipper.getClip(size).shift(const Offset(0, 6));
    canvas.drawPath(
      path,
      Paint()
        ..color = color
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 12),
    );
  }

  @override
  bool shouldRepaint(covariant _BandShadowPainter old) =>
      old.color != color || old.clipper.shouldReclip(clipper);
}

class _BandBorderPainter extends CustomPainter {
  const _BandBorderPainter({required this.clipper, required this.border});

  final _BandClipper clipper;
  final Color border;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawPath(
      clipper.getClip(size),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = border,
    );
  }

  @override
  bool shouldRepaint(covariant _BandBorderPainter old) =>
      old.border != border || old.clipper.shouldReclip(clipper);
}
