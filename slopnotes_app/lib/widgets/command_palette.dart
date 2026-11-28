import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';

Future<void> showCommandPalette({
  required BuildContext context,
  required SlopTokens tokens,
  required WorkspaceStore workspace,
  required ValueChanged<NotePage> onOpenPage,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.45),
    builder: (ctx) => _CommandPaletteDialog(
      tokens: tokens,
      workspace: workspace,
      onOpenPage: onOpenPage,
    ),
  );
}

class _CommandPaletteDialog extends StatefulWidget {
  const _CommandPaletteDialog({
    required this.tokens,
    required this.workspace,
    required this.onOpenPage,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final ValueChanged<NotePage> onOpenPage;

  @override
  State<_CommandPaletteDialog> createState() => _CommandPaletteDialogState();
}

class _CommandPaletteDialogState extends State<_CommandPaletteDialog> {
  final TextEditingController _queryCtrl = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _queryCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final q = _query.trim().toLowerCase();
    final pages = widget.workspace.activePages.where((pg) {
      if (q.isEmpty) return true;
      final nb = widget.workspace.notebookById(pg.notebookId);
      final sec = widget.workspace.sectionById(pg.sectionId);
      return pg.title.toLowerCase().contains(q) ||
          (nb?.title.toLowerCase().contains(q) ?? false) ||
          (sec?.title.toLowerCase().contains(q) ?? false) ||
          pg.ocrText.toLowerCase().contains(q) ||
          pg.printouts.any(
            (pr) =>
                pr.fileName.toLowerCase().contains(q) ||
                pr.extractedText.toLowerCase().contains(q),
          );
    }).take(18).toList();

    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 48),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 600, maxHeight: 480),
        child: SlopGlassCard(
          tokens: tokens,
          strong: true,
          borderRadius: 20,
          padding: const EdgeInsets.all(14),
          child: Column(
            children: <Widget>[
              TextField(
                controller: _queryCtrl,
                autofocus: true,
                onChanged: (v) => setState(() => _query = v),
                style: TextStyle(color: tokens.text, fontSize: 15),
                decoration: InputDecoration(
                  prefixIcon: Icon(Icons.search, color: tokens.textMuted),
                  hintText: 'Search notebooks, pages, printouts, OCR...',
                  hintStyle: TextStyle(color: tokens.textSubtle),
                  border: InputBorder.none,
                ),
              ),
              Divider(color: tokens.glassBorder, height: 12),
              Expanded(
                child: pages.isEmpty
                    ? Center(
                        child: Text(
                          'No matching pages',
                          style: TextStyle(color: tokens.textMuted),
                        ),
                      )
                    : ListView.builder(
                        itemCount: pages.length,
                        itemBuilder: (context, idx) {
                          final pg = pages[idx];
                          final nb = widget.workspace.notebookById(pg.notebookId);
                          final sec = widget.workspace.sectionById(pg.sectionId);
                          final color = hexToColor(nb?.colorHex ?? '#D97757');
                          return ListTile(
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                            leading: Container(
                              width: 10,
                              height: 10,
                              decoration: BoxDecoration(
                                color: color,
                                shape: BoxShape.circle,
                              ),
                            ),
                            title: Text(
                              pg.title,
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            subtitle: Text(
                              '${nb?.title ?? ''} · ${sec?.title ?? ''}',
                              style: TextStyle(
                                color: tokens.textSubtle,
                                fontSize: 12,
                              ),
                            ),
                            trailing: pg.hasPrintouts
                                ? Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: tokens.accentSoft,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      pg.printouts.first.kind.name.toUpperCase(),
                                      style: TextStyle(
                                        color: tokens.accent,
                                        fontSize: 10,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  )
                                : null,
                            onTap: () {
                              Navigator.of(context).pop();
                              widget.onOpenPage(pg);
                            },
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
