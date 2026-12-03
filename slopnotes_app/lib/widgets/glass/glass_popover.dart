import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';
import 'glass_surface.dart';

/// Preferred side of the anchor for [GlassPopover.show]; flips when there
/// is not enough room.
enum GlassPopoverPlacement { below, above, right, left }

/// Anchored glass sheet with consistent padding/radius and a transparent
/// [Material] so ListTiles / InkWells / PopupMenu items work inside.
///
/// Use inline (e.g. inside your own Overlay) or via [GlassPopover.show],
/// which anchors it to a rect, flips/clamps it on screen, dismisses on
/// outside tap / Escape and returns the value passed to Navigator.pop.
class GlassPopover extends StatelessWidget {
  const GlassPopover({
    super.key,
    required this.tokens,
    required this.child,
    this.width = 300,
    this.maxHeight,
    this.padding = const EdgeInsets.all(12),
    this.radius = GlassMetrics.popoverRadius,
    this.title,
    this.scrollable = false,
  });

  final SlopTokens tokens;
  final Widget child;
  final double? width;
  final double? maxHeight;
  final EdgeInsetsGeometry padding;
  final double radius;

  /// Optional sentence-case heading (Newsreader-free UI style).
  final String? title;

  /// Wrap [child] in a scroll view (long menus).
  final bool scrollable;

  /// Global rect of the widget owning [context] (use as the anchor).
  static Rect rectOf(BuildContext context) {
    final box = context.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize) return Rect.zero;
    return box.localToGlobal(Offset.zero) & box.size;
  }

  /// Shows [builder]'s content in a [GlassPopover] anchored to [anchorRect]
  /// (global coordinates; see [rectOf]).
  static Future<T?> show<T>({
    required BuildContext context,
    required SlopTokens tokens,
    required Rect anchorRect,
    required WidgetBuilder builder,
    double? width = 300,
    double? maxHeight,
    EdgeInsetsGeometry padding = const EdgeInsets.all(12),
    double radius = GlassMetrics.popoverRadius,
    String? title,
    bool scrollable = false,
    GlassPopoverPlacement placement = GlassPopoverPlacement.below,
    double gap = 8,
    double margin = 12,
    bool barrierDismissible = true,
    Color barrierColor = Colors.transparent,
    String barrierLabel = 'Dismiss',
    bool useRootNavigator = true,
  }) {
    final reduce = GlassMetrics.reduceMotion(context);
    return showGeneralDialog<T>(
      context: context,
      useRootNavigator: useRootNavigator,
      barrierDismissible: barrierDismissible,
      barrierLabel: barrierLabel,
      barrierColor: barrierColor,
      transitionDuration: reduce ? Duration.zero : GlassMetrics.popover,
      pageBuilder: (ctx, _, _) => CustomSingleChildLayout(
        delegate: GlassPopoverLayout(
          anchor: anchorRect,
          placement: placement,
          gap: gap,
          margin: margin,
        ),
        child: GlassPopover(
          tokens: tokens,
          width: width,
          maxHeight: maxHeight,
          padding: padding,
          radius: radius,
          title: title,
          scrollable: scrollable,
          child: Builder(builder: builder),
        ),
      ),
      transitionBuilder: (ctx, anim, _, child) {
        final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutCubic);
        return FadeTransition(
          opacity: curved,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.97, end: 1).animate(curved),
            child: child,
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    Widget body = Material(
      type: MaterialType.transparency,
      child: IconTheme.merge(
        data: IconThemeData(color: tokens.text, size: 20),
        child: DefaultTextStyle.merge(
          style: TextStyle(color: tokens.text, fontSize: 14),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final content =
                  scrollable ? SingleChildScrollView(child: child) : child;
              if (title == null && !scrollable) return content;
              return Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (title != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(6, 2, 6, 10),
                      child: Text(
                        title!,
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  if (constraints.hasBoundedHeight)
                    Flexible(child: content)
                  else
                    content,
                ],
              );
            },
          ),
        ),
      ),
    );
    body = GlassSurface(
      tokens: tokens,
      strong: true,
      radius: radius,
      padding: padding,
      child: body,
    );
    if (width != null || maxHeight != null) {
      body = ConstrainedBox(
        constraints: BoxConstraints(
          minWidth: width ?? 0,
          maxWidth: width ?? double.infinity,
          maxHeight: maxHeight ?? double.infinity,
        ),
        child: body,
      );
    }
    return body;
  }
}

/// Positions a popover next to [anchor], flipping to the opposite side when
/// it does not fit and clamping inside [margin] of the screen edges.
class GlassPopoverLayout extends SingleChildLayoutDelegate {
  const GlassPopoverLayout({
    required this.anchor,
    this.placement = GlassPopoverPlacement.below,
    this.gap = 8,
    this.margin = 12,
  });

  final Rect anchor;
  final GlassPopoverPlacement placement;
  final double gap;
  final double margin;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) {
    return BoxConstraints.loose(
      Size(
        math.max(0, constraints.maxWidth - margin * 2),
        math.max(0, constraints.maxHeight - margin * 2),
      ),
    );
  }

  @override
  Offset getPositionForChild(Size size, Size childSize) {
    final child = childSize;
    double clampX(double x) =>
        x.clamp(margin, math.max(margin, size.width - margin - child.width));
    double clampY(double y) =>
        y.clamp(margin, math.max(margin, size.height - margin - child.height));

    switch (placement) {
      case GlassPopoverPlacement.below:
      case GlassPopoverPlacement.above:
        final below = anchor.bottom + gap;
        final above = anchor.top - gap - child.height;
        final fitsBelow = below + child.height <= size.height - margin;
        final fitsAbove = above >= margin;
        final useBelow = placement == GlassPopoverPlacement.below
            ? (fitsBelow || !fitsAbove)
            : !(fitsAbove || !fitsBelow);
        return Offset(
          clampX(anchor.center.dx - child.width / 2),
          clampY(useBelow ? below : above),
        );
      case GlassPopoverPlacement.right:
      case GlassPopoverPlacement.left:
        final right = anchor.right + gap;
        final left = anchor.left - gap - child.width;
        final fitsRight = right + child.width <= size.width - margin;
        final fitsLeft = left >= margin;
        final useRight = placement == GlassPopoverPlacement.right
            ? (fitsRight || !fitsLeft)
            : !(fitsLeft || !fitsRight);
        return Offset(
          clampX(useRight ? right : left),
          clampY(anchor.center.dy - child.height / 2),
        );
    }
  }

  @override
  bool shouldRelayout(covariant GlassPopoverLayout old) =>
      old.anchor != anchor ||
      old.placement != placement ||
      old.gap != gap ||
      old.margin != margin;
}
