import 'dart:convert';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import '../widgets/glass/glass.dart';
import '../widgets/page_thumbnail.dart';

/// Library: every notebook, saved page templates and the Recycle Bin.
///
/// "Ink on glass" layout: a glass top capsule (back orb, title, filter field,
/// sort orb, grid/list bead), bead tabs, an inline creation capsule, folder
/// chips, then notebooks as paper covers on the desk. Glass is only used for
/// chrome; covers, rows and template cards are opaque paper.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.initialTab,
    required this.onBack,
    required this.onOpenPage,
    required this.onOpenNotebook,
    this.previewStore,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final String initialTab;
  final VoidCallback onBack;
  final ValueChanged<NotePage> onOpenPage;
  final ValueChanged<NoteNotebook> onOpenNotebook;
  final PreviewStore? previewStore;

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  static const String _foldersKey = 'library_folders.json';
  static const String _uncategorized = 'Uncategorized';
  static const String _filterHint = 'Filter notebooks or folders...';
  static const String _templatesEmptyCopy =
      'No custom templates saved yet. Use Page Studio > Save Template inside any page.';

  late String _tab;
  String _query = '';
  String _sortBy = 'recent';
  bool _gridView = true;
  String _folderFilter = 'all';

  final TextEditingController _search = TextEditingController();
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
    _search.dispose();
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

  bool get _notebookTab => _tab == 'all' || _tab == 'favourites';

  // ---------------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return AnimatedBuilder(
      animation: Listenable.merge(<Listenable>[
        widget.workspace,
        if (widget.previewStore != null) widget.previewStore!,
      ]),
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
        }.toList()
          ..sort();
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
        } else {
          visibleNbs.sort((a, b) => b.createdAtMs.compareTo(a.createdAtMs));
        }

        final trashNbs = widget.workspace.deletedNotebooks;
        final trashPages = widget.workspace.deletedPages;
        final trashCount = trashNbs.length + trashPages.length;
        final bottomInset = MediaQuery.paddingOf(context).bottom;

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              bottom: false,
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final width = constraints.maxWidth;
                  final compact = width < 640;
                  final gutter = compact ? 16.0 : (width >= 1000 ? 32.0 : 24.0);

                  final contentSlivers = switch (_tab) {
                    'templates' => _templateSlivers(tokens, compact),
                    'trash' => _trashSlivers(tokens, trashNbs, trashPages),
                    _ => _notebookSlivers(
                        tokens,
                        visibleNbs,
                        matchSnippets,
                        q,
                        compact,
                      ),
                  };

                  return Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 1600),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Padding(
                            padding: EdgeInsets.fromLTRB(gutter, 12, gutter, 0),
                            child: _buildTopBar(tokens, compact),
                          ),
                          Expanded(
                            child: CustomScrollView(
                              keyboardDismissBehavior:
                                  ScrollViewKeyboardDismissBehavior.onDrag,
                              slivers: <Widget>[
                                SliverPadding(
                                  padding: EdgeInsets.fromLTRB(
                                    gutter,
                                    18,
                                    gutter,
                                    0,
                                  ),
                                  sliver: SliverToBoxAdapter(
                                    child: _buildControls(
                                      tokens,
                                      compact: compact,
                                      folders: folders,
                                      trashCount: trashCount,
                                    ),
                                  ),
                                ),
                                for (final sliver in contentSlivers)
                                  SliverPadding(
                                    padding: EdgeInsets.symmetric(
                                      horizontal: gutter,
                                    ),
                                    sliver: sliver,
                                  ),
                                SliverToBoxAdapter(
                                  child: SizedBox(height: 40 + bottomInset),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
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

  // ---------------------------------------------------------------------------
  // Top bar: back orb, title, filter, sort orb, grid/list bead
  // ---------------------------------------------------------------------------

  Widget _buildTopBar(SlopTokens tokens, bool compact) {
    final back = Semantics(
      identifier: 'btn-back-to-notebooks',
      child: GlassOrb(
        tokens: tokens,
        icon: Icons.arrow_back_rounded,
        tooltip: 'Back to Notebooks',
        variant: GlassOrbVariant.plain,
        onPressed: widget.onBack,
      ),
    );
    final title = Text(
      'Library',
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        color: tokens.text,
        fontSize: compact ? 21 : 23,
        fontWeight: FontWeight.w500,
        fontFamily: tokens.serifFamily,
        letterSpacing: -0.2,
      ),
    );
    final sortOrb = Builder(
      builder: (anchorCtx) => GlassOrb(
        key: const ValueKey<String>('library-sort'),
        tokens: tokens,
        icon: Icons.swap_vert_rounded,
        tooltip: 'Sort notebooks',
        semanticLabel: _sortBy == 'name'
            ? 'Sort notebooks, by name'
            : 'Sort notebooks, most recent first',
        variant: GlassOrbVariant.plain,
        onPressed: _notebookTab ? () => _openSortMenu(anchorCtx) : null,
      ),
    );
    final viewToggle = BeadSelector<bool>(
      tokens: tokens,
      trackStyle: BeadTrackStyle.none,
      thickness: 44,
      padding: EdgeInsets.zero,
      iconSize: 19,
      selected: _gridView,
      onSelected: _notebookTab ? (v) => setState(() => _gridView = v) : null,
      options: const <BeadOption<bool>>[
        BeadOption<bool>(
          value: true,
          icon: Icons.grid_view_rounded,
          tooltip: 'Grid view',
        ),
        BeadOption<bool>(
          value: false,
          icon: Icons.view_agenda_outlined,
          tooltip: 'List view',
        ),
      ],
    );

    final bar = GlassSurface(
      tokens: tokens,
      radius: 999,
      padding: const EdgeInsets.fromLTRB(4, 4, 6, 4),
      child: Row(
        children: <Widget>[
          back,
          const SizedBox(width: 8),
          if (compact)
            Expanded(child: title)
          else ...<Widget>[
            title,
            const SizedBox(width: 20),
            Expanded(
              child: Align(
                alignment: Alignment.centerRight,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: _insetSearchField(tokens),
                ),
              ),
            ),
            const SizedBox(width: 8),
          ],
          sortOrb,
          GlassRailDivider(tokens: tokens, axis: Axis.horizontal, margin: 4),
          viewToggle,
        ],
      ),
    );

    if (!compact) return bar;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        bar,
        const SizedBox(height: 10),
        GlassSearchCapsule(
          tokens: tokens,
          controller: _search,
          hintText: _filterHint,
          height: 44,
          onChanged: (v) => setState(() => _query = v),
          onClear: _clearSearch,
        ),
      ],
    );
  }

  /// Recessed filter field that sits inside the top glass capsule.
  Widget _insetSearchField(SlopTokens tokens) {
    return Container(
      height: 40,
      padding: const EdgeInsets.only(left: 14, right: 4),
      decoration: BoxDecoration(
        color: tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: tokens.glassBorder),
      ),
      child: Row(
        children: <Widget>[
          Icon(Icons.search_rounded, size: 18, color: tokens.textMuted),
          const SizedBox(width: 8),
          Expanded(
            child: TextField(
              controller: _search,
              cursorColor: tokens.accent,
              style: GlassSearchCapsule.textStyle(tokens),
              textInputAction: TextInputAction.search,
              decoration:
                  GlassSearchCapsule.decoration(tokens, hintText: _filterHint),
              onChanged: (v) => setState(() => _query = v),
            ),
          ),
          if (_query.isNotEmpty)
            GlassOrb(
              tokens: tokens,
              icon: Icons.close_rounded,
              tooltip: 'Clear filter',
              size: 28,
              minTapTarget: 36,
              variant: GlassOrbVariant.plain,
              onPressed: _clearSearch,
            ),
        ],
      ),
    );
  }

  void _clearSearch() {
    _search.clear();
    setState(() => _query = '');
  }

  Future<void> _openSortMenu(BuildContext anchorCtx) async {
    final tokens = widget.tokens;
    final choice = await GlassPopover.show<String>(
      context: anchorCtx,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorCtx),
      width: 240,
      title: 'Sort notebooks',
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _menuRow(
            tokens,
            key: const ValueKey<String>('library-sort-recent'),
            icon: Icons.schedule_rounded,
            label: 'Recent',
            checked: _sortBy == 'recent',
            onTap: () => Navigator.pop(ctx, 'recent'),
          ),
          const SizedBox(height: 2),
          _menuRow(
            tokens,
            key: const ValueKey<String>('library-sort-name'),
            icon: Icons.sort_by_alpha_rounded,
            label: 'Name',
            checked: _sortBy == 'name',
            onTap: () => Navigator.pop(ctx, 'name'),
          ),
        ],
      ),
    );
    if (choice != null && mounted) setState(() => _sortBy = choice);
  }

  /// One capsule row inside a glass popover menu.
  Widget _menuRow(
    SlopTokens tokens, {
    Key? key,
    required IconData icon,
    required String label,
    required VoidCallback onTap,
    Color? color,
    bool checked = false,
  }) {
    final fg = color ?? tokens.text;
    return GlassPressable(
      key: key,
      onPressed: onTap,
      selected: checked ? true : null,
      builder: (context, state) => Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: state.hovered || state.pressed
              ? tokens.surfaceSoftHover
              : (checked ? tokens.accentSoft : Colors.transparent),
          borderRadius: BorderRadius.circular(999),
          border: state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
        ),
        child: Row(
          children: <Widget>[
            Icon(icon, size: 18, color: checked ? tokens.accent : fg),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: fg,
                  fontSize: 14,
                  fontWeight: checked ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ),
            if (checked)
              Icon(Icons.check_rounded, size: 18, color: tokens.accent),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Controls: bead tabs, creation capsule / empty bin, folder chips
  // ---------------------------------------------------------------------------

  Widget _buildControls(
    SlopTokens tokens, {
    required bool compact,
    required List<String> folders,
    required int trashCount,
  }) {
    Widget tabsFor({required bool expand}) => BeadSelector<String>(
      tokens: tokens,
      expand: expand,
      thickness: 46,
      fontSize: compact ? 12 : 13.5,
      selected: _tab,
      onSelected: (v) => setState(() => _tab = v),
      options: <BeadOption<String>>[
        const BeadOption<String>(
          key: ValueKey<String>('library-tab-all'),
          value: 'all',
          label: 'All',
        ),
        const BeadOption<String>(
          key: ValueKey<String>('library-tab-favourites'),
          value: 'favourites',
          label: 'Favourites',
        ),
        const BeadOption<String>(
          key: ValueKey<String>('library-tab-templates'),
          value: 'templates',
          label: 'Templates',
        ),
        BeadOption<String>(
          key: const ValueKey<String>('library-tab-trash'),
          value: 'trash',
          label: 'Recycle Bin',
          semanticLabel: trashCount > 0
              ? 'Recycle Bin, $trashCount items'
              : 'Recycle Bin',
          badge: trashCount > 0
              ? SizedBox(
                  height: 18,
                  child: GlassBadge(tokens: tokens, count: trashCount),
                )
              : null,
        ),
      ],
    );
    // Natural-width tabs read best; only squeeze into equal segments when the
    // row is too narrow (small phones).
    final tabs = compact
        ? LayoutBuilder(
            builder: (context, c) => Align(
              alignment: Alignment.centerLeft,
              child: tabsFor(
                expand: _naturalTabsWidth(context, 12, trashCount > 0) >
                    c.maxWidth,
              ),
            ),
          )
        : tabsFor(expand: false);

    Widget? companion;
    if (_notebookTab) {
      companion = _buildCreationBar(tokens, compact);
    } else if (_tab == 'trash' && trashCount > 0) {
      companion = GlassCapsule(
        tokens: tokens,
        label: 'Empty Recycle Bin',
        icon: Icons.delete_forever_rounded,
        variant: GlassCapsuleVariant.danger,
        height: 42,
        onPressed: widget.workspace.emptyRecycleBin,
      );
    }

    final children = <Widget>[];
    if (compact) {
      children.add(tabs);
      if (companion != null) {
        children
          ..add(const SizedBox(height: 12))
          ..add(
            _tab == 'trash'
                ? Align(alignment: Alignment.centerLeft, child: companion)
                : companion,
          );
      }
    } else {
      children.add(
        Wrap(
          spacing: 16,
          runSpacing: 12,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[tabs, ?companion],
        ),
      );
    }
    if (_notebookTab) {
      children
        ..add(const SizedBox(height: 14))
        ..add(_buildFolderBar(tokens, folders, compact: compact));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }

  /// Upper bound for the tab row at natural width (bold labels, 14px side
  /// padding per segment, badge, 4px track padding), used to decide whether
  /// the tabs must squeeze into equal segments.
  double _naturalTabsWidth(BuildContext context, double fontSize, bool badge) {
    final style = DefaultTextStyle.of(context)
        .style
        .merge(TextStyle(fontSize: fontSize, fontWeight: FontWeight.w700));
    var total = 8.0 + 4 * 28.0 + (badge ? 6 + 22 : 0) + 4;
    for (final label in const <String>[
      'All',
      'Favourites',
      'Templates',
      'Recycle Bin',
    ]) {
      final painter = TextPainter(
        text: TextSpan(text: label, style: style),
        textDirection: TextDirection.ltr,
        textScaler: MediaQuery.textScalerOf(context),
        maxLines: 1,
      )..layout();
      total += painter.width;
      painter.dispose();
    }
    return total;
  }

  Widget _bareField(
    SlopTokens tokens, {
    required TextEditingController controller,
    required String hint,
    required ValueChanged<String> onSubmitted,
  }) {
    return TextField(
      controller: controller,
      cursorColor: tokens.accent,
      style: GlassSearchCapsule.textStyle(tokens),
      textInputAction: TextInputAction.done,
      decoration: GlassSearchCapsule.decoration(tokens, hintText: hint),
      onSubmitted: onSubmitted,
    );
  }

  Widget _fieldDivider(SlopTokens tokens) => Container(
        width: 1,
        height: 22,
        margin: const EdgeInsets.symmetric(horizontal: 12),
        color: tokens.glassBorderStrong,
      );

  Widget _buildCreationBar(SlopTokens tokens, bool compact) {
    final titleField = _bareField(
      tokens,
      controller: _newNotebookTitle,
      hint: 'New notebook name...',
      onSubmitted: (_) => _createNotebook(),
    );
    final folderField = _bareField(
      tokens,
      controller: _newNotebookFolder,
      hint: 'Folder (optional)',
      onSubmitted: (_) => _createNotebook(),
    );
    final createButton = GlassCapsule(
      tokens: tokens,
      label: _creatingNotebook ? 'Adding...' : 'Notebook',
      icon: Icons.add_rounded,
      variant: GlassCapsuleVariant.primary,
      loading: _creatingNotebook,
      tooltip: 'Create notebook',
      onPressed: _creatingNotebook ? null : _createNotebook,
    );
    final folderGlyph =
        Icon(Icons.folder_outlined, size: 17, color: tokens.textMuted);

    if (compact) {
      return GlassSurface(
        tokens: tokens,
        radius: 26,
        padding: const EdgeInsets.fromLTRB(18, 4, 6, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(Icons.auto_stories_outlined,
                    size: 17, color: tokens.textMuted),
                const SizedBox(width: 10),
                Expanded(child: titleField),
              ],
            ),
            Container(height: 1, color: tokens.glassBorder),
            const SizedBox(height: 4),
            Row(
              children: <Widget>[
                folderGlyph,
                const SizedBox(width: 10),
                Expanded(child: folderField),
                const SizedBox(width: 8),
                createButton,
              ],
            ),
          ],
        ),
      );
    }

    return GlassSurface(
      tokens: tokens,
      radius: 999,
      padding: const EdgeInsets.fromLTRB(18, 4, 4, 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(Icons.auto_stories_outlined, size: 17, color: tokens.textMuted),
          const SizedBox(width: 10),
          SizedBox(width: 196, child: titleField),
          _fieldDivider(tokens),
          folderGlyph,
          const SizedBox(width: 8),
          SizedBox(width: 136, child: folderField),
          const SizedBox(width: 8),
          createButton,
        ],
      ),
    );
  }

  Widget _buildFolderBar(
    SlopTokens tokens,
    List<String> folders, {
    bool compact = false,
  }) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: <Widget>[
        GlassCapsule(
          tokens: tokens,
          label: 'All folders',
          icon: Icons.folder_copy_outlined,
          height: 36,
          fontSize: 13,
          selected: _folderFilter == 'all',
          semanticLabel:
              'All folders, ${widget.workspace.activeNotebooks.length} notebooks',
          onPressed: () => setState(() => _folderFilter = 'all'),
        ),
        for (final folder in folders)
          GlassCapsule(
            tokens: tokens,
            label: folder,
            icon: Icons.folder_outlined,
            iconColor: _folderFilter == folder ? null : tokens.accent,
            height: 36,
            fontSize: 13,
            selected: _folderFilter == folder,
            onPressed: () => setState(
              () => _folderFilter = _folderFilter == folder ? 'all' : folder,
            ),
          ),
        GlassSurface(
          tokens: tokens,
          radius: 999,
          blur: false,
          shadow: false,
          height: 44,
          padding: const EdgeInsets.fromLTRB(14, 0, 4, 0),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                Icons.create_new_folder_outlined,
                size: 17,
                color: tokens.textMuted,
              ),
              const SizedBox(width: 8),
              SizedBox(
                width: compact ? 100 : 128,
                child: _bareField(
                  tokens,
                  controller: _newFolder,
                  hint: 'New folder...',
                  onSubmitted: (_) => _createFolder(),
                ),
              ),
              GlassCapsule(
                tokens: tokens,
                label: 'Folder',
                icon: Icons.add_rounded,
                variant: GlassCapsuleVariant.ghost,
                height: 36,
                fontSize: 13,
                minTapTarget: 36,
                tooltip: 'Create folder',
                onPressed: _createFolder,
              ),
            ],
          ),
        ),
      ],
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

  // ---------------------------------------------------------------------------
  // Search helpers
  // ---------------------------------------------------------------------------

  /// Website search covers notebook metadata, page titles, OCR, and printout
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

  /// Search hits are marked with the marker colour (spec: marker is reserved
  /// for the current-page cue and search hits).
  InlineSpan _highlightSpan(String text, String query, TextStyle base) {
    final lower = text.toLowerCase();
    if (query.isEmpty || lower.length != text.length) {
      return TextSpan(text: text, style: base);
    }
    final tokens = widget.tokens;
    final spans = <TextSpan>[];
    var i = 0;
    while (true) {
      final idx = lower.indexOf(query, i);
      if (idx < 0) break;
      if (idx > i) spans.add(TextSpan(text: text.substring(i, idx)));
      spans.add(
        TextSpan(
          text: text.substring(idx, idx + query.length),
          style: TextStyle(
            backgroundColor: tokens.marker,
            color: tokens.markerInk,
            fontWeight: FontWeight.w600,
          ),
        ),
      );
      i = idx + query.length;
    }
    if (i < text.length) spans.add(TextSpan(text: text.substring(i)));
    return TextSpan(style: base, children: spans);
  }

  // ---------------------------------------------------------------------------
  // Notebooks
  // ---------------------------------------------------------------------------

  String _plural(int n, String one, String many) => n == 1 ? '1 $one' : '$n $many';

  String _notebookMeta(NoteNotebook nb) {
    final sections = widget.workspace.sectionsForNotebook(nb.id).length;
    final pages = widget.workspace.pagesForNotebook(nb.id).length;
    final folder = (nb.folder ?? '').trim();
    final base =
        '${_plural(sections, 'section', 'sections')}, ${_plural(pages, 'page', 'pages')}';
    return folder.isEmpty ? base : '$base in $folder';
  }

  /// Shorter meta for covers: page count and folder.
  String _coverMeta(NoteNotebook nb) {
    final pages = widget.workspace.pagesForNotebook(nb.id).length;
    final folder = (nb.folder ?? '').trim();
    final base = _plural(pages, 'page', 'pages');
    return folder.isEmpty ? base : '$base in $folder';
  }

  Widget _sectionHeading(SlopTokens tokens, String text) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 26, 4, 14),
      child: Text(
        text,
        style: TextStyle(
          color: tokens.textMuted,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  List<Widget> _notebookSlivers(
    SlopTokens tokens,
    List<NoteNotebook> nbs,
    Map<String, String> snippets,
    String query,
    bool compact,
  ) {
    if (nbs.isEmpty) {
      final libraryEmpty = widget.workspace.activeNotebooks.isEmpty;
      return <Widget>[
        SliverToBoxAdapter(
          child: _emptyState(
            tokens,
            icon: Icons.auto_stories_outlined,
            title: libraryEmpty
                ? 'Your library is empty'
                : 'No notebooks match your filter',
            body: libraryEmpty
                ? 'Create your first notebook above to organize sections, handwritten pages, and PDFs.'
                : 'Try clearing the search query or switching back to All folders.',
          ),
        ),
      ];
    }

    final count = _plural(nbs.length, 'notebook', 'notebooks');
    final where = _folderFilter == 'all' ? '' : ' in $_folderFilter';
    final heading = query.isEmpty
        ? '$count$where'
        : '$count$where match “${_query.trim()}”';

    if (!_gridView) {
      return <Widget>[
        SliverToBoxAdapter(child: _sectionHeading(tokens, heading)),
        SliverToBoxAdapter(
          key: const Key('library-notebook-list'),
          child: _paperSheet(
            tokens,
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
            child: Column(
              children: <Widget>[
                for (var i = 0; i < nbs.length; i++) ...<Widget>[
                  if (i > 0)
                    Divider(
                      color: tokens.glassBorder,
                      height: 1,
                      indent: compact ? 60 : 66,
                      endIndent: 12,
                    ),
                  _notebookRow(tokens, nbs[i], snippets[nbs[i].id], query,
                      compact),
                ],
              ],
            ),
          ),
        ),
      ];
    }

    return <Widget>[
      SliverToBoxAdapter(child: _sectionHeading(tokens, heading)),
      SliverLayoutBuilder(
        builder: (context, constraints) {
          final w = constraints.crossAxisExtent;
          final narrow = w < 600;
          final gap = narrow ? 14.0 : 22.0;
          final minTile = narrow ? 148.0 : 216.0;
          final cols =
              ((w + gap) / (minTile + gap)).floor().clamp(1, 6).toInt();
          final tileW = (w - gap * (cols - 1)) / cols;
          final coverH = tileW * 1.12;
          return SliverGrid(
            key: const Key('library-notebook-grid'),
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: cols,
              crossAxisSpacing: gap,
              mainAxisSpacing: narrow ? 20 : 28,
              mainAxisExtent: coverH + 62,
            ),
            delegate: SliverChildBuilderDelegate(
              (context, idx) {
                final nb = nbs[idx];
                return _notebookTile(
                  tokens,
                  nb,
                  snippets[nb.id],
                  query,
                  coverHeight: coverH,
                  condensed: tileW < 190,
                );
              },
              childCount: nbs.length,
            ),
          );
        },
      ),
    ];
  }

  Widget _paperSheet(
    SlopTokens tokens, {
    required Widget child,
    EdgeInsetsGeometry padding = const EdgeInsets.all(14),
    double radius = 28,
  }) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: tokens.glassBorder),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: 22,
            spreadRadius: -8,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: child,
    );
  }

  Color _readableOn(Color background) {
    return contrastRatio(background, Colors.white) >= 3.2
        ? Colors.white
        : const Color(0xFF141413);
  }

  /// Circular course badge in the notebook's cover colour.
  Widget _courseBadge(SlopTokens tokens, NoteNotebook nb, {double size = 36}) {
    final color = hexToColor(nb.colorHex);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        padding: EdgeInsets.all(size * 0.16),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          border: Border.all(color: tokens.paper, width: 2),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadowColor,
              blurRadius: 8,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(
            _badgeLines(nb.badgeText),
            maxLines: 2,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: _readableOn(color),
              fontSize: size * 0.34,
              height: 1.0,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.2,
            ),
          ),
        ),
      ),
    );
  }

  /// Long course codes ("ACCT1501") split into letters over digits so they
  /// stay legible inside a circle.
  String _badgeLines(String text) {
    if (text.length <= 4) return text;
    final m = RegExp(r'^([A-Za-z]+)(\d.*)$').firstMatch(text);
    if (m != null) return '${m.group(1)}\n${m.group(2)}';
    final mid = (text.length / 2).ceil();
    return '${text.substring(0, mid)}\n${text.substring(mid)}';
  }

  /// The page a cover shows and opens: the last page written in, unless it
  /// sits in the Recycle Bin, then the first live page.
  NotePage? _lastPageOf(NoteNotebook nb) {
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final last = widget.workspace.pageById(nb.lastPageId);
    if (last != null && !last.isDeleted) return last;
    return pages.isNotEmpty ? pages.first : null;
  }

  /// Page edges peeking out to the right of a cover, as on the dashboard:
  /// more pages, more edges (0 to 3).
  int _pageEdges(int pageCount) => pageCount <= 1
      ? 0
      : math.min(3, (math.log(pageCount) / math.ln2).ceil());

  Widget _favouriteOrb(
    SlopTokens tokens,
    NoteNotebook nb, {
    double size = 32,
    double? iconSize,
    bool blur = false,
    GlassOrbVariant variant = GlassOrbVariant.plain,
  }) {
    return GlassOrb(
      tokens: tokens,
      icon: nb.isFavourite ? Icons.star_rounded : Icons.star_outline_rounded,
      tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
      size: size,
      iconSize: iconSize,
      blur: blur,
      variant: variant,
      active: nb.isFavourite,
      activeStyle: GlassOrbActiveStyle.tint,
      onPressed: () => widget.workspace.toggleFavouriteNotebook(nb.id),
    );
  }

  /// Notebook cover on the desk: paper with a colour spine, the last page as
  /// its face, a circular course badge and a favourite orb. Title, meta and
  /// actions sit underneath on the desk, not in a card.
  Widget _notebookTile(
    SlopTokens tokens,
    NoteNotebook nb,
    String? snippet,
    String query, {
    required double coverHeight,
    required bool condensed,
  }) {
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final lastPage = _lastPageOf(nb);
    final spine = hexToColor(nb.colorHex);
    final edges = _pageEdges(pages.length);
    const radius = 22.0;
    const spineWidth = 12.0;
    const edgeStep = 3.5;
    void open() => _openNotebook(nb, lastPage);

    final cover = GlassPressable(
      onPressed: open,
      semanticLabel: 'Open ${nb.title}',
      builder: (context, state) {
        final face = Container(
          decoration: BoxDecoration(
            color: tokens.paper,
            borderRadius: BorderRadius.circular(radius),
            border: state.focused
                ? Border.all(color: tokens.accent, width: 2)
                : Border.all(
                    color: state.hovered
                        ? tokens.glassBorderStrong
                        : tokens.glassBorder,
                  ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: tokens.glassShadow,
                blurRadius: state.hovered ? 28 : 22,
                offset: Offset(0, state.hovered ? 14 : 10),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(radius - 1),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                // Cover-colour spine, lit from the right like the dashboard.
                SizedBox(
                  width: spineWidth,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.centerLeft,
                        end: Alignment.centerRight,
                        colors: <Color>[
                          Color.alphaBlend(
                            Colors.black.withValues(alpha: 0.10),
                            spine,
                          ),
                          spine,
                          Color.alphaBlend(
                            Colors.white.withValues(alpha: 0.22),
                            spine,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: SlopPageThumbnail(
                      tokens: tokens,
                      page: lastPage,
                      workspace: widget.workspace,
                      previewStore: widget.previewStore,
                      borderRadius: 14,
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
        if (edges == 0) return face;
        return Stack(
          clipBehavior: Clip.none,
          children: <Widget>[
            for (var i = edges; i >= 1; i--)
              Positioned(
                left: i * edgeStep,
                right: (edges - i) * edgeStep,
                top: i * 5.0,
                bottom: i * 5.0,
                child: IgnorePointer(
                  child: Container(
                    decoration: BoxDecoration(
                      color: tokens.surfaceRaised,
                      borderRadius: BorderRadius.circular(radius),
                      border: Border.all(color: tokens.glassBorder),
                    ),
                  ),
                ),
              ),
            Positioned.fill(
              right: edges * edgeStep,
              child: face,
            ),
          ],
        );
      },
    );

    final showSnippet = query.isNotEmpty &&
        (snippet?.isNotEmpty ?? false) &&
        snippet != nb.title;
    final metaStyle = TextStyle(color: tokens.textSubtle, fontSize: 12);

    final actions = condensed
        ? <Widget>[
            Builder(
              builder: (anchorCtx) => GlassOrb(
                tokens: tokens,
                icon: Icons.more_horiz_rounded,
                tooltip: 'Notebook actions',
                size: 32,
                variant: GlassOrbVariant.plain,
                onPressed: () => _openNotebookMenu(anchorCtx, nb),
              ),
            ),
          ]
        : <Widget>[
            GlassOrb(
              tokens: tokens,
              icon: Icons.edit_outlined,
              tooltip: 'Rename notebook',
              size: 32,
              iconSize: 16,
              variant: GlassOrbVariant.plain,
              onPressed: () => _promptRename(nb),
            ),
            GlassOrb(
              tokens: tokens,
              icon: Icons.delete_outline_rounded,
              tooltip: 'Move to Recycle Bin',
              size: 32,
              iconSize: 16,
              variant: GlassOrbVariant.plain,
              onPressed: () => widget.workspace.deleteNotebook(nb.id),
            ),
          ];

    return Column(
      key: ValueKey<String>('library-notebook-${nb.id}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SizedBox(
          height: coverHeight,
          child: Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              Positioned.fill(child: cover),
              Positioned(
                left: spineWidth + 12,
                bottom: 12,
                child: IgnorePointer(child: _courseBadge(tokens, nb, size: 42)),
              ),
              Positioned(
                top: 16,
                right: edges * edgeStep + 16,
                child: _favouriteOrb(
                  tokens,
                  nb,
                  blur: true,
                  variant: GlassOrbVariant.glass,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: open,
                child: Padding(
                  padding: const EdgeInsets.only(left: 4, top: 2),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        nb.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 17,
                          height: 1.25,
                          fontWeight: FontWeight.w500,
                          fontFamily: tokens.serifFamily,
                        ),
                      ),
                      const SizedBox(height: 2),
                      if (showSnippet)
                        Text.rich(
                          _highlightSpan(snippet!, query, metaStyle),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        )
                      else
                        Text(
                          _coverMeta(nb),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: metaStyle,
                        ),
                    ],
                  ),
                ),
              ),
            ),
            ...actions,
          ],
        ),
      ],
    );
  }

  Widget _notebookRow(
    SlopTokens tokens,
    NoteNotebook nb,
    String? snippet,
    String query,
    bool compact,
  ) {
    final lastPage = _lastPageOf(nb);
    final showSnippet = query.isNotEmpty &&
        (snippet?.isNotEmpty ?? false) &&
        snippet != nb.title;
    final metaStyle = TextStyle(color: tokens.textSubtle, fontSize: 12);

    final trailing = compact
        ? <Widget>[
            _favouriteOrb(tokens, nb, size: 34),
            Builder(
              builder: (anchorCtx) => GlassOrb(
                tokens: tokens,
                icon: Icons.more_horiz_rounded,
                tooltip: 'Notebook actions',
                size: 34,
                variant: GlassOrbVariant.plain,
                onPressed: () =>
                    _openNotebookMenu(anchorCtx, nb, includeFavourite: false),
              ),
            ),
          ]
        : <Widget>[
            _favouriteOrb(tokens, nb, size: 36, iconSize: 18),
            GlassOrb(
              tokens: tokens,
              icon: Icons.edit_outlined,
              tooltip: 'Rename notebook',
              size: 36,
              iconSize: 17,
              variant: GlassOrbVariant.plain,
              onPressed: () => _promptRename(nb),
            ),
            GlassOrb(
              tokens: tokens,
              icon: Icons.delete_outline_rounded,
              tooltip: 'Move to Recycle Bin',
              size: 36,
              iconSize: 17,
              variant: GlassOrbVariant.plain,
              onPressed: () => widget.workspace.deleteNotebook(nb.id),
            ),
          ];

    return GlassPressable(
      key: ValueKey<String>('library-notebook-${nb.id}'),
      onPressed: () => _openNotebook(nb, lastPage),
      builder: (context, state) => Container(
        padding: const EdgeInsets.fromLTRB(10, 8, 6, 8),
        decoration: BoxDecoration(
          color: state.hovered || state.pressed
              ? tokens.surfaceSoftHover
              : Colors.transparent,
          borderRadius: BorderRadius.circular(22),
          border: state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
        ),
        child: Row(
          children: <Widget>[
            _courseBadge(tokens, nb, size: compact ? 36 : 40),
            SizedBox(width: compact ? 12 : 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text(
                    nb.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 16.5,
                      height: 1.25,
                      fontWeight: FontWeight.w500,
                      fontFamily: tokens.serifFamily,
                    ),
                  ),
                  const SizedBox(height: 2),
                  if (showSnippet)
                    Text.rich(
                      _highlightSpan(snippet!, query, metaStyle),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    )
                  else
                    Text(
                      _notebookMeta(nb),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: metaStyle,
                    ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            ...trailing,
          ],
        ),
      ),
    );
  }

  Future<void> _openNotebookMenu(
    BuildContext anchorCtx,
    NoteNotebook nb, {
    bool includeFavourite = true,
  }) async {
    final tokens = widget.tokens;
    final action = await GlassPopover.show<String>(
      context: anchorCtx,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorCtx),
      width: 240,
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (includeFavourite)
            _menuRow(
              tokens,
              icon: nb.isFavourite
                  ? Icons.star_rounded
                  : Icons.star_outline_rounded,
              label: nb.isFavourite ? 'Unfavourite' : 'Favourite',
              onTap: () => Navigator.pop(ctx, 'favourite'),
            ),
          _menuRow(
            tokens,
            icon: Icons.edit_outlined,
            label: 'Rename notebook',
            onTap: () => Navigator.pop(ctx, 'rename'),
          ),
          _menuRow(
            tokens,
            icon: Icons.delete_outline_rounded,
            label: 'Move to Recycle Bin',
            color: tokens.error,
            onTap: () => Navigator.pop(ctx, 'delete'),
          ),
        ],
      ),
    );
    if (!mounted || action == null) return;
    switch (action) {
      case 'favourite':
        await widget.workspace.toggleFavouriteNotebook(nb.id);
      case 'rename':
        await _promptRename(nb);
      case 'delete':
        await widget.workspace.deleteNotebook(nb.id);
    }
  }

  Future<void> _promptRename(NoteNotebook nb) async {
    final next = await showDialog<String>(
      context: context,
      barrierColor: widget.tokens.backdrop,
      builder: (ctx) => _LibraryRenameDialog(
        tokens: widget.tokens,
        initialTitle: nb.title,
      ),
    );
    final title = next?.trim();
    if (title != null && title.isNotEmpty) {
      await widget.workspace.renameNotebook(nb.id, title);
    }
  }

  void _openNotebook(NoteNotebook nb, NotePage? lastPage) {
    if (lastPage != null) {
      widget.onOpenPage(lastPage);
    } else {
      widget.onOpenNotebook(nb);
    }
  }

  Widget _emptyState(
    SlopTokens tokens, {
    required IconData icon,
    String? title,
    required String body,
  }) {
    return Padding(
      padding: const EdgeInsets.only(top: 56, bottom: 24),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 64,
                height: 64,
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 28, color: tokens.accent),
              ),
              const SizedBox(height: 16),
              if (title != null) ...<Widget>[
                Text(
                  title,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 21,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 8),
              ],
              Text(
                body,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 13.5,
                  height: 1.45,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Templates
  // ---------------------------------------------------------------------------

  int _templateTime(Object? raw) {
    if (raw is num) return raw.toInt();
    return int.tryParse(raw?.toString() ?? '') ?? 0;
  }

  String _sentence(String raw) {
    final clean = raw.trim();
    if (clean.isEmpty) return clean;
    return '${clean[0].toUpperCase()}${clean.substring(1).toLowerCase()}';
  }

  Color? _tryHex(String raw) {
    final clean = raw.trim().replaceAll('#', '');
    if (!RegExp(r'^([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$')
        .hasMatch(clean)) {
      return null;
    }
    return hexToColor(clean);
  }

  List<Widget> _templateSlivers(SlopTokens tokens, bool compact) {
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
      return <Widget>[
        SliverToBoxAdapter(
          child: _emptyState(
            tokens,
            icon: Icons.layers_outlined,
            body: _templatesEmptyCopy,
          ),
        ),
      ];
    }
    if (visible.isEmpty) {
      return <Widget>[
        SliverToBoxAdapter(
          child: _emptyState(
            tokens,
            icon: Icons.search_off_rounded,
            body: 'No templates match this search.',
          ),
        ),
      ];
    }

    return <Widget>[
      SliverToBoxAdapter(
        child: _sectionHeading(
          tokens,
          _plural(visible.length, 'saved template', 'saved templates'),
        ),
      ),
      SliverLayoutBuilder(
        builder: (context, constraints) {
          final w = constraints.crossAxisExtent;
          final gap = compact ? 12.0 : 18.0;
          final cols =
              ((w + gap) / (320 + gap)).floor().clamp(1, 4).toInt();
          final tileW = (w - gap * (cols - 1)) / cols;
          return SliverGrid(
            key: const Key('library-template-grid'),
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: cols,
              crossAxisSpacing: gap,
              mainAxisSpacing: gap,
              mainAxisExtent: 140,
            ),
            delegate: SliverChildBuilderDelegate(
              (context, idx) =>
                  _templateCard(tokens, visible[idx], narrow: tileW < 340),
              childCount: visible.length,
            ),
          );
        },
      ),
    ];
  }

  Widget _templateCard(
    SlopTokens tokens,
    Map<String, Object?> tpl, {
    bool narrow = false,
  }) {
    final rawName = tpl['name']?.toString().trim() ?? '';
    final name = rawName.isEmpty ? 'Untitled template' : rawName;
    final paperTemplate = tpl['paperTemplate']?.toString() ?? 'blank';
    final size = tpl['paperSize']?.toString().trim() ?? '';
    final paperColor = _tryHex(tpl['paperColor']?.toString() ?? '');
    final lineColor = _tryHex(tpl['lineColor']?.toString() ?? '');

    final preview = GlassPressable(
      onPressed: () => _useTemplate(tpl),
      semanticLabel: 'Use template $name',
      builder: (context, state) => Container(
        width: narrow ? 64 : 84,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: state.focused
                ? tokens.accent
                : (state.hovered
                    ? tokens.glassBorderStrong
                    : tokens.glassBorder),
            width: state.focused ? 2 : 1,
          ),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(13),
          child: CustomPaint(
            painter: _PaperPreviewPainter(
              paper: paperColor ?? tokens.paper,
              line: lineColor ?? tokens.glassBorderStrong,
              template: paperTemplate.toLowerCase(),
            ),
          ),
        ),
      ),
    );

    return _paperSheet(
      tokens,
      radius: 24,
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          preview,
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                const SizedBox(height: 2),
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 17,
                    height: 1.25,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: <Widget>[
                    _metaChip(tokens, _sentence(paperTemplate)),
                    if (size.isNotEmpty) _metaChip(tokens, size),
                  ],
                ),
                const Spacer(),
                Row(
                  children: <Widget>[
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Use',
                      icon: Icons.play_arrow_rounded,
                      variant: GlassCapsuleVariant.primary,
                      height: 36,
                      fontSize: 13,
                      onPressed: () => _useTemplate(tpl),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: GlassCapsule(
                        tokens: tokens,
                        label: 'Delete',
                        icon: narrow ? null : Icons.delete_outline_rounded,
                        variant: GlassCapsuleVariant.ghost,
                        foreground: tokens.error,
                        height: 36,
                        fontSize: 13,
                        tooltip: 'Delete template',
                        onPressed: () => widget.workspace.deleteTemplate(
                          tpl['id']?.toString() ?? '',
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _metaChip(SlopTokens tokens, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: tokens.textMuted,
          fontSize: 11.5,
          fontWeight: FontWeight.w600,
        ),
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

  // ---------------------------------------------------------------------------
  // Recycle Bin
  // ---------------------------------------------------------------------------

  String? _deletedLabel(int? deletedAtMs) {
    if (deletedAtMs == null) return null;
    final when = DateTime.fromMillisecondsSinceEpoch(deletedAtMs);
    final now = DateTime.now();
    final days = DateTime(now.year, now.month, now.day)
        .difference(DateTime(when.year, when.month, when.day))
        .inDays;
    if (days <= 0) return 'Deleted today';
    if (days == 1) return 'Deleted yesterday';
    if (days < 30) return 'Deleted $days days ago';
    const months = <String>[
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    return 'Deleted ${when.day} ${months[when.month - 1]} ${when.year}';
  }

  List<Widget> _trashSlivers(
    SlopTokens tokens,
    List<NoteNotebook> trashNbs,
    List<NotePage> trashPages,
  ) {
    if (trashNbs.isEmpty && trashPages.isEmpty) {
      return <Widget>[
        SliverToBoxAdapter(
          child: _emptyState(
            tokens,
            icon: Icons.delete_outline_rounded,
            title: 'Nothing in the Recycle Bin',
            body:
                'Recycle Bin is empty. Deleted pages and notebooks appear here so you can restore them anytime.',
          ),
        ),
      ];
    }

    final rows = <Widget>[
      for (final nb in trashNbs)
        _trashRow(
          tokens,
          title: '${nb.title} (Notebook)',
          subtitle: _deletedLabel(nb.deletedAtMs),
          leading: _courseBadge(tokens, nb),
          kind: 'notebook',
          onRestore: () => widget.workspace.restoreNotebook(nb.id),
          onPurge: () => widget.workspace.permanentlyDeleteNotebook(nb.id),
        ),
      for (final pg in trashPages)
        _trashRow(
          tokens,
          title: '${pg.title} (Page)',
          subtitle: _pageTrashSubtitle(pg),
          leading: Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: tokens.surfaceSoft,
              shape: BoxShape.circle,
              border: Border.all(color: tokens.glassBorder),
            ),
            child: Icon(
              Icons.description_outlined,
              size: 17,
              color: tokens.textMuted,
            ),
          ),
          kind: 'page',
          onRestore: () => widget.workspace.restorePage(pg.id),
          onPurge: () => widget.workspace.permanentlyDeletePage(pg.id),
        ),
    ];

    final heading = <String>[
      if (trashNbs.isNotEmpty) _plural(trashNbs.length, 'notebook', 'notebooks'),
      if (trashPages.isNotEmpty) _plural(trashPages.length, 'page', 'pages'),
    ].join(' and ');

    return <Widget>[
      SliverToBoxAdapter(child: _sectionHeading(tokens, heading)),
      SliverList.separated(
        itemCount: rows.length,
        itemBuilder: (context, i) => rows[i],
        separatorBuilder: (context, i) => const SizedBox(height: 8),
      ),
    ];
  }

  /// "From Calculus, deleted 3 days ago" for a page in the Recycle Bin.
  String? _pageTrashSubtitle(NotePage pg) {
    final from = widget.workspace.notebookById(pg.notebookId)?.title;
    final deleted = _deletedLabel(pg.deletedAtMs);
    if (from == null || from.trim().isEmpty) return deleted;
    if (deleted == null) return 'From $from';
    return 'From $from, ${deleted.toLowerCase()}';
  }

  Widget _trashRow(
    SlopTokens tokens, {
    required String title,
    required String? subtitle,
    required Widget leading,
    required String kind,
    required VoidCallback onRestore,
    required VoidCallback onPurge,
  }) {
    return SlopGlassCard(
      tokens: tokens,
      borderRadius: 24,
      color: tokens.paper,
      enableBlur: false,
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      child: Row(
        children: <Widget>[
          leading,
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 14.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (subtitle != null) ...<Widget>[
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textSubtle, fontSize: 12),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          GlassCapsule(
            tokens: tokens,
            label: 'Restore',
            icon: Icons.restore_rounded,
            height: 36,
            fontSize: 13,
            tooltip: 'Restore $kind',
            onPressed: onRestore,
          ),
          GlassOrb(
            tokens: tokens,
            icon: Icons.delete_forever_outlined,
            iconColor: tokens.error,
            tooltip: 'Delete forever',
            semanticLabel: 'Delete $kind permanently',
            size: 36,
            iconSize: 18,
            variant: GlassOrbVariant.plain,
            onPressed: onPurge,
          ),
        ],
      ),
    );
  }
}

/// Miniature of a template's paper: tone plus its ruling.
class _PaperPreviewPainter extends CustomPainter {
  const _PaperPreviewPainter({
    required this.paper,
    required this.line,
    required this.template,
  });

  final Color paper;
  final Color line;
  final String template;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = paper);
    final stroke = Paint()
      ..color = line.withValues(alpha: 0.85)
      ..strokeWidth = 0.8;
    const step = 8.0;
    switch (template) {
      case 'lined':
        for (var y = 14.0; y < size.height - 4; y += step) {
          canvas.drawLine(Offset(6, y), Offset(size.width - 6, y), stroke);
        }
      case 'grid':
        for (var y = step; y < size.height; y += step) {
          canvas.drawLine(Offset(0, y), Offset(size.width, y), stroke);
        }
        for (var x = step; x < size.width; x += step) {
          canvas.drawLine(Offset(x, 0), Offset(x, size.height), stroke);
        }
      case 'dotted':
      case 'dots':
        final dot = Paint()..color = line;
        for (var y = step; y < size.height; y += step) {
          for (var x = step; x < size.width; x += step) {
            canvas.drawCircle(Offset(x, y), 0.9, dot);
          }
        }
      default:
        break;
    }
  }

  @override
  bool shouldRepaint(_PaperPreviewPainter old) =>
      old.paper != paper || old.line != line || old.template != template;
}

class _LibraryRenameDialog extends StatefulWidget {
  const _LibraryRenameDialog({
    required this.tokens,
    required this.initialTitle,
  });

  final SlopTokens tokens;
  final String initialTitle;

  @override
  State<_LibraryRenameDialog> createState() => _LibraryRenameDialogState();
}

class _LibraryRenameDialogState extends State<_LibraryRenameDialog> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.initialTitle);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return SlopGlassModal(
      tokens: tokens,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Rename notebook',
            style: TextStyle(
              color: tokens.text,
              fontSize: 20,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
            ),
          ),
          const SizedBox(height: 16),
          SlopGlassTextField(
            tokens: tokens,
            controller: _ctrl,
            autofocus: true,
            onSubmitted: (v) => Navigator.pop(context, v),
          ),
          const SizedBox(height: 18),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: <Widget>[
              GlassCapsule(
                tokens: tokens,
                label: 'Cancel',
                variant: GlassCapsuleVariant.ghost,
                onPressed: () => Navigator.pop(context),
              ),
              const SizedBox(width: 8),
              GlassCapsule(
                tokens: tokens,
                label: 'Save',
                variant: GlassCapsuleVariant.primary,
                onPressed: () => Navigator.pop(context, _ctrl.text),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
