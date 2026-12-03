import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

/// Atmospheric studio background with 3 radial blooms matching `.lg-desk-bg`.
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
        Positioned.fill(child: ColoredBox(color: tokens.bg)),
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
    final bgColor = active
        ? (activeColor ?? (useAccentFill ? tokens.accent : tokens.activeBg))
        : tokens.glassOrb;
    final fgColor = iconColor ??
        (active
            ? (activeColor != null
                ? (contrastRatio(activeColor!, Colors.white) >= 3.2
                    ? Colors.white
                    : const Color(0xFF141113))
                : (useAccentFill ? tokens.accentFg : tokens.activeInk))
            : tokens.ink);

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
      child: iconBuilder != null
          ? iconBuilder!(fgColor, size * 0.46)
          : Icon(icon, size: size * 0.46, color: fgColor),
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

    if (overlay != null) {
      button = Stack(
        clipBehavior: Clip.none,
        children: <Widget>[button, Positioned.fill(child: IgnorePointer(child: overlay!))],
      );
    }

    if (onTap == null && disabledOpacity < 1.0) {
      button = Opacity(opacity: disabledOpacity, child: button);
    }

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
          // Transparent Material above the glass fill so ListTiles/InkWells
          // inside modals paint their ink on top of the glass background.
          child: Material(
            type: MaterialType.transparency,
            child: DefaultTextStyle.merge(
              style: TextStyle(color: tokens.text),
              child: child,
            ),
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
    final fg = foreground ?? (primary ? tokens.activeInk : tokens.ink);
    final bg = background ?? (primary ? tokens.activeBg : tokens.glassOrb);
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
        else if (icon != null && accentIconOrb) ...<Widget>[
          Container(
            width: 24,
            height: 24,
            decoration: BoxDecoration(
              color: tokens.accent,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, size: 14, color: Colors.white),
          ),
          const SizedBox(width: 8),
        ] else if (icon != null) ...<Widget>[
          Icon(icon, size: 15, color: iconColor ?? fg),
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
          padding: accentIconOrb
              ? const EdgeInsets.fromLTRB(10, 7, 16, 7)
              : const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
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

/// Sliding liquid-ink segmented control mirroring LiquidIndicator.tsx:
/// the leading edge arrives faster than the trailing edge so the ink drop
/// stretches toward the newly selected option and settles.
class SlopLiquidSegmentedRow<T> extends StatefulWidget {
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
  State<SlopLiquidSegmentedRow<T>> createState() =>
      _SlopLiquidSegmentedRowState<T>();
}

class _SlopLiquidSegmentedRowState<T> extends State<SlopLiquidSegmentedRow<T>>
    with SingleTickerProviderStateMixin {
  final List<GlobalKey> _itemKeys = <GlobalKey>[];
  final GlobalKey _stackKey = GlobalKey();
  late final AnimationController _ctrl;
  Rect? _fromRect;
  Rect? _toRect;
  bool _movingRight = true;

  @override
  void initState() {
    super.initState();
    _syncKeys();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 360),
    )..value = 1.0;
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure(animate: false));
  }

  @override
  void didUpdateWidget(covariant SlopLiquidSegmentedRow<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncKeys();
    if (oldWidget.selectedValue != widget.selectedValue ||
        oldWidget.options.length != widget.options.length) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _measure(animate: true));
    }
  }

  void _syncKeys() {
    while (_itemKeys.length < widget.options.length) {
      _itemKeys.add(GlobalKey());
    }
    if (_itemKeys.length > widget.options.length) {
      _itemKeys.removeRange(widget.options.length, _itemKeys.length);
    }
  }

  void _measure({required bool animate}) {
    if (!mounted) return;
    final idx = widget.options.indexWhere((o) => o.value == widget.selectedValue);
    if (idx < 0 || idx >= _itemKeys.length) return;
    final stackBox = _stackKey.currentContext?.findRenderObject() as RenderBox?;
    final itemBox = _itemKeys[idx].currentContext?.findRenderObject() as RenderBox?;
    if (stackBox == null || itemBox == null || !stackBox.hasSize || !itemBox.hasSize) {
      return;
    }
    final topLeft = itemBox.localToGlobal(Offset.zero, ancestor: stackBox);
    final nextRect = topLeft & itemBox.size;
    if (_toRect == nextRect) return;

    setState(() {
      _fromRect = _toRect ?? nextRect;
      _toRect = nextRect;
      _movingRight = nextRect.left >= (_fromRect?.left ?? nextRect.left);
    });
    if (animate && _fromRect != _toRect) {
      _ctrl.forward(from: 0);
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
    final tokens = widget.tokens;
    final selectedOpt = widget.options.cast<SlopLiquidOption<T>?>().firstWhere(
          (o) => o?.value == widget.selectedValue,
          orElse: () => null,
        );
    final isAccent = selectedOpt?.accent ?? false;

    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: tokens.glassBorder),
      ),
      child: Stack(
        key: _stackKey,
        children: <Widget>[
          if (_toRect != null)
            AnimatedBuilder(
              animation: _ctrl,
              builder: (context, _) {
                final from = _fromRect ?? _toRect!;
                final to = _toRect!;
                final leadT = const Cubic(0.3, 0.9, 0.3, 1.0).transform(_ctrl.value);
                final trailT = const Cubic(0.55, 0.0, 0.15, 1.0).transform(_ctrl.value);
                final leftT = _movingRight ? trailT : leadT;
                final rightT = _movingRight ? leadT : trailT;
                final left = from.left + (to.left - from.left) * leftT;
                final right = from.right + (to.right - from.right) * rightT;
                final top = from.top + (to.top - from.top) * leadT;
                final bottom = from.bottom + (to.bottom - from.bottom) * leadT;
                return Positioned(
                  left: left,
                  top: top,
                  width: (right - left).clamp(0.0, double.infinity),
                  height: (bottom - top).clamp(0.0, double.infinity),
                  child: Container(
                    decoration: BoxDecoration(
                      color: isAccent ? tokens.accent : tokens.activeBg,
                      borderRadius: BorderRadius.circular(999),
                      border: isAccent
                          ? null
                          : Border.all(color: Colors.transparent),
                      boxShadow: <BoxShadow>[
                        BoxShadow(
                          color: tokens.glassShadowColor,
                          blurRadius: 6,
                          offset: const Offset(0, 2),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              for (var i = 0; i < widget.options.length; i++)
                Tooltip(
                  message: widget.options[i].tooltip ?? widget.options[i].label,
                  child: GestureDetector(
                    key: _itemKeys[i],
                    behavior: HitTestBehavior.opaque,
                    onTap: () => widget.onSelected(widget.options[i].value),
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                        horizontal: widget.compact ? 10 : 14,
                        vertical: widget.compact ? 6 : 7,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          if (widget.options[i].icon != null) ...<Widget>[
                            Icon(
                              widget.options[i].icon,
                              size: 14,
                              color: widget.options[i].value == widget.selectedValue
                                  ? (widget.options[i].accent
                                      ? tokens.accentFg
                                      : tokens.activeInk)
                                  : tokens.textMuted,
                            ),
                            if (widget.options[i].label.isNotEmpty)
                              const SizedBox(width: 5),
                          ],
                          if (widget.options[i].label.isNotEmpty)
                            Text(
                              widget.options[i].label,
                              style: TextStyle(
                                color: widget.options[i].value == widget.selectedValue
                                    ? (widget.options[i].accent
                                        ? tokens.accentFg
                                        : tokens.activeInk)
                                    : tokens.textMuted,
                                fontSize: 12,
                                fontWeight:
                                    widget.options[i].value == widget.selectedValue
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

typedef SlopOrb = SlopOrbButton;
typedef SlopPill = SlopGlassPill;
