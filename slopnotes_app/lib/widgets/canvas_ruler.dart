import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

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

class CanvasRulerOverlay extends StatelessWidget {
  const CanvasRulerOverlay({
    super.key,
    required this.ruler,
    required this.tokens,
    required this.onChange,
  });

  final RulerState ruler;
  final SlopTokens tokens;
  final ValueChanged<RulerState> onChange;

  @override
  Widget build(BuildContext context) {
    if (!ruler.visible) return const SizedBox.shrink();
    final deg = ((ruler.angleRad * 180 / math.pi) % 360).round();

    return Positioned(
      left: ruler.center.dx - ruler.length / 2,
      top: ruler.center.dy - 26,
      width: ruler.length,
      height: 52,
      child: Transform.rotate(
        angle: ruler.angleRad,
        child: GestureDetector(
          onPanUpdate: (d) {
            onChange(ruler.copyWith(center: ruler.center + d.delta));
          },
          child: Container(
            decoration: BoxDecoration(
              color: tokens.glassStrong.withValues(alpha: 0.85),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: tokens.glassBorder, width: 1.2),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.2),
                  blurRadius: 12,
                ),
              ],
            ),
            child: Row(
              children: <Widget>[
                IconButton(
                  tooltip: 'Rotate -5°',
                  icon: Icon(Icons.rotate_left, size: 16, color: tokens.text),
                  onPressed: () => onChange(
                    ruler.copyWith(angleRad: ruler.angleRad - math.pi / 36),
                  ),
                ),
                Expanded(
                  child: CustomPaint(
                    painter: _RulerTickPainter(color: tokens.textMuted),
                    child: Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.accentSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '$deg°',
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Rotate +5°',
                  icon: Icon(Icons.rotate_right, size: 16, color: tokens.text),
                  onPressed: () => onChange(
                    ruler.copyWith(angleRad: ruler.angleRad + math.pi / 36),
                  ),
                ),
                IconButton(
                  tooltip: 'Close ruler',
                  icon: Icon(Icons.close, size: 16, color: tokens.textMuted),
                  onPressed: () => onChange(ruler.copyWith(visible: false)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _RulerTickPainter extends CustomPainter {
  _RulerTickPainter({required this.color});
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = color.withValues(alpha: 0.5)
      ..strokeWidth = 1;
    for (double x = 8; x < size.width - 8; x += 12) {
      final isMajor = ((x - 8) / 12).round() % 5 == 0;
      canvas.drawLine(
        Offset(x, 0),
        Offset(x, isMajor ? 12 : 6),
        p,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _RulerTickPainter oldDelegate) =>
      oldDelegate.color != color;
}
