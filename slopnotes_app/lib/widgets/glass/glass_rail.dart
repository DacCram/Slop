import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_bead.dart';
import 'glass_surface.dart';

/// Capsule-shaped glass container for a column (or row) of orbs, e.g. the
/// editor tool rail. Put [GlassRailDivider]s between groups. When
/// [activeKey] matches the key of one of [children], a sliding glass bead
/// tracks that child.
class GlassRail extends StatelessWidget {
  const GlassRail({
    super.key,
    required this.tokens,
    required this.children,
    this.axis = Axis.vertical,
    this.padding = const EdgeInsets.all(5),
    this.spacing = 2,
    this.activeKey,
    this.beadStyle = GlassBeadStyle.glass,
    this.beadInset = EdgeInsets.zero,
    this.blur = true,
    this.strong = false,
  });

  final SlopTokens tokens;
  final List<Widget> children;
  final Axis axis;
  final EdgeInsets padding;

  /// Gap between children.
  final double spacing;

  /// Key of the child the bead should sit behind; null hides the bead.
  final Key? activeKey;
  final GlassBeadStyle beadStyle;
  final EdgeInsets beadInset;
  final bool blur;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final items = <Widget>[];
    int? activeIndex;
    for (var i = 0; i < children.length; i++) {
      if (i > 0 && spacing > 0) {
        items.add(
          axis == Axis.vertical
              ? SizedBox(height: spacing)
              : SizedBox(width: spacing),
        );
      }
      final child = children[i];
      if (activeKey != null && child.key == activeKey) {
        activeIndex = items.length;
      }
      items.add(child);
    }

    return GlassRailScope(
      axis: axis,
      tokens: tokens,
      child: GlassSurface(
        tokens: tokens,
        radius: 999,
        padding: padding,
        blur: blur,
        strong: strong,
        child: GlassBeadFlex(
          tokens: tokens,
          axis: axis,
          activeIndex: activeIndex,
          beadStyle: beadStyle,
          beadInset: beadInset,
          children: items,
        ),
      ),
    );
  }
}

/// Provides the rail axis/tokens to [GlassRailDivider].
class GlassRailScope extends InheritedWidget {
  const GlassRailScope({
    super.key,
    required this.axis,
    required this.tokens,
    required super.child,
  });

  final Axis axis;
  final SlopTokens tokens;

  static GlassRailScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<GlassRailScope>();

  @override
  bool updateShouldNotify(GlassRailScope oldWidget) =>
      oldWidget.axis != axis || oldWidget.tokens != tokens;
}

/// Short hairline between orb groups in a [GlassRail] (perpendicular to the
/// rail axis). Outside a rail pass [tokens] and [axis] explicitly.
class GlassRailDivider extends StatelessWidget {
  const GlassRailDivider({
    super.key,
    this.tokens,
    this.axis,
    this.length = 20,
    this.margin = 6,
  });

  final SlopTokens? tokens;

  /// Axis of the rail this divider sits in.
  final Axis? axis;
  final double length;
  final double margin;

  @override
  Widget build(BuildContext context) {
    final scope = GlassRailScope.maybeOf(context);
    final t = tokens ?? scope?.tokens;
    final a = axis ?? scope?.axis ?? Axis.vertical;
    final color = t?.glassBorderStrong ?? const Color(0x22000000);
    final line = DecoratedBox(
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(1),
      ),
    );
    return a == Axis.vertical
        ? Padding(
            padding: EdgeInsets.symmetric(vertical: margin),
            child: SizedBox(width: length, height: 1, child: line),
          )
        : Padding(
            padding: EdgeInsets.symmetric(horizontal: margin),
            child: SizedBox(width: 1, height: length, child: line),
          );
  }
}
