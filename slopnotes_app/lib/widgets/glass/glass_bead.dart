import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_metrics.dart';
import 'glass_surface.dart';

/// Fill of the sliding bead that marks the active option.
enum GlassBeadStyle {
  /// Raised glass bead (the signature look). Active text stays graphite.
  glass,

  /// Graphite fill with paper-coloured content.
  graphite,

  /// Ink-blue fill with accent foreground.
  accent,
}

/// The bead itself: a capsule (or circle, in a square slot) of raised glass.
class GlassBead extends StatelessWidget {
  const GlassBead({
    super.key,
    required this.tokens,
    this.style = GlassBeadStyle.glass,
  });

  final SlopTokens tokens;
  final GlassBeadStyle style;

  /// Foreground colour for content sitting on a bead of [style].
  static Color foregroundFor(SlopTokens tokens, GlassBeadStyle style) {
    switch (style) {
      case GlassBeadStyle.glass:
        return tokens.text;
      case GlassBeadStyle.graphite:
        return tokens.activeInk;
      case GlassBeadStyle.accent:
        return tokens.accentFg;
    }
  }

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(999);
    switch (style) {
      case GlassBeadStyle.glass:
        return DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: radius,
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.beadShadow,
                blurRadius: 10,
                spreadRadius: -2,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: CustomPaint(
            foregroundPainter: GlassHighlightPainter(
              color: tokens.glassTopHighlight,
              borderRadius: radius,
            ),
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: tokens.beadFill,
                borderRadius: radius,
                border: Border.all(color: tokens.beadBorder),
              ),
            ),
          ),
        );
      case GlassBeadStyle.graphite:
      case GlassBeadStyle.accent:
        return DecoratedBox(
          decoration: BoxDecoration(
            color: style == GlassBeadStyle.accent
                ? tokens.accent
                : tokens.activeBg,
            borderRadius: radius,
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.beadShadow,
                blurRadius: 8,
                spreadRadius: -2,
                offset: const Offset(0, 2),
              ),
            ],
          ),
        );
    }
  }
}

/// Lays [children] out in a row or column and slides a single [GlassBead]
/// behind the child at [activeIndex] (220ms easeOutCubic; jumps under reduced
/// motion or when only the layout size changed). The building block of
/// [BeadSelector] and [GlassRail]; use directly for custom bead groups.
class GlassBeadFlex extends StatefulWidget {
  const GlassBeadFlex({
    super.key,
    required this.tokens,
    required this.children,
    required this.activeIndex,
    this.axis = Axis.horizontal,
    this.beadStyle = GlassBeadStyle.glass,
    this.beadInset = EdgeInsets.zero,
    this.expand = false,
    this.crossAxisAlignment = CrossAxisAlignment.center,
    this.beadKey = const ValueKey<String>('glass-bead'),
  });

  final SlopTokens tokens;
  final List<Widget> children;

  /// Index into [children] marked by the bead; null or out of range hides it.
  final int? activeIndex;
  final Axis axis;
  final GlassBeadStyle beadStyle;

  /// Shrinks the bead inside the active child's box (e.g. 2px for orbs).
  final EdgeInsets beadInset;

  /// Give every child an equal share of the main axis.
  final bool expand;
  final CrossAxisAlignment crossAxisAlignment;

  /// Key on the positioned bead (tests find it with this).
  final Key beadKey;

  @override
  State<GlassBeadFlex> createState() => _GlassBeadFlexState();
}

class _GlassBeadFlexState extends State<GlassBeadFlex>
    with SingleTickerProviderStateMixin {
  final GlobalKey _stackKey = GlobalKey();
  final List<GlobalKey> _slotKeys = <GlobalKey>[];
  late final AnimationController _ctrl;
  Rect? _from;
  Rect? _to;
  int? _measuredIndex;
  bool _measureScheduled = false;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: GlassMetrics.bead)
      ..value = 1.0;
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _syncKeys() {
    while (_slotKeys.length < widget.children.length) {
      _slotKeys.add(GlobalKey());
    }
    if (_slotKeys.length > widget.children.length) {
      _slotKeys.removeRange(widget.children.length, _slotKeys.length);
    }
  }

  void _scheduleMeasure() {
    if (_measureScheduled) return;
    _measureScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _measureScheduled = false;
      _measure();
    });
  }

  Rect get _currentRect {
    final to = _to;
    final from = _from ?? to;
    if (to == null || from == null) return Rect.zero;
    final t = GlassMetrics.beadCurve.transform(_ctrl.value);
    return Rect.lerp(from, to, t)!;
  }

  void _measure() {
    if (!mounted) return;
    final idx = widget.activeIndex;
    if (idx == null || idx < 0 || idx >= _slotKeys.length) {
      if (_to != null) {
        setState(() {
          _from = null;
          _to = null;
          _measuredIndex = null;
        });
      }
      return;
    }
    final stackBox = _stackKey.currentContext?.findRenderObject() as RenderBox?;
    final slotBox =
        _slotKeys[idx].currentContext?.findRenderObject() as RenderBox?;
    if (stackBox == null ||
        slotBox == null ||
        !stackBox.hasSize ||
        !slotBox.hasSize ||
        !slotBox.attached) {
      return;
    }
    final origin = slotBox.localToGlobal(Offset.zero, ancestor: stackBox);
    final next = widget.beadInset.deflateRect(origin & slotBox.size);
    final indexChanged = _measuredIndex != null && _measuredIndex != idx;
    if (next == _to && !indexChanged) return;

    final animate = indexChanged &&
        _to != null &&
        !GlassMetrics.reduceMotion(context);
    setState(() {
      _from = animate ? _currentRect : next;
      _to = next;
      _measuredIndex = idx;
    });
    if (animate) {
      _ctrl.forward(from: 0);
    } else {
      _ctrl.value = 1.0;
    }
  }

  @override
  Widget build(BuildContext context) {
    _syncKeys();
    _scheduleMeasure();

    final slots = <Widget>[
      for (var i = 0; i < widget.children.length; i++)
        widget.expand
            ? Expanded(
                child: KeyedSubtree(
                  key: _slotKeys[i],
                  child: widget.children[i],
                ),
              )
            : KeyedSubtree(key: _slotKeys[i], child: widget.children[i]),
    ];

    final hasBead = _to != null &&
        widget.activeIndex != null &&
        widget.activeIndex! >= 0 &&
        widget.activeIndex! < widget.children.length;

    return Stack(
      key: _stackKey,
      clipBehavior: Clip.none,
      children: <Widget>[
        if (hasBead)
          AnimatedBuilder(
            animation: _ctrl,
            builder: (context, child) =>
                Positioned.fromRect(rect: _currentRect, child: child!),
            child: IgnorePointer(
              child: GlassBead(
                key: widget.beadKey,
                tokens: widget.tokens,
                style: widget.beadStyle,
              ),
            ),
          ),
        Flex(
          direction: widget.axis,
          mainAxisSize: widget.expand ? MainAxisSize.max : MainAxisSize.min,
          crossAxisAlignment: widget.crossAxisAlignment,
          children: slots,
        ),
      ],
    );
  }
}
