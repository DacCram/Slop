import 'dart:math' as math;
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/gestures.dart' show EagerGestureRecognizer;
import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';
import 'glass/glass.dart';

class RulerState {
  const RulerState({
    this.visible = false,
    this.center = const Offset(420, 320),
    this.angleRad = 0.0,
    this.length = 520.0,
  });

  final bool visible;
  final Offset center;
  final double angleRad;
  final double length;

  RulerState copyWith({
    bool? visible,
    Offset? center,
    double? angleRad,
    double? length,
  }) {
    return RulerState(
      visible: visible ?? this.visible,
      center: center ?? this.center,
      angleRad: angleRad ?? this.angleRad,
      length: length ?? this.length,
    );
  }
}

class CanvasRulerStylusTarget {
  const CanvasRulerStylusTarget({
    required this.context,
    required this.onPointerEvent,
  });

  final BuildContext context;
  final void Function(PointerEvent localEvent) onPointerEvent;
}

class CanvasRulerOverlay extends StatefulWidget {
  const CanvasRulerOverlay({
    super.key,
    required this.ruler,
    required this.tokens,
    required this.onChange,
  });

  final RulerState ruler;
  final SlopTokens tokens;
  final ValueChanged<RulerState> onChange;

  static const double minLength = 240.0;
  static const double maxLength = 1100.0;
  static const double rulerHeight = 64.0;
  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  static final List<CanvasRulerStylusTarget> _stylusTargets =
      <CanvasRulerStylusTarget>[];

  static void registerStylusTarget(CanvasRulerStylusTarget target) {
    _stylusTargets.removeWhere(
      (t) => !t.context.mounted || identical(t.context, target.context),
    );
    _stylusTargets.add(target);
  }

  static void unregisterStylusTarget(BuildContext context) {
    _stylusTargets.removeWhere(
      (t) => !t.context.mounted || identical(t.context, context),
    );
  }

  @override
  State<CanvasRulerOverlay> createState() => _CanvasRulerOverlayState();
}

class _CanvasRulerOverlayState extends State<CanvasRulerOverlay> {
  final Map<int, CanvasRulerStylusTarget> _forwardedStylusPointers =
      <int, CanvasRulerStylusTarget>{};
  late RulerState _latestRuler;

  @override
  void initState() {
    super.initState();
    _latestRuler = widget.ruler;
  }

  @override
  void didUpdateWidget(covariant CanvasRulerOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    _latestRuler = widget.ruler;
  }

  void _emitRulerChange(RulerState next) {
    _latestRuler = next;
    widget.onChange(next);
  }

  bool _isStylusKind(PointerDeviceKind kind) =>
      kind == PointerDeviceKind.stylus ||
      kind == PointerDeviceKind.invertedStylus;

  CanvasRulerStylusTarget? _findTargetForGlobalPosition(Offset globalPos) {
    final rulerBox = context.findRenderObject() as RenderBox?;
    CanvasRulerStylusTarget? best;
    for (var i = CanvasRulerOverlay._stylusTargets.length - 1; i >= 0; i--) {
      final t = CanvasRulerOverlay._stylusTargets[i];
      if (!t.context.mounted) continue;
      final box = t.context.findRenderObject() as RenderBox?;
      if (box == null || !box.hasSize) continue;
      final local = box.globalToLocal(globalPos);
      if (!(Offset.zero & box.size).contains(local)) continue;
      if (rulerBox != null && _sharesAncestor(t.context, context)) {
        return t;
      }
      best ??= t;
    }
    return best;
  }

  bool _sharesAncestor(BuildContext a, BuildContext b) {
    final ancestorsA = <Element>{};
    a.visitAncestorElements((el) {
      ancestorsA.add(el);
      return el.widget is! Stack;
    });
    var shared = false;
    b.visitAncestorElements((el) {
      if (ancestorsA.contains(el)) {
        shared = true;
        return false;
      }
      return el.widget is! Stack;
    });
    return shared;
  }

