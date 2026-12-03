import 'dart:ui' show PointerDeviceKind;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';

/// Renders interactive accounting templates (T-Account, SPL, SOFP).
///
/// Apple Pencil & palm rejection rule:
/// - When [inkToolActive] is true, taps/drags pass through cleanly to the
///   underlying ink canvas (without blunt IgnorePointer hit-test warnings).
/// - Even when selected, `PointerDeviceKind.stylus` / `invertedStylus` never
///   focuses inline text fields or triggers drags, allowing handwritten notes on
///   top of templates and inside `'stylus-blank'` T-account headers.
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
    this.onDuplicate,
    this.lassoSelectedIds = const <String>{},
    this.accentColor = const Color(0xFFD97757),
  });

  final List<AccountingShapeItem> shapes;
  final bool inkToolActive;
  final String? selectedId;
  final bool darkPaper;
  final ValueChanged<String?> onSelect;
  final ValueChanged<AccountingShapeItem> onUpdate;
  final ValueChanged<String> onDelete;
  final ValueChanged<AccountingShapeItem>? onDuplicate;
  final Set<String> lassoSelectedIds;
  final Color accentColor;

  @override
  Widget build(BuildContext context) {
    AccountingShapeItem? selectedItem;
    if (!inkToolActive && selectedId != null) {
      for (final s in shapes) {
        if (s.id == selectedId) {
          selectedItem = s;
          break;
        }
      }
    }

    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        for (final item in shapes)
          Positioned(
            left: item.x - 5,
            top: item.y,
            width: item.width + 10,
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: item.height),
              child: _AccountingTemplateCard(
                key: ValueKey<String>(item.id),
                item: item,
                selected: !inkToolActive && selectedId == item.id,
                lassoSelected: lassoSelectedIds.contains(item.id),
                inkToolActive: inkToolActive,
                darkPaper: darkPaper,
                accentColor: accentColor,
                onTap: () {
                  if (!inkToolActive) onSelect(item.id);
                },
                onUpdate: onUpdate,
              ),
            ),
          ),
        if (selectedItem != null)
          Positioned(
            left: selectedItem.x + 8 < 4 ? 4.0 : selectedItem.x + 8,
            top: selectedItem.y - 42 < 4 ? 4.0 : selectedItem.y - 42,
            child: _AccountingFloatingToolbar(
              item: selectedItem,
              darkPaper: darkPaper,
              accentColor: accentColor,
              onUpdate: onUpdate,
              onDelete: () => onDelete(selectedItem!.id),
              onDuplicate: onDuplicate == null
                  ? null
                  : () => onDuplicate!(selectedItem!),
            ),
          ),
      ],
    );
  }
}

class _AccountingFloatingToolbar extends StatelessWidget {
  const _AccountingFloatingToolbar({
    required this.item,
    required this.darkPaper,
    required this.accentColor,
    required this.onUpdate,
    required this.onDelete,
    this.onDuplicate,
  });

  final AccountingShapeItem item;
  final bool darkPaper;
  final Color accentColor;
  final ValueChanged<AccountingShapeItem> onUpdate;
  final VoidCallback onDelete;
  final VoidCallback? onDuplicate;

  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  void _cycleTitleMode() {
    if (!item.showTitle) {
      onUpdate(
        item.copyWith(
          showTitle: true,
          titleInputMode: 'keyboard',
          isHandwrittenTitle: false,
        ),
      );
    } else if (item.titleInputMode == 'keyboard') {
      onUpdate(
        item.copyWith(
          showTitle: true,
          titleInputMode: 'stylus-blank',
          isHandwrittenTitle: true,
        ),
      );
    } else {
      onUpdate(item.copyWith(showTitle: false));
    }
  }

  String _titleModeLabel() {
    if (!item.showTitle) return 'Title: Off';
    if (item.titleInputMode == 'stylus-blank' || item.isHandwrittenTitle) {
      return 'Title: Pencil';
    }
    return 'Title: Key';
  }

