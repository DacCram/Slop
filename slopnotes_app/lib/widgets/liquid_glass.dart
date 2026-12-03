import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Desk background behind glass chrome: the token desk gradient (desk mist
/// for the Ink look, flat [SlopTokens.bg] for legacy modes) plus three soft
/// radial blooms matching `.lg-desk-bg`.
class SlopDeskBackground extends StatelessWidget {
  const SlopDeskBackground({
    super.key,
    required this.tokens,
    required this.child,
  });

  final SlopTokens tokens;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: tokens.bg,
              gradient: tokens.deskTop == tokens.deskBottom
                  ? null
                  : tokens.deskGradient,
            ),
          ),
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(-0.56, -1.05),
                  radius: 1.25,
                  colors: <Color>[
                    tokens.bgBloom,
                    // Fade to the same colour, not transparent black (CSS-style)
                    tokens.bgBloom.withValues(alpha: 0),
                  ],
                  stops: const <double>[0.0, 0.65],
                ),
              ),
            ),
          ),
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0.76, -0.76),
                  radius: 1.0,
                  colors: <Color>[
                    tokens.accentSoft,
                    // Fade to the same colour, not transparent black (CSS-style)
                    tokens.accentSoft.withValues(alpha: 0),
                  ],
                  stops: const <double>[0.0, 0.58],
                ),
              ),
            ),
          ),
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0.0, 1.0),
                  radius: 1.25,
                  colors: <Color>[
                    tokens.bgEdge,
                    // Fade to the same colour, not transparent black (CSS-style)
                    tokens.bgEdge.withValues(alpha: 0),
                  ],
                  stops: const <double>[0.0, 0.72],
                ),
              ),
            ),
          ),
        ),
        child,
      ],
    );
  }
}

/// Architectural 24px micro-dot studio backdrop matching `.lg-canvas-bg`.
class SlopCanvasBackground extends StatelessWidget {
  const SlopCanvasBackground({
    super.key,
    required this.tokens,
    required this.child,
    this.dotSpacing = 24.0,
    this.dotRadius = 1.0,
  });

  final SlopTokens tokens;
  final Widget child;
  final double dotSpacing;
  final double dotRadius;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: <Widget>[
        Positioned.fill(
          child: IgnorePointer(
            child: RepaintBoundary(
              child: CustomPaint(
                painter: _CanvasDotMatrixPainter(
                  backgroundColor: tokens.bgCanvas,
                  dotColor: tokens.borderStrong,
                  spacing: dotSpacing,
                  radius: dotRadius,
                ),
              ),
            ),
          ),
        ),
        child,
      ],
    );
  }
}

class _CanvasDotMatrixPainter extends CustomPainter {
  const _CanvasDotMatrixPainter({
    required this.backgroundColor,
    required this.dotColor,
    required this.spacing,
    required this.radius,
  });

  final Color backgroundColor;
  final Color dotColor;
  final double spacing;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(
      Offset.zero & size,
      Paint()..color = backgroundColor,
    );
    if (spacing <= 0 || size.width <= 0 || size.height <= 0) return;
    final dotPaint = Paint()..color = dotColor;
    final half = spacing / 2.0;
    for (var y = half; y < size.height; y += spacing) {
      for (var x = half; x < size.width; x += spacing) {
        canvas.drawCircle(Offset(x, y), radius, dotPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _CanvasDotMatrixPainter oldDelegate) =>
      oldDelegate.backgroundColor != backgroundColor ||
      oldDelegate.dotColor != dotColor ||
      oldDelegate.spacing != spacing ||
      oldDelegate.radius != radius;
}

/// Liquid glass vessel (legacy API). Renders with the "ink on glass"
/// treatment: clamped backdrop blur, translucent fill, 1px top highlight,
/// hairline border and one soft ambient shadow. Prefer [GlassSurface] /
/// [GlassSheet] in new code.
class SlopGlassSurface extends StatelessWidget {
  const SlopGlassSurface({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.borderRadius = 28,
    this.strong = false,
    this.borderColor,
    this.color,
    this.enableBlur = true,
  });

  final SlopTokens tokens;
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double borderRadius;
  final bool strong;
  final Color? borderColor;
  final Color? color;
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    return GlassSurface(
      tokens: tokens,
      padding: padding,
      radius: borderRadius,
      strong: strong,
      borderColor: borderColor,
      fill: color,
      blur: enableBlur,
      child: child,
    );
  }
}

/// Backwards-compatible alias for [SlopGlassSurface].
class SlopGlassCard extends SlopGlassSurface {
  const SlopGlassCard({
    super.key,
    required super.tokens,
    required super.child,
    super.padding,
    super.borderRadius,
    super.strong,
    super.borderColor,
    super.color,
    super.enableBlur,
  });
}

/// Capsule-shaped glass bar for floating docks and top bars.
class SlopGlassPill extends StatelessWidget {
  const SlopGlassPill({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
    this.strong = true,
  });

