import 'dart:convert';
import 'dart:math' as math;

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
    required this.onOpenNotebook,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final String initialTab;
  final VoidCallback onBack;
  final ValueChanged<NotePage> onOpenPage;
  final ValueChanged<NoteNotebook> onOpenNotebook;

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  static const String _foldersKey = 'library_folders.json';
  static const String _uncategorized = 'Uncategorized';
  static const String _templatesEmptyCopy =
      'No custom templates saved yet. Use Page Studio > Save Template inside any page.';

  late String _tab;
  String _query = '';
  String _sortBy = 'recent';
  bool _gridView = true;
  String _folderFilter = 'all';

  final TextEditingController _newNotebookTitle = TextEditingController();
  final TextEditingController _newNotebookFolder = TextEditingController();
  final TextEditingController _newFolder = TextEditingController();
  Set<String> _customFolders = <String>{};
  bool _creatingNotebook = false;

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
    _loadCustomFolders();
  }

  @override
  void dispose() {
    _newNotebookTitle.dispose();
    _newNotebookFolder.dispose();
    _newFolder.dispose();
    super.dispose();
  }

  Future<void> _loadCustomFolders() async {
    try {
      final raw = await widget.workspace.storage.readString(_foldersKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw);
      if (decoded is! List) return;
      final names = <String>{
        for (final item in decoded)
          if (item is String && item.trim().isNotEmpty) item.trim(),
      };
      if (!mounted) return;
      setState(() => _customFolders = names);
    } catch (_) {
      // Missing or unreadable list: fall back to folders derived from notebooks.
    }
  }

  Future<void> _persistCustomFolders() async {
    final names = _customFolders.toList()..sort();
    try {
      await widget.workspace.storage.writeString(_foldersKey, jsonEncode(names));
    } catch (_) {
      // Folder filters still work for this session if persistence is unavailable.
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return AnimatedBuilder(
      animation: widget.workspace,
      builder: (context, _) {
        final q = _query.trim().toLowerCase();
        final matchSnippets = <String, String>{};
        final activeNbs = widget.workspace.activeNotebooks.where((n) {
          if (_tab == 'favourites' && !n.isFavourite) return false;
          if (q.isEmpty) return true;
          final snippet = _matchContext(n, q);
          if (snippet == null) return false;
          matchSnippets[n.id] = snippet;
          return true;
        }).toList();

        final folders = <String>{
          for (final nb in widget.workspace.activeNotebooks)
            if ((nb.folder ?? '').trim().isNotEmpty) nb.folder!.trim(),
          ..._customFolders,
        }.toList()..sort();
        final hasUncategorized = widget.workspace.activeNotebooks
            .any((nb) => (nb.folder ?? '').trim().isEmpty);
        if (hasUncategorized) folders.add(_uncategorized);
        if (_folderFilter != 'all' && !folders.contains(_folderFilter)) {
          _folderFilter = 'all';
        }

        final visibleNbs = activeNbs.where((nb) {
          if (_folderFilter == 'all') return true;
          if (_folderFilter == _uncategorized) {
            return (nb.folder ?? '').trim().isEmpty;
          }
          return nb.folder?.trim() == _folderFilter;
        }).toList();
        if (_sortBy == 'name') {
          visibleNbs.sort(
            (a, b) => a.title.toLowerCase().compareTo(b.title.toLowerCase()),
          );
        }

        final trashNbs = widget.workspace.deletedNotebooks;
        final trashPages = widget.workspace.deletedPages;
        final trashCount = trashNbs.length + trashPages.length;
        final showNotebookTools = _tab == 'all' || _tab == 'favourites';

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final wide = constraints.maxWidth >= 900;
                  return Padding(
                    padding: EdgeInsets.all(wide ? 18 : 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        SlopGlassPill(
                          tokens: tokens,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          child: Row(
                            children: <Widget>[
                              SlopOrbButton(
                                tokens: tokens,
                                icon: Icons.arrow_back,
                                tooltip: 'Back to Notebooks',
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
                                width: wide ? 280 : 150,
                                child: SlopGlassTextField(
                                  tokens: tokens,
                                  hintText: 'Filter notebooks or folders...',
                                  onChanged: (v) =>
                                      setState(() => _query = v),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: <Widget>[
                            _tabChip(tokens, 'all', 'All Notebooks'),
                            _tabChip(tokens, 'favourites', 'Favourites'),
                            _tabChip(tokens, 'templates', 'Templates'),
                            _tabChip(
                              tokens,
                              'trash',
                              'Recycle Bin ($trashCount)',
                            ),
                            if (_tab == 'trash' && trashCount > 0)
                              SlopGlassButton(
                                tokens: tokens,
                                label: 'Empty Recycle Bin',
                                icon: Icons.delete_forever,
                                foreground: tokens.error,
                                onPressed: widget.workspace.emptyRecycleBin,
                              ),
                          ],
                        ),
                        if (showNotebookTools) ...<Widget>[
                          const SizedBox(height: 12),
                          Row(
                            children: <Widget>[
                              SlopGlassPill(
                                tokens: tokens,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 2,
                                ),
                                child: DropdownButton<String>(
                                  value: _sortBy,
                                  underline: const SizedBox.shrink(),
                                  dropdownColor: tokens.glassStrong,
                                  style: TextStyle(
                                    color: tokens.text,
                                    fontSize: 12.5,
                                  ),
                                  items: const <DropdownMenuItem<String>>[
                                    DropdownMenuItem<String>(
                                      value: 'recent',
                                      child: Text('Sort: Recent'),
                                    ),
                                    DropdownMenuItem<String>(
                                      value: 'name',
                                      child: Text('Sort: Name'),
                                    ),
                                  ],
                                  onChanged: (v) {
                                    if (v != null) {
                                      setState(() => _sortBy = v);
                                    }
                                  },
                                ),
                              ),
                              const Spacer(),
                              SlopOrbButton(
                                tokens: tokens,
                                icon: Icons.grid_view,
                                tooltip: 'Grid view',
                                size: 32,
                                active: _gridView,
                                onTap: () =>
                                    setState(() => _gridView = true),
                              ),
                              const SizedBox(width: 8),
                              SlopOrbButton(
                                tokens: tokens,
                                icon: Icons.view_list,
                                tooltip: 'List view',
                                size: 32,
                                active: !_gridView,
                                onTap: () =>
                                    setState(() => _gridView = false),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          _buildCreationBar(tokens, wide),
                          const SizedBox(height: 10),
                          _buildFolderBar(tokens, folders),
                        ],
                        const SizedBox(height: 12),
                        Expanded(
                          child: switch (_tab) {
                            'templates' => _buildTemplates(tokens),
                            'trash' =>
                              _buildTrashList(tokens, trashNbs, trashPages),
                            _ => _buildNotebookBrowser(
                              tokens,
                              visibleNbs,
                              matchSnippets,
                            ),
                          },
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
        );
      },
    );
  }

  /// Website search covered notebook metadata, page titles, OCR and printout
  /// text — not just the notebook title.
  String? _matchContext(NoteNotebook nb, String query) {
    if (query.isEmpty) return '';
    final sources = <String>[
      nb.title,
      nb.courseCode ?? '',
      nb.folder ?? '',
    ];
    for (final page in widget.workspace.pagesForNotebook(nb.id)) {
      sources
        ..add(page.title)
        ..add(page.ocrText);
      for (final printout in page.printouts) {
        sources.add(printout.extractedText);
      }
    }
    for (final source in sources) {
      final index = source.toLowerCase().indexOf(query);
      if (index < 0) continue;
      final start = math.max(0, index - 28);
      final end = math.min(source.length, index + query.length + 64);
      final prefix = start > 0 ? '…' : '';
      final suffix = end < source.length ? '…' : '';
      return '$prefix${source.substring(start, end)}$suffix';
    }
    return null;
  }

  Color _readableOn(Color background) {
    return contrastRatio(background, Colors.white) >= 3.2
        ? Colors.white
        : const Color(0xFF141413);
  }

  Future<void> _promptRename(NoteNotebook nb) async {
    final controller = TextEditingController(text: nb.title);
    final next = await showDialog<String>(
      context: context,
      builder: (ctx) => SlopGlassModal(
        tokens: widget.tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Rename Notebook',
              style: TextStyle(
                color: widget.tokens.text,
                fontSize: 17,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 16),
            SlopGlassTextField(
              tokens: widget.tokens,
              controller: controller,
              autofocus: true,
              onSubmitted: (v) => Navigator.pop(ctx, v),
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: widget.tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: widget.tokens,
                  label: 'Save',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, controller.text),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    controller.dispose();
    final title = next?.trim();
    if (title != null && title.isNotEmpty) {
      await widget.workspace.renameNotebook(nb.id, title);
    }
  }

  Widget _tabChip(SlopTokens tokens, String id, String label) {
    return SlopGlassButton(
      tokens: tokens,
      label: label,
      primary: _tab == id,
      onPressed: () => setState(() => _tab = id),
    );
  }

  Widget _buildCreationBar(SlopTokens tokens, bool wide) {
    final fields = <Widget>[
      SizedBox(
        width: wide ? 220 : 156,
        child: SlopGlassTextField(
          tokens: tokens,
          controller: _newNotebookTitle,
          hintText: 'New notebook name...',
          onSubmitted: (_) => _createNotebook(),
        ),
      ),
      const SizedBox(width: 8),
      SizedBox(
        width: wide ? 170 : 132,
        child: SlopGlassTextField(
          tokens: tokens,
          controller: _newNotebookFolder,
          hintText: 'Folder (optional)',
          onSubmitted: (_) => _createNotebook(),
        ),
      ),
      const SizedBox(width: 8),
      SlopGlassButton(
        tokens: tokens,
        label: _creatingNotebook ? 'Adding...' : 'Notebook',
        icon: Icons.add,
        primary: true,
        loading: _creatingNotebook,
        onPressed: _creatingNotebook ? null : _createNotebook,
      ),
    ];
    return SlopGlassPill(
      tokens: tokens,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      child: wide
          ? Row(children: fields)
          : SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: fields),
            ),
    );
  }

  Widget _buildFolderBar(SlopTokens tokens, List<String> folders) {
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 92),
      child: SingleChildScrollView(
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            SlopGlassButton(
              tokens: tokens,
              label: 'All (${widget.workspace.activeNotebooks.length})',
              icon: Icons.folder_outlined,
              primary: _folderFilter == 'all',
              onPressed: () => setState(() => _folderFilter = 'all'),
            ),
            for (final folder in folders)
              SlopGlassButton(
                tokens: tokens,
                label: folder,
                icon: Icons.folder_outlined,
                primary: _folderFilter == folder,
                onPressed: () => setState(
                  () => _folderFilter =
                      _folderFilter == folder ? 'all' : folder,
                ),
              ),
            SizedBox(
              width: 156,
              child: SlopGlassTextField(
                tokens: tokens,
                controller: _newFolder,
                hintText: 'New folder...',
                onSubmitted: (_) => _createFolder(),
              ),
            ),
            SlopGlassButton(
              tokens: tokens,
              label: 'Folder',
              icon: Icons.create_new_folder_outlined,
              onPressed: _createFolder,
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _createFolder() async {
    final clean = _newFolder.text.trim();
    if (clean.isEmpty) return;
    setState(() {
      _customFolders.add(clean);
      _folderFilter = clean;
      if (_newNotebookFolder.text.trim().isEmpty) {
        _newNotebookFolder.text = clean;
      }
      _newFolder.clear();
    });
    await _persistCustomFolders();
  }

  Future<void> _createNotebook() async {
    final title = _newNotebookTitle.text.trim();
    if (title.isEmpty || _creatingNotebook) return;
    final typedFolder = _newNotebookFolder.text.trim();
    final chosenFolder = typedFolder.isNotEmpty
        ? typedFolder
        : (_folderFilter != 'all' && _folderFilter != _uncategorized)
            ? _folderFilter
            : null;

    setState(() => _creatingNotebook = true);
    try {
      await widget.workspace.createNotebook(title, folder: chosenFolder);
      if (!mounted) return;
      setState(() {
        _newNotebookTitle.clear();
        if (chosenFolder != null) _customFolders.add(chosenFolder);
      });
      await _persistCustomFolders();
    } finally {
      if (mounted) setState(() => _creatingNotebook = false);
    }
  }

  Widget _buildNotebookBrowser(
    SlopTokens tokens,
    List<NoteNotebook> nbs,
    Map<String, String> snippets,
  ) {
    if (nbs.isEmpty) {
      final libraryEmpty = widget.workspace.activeNotebooks.isEmpty;
      return Center(
        child: SlopGlassCard(
          tokens: tokens,
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(Icons.folder_outlined, size: 34, color: tokens.accent),
              const SizedBox(height: 12),
              Text(
                libraryEmpty
                    ? 'Your library is empty'
                    : 'No notebooks match your filter',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  fontFamily: tokens.serifFamily,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                libraryEmpty
                    ? 'Create your first notebook above to organize sections, handwritten pages, and PDFs.'
                    : 'Try clearing the search query or switching back to All folders.',
                textAlign: TextAlign.center,
                style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
              ),
            ],
          ),
        ),
      );
    }

    if (!_gridView) {
      return ListView.builder(
        key: const Key('library-notebook-list'),
        itemCount: nbs.length,
        itemBuilder: (context, idx) {
          final nb = nbs[idx];
          return _notebookRow(tokens, nb, snippets[nb.id]);
        },
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth >= 1000
            ? 3
            : (constraints.maxWidth >= 640 ? 2 : 1);
        return GridView.builder(
          key: const Key('library-notebook-grid'),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: columns,
            crossAxisSpacing: 10,
            mainAxisSpacing: 10,
            childAspectRatio: 3.1,
          ),
          itemCount: nbs.length,
          itemBuilder: (context, idx) {
            final nb = nbs[idx];
            return _notebookCard(tokens, nb, snippets[nb.id]);
          },
        );
      },
    );
  }

  Widget _notebookRow(SlopTokens tokens, NoteNotebook nb, String? snippet) {
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final lastPage = widget.workspace.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    final folder = (nb.folder ?? '').trim();
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      child: SlopGlassCard(
        tokens: tokens,
        borderRadius: 16,
        padding: const EdgeInsets.all(14),
        child: Material(
          color: Colors.transparent,
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: CircleAvatar(
              backgroundColor: hexToColor(nb.colorHex),
              child: Text(
                nb.badgeText,
                style: TextStyle(
                  color: _readableOn(hexToColor(nb.colorHex)),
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
              snippet?.isNotEmpty ?? false
                  ? snippet!
                  : '${folder.isEmpty ? '' : '$folder · '}${pages.length} pages',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: tokens.textSubtle, fontSize: 12),
            ),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                SlopOrbButton(
                  tokens: tokens,
                  icon: nb.isFavourite ? Icons.star : Icons.star_border,
                  tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
                  size: 30,
                  active: nb.isFavourite,
                  onTap: () => widget.workspace.toggleFavouriteNotebook(nb.id),
                ),
                SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.edit_outlined,
                  tooltip: 'Rename notebook',
                  size: 30,
                  onTap: () => _promptRename(nb),
                ),
                const SizedBox(width: 4),
                Icon(Icons.chevron_right, color: tokens.textMuted),
              ],
            ),
            onTap: () => _openNotebook(nb, lastPage),
          ),
        ),
      ),
    );
  }

  Widget _notebookCard(SlopTokens tokens, NoteNotebook nb, String? snippet) {
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final lastPage = widget.workspace.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    final color = hexToColor(nb.colorHex);
    final folder = (nb.folder ?? '').trim();
    return SlopGlassCard(
      tokens: tokens,
      borderRadius: 16,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              CircleAvatar(
                radius: 14,
                backgroundColor: color,
                child: Text(
                  nb.badgeText,
                  style: TextStyle(
                    color: _readableOn(color),
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              if (folder.isNotEmpty)
                Expanded(
                  child: Text(
                    folder,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textSubtle, fontSize: 10.5),
                  ),
                )
              else
                const Spacer(),
              SlopOrbButton(
                tokens: tokens,
                icon: nb.isFavourite ? Icons.star : Icons.star_border,
                tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
                size: 28,
                active: nb.isFavourite,
                onTap: () => widget.workspace.toggleFavouriteNotebook(nb.id),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.edit_outlined,
                tooltip: 'Rename notebook',
                size: 28,
                onTap: () => _promptRename(nb),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: () => _openNotebook(nb, lastPage),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    nb.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 14.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    snippet?.isNotEmpty ?? false
                        ? snippet!
                        : '${pages.length} pages',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  void _openNotebook(NoteNotebook nb, NotePage? lastPage) {
    if (lastPage != null) {
      widget.onOpenPage(lastPage);
    } else {
      widget.onOpenNotebook(nb);
    }
  }

  int _templateTime(Object? raw) {
    if (raw is num) return raw.toInt();
    return int.tryParse(raw?.toString() ?? '') ?? 0;
  }

  Widget _buildTemplates(SlopTokens tokens) {
    final templates = widget.workspace.templates
        .where((t) => t['deleted'] != true)
        .toList()
      ..sort(
        (a, b) => _templateTime(b['createdAt'])
            .compareTo(_templateTime(a['createdAt'])),
      );

    final q = _query.trim().toLowerCase();
    final visible = q.isEmpty
        ? templates
        : templates.where((t) {
            return (t['name']?.toString() ?? '').toLowerCase().contains(q) ||
                (t['paperTemplate']?.toString() ?? '')
                    .toLowerCase()
                    .contains(q) ||
                (t['paperSize']?.toString() ?? '').toLowerCase().contains(q);
          }).toList();

    if (templates.isEmpty) {
      return Center(
        child: SlopGlassCard(
          tokens: tokens,
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(Icons.layers_outlined, size: 32, color: tokens.accent),
              const SizedBox(height: 12),
              Text(
                _templatesEmptyCopy,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12.5,
                  height: 1.45,
                ),
              ),
            ],
          ),
        ),
      );
    }
    if (visible.isEmpty) {
      return Center(
        child: Text(
          'No templates match this search.',
          style: TextStyle(color: tokens.textMuted),
        ),
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth >= 1000
            ? 4
            : (constraints.maxWidth >= 680 ? 2 : 1);
        return GridView.builder(
          key: const Key('library-template-grid'),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: columns,
            crossAxisSpacing: 10,
            mainAxisSpacing: 10,
            childAspectRatio: 2.0,
          ),
          itemCount: visible.length,
          itemBuilder: (context, idx) => _templateCard(tokens, visible[idx]),
        );
      },
    );
  }

  Widget _templateCard(SlopTokens tokens, Map<String, Object?> tpl) {
    final rawName = tpl['name']?.toString().trim() ?? '';
    final name = rawName.isEmpty ? 'Untitled Template' : rawName;
    final size = tpl['paperSize']?.toString() ?? '';
    final meta = <String>[
      tpl['paperTemplate']?.toString() ?? 'blank',
      if (size.isNotEmpty) size,
    ].join(' · ');
    final paperColor = tpl['paperColor']?.toString() ?? '';
    final lineColor = tpl['lineColor']?.toString() ?? '';
    return SlopGlassCard(
      tokens: tokens,
      borderRadius: 18,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(Icons.description_outlined, size: 16, color: tokens.accent),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            meta.toUpperCase(),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: tokens.textSubtle,
              fontSize: 10,
              fontWeight: FontWeight.w700,
              letterSpacing: 1,
            ),
          ),
          if (paperColor.isNotEmpty || lineColor.isNotEmpty) ...<Widget>[
            const SizedBox(height: 10),
            Row(
              children: <Widget>[
                if (paperColor.isNotEmpty)
                  Container(
                    width: 14,
                    height: 14,
                    decoration: BoxDecoration(
                      color: hexToColor(paperColor),
                      shape: BoxShape.circle,
                      border: Border.all(color: tokens.glassBorderStrong),
                    ),
                  ),
                const SizedBox(width: 6),
                if (lineColor.isNotEmpty)
                  Container(
                    width: 14,
                    height: 14,
                    decoration: BoxDecoration(
                      color: hexToColor(lineColor),
                      shape: BoxShape.circle,
                      border: Border.all(color: tokens.glassBorderStrong),
                    ),
                  ),
              ],
            ),
          ],
          const Spacer(),
          Row(
            children: <Widget>[
              SlopGlassButton(
                tokens: tokens,
                label: 'Use',
                icon: Icons.play_arrow_rounded,
                primary: true,
                onPressed: () => _useTemplate(tpl),
              ),
              const SizedBox(width: 8),
              SlopGlassButton(
                tokens: tokens,
                label: 'Delete',
                icon: Icons.delete_outline,
                foreground: tokens.error,
                onPressed: () => widget.workspace.deleteTemplate(
                  tpl['id']?.toString() ?? '',
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _useTemplate(Map<String, Object?> tpl) async {
    final id = tpl['id']?.toString();
    if (id == null) return;
    final page = await widget.workspace.createPageFromTemplate(id);
    if (page != null && mounted) {
      widget.onOpenPage(page);
    }
  }

  Widget _buildTrashList(
    SlopTokens tokens,
    List<NoteNotebook> trashNbs,
    List<NotePage> trashPages,
  ) {
    if (trashNbs.isEmpty && trashPages.isEmpty) {
      return Center(
        child: SlopGlassCard(
          tokens: tokens,
          padding: const EdgeInsets.all(28),
          child: Text(
            'Recycle Bin is empty.',
            style: TextStyle(color: tokens.textMuted),
          ),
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
                style:
                    TextStyle(color: tokens.text, fontWeight: FontWeight.w600),
              ),
            ),
            SlopGlassButton(
              tokens: tokens,
              label: 'Restore',
              icon: Icons.restore,
              onPressed: onRestore,
            ),
            SlopOrbButton(
              tokens: tokens,
              tooltip: 'Delete forever',
              icon: Icons.delete_forever,
              size: 30,
              onTap: onPurge,
            ),
          ],
        ),
      ),
    );
  }
}
