import 'dart:math' as math;
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/rendering.dart' show RenderStack;
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';

/// Interactive vector shape layer supporting tap-to-select, move, 4-corner
/// resize, rotation handle, and floating stroke/fill/width/delete toolbar.
class VectorShapeLayer extends StatelessWidget {
  const VectorShapeLayer({
    super.key,
    required this.shapes,
    required this.selectedId,
    required this.inkToolActive,
    required this.darkPaper,
    required this.tokens,
    required this.onSelect,
    required this.onUpdate,
    required this.onDelete,
    this.previewRect,
    this.previewKind,
    this.previewColor,
    this.lassoSelectedIds = const <String>{},
  });

  final List<VectorShapeItem> shapes;
  final String? selectedId;
  final bool inkToolActive;
  final bool darkPaper;
  final SlopTokens tokens;
  final ValueChanged<String?> onSelect;
  final ValueChanged<VectorShapeItem> onUpdate;
  final ValueChanged<String> onDelete;
  final Rect? previewRect;
  final VectorShapeKind? previewKind;
  final Color? previewColor;
  final Set<String> lassoSelectedIds;

  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  static Rect _rotatedBounds(VectorShapeItem s) {
    final rad = s.rotationDeg * math.pi / 180.0;
    final c = math.cos(rad).abs();
    final sn = math.sin(rad).abs();
    final bw = s.width * c + s.height * sn;
    final bh = s.width * sn + s.height * c;
    final cx = s.x + s.width * 0.5;
    final cy = s.y + s.height * 0.5;
    return Rect.fromCenter(center: Offset(cx, cy), width: bw, height: bh);
  }

  @override
  Widget build(BuildContext context) {
    VectorShapeItem? selectedShape;
    if (!inkToolActive && selectedId != null) {
      for (final s in shapes) {
        if (s.id == selectedId) {
          selectedShape = s;
          break;
        }
      }
    }
    final selectedBounds =
        selectedShape != null ? _rotatedBounds(selectedShape) : null;

    return LayoutBuilder(
      builder: (context, constraints) {
        final maxW = constraints.hasBoundedWidth ? constraints.maxWidth : null;
        final clampToolbarRight =
            maxW != null && selectedBounds != null && selectedBounds.left + 290.0 > maxW;

        return Stack(
          clipBehavior: Clip.none,
          children: <Widget>[
            for (final shape in shapes)
              Positioned(
                left: shape.x - 6,
                top: shape.y - 6,
                width: shape.width + 12,
                height: shape.height + 12,
                child: _InteractiveVectorShape(
                  key: ValueKey<String>(shape.id),
                  shape: shape,
                  selected: !inkToolActive && selectedId == shape.id,
                  lassoSelected: lassoSelectedIds.contains(shape.id),
                  inkToolActive: inkToolActive,
                  darkPaper: darkPaper,
                  tokens: tokens,
                  onSelect: () => onSelect(shape.id),
                  onUpdate: onUpdate,
                ),
              ),
            if (previewRect != null && previewKind != null)
              Positioned(
                left: previewRect!.left,
                top: previewRect!.top,
                width: math.max(1.0, previewRect!.width),
                height: math.max(1.0, previewRect!.height),
                child: IgnorePointer(
                  child: CustomPaint(
                    painter: _VectorShapeGeometryPainter(
                      kind: previewKind!,
                      strokeColor: previewColor ?? const Color(0xFF141413),
                      fillColor: null,
                      strokeWidth: 2.4,
                    ),
                  ),
                ),
              ),
            if (selectedShape != null && selectedBounds != null) ...<Widget>[
              // Top rotation handle placed inside outer Stack hit-test bounds
              Positioned(
                left: maxW != null
                    ? math.min(
                        math.max(0.0, selectedBounds.center.dx - 12),
                        math.max(0.0, maxW - 24.0),
                      )
                    : math.max(0.0, selectedBounds.center.dx - 12),
                top: math.max(2.0, selectedBounds.top - 32),
                child: _VectorRotateHandle(
                  shape: selectedShape,
                  tokens: tokens,
                  nonStylus: _nonStylus,
                  onUpdate: onUpdate,
                ),
              ),
              // Floating Mini-Toolbar placed inside outer Stack hit-test bounds
              Positioned(
                left: clampToolbarRight ? null : math.max(4.0, selectedBounds.left),
                right: clampToolbarRight ? 4.0 : null,
                top: math.max(4.0, selectedBounds.top - 68),
                child: _VectorMiniToolbar(
                  shape: selectedShape,
                  tokens: tokens,
                  onUpdate: onUpdate,
                  onDelete: () => onDelete(selectedShape!.id),
                ),
              ),
            ],
          ],
        );
      },
    );
  }
}

