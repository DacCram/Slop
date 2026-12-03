import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';
import 'glass_pressable.dart';
import 'glass_surface.dart';

/// Look of a [GlassCapsule].
enum GlassCapsuleVariant {
  /// Ink-blue (accent) fill: the one main action in a group.
  primary,

  /// Translucent glass with hairline border.
  secondary,

  /// No fill until hovered: tertiary / inline actions.
  ghost,

  /// Destructive: soft error tint with error-coloured text.
  danger,
}

/// Pill-shaped text button.
///
/// Optional leading [icon] (or [leadingAccentOrb] to place the icon inside a
/// small ink-blue orb, e.g. "Quick note"), optional [trailingIcon] (e.g. a
/// chevron for switchers). Disabled when [onPressed] is null.
class GlassCapsule extends StatelessWidget {
  const GlassCapsule({
    super.key,
    required this.tokens,
    required this.label,
    required this.onPressed,
    this.variant = GlassCapsuleVariant.secondary,
    this.icon,
    this.iconColor,
    this.leadingAccentOrb = false,
    this.leading,
    this.trailingIcon,
    this.trailing,
    this.loading = false,
    this.expand = false,
    this.selected = false,
    this.height = 40,
    this.fontSize = 13.5,
    this.tooltip,
    this.semanticLabel,
    this.foreground,
    this.background,
    this.minTapTarget,
    this.onLongPress,
  });

  final SlopTokens tokens;
  final String label;
  final VoidCallback? onPressed;
  final GlassCapsuleVariant variant;
  final IconData? icon;
  final Color? iconColor;

  /// Draw [icon] inside a small ink-blue orb at the leading edge.
  final bool leadingAccentOrb;

  /// Custom leading widget (e.g. a colour dot); replaces [icon].
  final Widget? leading;
  final IconData? trailingIcon;

  /// Custom trailing widget; replaces [trailingIcon].
  final Widget? trailing;

  /// Shows a spinner instead of the icon and ignores taps.
  final bool loading;

  /// Fill the available width.
  final bool expand;

  /// Selected look for capsules used as chips (e.g. section capsules):
  /// graphite fill with contrasting text.
  final bool selected;
  final double height;
  final double fontSize;
  final String? tooltip;
  final String? semanticLabel;

  /// Overrides for special cases (e.g. a coloured cover chip).
  final Color? foreground;
  final Color? background;

  /// Minimum hit height; null = 44 on touch, [height] on desktop.
  final double? minTapTarget;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final minHit = minTapTarget ?? GlassMetrics.minTapTargetFor(context);
    return GlassPressable(
      onPressed: loading ? null : onPressed,
      onLongPress: onLongPress,
      tooltip: tooltip,
      semanticLabel: semanticLabel,
      selected: selected ? true : null,
      // Loading keeps full opacity; only truly disabled capsules fade.
      disabledOpacity: loading ? 1.0 : GlassMetrics.disabledOpacity,
      builder: (context, state) {
        final body = _buildBody(state);
        if (minHit <= height) return body;
        return ConstrainedBox(
          constraints: BoxConstraints(minHeight: minHit),
          child: Align(
            alignment: Alignment.center,
            widthFactor: expand ? null : 1,
            heightFactor: 1,
            child: body,
          ),
        );
      },
    );
  }

  Widget _buildBody(GlassInteraction state) {
    late Color fg;
    Color? bg;
    Color? border;
    var glass = false;
    switch (variant) {
      case GlassCapsuleVariant.primary:
        bg = state.hovered ? tokens.accentDeep : tokens.accent;
        fg = tokens.accentFg;
      case GlassCapsuleVariant.secondary:
        bg = state.hovered ? tokens.glassBgHover : tokens.glassOrb;
        border = tokens.glassBorder;
        fg = tokens.text;
        glass = true;
      case GlassCapsuleVariant.ghost:
        bg = state.hovered || state.pressed
            ? tokens.surfaceSoftHover
            : Colors.transparent;
        fg = tokens.text;
      case GlassCapsuleVariant.danger:
        bg = tokens.error.withValues(alpha: state.hovered ? 0.18 : 0.12);
        border = tokens.error.withValues(alpha: 0.28);
        fg = tokens.error;
    }
    if (selected) {
      bg = tokens.activeBg;
      fg = tokens.activeInk;
      border = null;
      glass = false;
    }
    bg = background ?? bg;
    fg = foreground ?? fg;
    if (state.focused) border = tokens.accent;

    final orbSize = height - 12;
    final children = <Widget>[];
    if (loading) {
      children.addAll(<Widget>[
        SizedBox(
          width: 14,
          height: 14,
          child: CircularProgressIndicator(strokeWidth: 2, color: fg),
        ),
        const SizedBox(width: 8),
      ]);
    } else if (leading != null) {
      children.addAll(<Widget>[leading!, const SizedBox(width: 8)]);
    } else if (icon != null && leadingAccentOrb) {
      children.addAll(<Widget>[
        Container(
          width: orbSize,
          height: orbSize,
          decoration: BoxDecoration(
            color: tokens.accent,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, size: orbSize * 0.55, color: tokens.accentFg),
        ),
        const SizedBox(width: 8),
      ]);
    } else if (icon != null) {
      children.addAll(<Widget>[
        Icon(icon, size: 16, color: iconColor ?? fg),
        const SizedBox(width: 7),
      ]);
    }
    children.add(
      Flexible(
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: fg,
            fontSize: fontSize,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
    if (trailing != null) {
      children.addAll(<Widget>[const SizedBox(width: 6), trailing!]);
    } else if (trailingIcon != null) {
      children.addAll(<Widget>[
        const SizedBox(width: 4),
        Icon(trailingIcon, size: 16, color: fg.withValues(alpha: 0.7)),
      ]);
    }

    final leftPad = (leadingAccentOrb && icon != null && !loading) ? 6.0 : 16.0;
    Widget body = Container(
      height: height,
      padding: EdgeInsets.only(left: leftPad, right: 16),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: border == null
            ? null
            : Border.all(color: border, width: state.focused ? 2 : 1),
      ),
      child: Row(
        mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: children,
      ),
    );
    if (glass) {
      body = CustomPaint(
        foregroundPainter: GlassHighlightPainter(
          color: tokens.glassTopHighlight,
          borderRadius: BorderRadius.circular(999),
        ),
        child: body,
      );
    }
    if (variant == GlassCapsuleVariant.primary || glass) {
      body = DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: variant == GlassCapsuleVariant.primary && !selected
                  ? tokens.accent.withValues(alpha: 0.22)
                  : tokens.glassShadowColor,
              blurRadius: 14,
              spreadRadius: -3,
              offset: const Offset(0, 5),
            ),
          ],
        ),
        child: body,
      );
    }
    return body;
  }
}
