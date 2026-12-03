import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_bead.dart';
import 'glass_pressable.dart';
import 'glass_surface.dart';

/// One option of a [BeadSelector]: text, icon, or both.
@immutable
class BeadOption<T> {
  const BeadOption({
    required this.value,
    this.label,
    this.icon,
    this.iconBuilder,
    this.tooltip,
    this.semanticLabel,
    this.key,
    this.enabled = true,
    this.badge,
  });

  final T value;
  final String? label;
  final IconData? icon;

  /// Custom glyph painter (receives colour and glyph size).
  final Widget Function(Color color, double size)? iconBuilder;
  final String? tooltip;
  final String? semanticLabel;

  /// Key placed on the tappable segment (for tests / scroll-to).
  final Key? key;
  final bool enabled;

  /// Optional trailing widget inside the segment (e.g. a count).
  final Widget? badge;
}

/// Track drawn behind a [BeadSelector].
enum BeadTrackStyle {
  /// Floating glass capsule (blur, shadow): for selectors over the page.
  glass,

  /// Recessed soft capsule: for selectors inside a glass sheet or dialog.
  inset,

  /// No track: when the selector sits inside another glass container
  /// (e.g. the tools group inside the editor's [GlassRail]).
  none,
}

/// Segmented selector whose active option is marked by a sliding glass bead.
///
/// Works horizontally (tabs, view modes) and vertically (tool rail groups),
/// for text segments and icon-only orb segments.
class BeadSelector<T> extends StatelessWidget {
  const BeadSelector({
    super.key,
    required this.tokens,
    required this.options,
    required this.selected,
    required this.onSelected,
    this.axis = Axis.horizontal,
    this.beadStyle = GlassBeadStyle.glass,
    this.trackStyle = BeadTrackStyle.glass,
    this.expand = false,
    this.thickness = 40,
    this.segmentExtent,
    this.padding = const EdgeInsets.all(4),
    this.spacing = 0,
    this.iconSize = 18,
    this.fontSize = 13,
    this.activeForeground,
    this.inactiveForeground,
  });

  final SlopTokens tokens;
  final List<BeadOption<T>> options;

  /// Currently selected value; null (or not in [options]) shows no bead.
  final T? selected;

  /// Null makes the whole selector read-only.
  final ValueChanged<T>? onSelected;
  final Axis axis;
  final GlassBeadStyle beadStyle;
  final BeadTrackStyle trackStyle;

  /// Equal-width segments that fill the available main axis.
  final bool expand;

  /// Cross-axis size of the whole selector including [padding]
  /// (height when horizontal, width when vertical).
  final double thickness;

  /// Main-axis size of each segment. Defaults: icon-only segments are
  /// square; text segments size to their label (horizontal) or 36px
  /// (vertical).
  final double? segmentExtent;
  final EdgeInsets padding;

  /// Gap between segments.
  final double spacing;
  final double iconSize;
  final double fontSize;

  /// Content colour on the bead (defaults per [beadStyle]; pass
  /// `tokens.accent` for an ink-blue active tool glyph on a glass bead).
  final Color? activeForeground;
  final Color? inactiveForeground;

  @override
  Widget build(BuildContext context) {
    final slotCross = (thickness -
            (axis == Axis.horizontal ? padding.vertical : padding.horizontal))
        .clamp(0.0, double.infinity);
    final activeIndex = options.indexWhere((o) => o.value == selected);

    final children = <Widget>[];
    final segmentIndexOfChild = <int>[];
    for (var i = 0; i < options.length; i++) {
      if (i > 0 && spacing > 0) {
        children.add(
          axis == Axis.horizontal
              ? SizedBox(width: spacing)
              : SizedBox(height: spacing),
        );
      }
      segmentIndexOfChild.add(children.length);
      children.add(_segment(options[i], i == activeIndex, slotCross));
    }

    Widget flex = GlassBeadFlex(
      tokens: tokens,
      axis: axis,
      activeIndex: activeIndex < 0 ? null : segmentIndexOfChild[activeIndex],
      beadStyle: beadStyle,
      expand: expand && spacing == 0,
      children: children,
    );

    switch (trackStyle) {
      case BeadTrackStyle.glass:
        return GlassSurface(
          tokens: tokens,
          radius: 999,
          padding: padding,
          child: flex,
        );
      case BeadTrackStyle.inset:
        return Container(
          padding: padding,
          decoration: BoxDecoration(
            color: tokens.surfaceSoft,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: tokens.glassBorder),
          ),
          child: flex,
        );
      case BeadTrackStyle.none:
        return Padding(padding: padding, child: flex);
    }
  }

  Widget _segment(BeadOption<T> option, bool isActive, double slotCross) {
    final hasLabel = option.label != null && option.label!.isNotEmpty;
    final hasIcon = option.icon != null || option.iconBuilder != null;
    final enabled = option.enabled && onSelected != null;
    final fg = isActive
        ? (activeForeground ?? GlassBead.foregroundFor(tokens, beadStyle))
        : (inactiveForeground ?? tokens.textMuted);

    return GlassPressable(
      key: option.key,
      onPressed: enabled ? () => onSelected!(option.value) : null,
      tooltip: option.tooltip,
      semanticLabel: option.semanticLabel,
      selected: isActive,
      builder: (context, state) {
        final glyph = option.iconBuilder != null
            ? option.iconBuilder!(fg, iconSize)
            : (option.icon != null
                ? Icon(option.icon, size: iconSize, color: fg)
                : null);
        final content = Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            ?glyph,
            if (glyph != null && hasLabel) const SizedBox(width: 6),
            if (hasLabel)
              Flexible(
                child: Text(
                  option.label!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: fg,
                    fontSize: fontSize,
                    fontWeight: isActive ? FontWeight.w700 : FontWeight.w500,
                  ),
                ),
              ),
            if (option.badge != null) ...<Widget>[
              const SizedBox(width: 6),
              option.badge!,
            ],
          ],
        );

        final hover = state.hovered && !isActive
            ? BoxDecoration(
                color: tokens.surfaceSoftHover,
                borderRadius: BorderRadius.circular(999),
              )
            : (state.focused
                ? BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.accent, width: 2),
                  )
                : null);

        final iconOnly = hasIcon && !hasLabel;
        if (axis == Axis.horizontal) {
          return Container(
            height: slotCross,
            width: segmentExtent ?? (iconOnly ? slotCross : null),
            padding: iconOnly
                ? EdgeInsets.zero
                : const EdgeInsets.symmetric(horizontal: 14),
            alignment: Alignment.center,
            decoration: hover,
            child: content,
          );
        }
        return Container(
          width: slotCross,
          height: segmentExtent ?? (iconOnly ? slotCross : 36),
          padding: iconOnly
              ? EdgeInsets.zero
              : const EdgeInsets.symmetric(horizontal: 8),
          alignment: Alignment.center,
          decoration: hover,
          child: content,
        );
      },
    );
  }
}