  final SlopTokens tokens;
  final Widget child;
  final EdgeInsetsGeometry padding;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    return GlassSurface(
      tokens: tokens,
      strong: strong,
      radius: 999,
      padding: padding,
      child: child,
    );
  }
}

/// Circular glass orb button (legacy API), rendered by [GlassOrb]. Keeps its
/// visual size as its hit area so existing layouts do not shift; new code
/// should use [GlassOrb] directly (44px touch targets).
class SlopOrbButton extends StatelessWidget {
  const SlopOrbButton({
    super.key,
    required this.tokens,
    required this.icon,
    required this.onTap,
    this.tooltip,
    this.size = 38,
    this.active = false,
    this.activeColor,
    this.iconColor,
    this.useAccentFill = false,
    this.badgeCount = 0,
    this.enableBlur = false,
    this.iconBuilder,
    this.overlay,
    this.disabledOpacity = 1.0,
  });

  final SlopTokens tokens;
  final IconData icon;

  /// Custom glyph painter (used where Material has no matching icon, e.g. the
  /// website's lucide Eraser). Receives the resolved foreground colour/size.
  final Widget Function(Color color, double size)? iconBuilder;

  /// Optional decoration painted on top of the orb (e.g. the pen colour dot).
  final Widget? overlay;

  /// Opacity applied when [onTap] is null (website `disabled:opacity-35`).
  final double disabledOpacity;
  final VoidCallback? onTap;
  final String? tooltip;
  final double size;
  final bool active;
  final Color? activeColor;
  final Color? iconColor;
  final bool useAccentFill;
  final int badgeCount;
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    return GlassOrb(
      tokens: tokens,
      icon: icon,
      iconBuilder: iconBuilder,
      onPressed: onTap,
      tooltip: tooltip,
      size: size,
      active: active,
      activeStyle: useAccentFill
          ? GlassOrbActiveStyle.accent
          : GlassOrbActiveStyle.graphite,
      activeColor: activeColor,
      iconColor: iconColor,
      badgeCount: badgeCount,
      overlay: overlay,
      blur: enableBlur,
      disabledOpacity: disabledOpacity,
      minTapTarget: 0,
    );
  }
}

/// Liquid glass modal dialog wrapper (large-radius strong glass sheet).
class SlopGlassModal extends StatelessWidget {
  const SlopGlassModal({
    super.key,
    required this.tokens,
    required this.child,
    this.maxWidth = 460,
    this.padding = const EdgeInsets.all(24),
  });

  final SlopTokens tokens;
  final Widget child;
  final double maxWidth;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: GlassSheet(
          tokens: tokens,
          radius: 32,
          padding: padding,
          child: child,
        ),
      ),
    );
  }
}

/// Capsule text button (legacy API), rendered by [GlassCapsule]: primary is
/// ink blue (accent), secondary is glass.
class SlopGlassButton extends StatelessWidget {
  const SlopGlassButton({
    super.key,
    required this.tokens,
    required this.label,
    required this.onPressed,
    this.icon,
    this.primary = false,
    this.loading = false,
    this.expand = false,
    this.foreground,
    this.background,
    this.iconColor,
    this.accentIconOrb = false,
  });

