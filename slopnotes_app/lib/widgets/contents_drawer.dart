import 'package:material_ui/material_ui.dart';

import '../docs/outline_extractor.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';

/// Right-side auto-hiding & pinnable Contents drawer.
/// Always displays chapters-only (`OutlineExtractor.getVisibleChapters`) and
/// ensures header count matches visible entries 1:1.
class ContentsDrawer extends StatelessWidget {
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

  @override
  Widget build(BuildContext context) {
    final visible = OutlineExtractor.getVisibleChapters(outline);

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
                    'Contents (${visible.length})',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: pinned ? 'Unpin Contents' : 'Pin Contents',
                  icon: Icon(
                    pinned ? Icons.push_pin : Icons.push_pin_outlined,
                    size: 16,
                    color: pinned ? tokens.accent : tokens.textMuted,
                  ),
                  onPressed: onTogglePin,
                ),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: 'Close Contents',
                  icon: Icon(Icons.close, size: 16, color: tokens.textMuted),
                  onPressed: onClose,
                ),
              ],
            ),
            const SizedBox(height: 8),
            Expanded(
              child: visible.isEmpty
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
                        final isCurrent = entry.pageNumber == currentPage;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 4),
                          decoration: BoxDecoration(
                            color: isCurrent
                                ? tokens.accentSoft
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: ListTile(
                            dense: true,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 0,
                            ),
                            onTap: () => onSelectEntry(entry),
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
                                      onSetStartHere(entry);
                                    } else if (action == 'delete') {
                                      onDeleteEntry(entry.id);
                                    } else if (action == 'rename') {
                                      _promptRename(context, entry);
                                    }
                                  },
                                  itemBuilder: (_) => <PopupMenuEntry<String>>[
                                    PopupMenuItem<String>(
                                      value: 'start',
                                      child: Text(
                                        'Set Start Here (p.$currentPage)',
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
                                    const PopupMenuItem<String>(
                                      value: 'delete',
                                      child: Text(
                                        'Delete',
                                        style: TextStyle(
                                          color: Color(0xFFEF4444),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: onAddChapter,
              style: OutlinedButton.styleFrom(
                foregroundColor: tokens.text,
                side: BorderSide(color: tokens.glassBorder),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              icon: const Icon(Icons.add, size: 16),
              label: Text(
                'Add Chapter (p.$currentPage)',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _promptRename(BuildContext context, OutlineEntry entry) async {
    final ctrl = TextEditingController(text: entry.title);
    final next = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename Chapter'),
        content: TextField(controller: ctrl, autofocus: true),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, ctrl.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (next != null && next.trim().isNotEmpty) {
      onRenameEntry(entry, next.trim());
    }
  }
}
