import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import '../models/ink.dart';
import '../theme/slop_theme.dart';

/// Magnified writing loupe anchored at the bottom of the editor for crisp
/// close-up Apple Pencil writing while keeping full-page context visible.
class ZoomWindowOverlay extends StatefulWidget {
  const ZoomWindowOverlay({
    super.key,
    required this.tokens,
    required this.inkDoc,
    required this.pageIndex,
    required this.targetRect,
    required this.penColorArgb,
    required this.penWidthNorm,
    required this.onAdvanceTarget,
    required this.onClose,
    required this.onStrokeCommitted,
  });

  final SlopTokens tokens;
  final InkDocument inkDoc;
  final int pageIndex;
  final Rect targetRect;
  final int penColorArgb;
  final double penWidthNorm;
  final VoidCallback onAdvanceTarget;
  final VoidCallback onClose;
  final VoidCallback onStrokeCommitted;

  @override
  State<ZoomWindowOverlay> createState() => _ZoomWindowOverlayState();
}

class _ZoomWindowOverlayState extends State<ZoomWindowOverlay> {
  int? _activePointer;

  void _onDown(PointerDownEvent e) {
    if (e.kind != PointerDeviceKind.stylus &&
        e.kind != PointerDeviceKind.invertedStylus) {
      return;
    }
    _activePointer = e.pointer;
    final box = context.findRenderObject() as RenderBox?;
    if (box == null) return;
    final pt = _localToNormalized(e.localPosition, box.size);
    widget.inkDoc.beginStroke(
      pageIndex: widget.pageIndex,
      point: InkPoint(
        x: pt.dx,
        y: pt.dy,
        pressure: e.pressure,
        tilt: e.tilt,
      ),
      width: widget.penWidthNorm,
      colorArgb: widget.penColorArgb,
    );
  }

  void _onMove(PointerMoveEvent e) {
    if (e.pointer != _activePointer) return;
    final box = context.findRenderObject() as RenderBox?;
    if (box == null) return;
    final pt = _localToNormalized(e.localPosition, box.size);
    widget.inkDoc.appendPoint(
      InkPoint(
        x: pt.dx,
        y: pt.dy,
        pressure: e.pressure,
        tilt: e.tilt,
      ),
    );
  }

  void _onUp(PointerEvent e) {
    if (e.pointer != _activePointer) return;
    _activePointer = null;
    widget.inkDoc.endStroke();
    widget.onStrokeCommitted();
  }

  Offset _localToNormalized(Offset local, Size size) {
    final u = (local.dx / size.width.clamp(1, 2000)).clamp(0.0, 1.0);
    final v = (local.dy / size.height.clamp(1, 2000)).clamp(0.0, 1.0);
    return Offset(
      widget.targetRect.left + u * widget.targetRect.width,
      widget.targetRect.top + v * widget.targetRect.height,
    );
  }

  @override
  Widget build(BuildContext context) {
    return SlopGlassCard(
      tokens: widget.tokens,
      strong: true,
      borderRadius: 18,
      padding: const EdgeInsets.all(10),
      child: SizedBox(
        width: 460,
        height: 170,
        child: Column(
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(Icons.zoom_in, size: 15, color: widget.tokens.accent),
                const SizedBox(width: 6),
                Text(
                  'Zoom Window (2.4×)',
                  style: TextStyle(
                    color: widget.tokens.text,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const Spacer(),
                TextButton.icon(
                  onPressed: widget.onAdvanceTarget,
                  icon: Icon(
                    Icons.arrow_forward,
                    size: 14,
                    color: widget.tokens.accent,
                  ),
                  label: Text(
                    'Next',
                    style: TextStyle(
                      color: widget.tokens.accent,
                      fontSize: 12,
                    ),
                  ),
                ),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  onPressed: widget.onClose,
                  icon: Icon(
                    Icons.close,
                    size: 16,
                    color: widget.tokens.textMuted,
                  ),
                ),
              ],
            ),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Listener(
                  onPointerDown: _onDown,
                  onPointerMove: _onMove,
                  onPointerUp: _onUp,
                  onPointerCancel: _onUp,
                  child: Container(
                    color: const Color(0xFFFBF6EA),
                    child: CustomPaint(
                      size: Size.infinite,
                      painter: _ZoomLoupePainter(
                        inkDoc: widget.inkDoc,
                        pageIndex: widget.pageIndex,
                        targetRect: widget.targetRect,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ZoomLoupePainter extends CustomPainter {
  _ZoomLoupePainter({
    required this.inkDoc,
    required this.pageIndex,
    required this.targetRect,
  }) : super(repaint: Listenable.merge(<Listenable>[inkDoc, inkDoc.activeListenable]));

  final InkDocument inkDoc;
  final int pageIndex;
  final Rect targetRect;

  @override
  void paint(Canvas canvas, Size size) {
    // Subtle ruled lines inside the zoom window.
    final linePaint = Paint()
      ..color = const Color(0xFF94A3B8).withValues(alpha: 0.28)
      ..strokeWidth = 1;
    for (double y = 32; y < size.height; y += 32) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
    }

    final strokes = <InkStroke>[
      ...inkDoc.strokesForPage(pageIndex),
      if (inkDoc.activeStroke != null &&
          inkDoc.activeStroke!.pageIndex == pageIndex)
        inkDoc.activeStroke!,
    ];

    for (final s in strokes) {
      if (!s.bounds.overlaps(targetRect)) continue;
      final p = Paint()
        ..color = Color(s.colorArgb)
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..strokeWidth = 2.6;
      for (var i = 1; i < s.points.length; i++) {
        final a = s.points[i - 1];
        final b = s.points[i];
        canvas.drawLine(
          Offset(
            ((a.x - targetRect.left) / targetRect.width) * size.width,
            ((a.y - targetRect.top) / targetRect.height) * size.height,
          ),
          Offset(
            ((b.x - targetRect.left) / targetRect.width) * size.width,
            ((b.y - targetRect.top) / targetRect.height) * size.height,
          ),
          p,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ZoomLoupePainter oldDelegate) => true;
}