  void _addRow({bool debit = true}) {
    if (item.kind == AccountingShapeKind.tAccount) {
      if (debit) {
        onUpdate(
          item.copyWith(
            drRows: <AccountingRow>[...item.drRows, const AccountingRow()],
          ),
        );
      } else {
        onUpdate(
          item.copyWith(
            crRows: <AccountingRow>[...item.crRows, const AccountingRow()],
          ),
        );
      }
    } else {
      final rows = List<AccountingRow>.of(item.statementRows);
      final totalIdx = rows.lastIndexWhere((r) => r.isTotal);
      if (totalIdx > 0) {
        rows.insert(totalIdx, const AccountingRow());
      } else {
        rows.add(const AccountingRow());
      }
      onUpdate(item.copyWith(statementRows: rows));
    }
  }

  @override
  Widget build(BuildContext context) {
    final fg = darkPaper ? const Color(0xFFF5F3EE) : const Color(0xFF141413);
    final muted = darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.62)
        : const Color.fromRGBO(20, 20, 19, 0.58);
    final ruleHairline = darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.16)
        : const Color.fromRGBO(20, 20, 19, 0.14);

    return Material(
      color: Colors.transparent,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: darkPaper ? const Color(0xF523221F) : const Color(0xF8FCFBF8),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: ruleHairline),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.12),
              blurRadius: 10,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            GestureDetector(
              supportedDevices: _nonStylus,
              onPanUpdate: (d) => onUpdate(
                item.copyWith(x: item.x + d.delta.dx, y: item.y + d.delta.dy),
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Icon(Icons.drag_indicator, size: 16, color: muted),
              ),
            ),
            if (item.kind == AccountingShapeKind.tAccount) ...<Widget>[
              _chip(_titleModeLabel(), item.showTitle, fg, _cycleTitleMode),
              _chip(
                'Date',
                item.showDateCol,
                fg,
                () => onUpdate(item.copyWith(showDateCol: !item.showDateCol)),
              ),
              _chip(
                'Details',
                item.showDetailsCol,
                fg,
                () => onUpdate(
                  item.copyWith(showDetailsCol: !item.showDetailsCol),
                ),
              ),
              _chip(
                item.currencySymbol,
                item.showAmountCol,
                fg,
                () =>
                    onUpdate(item.copyWith(showAmountCol: !item.showAmountCol)),
              ),
              _chip(
                'Bal & Totals',
                item.showTotals || item.showBalanceLines,
                fg,
                () {
                  final next = !(item.showTotals || item.showBalanceLines);
                  onUpdate(
                    item.copyWith(showTotals: next, showBalanceLines: next),
                  );
                },
              ),
              _chip('+ Dr Row', false, fg, () => _addRow(debit: true)),
              _chip('+ Cr Row', false, fg, () => _addRow(debit: false)),
            ] else ...<Widget>[
              _chip('+ Row', false, fg, _addRow),
              _chip(
                'Auto-calc',
                item.autoComputeTotals,
                fg,
                () => onUpdate(
                  item.copyWith(autoComputeTotals: !item.autoComputeTotals),
                ),
              ),
            ],
            if (onDuplicate != null)
              Tooltip(
                message: 'Duplicate template',
                child: InkWell(
                  onTap: onDuplicate,
                  borderRadius: BorderRadius.circular(999),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 3,
                    ),
                    child: Icon(Icons.content_copy, size: 14, color: fg),
                  ),
                ),
              ),
            Tooltip(
              message: 'Delete template',
              child: InkWell(
                onTap: onDelete,
                borderRadius: BorderRadius.circular(999),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 4, vertical: 3),
                  child: Icon(Icons.close, size: 16, color: Color(0xFFEF4444)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _chip(String label, bool active, Color fg, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 2),
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
        decoration: BoxDecoration(
          color: active ? accentColor.withValues(alpha: 0.16) : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? accentColor : fg,
            fontSize: 10.5,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }
}

class _AccountingTemplateCard extends StatefulWidget {
  const _AccountingTemplateCard({
    super.key,
    required this.item,
    required this.selected,
    required this.lassoSelected,
    required this.inkToolActive,
    required this.darkPaper,
    required this.accentColor,
    required this.onTap,
    required this.onUpdate,
  });

  final AccountingShapeItem item;
  final bool selected;
  final bool lassoSelected;
  final bool inkToolActive;
  final bool darkPaper;
  final Color accentColor;
  final VoidCallback onTap;
  final ValueChanged<AccountingShapeItem> onUpdate;

  @override
  State<_AccountingTemplateCard> createState() =>
      _AccountingTemplateCardState();
}

class _AccountingTemplateCardState extends State<_AccountingTemplateCard> {
  static const double _minWidth = 320.0;
  static const double _maxWidth = 1080.0;
  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  bool _lastPointerWasStylus = false;

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final fg = widget.darkPaper
        ? const Color(0xFFF5F3EE)
        : const Color(0xFF141413);
    final muted = widget.darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.62)
        : const Color.fromRGBO(20, 20, 19, 0.58);
    final ruleStrong = widget.darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.86)
        : const Color.fromRGBO(20, 20, 19, 0.88);
    final ruleHairline = widget.darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.16)
        : const Color.fromRGBO(20, 20, 19, 0.14);
    final surfaceBg = widget.darkPaper
        ? const Color.fromRGBO(26, 26, 25, 0.72)
        : const Color.fromRGBO(253, 252, 249, 0.86);

    final canEdit = widget.selected && !widget.inkToolActive && !_lastPointerWasStylus;

    final borderColor = widget.selected
        ? widget.accentColor
        : widget.lassoSelected
            ? const Color(0xFFD97757)
            : ruleHairline;

    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (e) {
        final isStylus = e.kind == PointerDeviceKind.stylus ||
            e.kind == PointerDeviceKind.invertedStylus;
        if (isStylus != _lastPointerWasStylus) {
          setState(() => _lastPointerWasStylus = isStylus);
        }
      },
      child: Stack(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 5),
            child: GestureDetector(
              behavior: HitTestBehavior.translucent,
              supportedDevices: _nonStylus,
              onTap: widget.inkToolActive ? null : widget.onTap,
              onPanUpdate: (!widget.inkToolActive && widget.selected)
                  ? (d) => widget.onUpdate(
                        item.copyWith(x: item.x + d.delta.dx, y: item.y + d.delta.dy),
                      )
                  : null,
              child: Container(
                decoration: BoxDecoration(
                  color: surfaceBg,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(
                    color: borderColor,
                    width: widget.selected ? 1.8 : 1.0,
                  ),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    // Title header (Typed vs Stylus-Blank vs Hidden)
                    if (item.showTitle)
                      _buildTitleHeader(
                        item: item,
                        fg: fg,
                        muted: muted,
                        ruleHairline: ruleHairline,
                        canEdit: canEdit,
                      ),
                    if (item.kind == AccountingShapeKind.tAccount)
                      _TAccountBody(
                        item: item,
                        fg: fg,
                        muted: muted,
                        ruleStrong: ruleStrong,
                        ruleHairline: ruleHairline,
                        accentColor: widget.accentColor,
                        canEdit: canEdit,
                        onUpdate: widget.onUpdate,
                      )
                    else
                      _StatementBody(
                        item: item,
                        fg: fg,
                        muted: muted,
                        ruleStrong: ruleStrong,
                        ruleHairline: ruleHairline,
                        accentColor: widget.accentColor,
                        canEdit: canEdit,
                        onUpdate: widget.onUpdate,
                      ),
                  ],
                ),
              ),
            ),
          ),

          // Left & Right Edge Width Resize Pills (inside padded card bounds)
          if (widget.selected && !widget.inkToolActive) ...<Widget>[
            Positioned(
              left: 0,
              top: 48,
              bottom: 48,
              child: Center(
                child: GestureDetector(
                  supportedDevices: _nonStylus,
                  onPanUpdate: (d) {
                    final nextW = (item.width - d.delta.dx).clamp(
                      _minWidth,
                      _maxWidth,
                    );
                    final appliedDx = item.width - nextW;
                    widget.onUpdate(
                      item.copyWith(x: item.x + appliedDx, width: nextW),
                    );
                  },
                  child: Container(
                    width: 10,
                    height: 40,
                    decoration: BoxDecoration(
                      color: widget.accentColor,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: Colors.white, width: 1.5),
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              right: 0,
              top: 48,
              bottom: 48,
              child: Center(
                child: GestureDetector(
                  supportedDevices: _nonStylus,
                  onPanUpdate: (d) {
                    final nextW = (item.width + d.delta.dx).clamp(
                      _minWidth,
                      _maxWidth,
                    );
                    widget.onUpdate(item.copyWith(width: nextW));
                  },
                  child: Container(
                    width: 10,
                    height: 40,
                    decoration: BoxDecoration(
                      color: widget.accentColor,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: Colors.white, width: 1.5),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildTitleHeader({
    required AccountingShapeItem item,
    required Color fg,
    required Color muted,
    required Color ruleHairline,
    required bool canEdit,
  }) {
    final isStylusBlank = item.kind == AccountingShapeKind.tAccount &&
        (item.titleInputMode == 'stylus-blank' || item.isHandwrittenTitle);
    if (isStylusBlank) {
      return Container(
        height: 44,
        margin: const EdgeInsets.only(bottom: 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: widget.selected ? widget.accentColor : ruleHairline,
            width: 1.0,
          ),
        ),
        alignment: Alignment.center,
        child: item.title.isEmpty
            ? const SizedBox.shrink()
            : Text(
                item.title,
                style: TextStyle(
                  color: fg,
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: canEdit
          ? _InlineCellField(
              value: item.title,
              hint: '',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: fg,
                fontSize: 13,
                fontWeight: FontWeight.w700,
              ),
              onChanged: (v) => widget.onUpdate(item.copyWith(title: v)),
            )
          : Center(
              child: Text(
                item.title,
                style: TextStyle(
                  color: fg,
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
    );
  }
}

class _TAccountBody extends StatelessWidget {
  const _TAccountBody({
    required this.item,
    required this.fg,
    required this.muted,
    required this.ruleStrong,
    required this.ruleHairline,
    required this.accentColor,
    required this.canEdit,
    required this.onUpdate,
  });

  final AccountingShapeItem item;
  final Color fg;
  final Color muted;
  final Color ruleStrong;
  final Color ruleHairline;
  final Color accentColor;
  final bool canEdit;
  final ValueChanged<AccountingShapeItem> onUpdate;

  @override
  Widget build(BuildContext context) {
    final totals = computeTAccountTotals(item);
    final showBalanceCd =
        item.showBalanceLines && totals.balanceAmount > 0.005;
    final showTotals = item.showTotals &&
        (totals.debitTotal > 0 || totals.creditTotal > 0);
    final showBalanceBd = showBalanceCd && showTotals;

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        // DR / CR T-bar top header
        Container(
          padding: const EdgeInsets.symmetric(vertical: 4),
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: ruleStrong, width: 2.0)),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'Dr',
                  style: TextStyle(
                    color: fg,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.2,
                  ),
                ),
              ),
              Expanded(
                child: Text(
                  'Cr',
                  textAlign: TextAlign.right,
                  style: TextStyle(
                    color: fg,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.2,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: ruleHairline, width: 0.8)),
          ),
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Expanded(
                  child: _TAccountSide(
                    item: item,
                    rows: item.drRows,
                    isDebit: true,
                    fg: fg,
                    muted: muted,
                    ruleStrong: ruleStrong,
                    ruleHairline: ruleHairline,
                    accentColor: accentColor,
                    canEdit: canEdit,
                    showCdHere: showBalanceCd && totals.balanceSide == 'debit',
                    showTotals: showTotals,
                    showBdHere: showBalanceBd && totals.balanceSide == 'credit',
                    totals: totals,
                    onRowsChanged: (next) => onUpdate(item.copyWith(drRows: next)),
                  ),
                ),
                Container(width: 2.0, color: ruleStrong),
                Expanded(
                  child: _TAccountSide(
                    item: item,
                    rows: item.crRows,
                    isDebit: false,
                    fg: fg,
                    muted: muted,
                    ruleStrong: ruleStrong,
                    ruleHairline: ruleHairline,
                    accentColor: accentColor,
                    canEdit: canEdit,
                    showCdHere: showBalanceCd && totals.balanceSide == 'credit',
                    showTotals: showTotals,
                    showBdHere: showBalanceBd && totals.balanceSide == 'debit',
                    totals: totals,
                    onRowsChanged: (next) => onUpdate(item.copyWith(crRows: next)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _TAccountSide extends StatelessWidget {
  const _TAccountSide({
    required this.item,
    required this.rows,
    required this.isDebit,
    required this.fg,
    required this.muted,
    required this.ruleStrong,
    required this.ruleHairline,
    required this.accentColor,
    required this.canEdit,
    required this.showCdHere,
    required this.showTotals,
    required this.showBdHere,
    required this.totals,
    required this.onRowsChanged,
  });

  final AccountingShapeItem item;
  final List<AccountingRow> rows;
  final bool isDebit;
  final Color fg;
  final Color muted;
  final Color ruleStrong;
  final Color ruleHairline;
  final Color accentColor;
  final bool canEdit;
  final bool showCdHere;
  final bool showTotals;
  final bool showBdHere;
  final TAccountTotals totals;
  final ValueChanged<List<AccountingRow>> onRowsChanged;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        // Column header
        Container(
          height: 22,
          padding: const EdgeInsets.symmetric(horizontal: 6),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: ruleHairline, width: 0.8)),
          ),
          child: Row(
            children: <Widget>[
              if (item.showDateCol)
                SizedBox(
                  width: 48,
                  child: Text(
                    'Date',
                    style: TextStyle(
                      color: muted,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (item.showDetailsCol)
                Expanded(
                  child: Text(
                    'Details',
                    style: TextStyle(
                      color: muted,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                )
              else
                const Spacer(),
              if (item.showAmountCol)
                SizedBox(
                  width: 62,
                  child: Text(
                    item.currencySymbol,
                    textAlign: TextAlign.right,
                    style: TextStyle(
                      color: muted,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
            ],
          ),
        ),
        for (var i = 0; i < rows.length; i++)
          _buildDataRow(i, rows[i]),
        if (showCdHere)
          Container(
            height: 24,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Row(
              children: <Widget>[
                if (item.showDateCol)
                  SizedBox(
                    width: 48,
                    child: Text(
                      'c/d',
                      style: TextStyle(color: accentColor, fontSize: 10.5),
                    ),
                  ),
                if (item.showDetailsCol)
                  Expanded(
                    child: Text(
                      item.balanceLabel ?? 'Balance c/d',
                      style: TextStyle(
                        color: accentColor,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  )
                else
                  const Spacer(),
                if (item.showAmountCol)
                  SizedBox(
                    width: 62,
                    child: Text(
                      formatAccountingAmount(totals.balanceAmount),
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: accentColor,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        if (showTotals)
          Container(
            height: 24,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: ruleStrong, width: 1.0),
                bottom: BorderSide(color: ruleStrong, width: 2.5),
              ),
            ),
            child: Row(
              children: <Widget>[
                const Spacer(),
                if (item.showAmountCol)
                  SizedBox(
                    width: 62,
                    child: Text(
                      formatAccountingAmount(totals.balancedTotal),
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: fg,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        if (showBdHere)
          Container(
            height: 24,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Row(
              children: <Widget>[
                if (item.showDateCol)
                  SizedBox(
                    width: 48,
                    child: Text(
                      'b/d',
                      style: TextStyle(color: fg, fontSize: 10.5),
                    ),
                  ),
                if (item.showDetailsCol)
                  Expanded(
                    child: Text(
                      'Balance b/d',
                      style: TextStyle(
                        color: fg,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  )
                else
                  const Spacer(),
                if (item.showAmountCol)
                  SizedBox(
                    width: 62,
                    child: Text(
                      formatAccountingAmount(totals.balanceAmount),
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: fg,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _buildDataRow(int index, AccountingRow r) {
    void updateRow(AccountingRow nextRow) {
      final copy = List<AccountingRow>.of(rows);
      copy[index] = nextRow;
      onRowsChanged(copy);
    }

    return Container(
      constraints: const BoxConstraints(minHeight: 26),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: ruleHairline, width: 0.6)),
      ),
      child: Row(
        children: <Widget>[
          if (item.showDateCol)
            SizedBox(
              width: 48,
              child: canEdit
                  ? _InlineCellField(
                      value: r.date,
                      hint: '',
                      style: TextStyle(color: fg, fontSize: 10.5),
                      onChanged: (v) => updateRow(r.copyWith(date: v)),
                    )
                  : Text(r.date, style: TextStyle(color: fg, fontSize: 10.5)),
            ),
          if (item.showDetailsCol)
            Expanded(
              child: canEdit
                  ? _InlineCellField(
                      value: r.details,
                      hint: '',
                      style: TextStyle(color: fg, fontSize: 10.5),
                      onChanged: (v) => updateRow(r.copyWith(details: v)),
                    )
                  : Text(r.details, style: TextStyle(color: fg, fontSize: 10.5)),
            )
          else
            const Spacer(),
          if (item.showAmountCol)
            SizedBox(
              width: 62,
              child: canEdit
                  ? _InlineCellField(
                      value: r.amount,
                      hint: '',
                      textAlign: TextAlign.right,
                      style: TextStyle(color: fg, fontSize: 10.5),
                      onChanged: (v) => updateRow(r.copyWith(amount: v)),
                    )
                  : Text(
                      r.amount,
                      textAlign: TextAlign.right,
                      style: TextStyle(color: fg, fontSize: 10.5),
                    ),
            ),
          if (canEdit && rows.length > 1)
            InkWell(
              onTap: () {
                final copy = List<AccountingRow>.of(rows)..removeAt(index);
                onRowsChanged(copy);
              },
              child: Padding(
                padding: const EdgeInsets.only(left: 2),
                child: Icon(Icons.remove_circle_outline, size: 12, color: muted),
              ),
            ),
        ],
      ),
    );
  }
}

class _StatementBody extends StatelessWidget {
  const _StatementBody({
    required this.item,
    required this.fg,
    required this.muted,
    required this.ruleStrong,
    required this.ruleHairline,
    required this.accentColor,
    required this.canEdit,
    required this.onUpdate,
  });

  final AccountingShapeItem item;
  final Color fg;
  final Color muted;
  final Color ruleStrong;
  final Color ruleHairline;
  final Color accentColor;
  final bool canEdit;
  final ValueChanged<AccountingShapeItem> onUpdate;

  @override
  Widget build(BuildContext context) {
    final computed =
        item.autoComputeTotals ? computeStatementRows(item) : null;

    // SOFP balance check if >= 2 isTotal rows have values
    String? sofpBadgeText;
    bool sofpBalanced = true;
    if (item.kind == AccountingShapeKind.sofp && computed != null) {
      final totalVals = <double>[];
      for (var i = 0; i < item.statementRows.length; i++) {
        if (item.statementRows[i].isTotal && computed[i] != null) {
          totalVals.add(computed[i]!);
        }
      }
      if (totalVals.length >= 2 &&
          (totalVals.first.abs() > 0 || totalVals.last.abs() > 0)) {
        final diff = (totalVals.first - totalVals.last).abs();
        sofpBalanced = diff < 0.01;
        sofpBadgeText = sofpBalanced
            ? 'Balanced'
            : 'Out of balance by ${item.currencySymbol}${formatAccountingAmount(diff)}';
      }
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Container(
          height: 22,
          padding: const EdgeInsets.symmetric(horizontal: 8),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: ruleStrong, width: 1.0)),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'Details',
                  style: TextStyle(
                    color: muted,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Text(
                item.currencySymbol,
                style: TextStyle(
                  color: muted,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        for (var i = 0; i < item.statementRows.length; i++)
          _buildRow(i, item.statementRows[i], computed?[i]),
        if (sofpBadgeText != null)
          Align(
            alignment: Alignment.centerRight,
            child: Container(
              margin: const EdgeInsets.only(top: 6),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: (sofpBalanced
                        ? const Color(0xFF047857)
                        : const Color(0xFFD97706))
                    .withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                sofpBadgeText,
                style: TextStyle(
                  color: sofpBalanced
                      ? const Color(0xFF047857)
                      : const Color(0xFFD97706),
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildRow(int index, AccountingRow r, double? autoVal) {
    final isBold = r.isHeader || r.isSubtotal || r.isTotal;
    final displayAmount = (item.autoComputeTotals &&
            (r.isSubtotal || r.isTotal) &&
            autoVal != null)
        ? formatAccountingAmount(autoVal)
        : r.amount;

    void updateRow(AccountingRow nextRow) {
      final copy = List<AccountingRow>.of(item.statementRows);
      copy[index] = nextRow;
      onUpdate(item.copyWith(statementRows: copy));
    }

    return Container(
      constraints: const BoxConstraints(minHeight: 26),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        border: Border(
          top: (r.isSubtotal || r.isTotal)
              ? BorderSide(color: ruleStrong, width: 0.8)
              : BorderSide.none,
          bottom: BorderSide(
            color: r.isTotal ? ruleStrong : ruleHairline,
            width: r.isTotal ? 2.0 : 0.6,
          ),
        ),
      ),
      child: Row(
        children: <Widget>[
          Expanded(
            child: canEdit
                ? _InlineCellField(
                    value: r.details,
                    hint: '',
                    style: TextStyle(
                      color: fg,
                      fontSize: 11,
                      fontWeight: isBold ? FontWeight.w700 : FontWeight.w400,
                    ),
                    onChanged: (v) => updateRow(r.copyWith(details: v)),
                  )
                : Text(
                    r.details,
                    style: TextStyle(
                      color: fg,
                      fontSize: 11,
                      fontWeight: isBold ? FontWeight.w700 : FontWeight.w400,
                    ),
                  ),
          ),
          if (!r.isHeader)
            SizedBox(
              width: 76,
              child: (canEdit &&
                      !(item.autoComputeTotals && (r.isSubtotal || r.isTotal)))
                  ? _InlineCellField(
                      value: r.amount,
                      hint: '',
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: fg,
                        fontSize: 11,
                        fontWeight: isBold ? FontWeight.w700 : FontWeight.w400,
                      ),
                      onChanged: (v) => updateRow(r.copyWith(amount: v)),
                    )
                  : Text(
                      displayAmount,
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: fg,
                        fontSize: 11,
                        fontWeight: isBold ? FontWeight.w700 : FontWeight.w400,
                      ),
                    ),
            ),
          if (canEdit && item.statementRows.length > 1)
            InkWell(
              onTap: () {
                final copy = List<AccountingRow>.of(item.statementRows)
                  ..removeAt(index);
                onUpdate(item.copyWith(statementRows: copy));
              },
              child: Padding(
                padding: const EdgeInsets.only(left: 4),
                child: Icon(Icons.remove_circle_outline, size: 12, color: muted),
              ),
            ),
        ],
      ),
    );
  }
}

class _InlineCellField extends StatefulWidget {
  const _InlineCellField({
    required this.value,
    required this.hint,
    required this.style,
    required this.onChanged,
    this.textAlign = TextAlign.left,
  });

  final String value;
  final String hint;
  final TextStyle style;
  final TextAlign textAlign;
  final ValueChanged<String> onChanged;

  @override
  State<_InlineCellField> createState() => _InlineCellFieldState();
}

class _InlineCellFieldState extends State<_InlineCellField> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.value);
  }

  @override
  void didUpdateWidget(covariant _InlineCellField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.value != widget.value && _ctrl.text != widget.value) {
      _ctrl.text = widget.value;
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: _ctrl,
      textAlign: widget.textAlign,
      style: widget.style,
      onChanged: widget.onChanged,
      decoration: InputDecoration(
        isDense: true,
        border: InputBorder.none,
        contentPadding: EdgeInsets.zero,
        hintText: widget.hint.isEmpty ? null : widget.hint,
      ),
    );
  }
}