class _VectorRotateHandle extends StatelessWidget {
  const _VectorRotateHandle({
    required this.shape,
    required this.tokens,
    required this.nonStylus,
    required this.onUpdate,
  });

  final VectorShapeItem shape;
  final SlopTokens tokens;
  final Set<PointerDeviceKind> nonStylus;
  final ValueChanged<VectorShapeItem> onUpdate;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      supportedDevices: nonStylus,
      onPanUpdate: (d) {
        final box = context.findRenderObject() as RenderBox?;
        final stackBox = context.findAncestorRenderObjectOfType<RenderStack>();
        if (box == null || stackBox == null) return;
        final posInStack = stackBox.globalToLocal(d.globalPosition);
        final center = Offset(
          shape.x + shape.width / 2,
          shape.y + shape.height / 2,
        );
        final v = posInStack - center;
        if (v.distance < 4) return;
        var deg = math.atan2(v.dy, v.dx) * 180.0 / math.pi + 90.0;
        deg = ((deg % 360) + 360) % 360;
        final nearest15 = (deg / 15.0).round() * 15.0;
        if ((deg - nearest15).abs() < 4.0) {
          deg = nearest15 % 360.0;
        }
        onUpdate(shape.copyWith(rotationDeg: deg));
      },
      child: Tooltip(
        message: 'Rotate shape',
        child: Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: tokens.accent,
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 1.5),
          ),
          child: const Icon(
            Icons.rotate_right,
            size: 14,
            color: Colors.white,
          ),
        ),
      ),
    );
  }
}

class _VectorMiniToolbar extends StatelessWidget {
  const _VectorMiniToolbar({
    required this.shape,
    required this.tokens,
    required this.onUpdate,
    required this.onDelete,
  });

