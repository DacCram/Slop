import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';

/// Renders blank accounting templates (T-Account, SPL, SOFP).
///
/// Crucial Apple Pencil rule: when [inkToolActive] is true, stylus pointers
/// pass straight through to the ink canvas below so writing on top of a
/// template draws ink and NEVER triggers its edit menu.
class AccountingShapeLayer extends StatelessWidget {
  const AccountingShapeLayer({
    super.key,
    required this.shapes,
    required this.inkToolActive,
    required this.selectedId,
    required this.darkPaper,
    required this.onSelect,
    required this.onUpdate,
    required this.onDelete,
  });

  final List<AccountingShapeItem> shapes;
  final bool inkToolActive;
  final String? selectedId;
  final bool darkPaper;
  final ValueChanged<String?> onSelect;
  final ValueChanged<AccountingShapeItem> onUpdate;
  final ValueChanged<String> onDelete;

  @override
  Widget build(BuildContext context) {
    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        for (final item in shapes)
          Positioned(
            left: item.x,
            top: item.y,
            width: item.width,
            height: item.height,
            child: IgnorePointer(
              ignoring: inkToolActive,
              child: _AccountingTemplateCard(
                item: item,
                selected: selectedId == item.id,
                darkPaper: darkPaper,
                onTap: () => onSelect(item.id),
                onUpdate: onUpdate,
                onDelete: () => onDelete(item.id),
              ),
            ),
          ),
      ],
    );
  }
}

class _AccountingTemplateCard extends StatelessWidget {
  const _AccountingTemplateCard({
    required this.item,
    required this.selected,
    required this.darkPaper,
    required this.onTap,
    required this.onUpdate,
    required this.onDelete,
  });

  final AccountingShapeItem item;
  final bool selected;
  final bool darkPaper;
  final VoidCallback onTap;
  final ValueChanged<AccountingShapeItem> onUpdate;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final fg = darkPaper ? const Color(0xFFF3EFEA) : const Color(0xFF1F2937);
    final lineColor = darkPaper
        ? Colors.white.withValues(alpha: 0.28)
        : const Color(0xFF334155).withValues(alpha: 0.45);
    final bg = darkPaper
        ? Colors.white.withValues(alpha: 0.03)
        : Colors.white.withValues(alpha: 0.55);

    return GestureDetector(
      onTap: onTap,
      onPanUpdate: selected
          ? (d) => onUpdate(
                item.copyWith(x: item.x + d.delta.dx, y: item.y + d.delta.dy),
              )
          : null,
      child: Container(
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: selected ? const Color(0xFF3B82F6) : lineColor,
            width: selected ? 1.8 : 1.0,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            // Header bar (blank title unless edited, with optional delete when selected)
            Container(
              height: 30,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: lineColor, width: 1.3)),
              ),
              child: Row(
                children: <Widget>[
                  if (item.kind == AccountingShapeKind.tAccount)
                    Text(
                      'Dr',
                      style: TextStyle(
                        color: fg,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  Expanded(
                    child: Center(
                      child: Text(
                        item.title,
                        style: TextStyle(
                          color: fg,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                  if (item.kind == AccountingShapeKind.tAccount)
                    Text(
                      'Cr',
                      style: TextStyle(
                        color: fg,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  if (selected) ...<Widget>[
                    const SizedBox(width: 6),
                    GestureDetector(
                      onTap: onDelete,
                      child: const Icon(
                        Icons.close,
                        size: 15,
                        color: Color(0xFFEF4444),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (item.kind == AccountingShapeKind.tAccount)
              Expanded(
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: _TAccountSide(
                        rows: item.drRows,
                        fg: fg,
                        lineColor: lineColor,
                      ),
                    ),
                    Container(width: 1.5, color: lineColor),
                    Expanded(
                      child: _TAccountSide(
                        rows: item.crRows,
                        fg: fg,
                        lineColor: lineColor,
                      ),
                    ),
                  ],
                ),
              )
            else
              Expanded(
                child: _StatementBody(
                  rows: item.statementRows,
                  fg: fg,
                  lineColor: lineColor,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _TAccountSide extends StatelessWidget {
  const _TAccountSide({
    required this.rows,
    required this.fg,
    required this.lineColor,
  });

  final List<AccountingRow> rows;
  final Color fg;
  final Color lineColor;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        Container(
          height: 22,
          padding: const EdgeInsets.symmetric(horizontal: 6),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: lineColor, width: 0.8)),
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 44,
                child: Text(
                  'Date',
                  style: TextStyle(
                    color: fg.withValues(alpha: 0.78),
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Expanded(
                child: Text(
                  'Details',
                  style: TextStyle(
                    color: fg.withValues(alpha: 0.78),
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
        for (final r in rows)
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 6),
              decoration: BoxDecoration(
                border: Border(
                  bottom: BorderSide(
                    color: lineColor.withValues(alpha: 0.35),
                    width: 0.6,
                  ),
                ),
              ),
              child: Row(
                children: <Widget>[
                  SizedBox(
                    width: 44,
                    child: Text(
                      r.date,
                      style: TextStyle(color: fg, fontSize: 10.5),
                    ),
                  ),
                  Expanded(
                    child: Text(
                      r.details,
                      style: TextStyle(color: fg, fontSize: 10.5),
                    ),
                  ),
                  if (r.amount.isNotEmpty)
                    Text(
                      r.amount,
                      style: TextStyle(color: fg, fontSize: 10.5),
                    ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _StatementBody extends StatelessWidget {
  const _StatementBody({
    required this.rows,
    required this.fg,
    required this.lineColor,
  });

  final List<AccountingRow> rows;
  final Color fg;
  final Color lineColor;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        Container(
          height: 22,
          padding: const EdgeInsets.symmetric(horizontal: 8),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: lineColor, width: 0.8)),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'Details',
                  style: TextStyle(
                    color: fg.withValues(alpha: 0.78),
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
        for (final r in rows)
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                border: Border(
                  bottom: BorderSide(
                    color: lineColor.withValues(alpha: 0.35),
                    width: 0.6,
                  ),
                ),
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      r.details,
                      style: TextStyle(color: fg, fontSize: 11),
                    ),
                  ),
                  if (r.amount.isNotEmpty)
                    Text(
                      r.amount,
                      style: TextStyle(color: fg, fontSize: 11),
                    ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