  void _forwardToTarget(CanvasRulerStylusTarget target, PointerEvent event) {
    if (!target.context.mounted) return;
    final targetBox = target.context.findRenderObject() as RenderBox?;
    if (targetBox == null || !targetBox.hasSize) return;
    final inv = Matrix4.tryInvert(targetBox.getTransformTo(null));
    if (inv == null) return;
    target.onPointerEvent(event.transformed(inv));
  }

  void _handlePointerDown(PointerDownEvent e) {
    if (!_isStylusKind(e.kind)) return;
    final target = _findTargetForGlobalPosition(e.position);
    if (target == null) return;
    _forwardedStylusPointers[e.pointer] = target;
    _forwardToTarget(target, e);
  }

  void _handlePointerMove(PointerMoveEvent e) {
    final target = _forwardedStylusPointers[e.pointer];
    if (target == null) return;
    _forwardToTarget(target, e);
  }

  void _handlePointerUpOrCancel(PointerEvent e) {
    final target = _forwardedStylusPointers.remove(e.pointer);
    if (target == null) return;
    _forwardToTarget(target, e);
  }

  void _resizeEnd({required bool isRight, required Offset deltaLocal}) {
    final ruler = _latestRuler;
    final ux = math.cos(ruler.angleRad);
    final uy = math.sin(ruler.angleRad);
    // deltaLocal is already inside Transform.rotate, so local +x is along the ruler.
    final deltaLen = isRight ? deltaLocal.dx : -deltaLocal.dx;
    final nextLen = (ruler.length + deltaLen).clamp(
      CanvasRulerOverlay.minLength,
      CanvasRulerOverlay.maxLength,
    );
    final applied = nextLen - ruler.length;
    if (applied.abs() < 0.01) return;
    final shift = (isRight ? 0.5 : -0.5) * applied;
    _emitRulerChange(
      ruler.copyWith(
        length: nextLen,
        center: Offset(
          ruler.center.dx + ux * shift,
          ruler.center.dy + uy * shift,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ruler = widget.ruler;
    final tokens = widget.tokens;
    if (!ruler.visible) return const SizedBox.shrink();
    final deg = ((ruler.angleRad * 180 / math.pi).round() % 360 + 360) % 360;

    return Transform.rotate(
      angle: ruler.angleRad,
      child: Listener(
        behavior: HitTestBehavior.translucent,
        onPointerDown: _handlePointerDown,
        onPointerMove: _handlePointerMove,
        onPointerUp: _handlePointerUpOrCancel,
        onPointerCancel: _handlePointerUpOrCancel,
        child: SizedBox(
          width: ruler.length,
          height: CanvasRulerOverlay.rulerHeight,
          child: Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              Positioned.fill(
                left: 8,
                right: 8,
                child: GestureDetector(
                  supportedDevices: CanvasRulerOverlay._nonStylus,
                  onPanUpdate: (d) {
                    final cur = _latestRuler;
                    final c = math.cos(cur.angleRad);
                    final s = math.sin(cur.angleRad);
                    final dxParent = d.delta.dx * c - d.delta.dy * s;
                    final dyParent = d.delta.dx * s + d.delta.dy * c;
                    _emitRulerChange(
                      cur.copyWith(
                        center: cur.center + Offset(dxParent, dyParent),
                      ),
                    );
                  },
                  child: GlassSurface(
                    tokens: tokens,
                    strong: true,
                    radius: 28,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 4,
                    ),
                    child: Column(
                      children: <Widget>[
                        SizedBox(
                          height: 12,
                          width: double.infinity,
                          child: CustomPaint(
                            painter: _RulerTickPainter(
                              color: tokens.textMuted,
                              accent: tokens.accent,
                            ),
                          ),
                        ),
                        Expanded(
                          child: Row(
                            children: <Widget>[
                              _RulerStylusBlockedOrb(
                                tokens: tokens,
                                tooltip: 'Rotate -5°',
                                icon: Icons.rotate_left,
                                onTap: () {
                                  final cur = _latestRuler;
                                  _emitRulerChange(
                                    cur.copyWith(
                                      angleRad: cur.angleRad - math.pi / 36,
                                    ),
                                  );
                                },
                              ),
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.accentSoft,
                                  borderRadius: BorderRadius.circular(
                                    GlassMetrics.capsuleRadius,
                                  ),
                                ),
                                child: Text(
                                  '$deg°',
                                  style: TextStyle(
                                    color: tokens.accent,
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w700,
                                    fontFeatures: const <FontFeature>[
                                      FontFeature.tabularFigures(),
                                    ],
                                  ),
                                ),
                              ),
                              if (ruler.length >= 320) ...<Widget>[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: tokens.surfaceSoft,
                                    borderRadius: BorderRadius.circular(
                                      GlassMetrics.capsuleRadius,
                                    ),
                                  ),
                                  child: Text(
                                    '${ruler.length.round()}px',
                                    style: TextStyle(
                                      color: tokens.textMuted,
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ],
                              Expanded(
                                child: ruler.length >= 430
                                    ? Center(
                                        child: Text(
                                          'DRAW ALONG EDGE · 15° SNAP',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            color: tokens.textSubtle,
                                            fontSize: 9.5,
                                            fontWeight: FontWeight.w700,
                                            letterSpacing: 0.7,
                                          ),
                                        ),
                                      )
                                    : const SizedBox.shrink(),
                              ),
                              GestureDetector(
                                supportedDevices: CanvasRulerOverlay._nonStylus,
                                onPanUpdate: (d) {
                                  final cur = _latestRuler;
                                  final box =
                                      context.findRenderObject() as RenderBox?;
                                  if (box == null) return;
                                  final centerGlobal = box.localToGlobal(
                                    Offset(
                                      cur.length / 2,
                                      CanvasRulerOverlay.rulerHeight / 2,
                                    ),
                                  );
                                  final v = d.globalPosition - centerGlobal;
                                  if (v.distance < 8) return;
                                  var rawDeg =
                                      math.atan2(v.dy, v.dx) * 180.0 / math.pi;
                                  final nearest15 =
                                      (rawDeg / 15.0).round() * 15.0;
                                  if ((rawDeg - nearest15).abs() < 4.0) {
                                    rawDeg = nearest15;
                                  }
                                  _emitRulerChange(
                                    cur.copyWith(
                                      angleRad: rawDeg * math.pi / 180.0,
                                    ),
                                  );
                                },
                                child: Tooltip(
                                  message: 'Drag to rotate ruler',
                                  child: MouseRegion(
                                    cursor: SystemMouseCursors.grab,
                                    child: Container(
                                      width: GlassMetrics.orbSmall,
                                      height: GlassMetrics.orbSmall,
                                      decoration: BoxDecoration(
                                        color: tokens.accentSoft,
                                        shape: BoxShape.circle,
                                        border: Border.all(
                                          color: tokens.accent
                                              .withValues(alpha: 0.35),
                                        ),
                                      ),
                                      child: Icon(
                                        Icons.sync,
                                        size: 15,
                                        color: tokens.accent,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 4),
                              _RulerStylusBlockedOrb(
                                tokens: tokens,
                                tooltip: 'Rotate +5°',
                                icon: Icons.rotate_right,
                                onTap: () {
                                  final cur = _latestRuler;
                                  _emitRulerChange(
                                    cur.copyWith(
                                      angleRad: cur.angleRad + math.pi / 36,
                                    ),
                                  );
                                },
                              ),
                              const SizedBox(width: 4),
                              _RulerStylusBlockedOrb(
                                tokens: tokens,
                                tooltip: 'Close ruler',
                                icon: Icons.close,
                                onTap: () {
                                  final cur = _latestRuler;
                                  _emitRulerChange(
                                    cur.copyWith(visible: false),
                                  );
                                },
                              ),
                            ],
                          ),
                        ),
                        SizedBox(
                          height: 8,
                          width: double.infinity,
                          child: CustomPaint(
                            painter: _RulerTickPainter(
                              color: tokens.textMuted,
                              accent: tokens.accent,
                              fromBottom: true,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),

              // Left circular resize end-cap
              Positioned(
                left: 0,
                top: (CanvasRulerOverlay.rulerHeight - 20) / 2,
                child: GestureDetector(
                  supportedDevices: CanvasRulerOverlay._nonStylus,
                  onPanUpdate: (d) =>
                      _resizeEnd(isRight: false, deltaLocal: d.delta),
                  child: Tooltip(
                    message: 'Resize ruler',
                    child: _RulerEndCap(tokens: tokens),
                  ),
                ),
              ),
              // Right circular resize end-cap
              Positioned(
                right: 0,
                top: (CanvasRulerOverlay.rulerHeight - 20) / 2,
                child: GestureDetector(
                  supportedDevices: CanvasRulerOverlay._nonStylus,
                  onPanUpdate: (d) =>
                      _resizeEnd(isRight: true, deltaLocal: d.delta),
                  child: Tooltip(
                    message: 'Resize ruler',
                    child: _RulerEndCap(tokens: tokens),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Circular resize end-cap: paper knob with an ink-blue ring and one soft
/// shadow.
class _RulerEndCap extends StatelessWidget {
  const _RulerEndCap({required this.tokens});

  final SlopTokens tokens;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: SystemMouseCursors.resizeLeftRight,
      child: Container(
        width: 20,
        height: 20,
        decoration: BoxDecoration(
          color: tokens.paper,
          shape: BoxShape.circle,
          border: Border.all(color: tokens.accent, width: 2),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadowColor,
              blurRadius: 8,
              offset: const Offset(0, 2),
            ),
          ],
        ),
      ),
    );
  }
}

class _RulerTickPainter extends CustomPainter {
  _RulerTickPainter({
    required this.color,
    required this.accent,
    this.fromBottom = false,
  });

  final Color color;
  final Color accent;
  final bool fromBottom;

  @override
  void paint(Canvas canvas, Size size) {
    final minor = Paint()
      ..color = color.withValues(alpha: 0.35)
      ..strokeWidth = 1;
    final major = Paint()
      ..color = accent
      ..strokeWidth = 1.4;
    for (double x = 0; x <= size.width; x += 20) {
      final isMajor = x.round() % 100 == 0;
      final tickLen = isMajor ? size.height : size.height * 0.55;
      final y0 = fromBottom ? size.height : 0.0;
      final y1 = fromBottom ? size.height - tickLen : tickLen;
      canvas.drawLine(
        Offset(x, y0),
        Offset(x, y1),
        isMajor ? major : minor,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _RulerTickPainter oldDelegate) =>
      oldDelegate.color != color ||
      oldDelegate.accent != accent ||
      oldDelegate.fromBottom != fromBottom;
}

class _RulerStylusBlockedOrb extends StatefulWidget {
  const _RulerStylusBlockedOrb({
    required this.tokens,
    required this.tooltip,
    required this.icon,
    required this.onTap,
  });

  final SlopTokens tokens;
  final String tooltip;
  final IconData icon;
  final VoidCallback onTap;

  @override
  State<_RulerStylusBlockedOrb> createState() => _RulerStylusBlockedOrbState();
}

class _RulerStylusBlockedOrbState extends State<_RulerStylusBlockedOrb> {
  static const Set<PointerDeviceKind> _stylusOnly = <PointerDeviceKind>{
    PointerDeviceKind.stylus,
    PointerDeviceKind.invertedStylus,
  };

  bool _lastDownWasStylus = false;

  @override
  Widget build(BuildContext context) {
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (e) {
        _lastDownWasStylus = e.kind == PointerDeviceKind.stylus ||
            e.kind == PointerDeviceKind.invertedStylus;
      },
      child: RawGestureDetector(
        gestures: <Type, GestureRecognizerFactory>{
          EagerGestureRecognizer:
              GestureRecognizerFactoryWithHandlers<EagerGestureRecognizer>(
            () => EagerGestureRecognizer(supportedDevices: _stylusOnly),
            (EagerGestureRecognizer instance) {},
          ),
        },
        child: GlassOrb(
          tokens: widget.tokens,
          tooltip: widget.tooltip,
          icon: widget.icon,
          size: GlassMetrics.orbSmall,
          iconSize: 15,
          // Fits the 36px control row of the 64px ruler band.
          minTapTarget: 0,
          onPressed: () {
            if (_lastDownWasStylus) return;
            widget.onTap();
          },
        ),
      ),
    );
  }
}