  final VectorShapeItem shape;
  final SlopTokens tokens;
  final ValueChanged<VectorShapeItem> onUpdate;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final canFill =
        shape.kind != VectorShapeKind.line && shape.kind != VectorShapeKind.arrow;
    return Material(
      color: Colors.transparent,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: tokens.glassStrong,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: tokens.glassBorderStrong),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadowColor,
              blurRadius: 10,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (final hex in kCuratedInkSwatches)
              GestureDetector(
                onTap: () {
                  final nextFill = shape.fillColorHex != null
                      ? '#24${hex.replaceAll('#', '')}'
                      : null;
                  onUpdate(
                    shape.copyWith(
                      strokeColorHex: hex,
                      fillColorHex: nextFill,
                      clearFillColor: nextFill == null,
                    ),
                  );
                },
                child: Container(
                  width: 15,
                  height: 15,
                  margin: const EdgeInsets.symmetric(horizontal: 2),
                  decoration: BoxDecoration(
                    color: hexToColor(hex),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: shape.strokeColorHex.toUpperCase() ==
                              hex.toUpperCase()
                          ? tokens.accent
                          : tokens.glassBorderStrong,
                      width: shape.strokeColorHex.toUpperCase() ==
                              hex.toUpperCase()
                          ? 2
                          : 1,
                    ),
                  ),
                ),
              ),
            const SizedBox(width: 6),
            for (final w in const <double>[1.5, 2.5, 4.0])
              InkWell(
                onTap: () => onUpdate(shape.copyWith(strokeWidth: w)),
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: (shape.strokeWidth - w).abs() < 0.3
                        ? tokens.accentSoft
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    w == 1.5 ? 'S' : (w == 2.5 ? 'M' : 'L'),
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            if (canFill) ...<Widget>[
              const SizedBox(width: 4),
              InkWell(
                onTap: () {
                  if (shape.fillColorHex != null) {
                    onUpdate(shape.copyWith(clearFillColor: true));
                  } else {
                    final clean = shape.strokeColorHex.replaceAll('#', '');
                    onUpdate(
                      shape.copyWith(fillColorHex: '#24$clean'),
                    );
                  }
                },
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: shape.fillColorHex != null
                        ? tokens.accentSoft
                        : tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    'Fill',
                    style: TextStyle(
                      color: shape.fillColorHex != null
                          ? tokens.accent
                          : tokens.text,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ],
            const SizedBox(width: 4),
            Tooltip(
              message: 'Delete shape',
              child: InkWell(
                onTap: onDelete,
                borderRadius: BorderRadius.circular(999),
                child: Padding(
                  padding: const EdgeInsets.all(3),
                  child: Icon(
                    Icons.delete_outline,
                    size: 16,
                    color: tokens.error,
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

class _InteractiveVectorShape extends StatefulWidget {
  const _InteractiveVectorShape({
    super.key,
    required this.shape,
    required this.selected,
    required this.lassoSelected,
    required this.inkToolActive,
    required this.darkPaper,
    required this.tokens,
    required this.onSelect,
    required this.onUpdate,
  });

  final VectorShapeItem shape;
  final bool selected;
  final bool lassoSelected;
  final bool inkToolActive;
  final bool darkPaper;
  final SlopTokens tokens;
  final VoidCallback onSelect;
  final ValueChanged<VectorShapeItem> onUpdate;

  @override
  State<_InteractiveVectorShape> createState() =>
      _InteractiveVectorShapeState();
}

class _InteractiveVectorShapeState extends State<_InteractiveVectorShape> {
  static const double _minSize = 24.0;
  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  late VectorShapeItem _latestShape;

  @override
  void initState() {
    super.initState();
    _latestShape = widget.shape;
  }

  @override
  void didUpdateWidget(covariant _InteractiveVectorShape oldWidget) {
    super.didUpdateWidget(oldWidget);
    _latestShape = widget.shape;
  }

  void _emitUpdate(VectorShapeItem next) {
    _latestShape = next;
    widget.onUpdate(next);
  }

  void _resizeCorner(String corner, Offset deltaLocal) {
    final s = _latestShape;
    // deltaLocal is already inside Transform.rotate (rotated local space).
    final localDx = deltaLocal.dx;
    final localDy = deltaLocal.dy;

    final w = s.width;
    final h = s.height;
    var nextW = w;
    var nextH = h;

    if (corner.contains('w')) {
      nextW = math.max(_minSize, w - localDx);
    } else if (corner.contains('e')) {
      nextW = math.max(_minSize, w + localDx);
    }

    if (corner.contains('n')) {
      nextH = math.max(_minSize, h - localDy);
    } else if (corner.contains('s')) {
      nextH = math.max(_minSize, h + localDy);
    }

    final dw = nextW - w;
    final dh = nextH - h;
    final shiftLocalX = corner.contains('e')
        ? dw * 0.5
        : (corner.contains('w') ? -dw * 0.5 : 0.0);
    final shiftLocalY = corner.contains('s')
        ? dh * 0.5
        : (corner.contains('n') ? -dh * 0.5 : 0.0);

    final rad = s.rotationDeg * math.pi / 180.0;
    final c = math.cos(rad);
    final sn = math.sin(rad);
    final shiftWorldX = shiftLocalX * c - shiftLocalY * sn;
    final shiftWorldY = shiftLocalX * sn + shiftLocalY * c;

    final newCx = s.x + w * 0.5 + shiftWorldX;
    final newCy = s.y + h * 0.5 + shiftWorldY;

    _emitUpdate(
      s.copyWith(
        x: newCx - nextW * 0.5,
        y: newCy - nextH * 0.5,
        width: nextW,
        height: nextH,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.shape;
    final rawStroke = hexToColor(s.strokeColorHex);
    final strokeColor = resolveStrokeRenderColor(
      rawStroke,
      isHighlighter: false,
      darkPaper: widget.darkPaper,
    );
    final fillColor = s.fillColorHex == null
        ? null
        : resolveStrokeRenderColor(
            hexToColor(s.fillColorHex!),
            isHighlighter: false,
            darkPaper: widget.darkPaper,
          );

    return Transform.rotate(
      angle: s.rotationDeg * math.pi / 180.0,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned.fill(
            left: 6,
            top: 6,
            right: 6,
            bottom: 6,
            child: GestureDetector(
              behavior: HitTestBehavior.translucent,
              supportedDevices: _nonStylus,
              onTap: widget.inkToolActive ? null : widget.onSelect,
              onPanUpdate: (!widget.inkToolActive && widget.selected)
                  ? (d) {
                      final cur = _latestShape;
                      final rad = cur.rotationDeg * math.pi / 180.0;
                      final c = math.cos(rad);
                      final sn = math.sin(rad);
                      final dxWorld = d.delta.dx * c - d.delta.dy * sn;
                      final dyWorld = d.delta.dx * sn + d.delta.dy * c;
                      _emitUpdate(
                        cur.copyWith(x: cur.x + dxWorld, y: cur.y + dyWorld),
                      );
                    }
                  : null,
              child: Container(
                decoration: BoxDecoration(
                  border: widget.selected
                      ? Border.all(
                          color: widget.tokens.accent.withValues(alpha: 0.78),
                          width: 1.2,
                        )
                      : widget.lassoSelected
                          ? Border.all(
                              color: const Color(0xFFD97757),
                              width: 1.4,
                            )
                          : null,
                ),
                child: SizedBox.expand(
                  child: CustomPaint(
                    painter: _VectorShapeGeometryPainter(
                      kind: s.kind,
                      strokeColor: strokeColor,
                      fillColor: fillColor,
                      strokeWidth: s.strokeWidth,
                    ),
                  ),
                ),
              ),
            ),
          ),
          if (widget.selected) ...<Widget>[
            _cornerHandle('nw', 0, 0),
            _cornerHandle('ne', s.width, 0),
            _cornerHandle('sw', 0, s.height),
            _cornerHandle('se', s.width, s.height),
          ],
        ],
      ),
    );
  }

  Widget _cornerHandle(String corner, double left, double top) {
    return Positioned(
      left: left,
      top: top,
      child: GestureDetector(
        supportedDevices: _nonStylus,
        onPanUpdate: (d) => _resizeCorner(corner, d.delta),
        child: Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: widget.tokens.accent, width: 2),
          ),
        ),
      ),
    );
  }
}

class _VectorShapeGeometryPainter extends CustomPainter {
  const _VectorShapeGeometryPainter({
    required this.kind,
    required this.strokeColor,
    required this.fillColor,
    required this.strokeWidth,
  });

  final VectorShapeKind kind;
  final Color strokeColor;
  final Color? fillColor;
  final double strokeWidth;

  @override
  void paint(Canvas canvas, Size size) {
    final pad = math.max(4.0, strokeWidth + 2.0);
    final rect = Rect.fromLTWH(
      pad,
      pad,
      math.max(4.0, size.width - pad * 2),
      math.max(4.0, size.height - pad * 2),
    );
    final strokePaint = Paint()
      ..color = strokeColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..isAntiAlias = true;
    final fillPaint = fillColor == null
        ? null
        : (Paint()
          ..color = fillColor!
          ..style = PaintingStyle.fill
          ..isAntiAlias = true);

    switch (kind) {
      case VectorShapeKind.rect:
        if (fillPaint != null) canvas.drawRect(rect, fillPaint);
        canvas.drawRect(rect, strokePaint);
      case VectorShapeKind.roundedRect:
        final radius = math.min(18.0, math.min(rect.width, rect.height) * 0.2);
        final rr = RRect.fromRectAndRadius(rect, Radius.circular(radius));
        if (fillPaint != null) canvas.drawRRect(rr, fillPaint);
        canvas.drawRRect(rr, strokePaint);
      case VectorShapeKind.ellipse:
        if (fillPaint != null) canvas.drawOval(rect, fillPaint);
        canvas.drawOval(rect, strokePaint);
      case VectorShapeKind.triangle:
        final path = Path()
          ..moveTo(rect.center.dx, rect.top)
          ..lineTo(rect.right, rect.bottom)
          ..lineTo(rect.left, rect.bottom)
          ..close();
        if (fillPaint != null) canvas.drawPath(path, fillPaint);
        canvas.drawPath(path, strokePaint);
      case VectorShapeKind.diamond:
        final path = Path()
          ..moveTo(rect.center.dx, rect.top)
          ..lineTo(rect.right, rect.center.dy)
          ..lineTo(rect.center.dx, rect.bottom)
          ..lineTo(rect.left, rect.center.dy)
          ..close();
        if (fillPaint != null) canvas.drawPath(path, fillPaint);
        canvas.drawPath(path, strokePaint);
      case VectorShapeKind.line:
        canvas.drawLine(
          Offset(rect.left, rect.center.dy),
          Offset(rect.right, rect.center.dy),
          strokePaint,
        );
      case VectorShapeKind.arrow:
        final start = Offset(rect.left, rect.center.dy);
        final end = Offset(rect.right, rect.center.dy);
        canvas.drawLine(start, end, strokePaint);
        final head = math.min(18.0, math.max(9.0, rect.width * 0.14));
        final p1 = Offset(end.dx - head, end.dy - head * 0.58);
        final p2 = Offset(end.dx - head, end.dy + head * 0.58);
        canvas.drawLine(end, p1, strokePaint);
        canvas.drawLine(end, p2, strokePaint);
    }
  }

  @override
  bool shouldRepaint(covariant _VectorShapeGeometryPainter oldDelegate) =>
      oldDelegate.kind != kind ||
      oldDelegate.strokeColor != strokeColor ||
      oldDelegate.fillColor != fillColor ||
      oldDelegate.strokeWidth != strokeWidth;
}
