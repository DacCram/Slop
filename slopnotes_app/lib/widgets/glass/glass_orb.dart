import 'dart:ui' show ImageFilter;

import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';
import 'glass_pressable.dart';
import 'glass_surface.dart';

/// Resting look of a [GlassOrb].
enum GlassOrbVariant {
  /// Floating translucent glass orb with hairline border and soft shadow.
  glass,

  /// No fill until hovered: for orbs sitting inside a [GlassRail] / capsule.
  plain,

  /// Solid ink-blue (accent) orb for a primary circular action (e.g. "+").
  accent,
}

/// How a [GlassOrb] shows `active: true`.
enum GlassOrbActiveStyle {
  /// Graphite fill (or [GlassOrb.activeColor]) with contrasting glyph.
  graphite,

  /// 2px ink-blue ring around the orb, glyph tinted ink blue.
  ring,

  /// Glyph tinted ink blue only (use when a sliding bead marks the orb).
  tint,

  /// Ink-blue fill with accent foreground.
  accent,
}

/// Circular icon button: the basic control of the glass language.
///
/// Sizes 32 / 40 / 48 ([GlassMetrics.orbSmall] etc.). Disabled (null
/// [onPressed]) draws at 35% opacity. Presses scale to 0.96 over 120ms. On
/// touch platforms the hit area grows to at least 44px without changing the
/// visual size (override with [minTapTarget]).
class GlassOrb extends StatelessWidget {
  const GlassOrb({
    super.key,
    required this.tokens,
    this.icon,
    this.iconBuilder,
    this.child,
    required this.onPressed,
    this.onLongPress,
    this.tooltip,
    this.semanticLabel,
    this.size = GlassMetrics.orbMedium,
    this.iconSize,
    this.variant = GlassOrbVariant.glass,
    this.active = false,
    this.activeStyle = GlassOrbActiveStyle.graphite,
    this.activeColor,
    this.iconColor,
    this.badgeCount = 0,
    this.overlay,
    this.blur = false,
    this.disabledOpacity = GlassMetrics.disabledOpacity,
    this.minTapTarget,
    this.focusNode,
    this.autofocus = false,
  });

  final SlopTokens tokens;
  final IconData? icon;

  /// Custom glyph painter (receives the resolved colour and glyph size).
  final Widget Function(Color color, double size)? iconBuilder;

  /// Arbitrary centre content (avatar, initials). Used when no icon is given.
  final Widget? child;
  final VoidCallback? onPressed;
  final VoidCallback? onLongPress;
  final String? tooltip;

  /// Extra screen-reader label (the [tooltip] is already announced).
  final String? semanticLabel;
  final double size;

  /// Glyph size; defaults to 46% of [size].
  final double? iconSize;
  final GlassOrbVariant variant;
  final bool active;
  final GlassOrbActiveStyle activeStyle;

  /// Overrides the active fill/ring/tint colour.
  final Color? activeColor;

  /// Forces the glyph colour in every state.
  final Color? iconColor;

  /// Small accent capsule at the top-right when > 0 ("99+" above 99).
  final int badgeCount;

  /// Decoration painted over the orb, e.g. the current pen colour dot.
  final Widget? overlay;

  /// Backdrop blur behind the orb (only worth it for floating orbs).
  final bool blur;
  final double disabledOpacity;

  /// Minimum square hit area; null = 44 on touch, visual size on desktop.
  final double? minTapTarget;
  final FocusNode? focusNode;
  final bool autofocus;

  Color _contrastOn(Color bg) =>
      contrastRatio(bg, Colors.white) >= 3.2
          ? Colors.white
          : const Color(0xFF141113);

  @override
  Widget build(BuildContext context) {
    final hit = size > (minTapTarget ?? GlassMetrics.minTapTargetFor(context))
        ? size
        : (minTapTarget ?? GlassMetrics.minTapTargetFor(context));

    return GlassPressable(
      onPressed: onPressed,
      onLongPress: onLongPress,
      tooltip: tooltip,
      semanticLabel: semanticLabel,
      selected: active,
      disabledOpacity: disabledOpacity,
      focusNode: focusNode,
      autofocus: autofocus,
      builder: (context, state) => SizedBox.square(
        dimension: hit,
        child: Center(child: _buildOrb(state)),
      ),
    );
  }

