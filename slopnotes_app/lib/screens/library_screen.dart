import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';

class LibraryScreen extends StatefulWidget {
  const LibraryScreen({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.initialTab,
    required this.onBack,
    required this.onOpenPage,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final String initialTab;
  final VoidCallback onBack;
  final ValueChanged<NotePage> onOpenPage;

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  late String _tab;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return AnimatedBuilder(
      animation: widget.workspace,
      builder: (context, _) {
        final q = _query.trim().toLowerCase();
        final activeNbs = widget.workspace.activeNotebooks.where((n) {
          if (_tab == 'favourites' && !n.isFavourite) return false;
          if (q.isEmpty) return true;
          return n.title.toLowerCase().contains(q);
        }).toList();

        final trashNbs = widget.workspace.deletedNotebooks;
        final trashPages = widget.workspace.deletedPages;
        final trashCount = trashNbs.length + trashPages.length;

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  SlopGlassCard(
                    tokens: tokens,
                    strong: true,
                    borderRadius: 999,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    child: Row(
                      children: <Widget>[
                        SlopOrbButton(
                          tokens: tokens,
                          icon: Icons.arrow_back,
                          size: 34,
                          onTap: widget.onBack,
                        ),
                        const SizedBox(width: 12),
                        Text(
                          'Library',
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            fontFamily: tokens.serifFamily,
                          ),
                        ),
                        const Spacer(),
                        SizedBox(
                          width: 210,
                          child: TextField(
                            onChanged: (v) => setState(() => _query = v),
                            style: TextStyle(color: tokens.text, fontSize: 13),
                            decoration: InputDecoration(
                              hintText: 'Filter library...',
                              hintStyle: TextStyle(color: tokens.textSubtle),
                              prefixIcon: Icon(
                                Icons.search,
                                size: 16,
                                color: tokens.textSubtle,
                              ),
                              isDense: true,
                              filled: true,
                              fillColor: tokens.surfaceRaised,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(999),
                                borderSide: BorderSide.none,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      _tabChip(tokens, 'all', 'All Notebooks'),
                      _tabChip(tokens, 'favourites', 'Favourites'),
                      _tabChip(tokens, 'trash', 'Recycle Bin ($trashCount)'),
                      if (_tab == 'trash' && trashCount > 0)
                        TextButton.icon(
                          onPressed: widget.workspace.emptyRecycleBin,
                          icon: const Icon(
                            Icons.delete_forever,
                            size: 16,
                            color: Color(0xFFEF4444),
                          ),
                          label: const Text(
                            'Empty Recycle Bin',
                            style: TextStyle(color: Color(0xFFEF4444)),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Expanded(
                    child: _tab == 'trash'
                        ? _buildTrashList(tokens, trashNbs, trashPages)
                        : _buildNotebookList(tokens, activeNbs),
                  ),
                ],
              ),
            ),
            ),
          ),
        );
      },
    );
  }

  Widget _tabChip(SlopTokens tokens, String id, String label) {
    final selected = _tab == id;
    return ChoiceChip(
      label: Text(
        label,
        style: TextStyle(
          color: selected ? tokens.accentFg : tokens.text,
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
        ),
      ),
      selected: selected,
      selectedColor: tokens.accent,
      backgroundColor: tokens.surface,
      onSelected: (_) => setState(() => _tab = id),
    );
  }

  Widget _buildNotebookList(SlopTokens tokens, List<NoteNotebook> nbs) {
    if (nbs.isEmpty) {
      return Center(
        child: Text(
          'No notebooks match this filter.',
          style: TextStyle(color: tokens.textMuted),
        ),
      );
    }
    return ListView.builder(
      itemCount: nbs.length,
      itemBuilder: (context, idx) {
        final nb = nbs[idx];
        final pages = widget.workspace.pagesForNotebook(nb.id);
        final lastPage = widget.workspace.pageById(nb.lastPageId) ??
            (pages.isNotEmpty ? pages.first : null);
        return Container(
          margin: const EdgeInsets.only(bottom: 10),
          child: SlopGlassCard(
            tokens: tokens,
            borderRadius: 16,
            padding: const EdgeInsets.all(14),
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: CircleAvatar(
                backgroundColor: hexToColor(nb.colorHex),
                child: Text(
                  nb.badgeText,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              title: Text(
                nb.title,
                style: TextStyle(
                  color: tokens.text,
                  fontWeight: FontWeight.w700,
                ),
              ),
              subtitle: Text(
                '${pages.length} pages',
                style: TextStyle(color: tokens.textSubtle, fontSize: 12),
              ),
              trailing: Icon(Icons.chevron_right, color: tokens.textMuted),
              onTap: () {
                if (lastPage != null) {
                  widget.onOpenPage(lastPage);
                }
              },
            ),
          ),
        );
      },
    );
  }

  Widget _buildTrashList(
    SlopTokens tokens,
    List<NoteNotebook> trashNbs,
    List<NotePage> trashPages,
  ) {
    if (trashNbs.isEmpty && trashPages.isEmpty) {
      return Center(
        child: Text(
          'Recycle Bin is empty.',
          style: TextStyle(color: tokens.textMuted),
        ),
      );
    }
    return ListView(
      children: <Widget>[
        for (final nb in trashNbs)
          _trashRow(
            tokens,
            title: '${nb.title} (Notebook)',
            onRestore: () => widget.workspace.restoreNotebook(nb.id),
            onPurge: () => widget.workspace.permanentlyDeleteNotebook(nb.id),
          ),
        for (final pg in trashPages)
          _trashRow(
            tokens,
            title: '${pg.title} (Page)',
            onRestore: () => widget.workspace.restorePage(pg.id),
            onPurge: () => widget.workspace.permanentlyDeletePage(pg.id),
          ),
      ],
    );
  }

  Widget _trashRow(
    SlopTokens tokens, {
    required String title,
    required VoidCallback onRestore,
    required VoidCallback onPurge,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      child: SlopGlassCard(
        tokens: tokens,
        borderRadius: 14,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Text(
                title,
                style: TextStyle(color: tokens.text, fontWeight: FontWeight.w600),
              ),
            ),
            TextButton.icon(
              onPressed: onRestore,
              icon: Icon(Icons.restore, size: 16, color: tokens.accent),
              label: Text('Restore', style: TextStyle(color: tokens.accent)),
            ),
            IconButton(
              tooltip: 'Delete forever',
              icon: const Icon(
                Icons.delete_forever,
                size: 18,
                color: Color(0xFFEF4444),
              ),
              onPressed: onPurge,
            ),
          ],
        ),
      ),
    );
  }
}
