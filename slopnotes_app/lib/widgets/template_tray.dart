import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

enum AccountingTemplateTileKind { tKeyboard, tStylus, spl, sofp }

/// Accounting template tray: tap a tile to place at viewport center, or drag
/// onto the canvas to place at the drop location.
class TemplateTray extends StatelessWidget {
  const TemplateTray({
    super.key,
    required this.tokens,
    required this.onPlace,
  });

  final SlopTokens tokens;
  final void Function(AccountingTemplateTileKind kind, Offset? globalDropPos)
      onPlace;

  static const _items = <({
    AccountingTemplateTileKind tile,
    String label,
    String hint,
  })>[
    (
      tile: AccountingTemplateTileKind.tKeyboard,
      label: 'T-account',
      hint: 'Typed title',
    ),
    (
      tile: AccountingTemplateTileKind.tStylus,
      label: 'T-account',
      hint: 'Handwritten title',
    ),
    (
      tile: AccountingTemplateTileKind.spl,
      label: 'Profit or loss',
      hint: 'SPL',
    ),
    (
      tile: AccountingTemplateTileKind.sofp,
      label: 'Financial position',
      hint: 'SOFP',
    ),
  ];

  static ({AccountingShapeKind kind, bool handwritten}) resolveSpec(
    AccountingTemplateTileKind tile,
  ) {
    return switch (tile) {
      AccountingTemplateTileKind.tKeyboard => (
          kind: AccountingShapeKind.tAccount,
          handwritten: false,
        ),
      AccountingTemplateTileKind.tStylus => (
          kind: AccountingShapeKind.tAccount,
          handwritten: true,
        ),
      AccountingTemplateTileKind.spl => (
          kind: AccountingShapeKind.spl,
          handwritten: false,
        ),
      AccountingTemplateTileKind.sofp => (
          kind: AccountingShapeKind.sofp,
          handwritten: false,
        ),
    };
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 248,
      child: GridView.count(
        crossAxisCount: 2,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        childAspectRatio: 1.12,
        children: <Widget>[
          for (final item in _items)
            _TemplateTile(
              tokens: tokens,
              tile: item.tile,
              label: item.label,
              hint: item.hint,
              onTap: () => onPlace(item.tile, null),
              onDrop: (pos) => onPlace(item.tile, pos),
            ),
        ],
      ),
    );
  }
}

class _TemplateTile extends StatelessWidget {
  const _TemplateTile({
    required this.tokens,
    required this.tile,
    required this.label,
    required this.hint,
    required this.onTap,
    required this.onDrop,
  });

  final SlopTokens tokens;
  final AccountingTemplateTileKind tile;
  final String label;
  final String hint;
  final VoidCallback onTap;
  final ValueChanged<Offset> onDrop;

  @override
  Widget build(BuildContext context) {
    // Template previews are content, so they sit on opaque paper inside the
    // glass tray; the whole tile presses like any other glass control.
    final card = GlassPressable(
      onPressed: onTap,
      builder: (context, state) {
        final highlighted = state.hovered || state.focused;
        return AnimatedContainer(
          duration: GlassMetrics.motion(context, GlassMetrics.press),
          padding: const EdgeInsets.fromLTRB(10, 10, 10, 8),
          decoration: BoxDecoration(
            color: tokens.paper,
            borderRadius: BorderRadius.circular(GlassMetrics.thumbRadius),
            border: Border.all(
              color: highlighted ? tokens.accent : tokens.glassBorderStrong,
              width: highlighted ? 1.5 : 1,
            ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.glassShadow,
                blurRadius: highlighted ? 14 : 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: CustomPaint(
                  size: const Size(double.infinity, double.infinity),
                  painter: _TemplatePreviewPainter(
                    tile: tile,
                    color: highlighted ? tokens.accent : tokens.text,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              // Scale down rather than ellipsise: 'Financial position' is
              // a few pixels wider than the tile.
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(
                  label,
                  maxLines: 1,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Text(
                hint,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.textSubtle,
                  fontSize: 10.5,
                ),
              ),
            ],
          ),
        );
      },
    );

    return Draggable<AccountingTemplateTileKind>(
      data: tile,
      feedback: Material(
        color: Colors.transparent,
        child: Container(
          width: 110,
          height: 76,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: tokens.paper.withValues(alpha: 0.92),
            borderRadius: BorderRadius.circular(GlassMetrics.thumbRadius),
            border: Border.all(color: tokens.accent, width: 2),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.glassShadow,
                blurRadius: 18,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: CustomPaint(
            painter: _TemplatePreviewPainter(tile: tile, color: tokens.accent),
          ),
        ),
      ),
      childWhenDragging: Opacity(opacity: 0.4, child: card),
      onDragEnd: (details) {
        if (details.offset != Offset.zero) {
          onDrop(details.offset + const Offset(55, 38));
        }
      },
      child: card,
    );
  }
}

class _TemplatePreviewPainter extends CustomPainter {
  _TemplatePreviewPainter({required this.tile, required this.color});

  final AccountingTemplateTileKind tile;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / 64.0;
    final sy = size.height / 40.0;
    final p = Paint()
      ..color = color.withValues(alpha: 0.72)
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;

    if (tile == AccountingTemplateTileKind.tKeyboard ||
        tile == AccountingTemplateTileKind.tStylus) {
      if (tile == AccountingTemplateTileKind.tStylus) {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(16 * sx, 3 * sy, 32 * sx, 8 * sy),
            const Radius.circular(3),
          ),
          Paint()
            ..color = color.withValues(alpha: 0.45)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.0,
        );
      } else {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(22 * sx, 5 * sy, 20 * sx, 3 * sy),
            const Radius.circular(1.5),
          ),
          Paint()..color = color.withValues(alpha: 0.55),
        );
      }
      canvas.drawLine(Offset(6 * sx, 15 * sy), Offset(58 * sx, 15 * sy), p);
      canvas.drawLine(Offset(32 * sx, 15 * sy), Offset(32 * sx, 37 * sy), p);
      final rowP = Paint()
        ..color = color.withValues(alpha: 0.28)
        ..strokeWidth = 1.0;
      for (final y in <double>[21, 27, 33]) {
        canvas.drawLine(Offset(9 * sx, y * sy), Offset(29 * sx, y * sy), rowP);
        canvas.drawLine(Offset(35 * sx, y * sy), Offset(55 * sx, y * sy), rowP);
      }
      return;
    }

    final rows = tile == AccountingTemplateTileKind.spl
        ? const <int>[0, 0, 1, 0, 1, 0, 2]
        : const <int>[3, 0, 1, 3, 0, 1, 2];
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(6 * sx, 3 * sy, 30 * sx, 3 * sy),
        const Radius.circular(1.5),
      ),
      Paint()..color = color.withValues(alpha: 0.6),
    );
    for (var i = 0; i < rows.length; i++) {
      final r = rows[i];
      final y = (10 + i * 4.3) * sy;
      final labelW = r == 3 ? 18 : (r == 0 ? 24 : 28);
      canvas.drawRect(
        Rect.fromLTWH((r == 0 ? 10 : 6) * sx, y, labelW * sx, 1.6 * sy),
        Paint()..color = color.withValues(alpha: r == 0 ? 0.32 : 0.62),
      );
      if (r != 3) {
        canvas.drawRect(
          Rect.fromLTWH(46 * sx, y, 12 * sx, 1.6 * sy),
          Paint()..color = color.withValues(alpha: r == 0 ? 0.32 : 0.7),
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _TemplatePreviewPainter oldDelegate) =>
      oldDelegate.tile != tile || oldDelegate.color != color;
}