  Widget _buildOrb(GlassInteraction state) {
    final ringColor = activeColor ?? tokens.accent;

    Color? fill;
    Color? border;
    var borderWidth = 1.0;
    var showShadow = false;
    var showHighlight = false;
    switch (variant) {
      case GlassOrbVariant.glass:
        fill = state.hovered ? tokens.glassBgHover : tokens.glassOrb;
        border = tokens.glassBorder;
        showShadow = true;
        showHighlight = true;
      case GlassOrbVariant.plain:
        fill = state.hovered || state.pressed
            ? tokens.surfaceSoftHover
            : Colors.transparent;
      case GlassOrbVariant.accent:
        fill = state.hovered ? tokens.accentDeep : tokens.accent;
    }

    Color fg;
    switch (variant) {
      case GlassOrbVariant.accent:
        fg = tokens.accentFg;
      case GlassOrbVariant.glass:
      case GlassOrbVariant.plain:
        fg = tokens.text;
    }

    if (active) {
      switch (activeStyle) {
        case GlassOrbActiveStyle.graphite:
          fill = activeColor ?? tokens.activeBg;
          fg = activeColor != null ? _contrastOn(activeColor!) : tokens.activeInk;
          border = null;
          showHighlight = false;
        case GlassOrbActiveStyle.accent:
          fill = activeColor ?? tokens.accent;
          fg = activeColor != null ? _contrastOn(activeColor!) : tokens.accentFg;
          border = null;
          showHighlight = false;
        case GlassOrbActiveStyle.ring:
          border = ringColor;
          borderWidth = 2;
          fg = ringColor;
        case GlassOrbActiveStyle.tint:
          fg = ringColor;
      }
    }
    if (state.focused) {
      border = tokens.accent;
      borderWidth = 2;
    }
    fg = iconColor ?? fg;

    final glyph = iconSize ?? size * 0.46;
    final Widget inner = iconBuilder != null
        ? iconBuilder!(fg, glyph)
        : icon != null
            ? Icon(icon, size: glyph, color: fg)
            : IconTheme.merge(
                data: IconThemeData(color: fg, size: glyph),
                child: DefaultTextStyle.merge(
                  style: TextStyle(color: fg, fontWeight: FontWeight.w700),
                  child: child ?? const SizedBox.shrink(),
                ),
              );

    Widget orb = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: fill,
        shape: BoxShape.circle,
        border: border == null
            ? null
            : Border.all(color: border, width: borderWidth),
      ),
      child: inner,
    );
    if (showHighlight) {
      orb = CustomPaint(
        foregroundPainter: GlassHighlightPainter(
          color: tokens.glassTopHighlight,
          circle: true,
        ),
        child: orb,
      );
    }
    if (blur && variant == GlassOrbVariant.glass) {
      final sigma = GlassMetrics.clampBlur(tokens.blurSigma);
      orb = ClipOval(
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
          child: orb,
        ),
      );
    }
    if (showShadow) {
      orb = DecoratedBox(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadowColor,
              blurRadius: 14,
              spreadRadius: -2,
              offset: const Offset(0, 4),
            ),
          ],
        ),
        child: orb,
      );
    }

    if (overlay == null && badgeCount <= 0) return orb;
    return SizedBox.square(
      dimension: size,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned.fill(child: orb),
          if (overlay != null)
            Positioned.fill(child: IgnorePointer(child: overlay!)),
          if (badgeCount > 0)
            Positioned(
              right: -3,
              top: -3,
              child: GlassBadge(tokens: tokens, count: badgeCount),
            ),
        ],
      ),
    );
  }
}

/// Small ink-blue count capsule ("99+" above 99) used on orbs and tabs.
class GlassBadge extends StatelessWidget {
  const GlassBadge({super.key, required this.tokens, required this.count});

  final SlopTokens tokens;
  final int count;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
      padding: const EdgeInsets.symmetric(horizontal: 4.5, vertical: 1.5),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: tokens.accent,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: tokens.paper, width: 1.5),
      ),
      child: Text(
        count > 99 ? '99+' : '$count',
        style: TextStyle(
          color: tokens.accentFg,
          fontSize: 9,
          height: 1.1,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}
