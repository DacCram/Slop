import 'package:material_ui/material_ui.dart';

import 'glass_metrics.dart';

/// Interaction state handed to [GlassPressable.builder].
@immutable
class GlassInteraction {
  const GlassInteraction({
    required this.enabled,
    required this.hovered,
    required this.focused,
    required this.pressed,
  });

  final bool enabled;
  final bool hovered;
  final bool focused;
  final bool pressed;
}

/// Shared behaviour for every glass control: tap/long-press, keyboard
/// activation, hover/focus tracking, press scale (0.96 over 120ms, none under
/// reduced motion), disabled opacity, tooltip and button semantics.
class GlassPressable extends StatefulWidget {
  const GlassPressable({
    super.key,
    required this.builder,
    required this.onPressed,
    this.onLongPress,
    this.tooltip,
    this.semanticLabel,
    this.selected,
    this.disabledOpacity = GlassMetrics.disabledOpacity,
    this.pressScale = GlassMetrics.pressScale,
    this.focusNode,
    this.autofocus = false,
  });

  final Widget Function(BuildContext context, GlassInteraction state) builder;

  /// Null disables the control (drawn at [disabledOpacity]).
  final VoidCallback? onPressed;
  final VoidCallback? onLongPress;
  final String? tooltip;

  /// Screen-reader label, read in addition to the tooltip. Leave null when
  /// the tooltip (or the child's text) already names the control.
  final String? semanticLabel;
  final bool? selected;
  final double disabledOpacity;
  final double pressScale;
  final FocusNode? focusNode;
  final bool autofocus;

  @override
  State<GlassPressable> createState() => _GlassPressableState();
}

class _GlassPressableState extends State<GlassPressable> {
  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  void _setPressed(bool v) {
    if (_pressed == v || !mounted) return;
    setState(() => _pressed = v);
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onPressed != null;
    final state = GlassInteraction(
      enabled: enabled,
      hovered: enabled && _hovered,
      focused: enabled && _focused,
      pressed: enabled && _pressed,
    );

    Widget body = AnimatedScale(
      scale: state.pressed ? widget.pressScale : 1.0,
      duration: GlassMetrics.motion(context, GlassMetrics.press),
      curve: Curves.easeOut,
      child: widget.builder(context, state),
    );

    body = GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: enabled ? (_) => _setPressed(true) : null,
      onTapUp: enabled ? (_) => _setPressed(false) : null,
      onTapCancel: enabled ? () => _setPressed(false) : null,
      onTap: widget.onPressed,
      onLongPress: enabled ? widget.onLongPress : null,
      child: body,
    );

    body = FocusableActionDetector(
      enabled: enabled,
      focusNode: widget.focusNode,
      autofocus: widget.autofocus,
      mouseCursor:
          enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onShowHoverHighlight: (v) {
        if (_hovered != v) setState(() => _hovered = v);
      },
      onShowFocusHighlight: (v) {
        if (_focused != v) setState(() => _focused = v);
      },
      actions: <Type, Action<Intent>>{
        ActivateIntent: CallbackAction<ActivateIntent>(
          onInvoke: (_) {
            widget.onPressed?.call();
            return null;
          },
        ),
      },
      child: body,
    );

    if (!enabled && widget.disabledOpacity < 1.0) {
      body = Opacity(opacity: widget.disabledOpacity, child: body);
    }

    // The tooltip sits inside the button node so its semantic tooltip (which
    // `find.byTooltip` relies on) is read together with the button.
    final tip = widget.tooltip;
    if (tip != null && tip.isNotEmpty) {
      body = Tooltip(message: tip, child: body);
    }
    return Semantics(
      container: true,
      button: true,
      enabled: enabled,
      selected: widget.selected,
      label: widget.semanticLabel,
      child: body,
    );
  }
}