  final SlopTokens tokens;
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool primary;
  final bool loading;
  final bool expand;

  /// Optional semantic overrides (e.g. `tokens.error` for destructive actions).
  final Color? foreground;
  final Color? background;

  /// Optional icon tint (website e.g. accent pencil on secondary buttons).
  final Color? iconColor;

  /// Website Quick Note CTA: icon inside a 24px accent orb (`pl-2.5`).
  final bool accentIconOrb;

  @override
  Widget build(BuildContext context) {
    return GlassCapsule(
      tokens: tokens,
      label: label,
      onPressed: onPressed,
      variant: primary
          ? GlassCapsuleVariant.primary
          : GlassCapsuleVariant.secondary,
      icon: icon,
      iconColor: iconColor,
      leadingAccentOrb: accentIconOrb,
      loading: loading,
      expand: expand,
      foreground: foreground,
      background: background,
      height: 38,
      fontSize: 12.5,
      minTapTarget: 0,
    );
  }
}

/// Capsule text input ensuring dark/light contrast (never white-on-white).
class SlopGlassTextField extends StatelessWidget {
  const SlopGlassTextField({
    super.key,
    required this.tokens,
    this.controller,
    this.hintText,
    this.autofocus = false,
    this.maxLength,
    this.obscureText = false,
    this.onChanged,
    this.onSubmitted,
    this.textStyle,
  });

  final SlopTokens tokens;
  final TextEditingController? controller;
  final String? hintText;
  final bool autofocus;
  final int? maxLength;
  final bool obscureText;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final TextStyle? textStyle;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      autofocus: autofocus,
      maxLength: maxLength,
      obscureText: obscureText,
      onChanged: onChanged,
      onSubmitted: onSubmitted,
      cursorColor: tokens.accent,
      style: textStyle ?? TextStyle(color: tokens.text, fontSize: 14),
      decoration: InputDecoration(
        counterText: '',
        hintText: hintText,
        hintStyle: TextStyle(color: tokens.textSubtle, fontSize: 13.5),
        filled: true,
        fillColor: tokens.surfaceSoft,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 18,
          vertical: 12,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: tokens.glassBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: tokens.glassBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: tokens.accent, width: 1.5),
        ),
      ),
    );
  }
}

@immutable
class SlopLiquidOption<T> {
  const SlopLiquidOption({
    required this.value,
    required this.label,
    this.icon,
    this.tooltip,
    this.accent = false,
  });

  final T value;
  final String label;
  final IconData? icon;
  final String? tooltip;
  final bool accent;
}

/// Segmented control (legacy API) rendered as a [BeadSelector]: a recessed
/// capsule track with a sliding glass bead marking the selected option
/// (ink-blue bead for options flagged `accent`).
class SlopLiquidSegmentedRow<T> extends StatelessWidget {
  const SlopLiquidSegmentedRow({
    super.key,
    required this.tokens,
    required this.options,
    required this.selectedValue,
    required this.onSelected,
    this.compact = false,
  });

  final SlopTokens tokens;
  final List<SlopLiquidOption<T>> options;
  final T selectedValue;
  final ValueChanged<T> onSelected;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final selectedOpt = options.cast<SlopLiquidOption<T>?>().firstWhere(
          (o) => o?.value == selectedValue,
          orElse: () => null,
        );
    final isAccent = selectedOpt?.accent ?? false;
    return BeadSelector<T>(
      tokens: tokens,
      options: <BeadOption<T>>[
        for (final o in options)
          BeadOption<T>(
            value: o.value,
            label: o.label,
            icon: o.icon,
            tooltip: o.tooltip ?? o.label,
          ),
      ],
      selected: selectedValue,
      onSelected: onSelected,
      trackStyle: BeadTrackStyle.inset,
      beadStyle: isAccent ? GlassBeadStyle.accent : GlassBeadStyle.glass,
      thickness: compact ? 34 : 38,
      padding: const EdgeInsets.all(3),
      iconSize: 14,
      fontSize: 12,
    );
  }
}

typedef SlopOrb = SlopOrbButton;
typedef SlopPill = SlopGlassPill;
