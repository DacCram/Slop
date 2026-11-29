import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

/// Atmospheric studio background with subtle radial blooms and accent glow.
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
      children: <Widget>[
        Positioned.fill(child: ColoredBox(color: tokens.bg)),
        Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(-0.55, -0.85),
                  radius: 1.15,
                  colors: <Color>[
                    tokens.glowPrimary,
                    Colors.transparent,
                  ],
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
                  center: const Alignment(0.82, -0.65),
                  radius: 0.95,
                  colors: <Color>[
                    tokens.glowAccent,
                    Colors.transparent,
                  ],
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

/// Core Apple-style Liquid Glass vessel with backdrop blur, translucency,
/// top specular highlight, inner border, and layered shadow.
class SlopGlassSurface extends StatelessWidget {
  const SlopGlassSurface({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.borderRadius = 20,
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
    final fill = color ?? (strong ? tokens.glassStrong : tokens.glass);
    final border = borderColor ??
        (strong ? tokens.glassBorderStrong : tokens.glassBorder);
    final sigma = strong ? tokens.blurSigmaStrong : tokens.blurSigma;

    final inner = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: fill,
        borderRadius: BorderRadius.circular(borderRadius),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          stops: const <double>[0.0, 0.42, 1.0],
          colors: <Color>[
            Color.alphaBlend(tokens.glassSheenTop, fill),
            Color.alphaBlend(tokens.glassSheenMid, fill),
            fill,
          ],
        ),
        border: Border.all(color: border, width: 1),
      ),
      child: child,
    );

    final framed = DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(borderRadius),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: strong ? 26 : 18,
            offset: const Offset(0, 8),
          ),
          BoxShadow(
            color: tokens.glassTopHighlight,
            blurRadius: 0,
            spreadRadius: -0.5,
            offset: const Offset(0, -0.5),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(borderRadius),
        child: enableBlur
            ? BackdropFilter(
                filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
                child: inner,
              )
            : inner,
      ),
    );

    return framed;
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

/// Pill-shaped Liquid Glass bar for floating docks and top bars.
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
    return SlopGlassSurface(
      tokens: tokens,
      strong: strong,
      borderRadius: 999,
      padding: padding,
      child: child,
    );
  }
}

/// Circular Liquid Glass orb button with top sheen, inner border, and
/// guaranteed contrast on active/inactive states.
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
    this.badgeCount = 0,
    this.enableBlur = false,
  });

  final SlopTokens tokens;
  final IconData icon;
  final VoidCallback? onTap;
  final String? tooltip;
  final double size;
  final bool active;
  final Color? activeColor;
  final int badgeCount;
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    final bgColor = active
        ? (activeColor ?? tokens.accent)
        : tokens.glassStrong;
    final fgColor = active
        ? (activeColor != null
            ? (contrastRatio(activeColor!, Colors.white) >= 3.2
                ? Colors.white
                : const Color(0xFF141113))
            : tokens.accentFg)
        : tokens.text;

    final orbContent = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: bgColor,
        shape: BoxShape.circle,
        gradient: active
            ? null
            : LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: <Color>[
                  Color.alphaBlend(tokens.glassSheenTop, bgColor),
                  bgColor,
                ],
              ),
        border: Border.all(
          color: active ? Colors.transparent : tokens.glassBorder,
          width: 1,
        ),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: Icon(icon, size: size * 0.46, color: fgColor),
    );

    Widget button = Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(size / 2),
        child: enableBlur
            ? ClipOval(
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
                  child: orbContent,
                ),
              )
            : orbContent,
      ),
    );

    if (badgeCount > 0) {
      button = Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          button,
          Positioned(
            right: -3,
            top: -3,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
              decoration: BoxDecoration(
                color: tokens.accent,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                badgeCount > 99 ? '99+' : '$badgeCount',
                style: TextStyle(
                  color: tokens.accentFg,
                  fontSize: 9,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
        ],
      );
    }

    if (tooltip != null && tooltip!.isNotEmpty) {
      return Tooltip(message: tooltip!, child: button);
    }
    return button;
  }
}

/// Liquid Glass Modal dialog wrapper with blurred scrim and high-contrast text.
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
        child: SlopGlassSurface(
          tokens: tokens,
          strong: true,
          borderRadius: 32,
          padding: padding,
          child: DefaultTextStyle.merge(
            style: TextStyle(color: tokens.text),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// Pill-shaped glass action button with guaranteed text contrast.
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

  @override
  Widget build(BuildContext context) {
    final fg = foreground ?? (primary ? tokens.accentFg : tokens.text);
    final bg = background ?? (primary ? tokens.accent : tokens.surfaceRaised);
    final child = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: <Widget>[
        if (loading)
          SizedBox(
            width: 14,
            height: 14,
            child: CircularProgressIndicator(strokeWidth: 2, color: fg),
          )
        else if (icon != null) ...<Widget>[
          Icon(icon, size: 15, color: fg),
          const SizedBox(width: 7),
        ],
        Flexible(
          child: Text(
            label,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: fg,
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: loading ? null : onPressed,
        borderRadius: BorderRadius.circular(999),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: primary ? Colors.transparent : tokens.glassBorder,
            ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.glassShadowColor,
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );
  }
}

/// Frosted pill text input ensuring dark/light contrast (never white-on-white).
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
          horizontal: 16,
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
