import 'package:material_ui/material_ui.dart';

import '../docs/outline_extractor.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';

/// Right-side auto-hiding & pinnable Contents & Overview drawer.
/// Always displays chapters-only (`OutlineExtractor.getVisibleChapters`) and
/// ensures header count matches visible entries 1:1.
class ContentsDrawer extends StatefulWidget {
  const ContentsDrawer({
    super.key,
    required this.tokens,
    required this.outline,
    required this.currentPage,
    required this.pinned,
    required this.onTogglePin,
    required this.onClose,
    required this.onSelectEntry,
    required this.onAddChapter,
    required this.onRenameEntry,
    required this.onDeleteEntry,
    required this.onSetStartHere,
    this.pageCount = 1,
    this.onJumpToPage,
  });

  final SlopTokens tokens;
  final List<OutlineEntry> outline;
  final int currentPage;
  final bool pinned;
  final VoidCallback onTogglePin;
  final VoidCallback onClose;
  final ValueChanged<OutlineEntry> onSelectEntry;
  final VoidCallback onAddChapter;
  final void Function(OutlineEntry entry, String nextTitle) onRenameEntry;
  final ValueChanged<String> onDeleteEntry;
  final ValueChanged<OutlineEntry> onSetStartHere;
  final int pageCount;
  final ValueChanged<int>? onJumpToPage;

  @override
  State<ContentsDrawer> createState() => _ContentsDrawerState();
}

class _ContentsDrawerState extends State<ContentsDrawer> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final visible = OutlineExtractor.getVisibleChapters(widget.outline);

    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 20,
      padding: const EdgeInsets.all(14),
      child: SizedBox(
        width: 280,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(Icons.menu_book_outlined, size: 17, color: tokens.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    _tab == 0
                        ? 'Contents (${visible.length})'
                        : 'Overview (${widget.pageCount})',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                SlopOrbButton(
                  tokens: tokens,
                  tooltip: widget.pinned ? 'Unpin Contents' : 'Pin Contents',
                  icon: widget.pinned ? Icons.push_pin : Icons.push_pin_outlined,
                  size: 28,
                  active: widget.pinned,
                  onTap: widget.onTogglePin,
                ),
                SlopOrbButton(
                  tokens: tokens,
                  tooltip: 'Close Contents',
                  icon: Icons.close,
                  size: 28,
                  onTap: widget.onClose,
                ),
              ],
            ),
            if (widget.pageCount > 1) ...<Widget>[
              const SizedBox(height: 8),
              Center(
                child: SlopLiquidSegmentedRow<int>(
                  tokens: tokens,
                  compact: true,
                  options: const <SlopLiquidOption<int>>[
                    SlopLiquidOption<int>(value: 0, label: 'Contents'),
                    SlopLiquidOption<int>(value: 1, label: 'Overview'),
                  ],
                  selectedValue: _tab,
                  onSelected: (v) => setState(() => _tab = v),
                ),
              ),
            ],
            const SizedBox(height: 8),
            Expanded(
              child: _tab == 1
                  ? GridView.builder(
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 3,
                        mainAxisSpacing: 8,
                        crossAxisSpacing: 8,
                        childAspectRatio: 0.78,
                      ),
                      itemCount: widget.pageCount,
                      itemBuilder: (context, idx) {
                        final pgNum = idx + 1;
                        final active = pgNum == widget.currentPage;
                        return InkWell(
                          borderRadius: BorderRadius.circular(10),
                          onTap: () {
                            widget.onJumpToPage?.call(pgNum);
                            if (!widget.pinned) widget.onClose();
                          },
                          child: Container(
                            decoration: BoxDecoration(
                              color: active
                                  ? tokens.accentSoft
                                  : tokens.surfaceSoft,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color:
                                    active ? tokens.accent : tokens.glassBorder,
                                width: active ? 1.5 : 1.0,
                              ),
                            ),
                            alignment: Alignment.center,
                            child: Text(
                              'p.$pgNum',
                              style: TextStyle(
                                color: active ? tokens.accent : tokens.text,
                                fontSize: 12,
                                fontWeight:
                                    active ? FontWeight.w700 : FontWeight.w500,
                              ),
                            ),
                          ),
                        );
                      },
                    )
                  : visible.isEmpty
                  ? Center(
                      child: Text(
                        'No chapters detected yet.\nAdd a chapter bookmark below.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12,
                          height: 1.4,
                        ),
                      ),
                    )
                  : ListView.builder(
                      itemCount: visible.length,
                      itemBuilder: (context, idx) {
                        final entry = visible[idx];
                        final isCurrent = entry.pageNumber == widget.currentPage;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 4),
                          decoration: BoxDecoration(
                            color: isCurrent
                                ? tokens.accentSoft
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Material(
                            type: MaterialType.transparency,
                            child: ListTile(
                            dense: true,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 0,
                            ),
                            onTap: () => widget.onSelectEntry(entry),
                            title: Text(
                              entry.title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: isCurrent ? tokens.accent : tokens.text,
                                fontSize: 12.5,
                                fontWeight: isCurrent
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                              ),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                Text(
                                  'p.${entry.pageNumber}',
                                  style: TextStyle(
                                    color: tokens.textSubtle,
                                    fontSize: 11,
                                  ),
                                ),
                                PopupMenuButton<String>(
                                  icon: Icon(
                                    Icons.more_vert,
                                    size: 15,
                                    color: tokens.textSubtle,
                                  ),
                                  color: tokens.glassStrong,
                                  onSelected: (action) {
                                    if (action == 'start') {
                                      widget.onSetStartHere(entry);
                                    } else if (action == 'delete') {
                                      widget.onDeleteEntry(entry.id);
                                    } else if (action == 'rename') {
                                      _promptRename(context, entry);
                                    }
                                  },
                                  itemBuilder: (_) => <PopupMenuEntry<String>>[
                                    PopupMenuItem<String>(
                                      value: 'start',
                                      child: Text(
                                        'Set Start Here (p.${widget.currentPage})',
                                        style: TextStyle(color: tokens.text),
                                      ),
                                    ),
                                    PopupMenuItem<String>(
                                      value: 'rename',
                                      child: Text(
                                        'Rename',
                                        style: TextStyle(color: tokens.text),
                                      ),
                                    ),
                                    PopupMenuItem<String>(
                                      value: 'delete',
                                      child: Text(
                                        'Delete',
                                        style: TextStyle(color: tokens.error),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: widget.onAddChapter,
              style: OutlinedButton.styleFrom(
                foregroundColor: tokens.text,
                side: BorderSide(color: tokens.glassBorder),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              icon: const Icon(Icons.add, size: 16),
              label: Text(
                'Add Chapter (p.${widget.currentPage})',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _promptRename(BuildContext context, OutlineEntry entry) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController(text: entry.title);
    final next = await showDialog<String>(
      context: context,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Rename Chapter',
              style: TextStyle(
                color: tokens.text,
                fontSize: 17,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 16),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Save',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, ctrl.text),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
    if (next != null && next.trim().isNotEmpty) {
      widget.onRenameEntry(entry, next.trim());
    }
  }
}
