import 'dart:ui' show ImageFilter;

import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';

/// Liquid glass panel: backdrop blur (sigma 18-24) clipped to the shape, a
/// translucent fill, a 1px inner highlight on the top edge, a hairline border
/// and one soft ambient shadow. Use only for chrome; content stays opaque.
class GlassSurface extends StatelessWidget {
  const GlassSurface({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = GlassMetrics.sheetRadius,
    this.borderRadius,
    this.circle = false,
    this.strong = false,
    this.blur = true,
    this.fill,
    this.borderColor,
    this.shadow = true,
    this.highlight = true,
    this.width,
    this.height,
  });

  final SlopTokens tokens;
  final Widget child;
  final EdgeInsetsGeometry padding;

  /// Corner radius (ignored when [borderRadius] or [circle] is set).
  final double radius;
  final BorderRadius? borderRadius;

  /// Paint as a circle instead of a rounded rectangle.
  final bool circle;

  /// Denser fill and stronger border (modals, drawers, popovers).
  final bool strong;

  /// Backdrop blur. Turn off for very many small surfaces in a scroll list.
  final bool blur;
  final Color? fill;
  final Color? borderColor;
  final bool shadow;

  /// 1px top inner highlight.
  final bool highlight;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    final br = circle ? null : (borderRadius ?? BorderRadius.circular(radius));
    final f = fill ?? (strong ? tokens.glassStrong : tokens.glass);
    final b = borderColor ??
        (strong ? tokens.glassBorderStrong : tokens.glassBorder);
    final sigma = GlassMetrics.clampBlur(
      strong ? tokens.blurSigmaStrong : tokens.blurSigma,
    );

    Widget content = DecoratedBox(
      decoration: BoxDecoration(
        color: f,
        shape: circle ? BoxShape.circle : BoxShape.rectangle,
        borderRadius: br,
        border: Border.all(color: b, width: 1),
      ),
      child: Padding(padding: padding, child: child),
    );
    if (highlight) {
      content = CustomPaint(
        foregroundPainter: GlassHighlightPainter(
          color: tokens.glassTopHighlight,
          borderRadius: br,
          circle: circle,
        ),
        child: content,
      );
    }
    if (blur) {
      content = BackdropFilter(
        filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
        child: content,
      );
    }
    content = circle
        ? ClipOval(child: content)
        : ClipRRect(borderRadius: br!, child: content);

    if (shadow) {
      content = DecoratedBox(
        decoration: BoxDecoration(
          shape: circle ? BoxShape.circle : BoxShape.rectangle,
          borderRadius: br,
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadowColor,
              blurRadius: strong ? 32 : 24,
              spreadRadius: -4,
              offset: const Offset(0, 10),
            ),
          ],
        ),
        child: content,
      );
    }
    if (width != null || height != null) {
      content = SizedBox(width: width, height: height, child: content);
    }
    return content;
  }
}

/// Large glass sheet for drawers, dialogs and panels: a strong [GlassSurface]
/// (radius 30, padding 20) with a transparent [Material] so ListTiles and
/// InkWells inside paint correctly, and the token text colour as default.
class GlassSheet extends StatelessWidget {
  const GlassSheet({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.radius = GlassMetrics.sheetRadius,
    this.borderRadius,
    this.blur = true,
    this.width,
    this.height,
  });

  final SlopTokens tokens;
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final BorderRadius? borderRadius;
  final bool blur;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    return GlassSurface(
      tokens: tokens,
      strong: true,
      radius: radius,
      borderRadius: borderRadius,
      padding: padding,
      blur: blur,
      width: width,
      height: height,
      child: Material(
        type: MaterialType.transparency,
        child: IconTheme.merge(
          data: IconThemeData(color: tokens.text),
          child: DefaultTextStyle.merge(
            style: TextStyle(color: tokens.text),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// Paints the 1px liquid-glass highlight along the top inner edge, fading out
/// over the first ~18px.
class GlassHighlightPainter extends CustomPainter {
  const GlassHighlightPainter({
    required this.color,
    this.borderRadius,
    this.circle = false,
  });

  final Color color;
  final BorderRadius? borderRadius;
  final bool circle;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty || color.a == 0) return;
    final bounds = Offset.zero & size;
    final rect = bounds.deflate(0.75);
    final fadeStop = (18 / size.height).clamp(0.08, 1.0);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: <Color>[color, color.withValues(alpha: 0)],
        stops: <double>[0, fadeStop],
      ).createShader(bounds);
    if (circle) {
      canvas.drawOval(rect, paint);
    } else {
      final br = borderRadius ?? BorderRadius.zero;
      canvas.drawRRect(br.toRRect(rect), paint);
    }
  }

  @override
  bool shouldRepaint(covariant GlassHighlightPainter old) =>
      old.color != color ||
      old.borderRadius != borderRadius ||
      old.circle != circle;
}
