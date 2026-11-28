import 'dart:math' as math;
import 'dart:typed_data';

import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/sync_engine.dart';
import '../theme/slop_theme.dart';
import '../utils/os_shortcuts.dart';
import '../widgets/command_palette.dart';
import '../widgets/new_notebook_modal.dart';
import '../widgets/settings_studio_dialog.dart';
import '../widgets/todo_overlay.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.settingsStore,
    required this.previewStore,
    required this.todoStore,
    required this.onOpenPage,
    required this.onOpenNotebook,
    required this.onOpenLibrary,
    required this.onImportDocument,
    this.syncEngine,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final PreviewStore previewStore;
  final TodoStore todoStore;
  final ValueChanged<NotePage> onOpenPage;
  final ValueChanged<NoteNotebook> onOpenNotebook;
  final ValueChanged<String> onOpenLibrary;
  final VoidCallback onImportDocument;
  final SyncEngine? syncEngine;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _favouritesOnly = false;
  String _sortBy = 'recent';
  bool _gridView = true;

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final shortcuts = OsShortcuts.detect();

    return AnimatedBuilder(
      animation: Listenable.merge(<Listenable>[
        widget.workspace,
        widget.previewStore,
        widget.todoStore,
        if (widget.syncEngine != null) widget.syncEngine!,
      ]),
      builder: (context, _) {
        final allNotebooks = widget.workspace.activeNotebooks;
        final allPages = widget.workspace.activePages;
        final trashCount = widget.workspace.deletedPages.length +
            widget.workspace.deletedNotebooks.length;
        final openTodoCount = widget.todoStore.openItems.length;

        final filteredNotebooks = allNotebooks.where((n) {
          if (_favouritesOnly && !n.isFavourite) return false;
          return true;
        }).toList()
          ..sort((a, b) {
            if (_sortBy == 'name') {
              return a.title.toLowerCase().compareTo(b.title.toLowerCase());
            }
            return b.updatedAtMs.compareTo(a.updatedAtMs);
          });

        final resumePage = widget.workspace.pageById(
              widget.settingsStore.settings.lastOpenPageId,
            ) ??
            (allPages.isNotEmpty ? allPages.first : null);
        final resumeNb = resumePage != null
            ? widget.workspace.notebookById(resumePage.notebookId)
            : null;
        final resumeSec = resumePage != null
            ? widget.workspace.sectionById(resumePage.sectionId)
            : null;

        final recentPages = allPages.take(8).toList();
        final dateLabel =
            DateFormat('EEEE · MMM d').format(DateTime.now()).toUpperCase();

        final width = MediaQuery.of(context).size.width;
        final isWide = width >= 960;
        final isTablet = width >= 680;

        return Scaffold(
          backgroundColor: tokens.bg,
          // Static top bar inside SingleChildScrollView so it stays at the top
          // and does NOT follow scrolling (per parity spec).
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: SingleChildScrollView(
              padding: EdgeInsets.symmetric(
                horizontal: isWide ? 36 : 16,
                vertical: 14,
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1380),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      _buildTopPillBar(tokens, shortcuts, openTodoCount),
                      const SizedBox(height: 22),
                      _buildHeaderRow(
                        tokens,
                        dateLabel,
                        allNotebooks.length,
                        allPages.length,
                      ),
                      const SizedBox(height: 18),
                      if (isWide)
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Expanded(
                              flex: 13,
                              child: _buildResumeCard(
                                tokens,
                                resumePage,
                                resumeNb,
                                resumeSec,
                              ),
                            ),
                            const SizedBox(width: 18),
                            Expanded(
                              flex: 7,
                              child: _buildStudioRhythmCard(
                                tokens,
                                openTodoCount,
                                trashCount,
                              ),
                            ),
                          ],
                        )
                      else ...<Widget>[
                        _buildResumeCard(
                          tokens,
                          resumePage,
                          resumeNb,
                          resumeSec,
                        ),
                        const SizedBox(height: 14),
                        _buildStudioRhythmCard(
                          tokens,
                          openTodoCount,
                          trashCount,
                        ),
                      ],
                      const SizedBox(height: 22),
                      _buildFilterBar(tokens),
                      const SizedBox(height: 16),
                      _buildNotebooksSection(
                        tokens,
                        filteredNotebooks,
                        isWide ? 3 : (isTablet ? 2 : 1),
                      ),
                      const SizedBox(height: 26),
                      Text(
                        'RECENT PAGES',
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 1.4,
                        ),
                      ),
                      const SizedBox(height: 12),
                      _buildRecentPagesGrid(
                        tokens,
                        recentPages,
                        isWide ? 4 : (isTablet ? 2 : 1),
                      ),
                      const SizedBox(height: 36),
                    ],
                  ),
                ),
              ),
            ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildTopPillBar(
    SlopTokens tokens,
    OsShortcuts shortcuts,
    int openTodoCount,
  ) {
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      child: Row(
        children: <Widget>[
          Text(
            'SlopNotes',
            style: TextStyle(
              color: tokens.text,
              fontSize: 18,
              fontWeight: FontWeight.w700,
              fontFamily: tokens.serifFamily,
            ),
          ),
          const SizedBox(width: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: tokens.surfaceRaised,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: tokens.glassBorder),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Container(
                  width: 7,
                  height: 7,
                  decoration: const BoxDecoration(
                    color: Color(0xFF10B981),
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 6),
                Text(
                  'Saved locally',
                  style: TextStyle(
                    color: tokens.textMuted,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
          const Spacer(),
          Flexible(
            flex: 2,
            child: InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: () => showCommandPalette(
                context: context,
                tokens: tokens,
                workspace: widget.workspace,
                onOpenPage: widget.onOpenPage,
              ),
              child: Container(
                constraints: const BoxConstraints(maxWidth: 360),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: tokens.surfaceRaised,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: tokens.glassBorder),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(Icons.search, size: 15, color: tokens.textSubtle),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Search notes, printouts...',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 7,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surface,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        shortcuts.format('Mod+K'),
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const Spacer(),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.folder_outlined,
            tooltip: 'Browse Library',
            size: 34,
            onTap: () => widget.onOpenLibrary('all'),
          ),
          const SizedBox(width: 8),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.check_circle_outline,
            tooltip: 'Open To-dos',
            size: 34,
            badgeCount: openTodoCount,
            onTap: () => showSlopcardsTodoOverlay(
              context: context,
              tokens: tokens,
              todoStore: widget.todoStore,
            ),
          ),
          const SizedBox(width: 8),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.tune,
            tooltip: 'Settings & Studio',
            size: 34,
            onTap: () => showSettingsStudioDialog(
              context: context,
              tokens: tokens,
              settingsStore: widget.settingsStore,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              todoStore: widget.todoStore,
              syncEngine: widget.syncEngine,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeaderRow(
    SlopTokens tokens,
    String dateLabel,
    int nbCount,
    int pgCount,
  ) {
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.end,
      spacing: 16,
      runSpacing: 12,
      children: <Widget>[
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              '$dateLabel · $nbCount NOTEBOOKS · $pgCount PAGES',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.2,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Notebooks',
              style: TextStyle(
                color: tokens.text,
                fontSize: 34,
                fontWeight: FontWeight.w600,
                fontFamily: tokens.serifFamily,
                letterSpacing: -0.5,
              ),
            ),
          ],
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            ElevatedButton.icon(
              onPressed: _promptNewNotebook,
              style: ElevatedButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentFg,
                padding: const EdgeInsets.symmetric(
                  horizontal: 18,
                  vertical: 12,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              icon: const Icon(Icons.add, size: 17),
              label: const Text(
                'New Notebook',
                style: TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
            const SizedBox(width: 10),
            OutlinedButton.icon(
              onPressed: _createQuickNote,
              style: OutlinedButton.styleFrom(
                foregroundColor: tokens.text,
                backgroundColor: tokens.glassStrong,
                side: BorderSide(color: tokens.glassBorder),
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 12,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              icon: const Icon(Icons.bolt_outlined, size: 17),
              label: const Text('Quick Note'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildResumeCard(
    SlopTokens tokens,
    NotePage? page,
    NoteNotebook? nb,
    NoteSection? sec,
  ) {
    final nbColor = hexToColor(nb?.colorHex ?? '#D97757');
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 24,
      padding: const EdgeInsets.all(18),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 150,
            height: 188,
            child: _PagePreviewThumb(
              tokens: tokens,
              page: page,
              previewBytes: page != null
                  ? widget.previewStore.cachedBytes(page.id)
                  : null,
              onTap: page != null ? () => widget.onOpenPage(page) : null,
            ),
          ),
          const SizedBox(width: 18),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'RESUME',
                  style: TextStyle(
                    color: tokens.accent,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.4,
                  ),
                ),
                const SizedBox(height: 8),
                if (nb != null)
                  Row(
                    children: <Widget>[
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: nbColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          '${nb.title} · ${sec?.title ?? 'Section'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                const SizedBox(height: 6),
                Text(
                  page?.title ?? 'No pages yet',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 22,
                    fontWeight: FontWeight.w600,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  page?.snippet ?? 'Create a notebook or quick note to begin.',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.textSubtle,
                    fontSize: 12.5,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 10,
                  runSpacing: 8,
                  children: <Widget>[
                    ElevatedButton.icon(
                      onPressed:
                          page != null ? () => widget.onOpenPage(page) : null,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: tokens.accent,
                        foregroundColor: tokens.accentFg,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                      icon: const Icon(Icons.play_arrow_rounded, size: 17),
                      label: const Text('Resume Page'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _createQuickNote,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: tokens.text,
                        side: BorderSide(color: tokens.glassBorder),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                      icon: const Icon(Icons.note_add_outlined, size: 16),
                      label: const Text('New Page'),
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

  Widget _buildStudioRhythmCard(
    SlopTokens tokens,
    int openTodoCount,
    int trashCount,
  ) {
    final spark = widget.workspace.sparkline14Days;
    final edits7 = widget.workspace.editsLast7Days;

    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 24,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Text(
                'STUDIO RHYTHM',
                style: TextStyle(
                  color: tokens.textSubtle,
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.3,
                ),
              ),
              const Spacer(),
              Text(
                '$edits7 edits · 7d',
                style: TextStyle(
                  color: tokens.accent,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 28,
            child: CustomPaint(
              painter: _SparklinePainter(values: spark, color: tokens.accent),
            ),
          ),
          const SizedBox(height: 10),
          _rhythmRow(
            tokens,
            icon: Icons.check_circle_outline,
            label: 'Open To-dos',
            badge: openTodoCount > 0 ? '$openTodoCount' : null,
            onTap: () => showSlopcardsTodoOverlay(
              context: context,
              tokens: tokens,
              todoStore: widget.todoStore,
            ),
          ),
          _rhythmRow(
            tokens,
            icon: Icons.picture_as_pdf_outlined,
            label: 'Import PDF / Office',
            onTap: widget.onImportDocument,
          ),
          _rhythmRow(
            tokens,
            icon: Icons.folder_copy_outlined,
            label: 'Browse Full Library',
            onTap: () => widget.onOpenLibrary('all'),
          ),
          _rhythmRow(
            tokens,
            icon: Icons.delete_outline,
            label: 'Recycle Bin',
            badge: trashCount > 0 ? '$trashCount' : null,
            onTap: () => widget.onOpenLibrary('trash'),
          ),
        ],
      ),
    );
  }

  Widget _rhythmRow(
    SlopTokens tokens, {
    required IconData icon,
    required String label,
    String? badge,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
        child: Row(
          children: <Widget>[
            Icon(icon, size: 15, color: tokens.textMuted),
            const SizedBox(width: 9),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            if (badge != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1.5),
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  badge,
                  style: TextStyle(
                    color: tokens.accent,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            const SizedBox(width: 4),
            Icon(Icons.chevron_right, size: 15, color: tokens.textSubtle),
          ],
        ),
      ),
    );
  }

  Widget _buildFilterBar(SlopTokens tokens) {
    return Row(
      children: <Widget>[
        _pillToggle(
          tokens,
          label: 'All',
          selected: !_favouritesOnly,
          onTap: () => setState(() => _favouritesOnly = false),
        ),
        const SizedBox(width: 8),
        _pillToggle(
          tokens,
          label: 'Favourites',
          selected: _favouritesOnly,
          onTap: () => setState(() => _favouritesOnly = true),
        ),
        const Spacer(),
        DropdownButton<String>(
          value: _sortBy,
          underline: const SizedBox.shrink(),
          dropdownColor: tokens.glassStrong,
          style: TextStyle(color: tokens.text, fontSize: 12.5),
          items: const <DropdownMenuItem<String>>[
            DropdownMenuItem(value: 'recent', child: Text('Sort: Recent')),
            DropdownMenuItem(value: 'name', child: Text('Sort: Name')),
          ],
          onChanged: (v) {
            if (v != null) setState(() => _sortBy = v);
          },
        ),
        const SizedBox(width: 8),
        SlopOrbButton(
          tokens: tokens,
          icon: _gridView ? Icons.grid_view : Icons.view_list,
          size: 32,
          onTap: () => setState(() => _gridView = !_gridView),
        ),
      ],
    );
  }

  Widget _pillToggle(
    SlopTokens tokens, {
    required String label,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: selected ? tokens.accent : tokens.glassStrong,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? Colors.transparent : tokens.glassBorder,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? tokens.accentFg : tokens.textMuted,
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }

  Widget _buildNotebooksSection(
    SlopTokens tokens,
    List<NoteNotebook> notebooks,
    int columns,
  ) {
    final effectiveCols = _gridView ? columns : 1;
    return LayoutBuilder(
      builder: (context, constraints) {
        final spacing = 16.0;
        final cardW =
            (constraints.maxWidth - spacing * (effectiveCols - 1)) / effectiveCols;
        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: <Widget>[
            for (final nb in notebooks)
              SizedBox(
                width: cardW,
                child: _buildNotebookCard(tokens, nb),
              ),
          ],
        );
      },
    );
  }

  Widget _buildNotebookCard(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final lastPage = widget.workspace.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    final preview = lastPage != null
        ? widget.previewStore.cachedBytes(lastPage.id)
        : null;

    return InkWell(
      borderRadius: BorderRadius.circular(20),
      onTap: () {
        if (lastPage != null) {
          widget.onOpenPage(lastPage);
        } else {
          widget.onOpenNotebook(nb);
        }
      },
      child: SlopGlassCard(
        tokens: tokens,
        borderRadius: 20,
        padding: EdgeInsets.zero,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: Container(
            decoration: BoxDecoration(
              border: Border(left: BorderSide(color: nbColor, width: 4)),
            ),
            padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: nbColor.withValues(alpha: 0.2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      nb.badgeText,
                      style: TextStyle(
                        color: nbColor,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const Spacer(),
                  SlopOrbButton(
                    tokens: tokens,
                    icon: Icons.edit_outlined,
                    size: 28,
                    onTap: () => _promptRenameNotebook(nb),
                  ),
                  const SizedBox(width: 4),
                  SlopOrbButton(
                    tokens: tokens,
                    icon: nb.isFavourite ? Icons.star : Icons.star_border,
                    size: 28,
                    active: nb.isFavourite,
                    onTap: () => widget.workspace.toggleFavouriteNotebook(nb.id),
                  ),
                  const SizedBox(width: 4),
                  SlopOrbButton(
                    tokens: tokens,
                    icon: Icons.delete_outline,
                    size: 28,
                    onTap: () => widget.workspace.deleteNotebook(nb.id),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  SizedBox(
                    width: 64,
                    height: 82,
                    child: _PagePreviewThumb(
                      tokens: tokens,
                      page: lastPage,
                      previewBytes: preview,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          nb.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${sections.length} sections · ${pages.length} pages · ${_relativeTime(nb.updatedAtMs)}',
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 11.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final sec in sections.take(3))
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: () {
                        final secPages = widget.workspace.pagesForSection(sec.id);
                        if (secPages.isNotEmpty) {
                          widget.onOpenPage(secPages.first);
                        } else {
                          widget.onOpenNotebook(nb);
                        }
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.surfaceRaised,
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: tokens.glassBorder),
                        ),
                        child: Text(
                          sec.title,
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 11,
                          ),
                        ),
                      ),
                    ),
                  ActionChip(
                    label: Text(
                      '+ Page',
                      style: TextStyle(
                        color: tokens.accent,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    backgroundColor: tokens.accentSoft,
                    side: BorderSide.none,
                    onPressed: () async {
                      final sec = sections.isNotEmpty
                          ? sections.first
                          : await widget.workspace.createSection(nb.id, 'Notes');
                      final pg = await widget.workspace.createPage(
                        nb.id,
                        sec.id,
                        'Page ${pages.length + 1}',
                      );
                      widget.onOpenPage(pg);
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
        ),
      ),
    );
  }

  Widget _buildRecentPagesGrid(
    SlopTokens tokens,
    List<NotePage> pages,
    int columns,
  ) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const spacing = 14.0;
        final cardW = (constraints.maxWidth - spacing * (columns - 1)) / columns;
        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: <Widget>[
            for (final pg in pages)
              SizedBox(
                width: cardW,
                child: _buildRecentPageCard(tokens, pg),
              ),
          ],
        );
      },
    );
  }

  Widget _buildRecentPageCard(SlopTokens tokens, NotePage pg) {
    final nb = widget.workspace.notebookById(pg.notebookId);
    final sec = widget.workspace.sectionById(pg.sectionId);
    final preview = widget.previewStore.cachedBytes(pg.id);

    return InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: () => widget.onOpenPage(pg),
      child: SlopGlassCard(
        tokens: tokens,
        borderRadius: 18,
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            SizedBox(
              height: 112,
              width: double.infinity,
              child: Stack(
                children: <Widget>[
                  Positioned.fill(
                    child: _PagePreviewThumb(
                      tokens: tokens,
                      page: pg,
                      previewBytes: preview,
                    ),
                  ),
                  if (pg.hasPrintouts)
                    Positioned(
                      left: 8,
                      top: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.accent,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          pg.printouts.first.kind.name.toUpperCase(),
                          style: TextStyle(
                            color: tokens.accentFg,
                            fontSize: 9.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  Positioned(
                    right: 6,
                    top: 6,
                    child: SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.delete_outline,
                      size: 26,
                      onTap: () => widget.workspace.deletePage(pg.id),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            Text(
              pg.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: tokens.text,
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              '${nb?.title ?? ''} · ${sec?.title ?? ''}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: tokens.textSubtle, fontSize: 11),
            ),
            const SizedBox(height: 2),
            Text(
              _relativeTime(pg.updatedAtMs),
              style: TextStyle(color: tokens.textSubtle, fontSize: 10.5),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _promptNewNotebook() async {
    final usedColors = widget.workspace.activeNotebooks
        .map((n) => n.colorHex.toLowerCase())
        .toSet();
    final initialColor = kNotebookColors
        .firstWhere(
          (c) => !usedColors.contains(c.hex.toLowerCase()),
          orElse: () => kNotebookColors[
              widget.workspace.activeNotebooks.length % kNotebookColors.length],
        )
        .hex;
    final folders = widget.workspace.activeNotebooks
        .map((n) => n.folder?.trim() ?? '')
        .where((f) => f.isNotEmpty)
        .toSet()
        .toList();

    final res = await showNewNotebookModal(
      context: context,
      tokens: tokensForModal,
      initialColorHex: initialColor,
      existingFolders: folders,
    );
    if (res != null) {
      final nb = await widget.workspace.createNotebook(
        res.title,
        courseCode: res.courseCode,
        folder: res.folder,
        colorHex: res.colorHex,
      );
      final pages = widget.workspace.pagesForNotebook(nb.id);
      if (pages.isNotEmpty) {
        widget.onOpenPage(pages.first);
      }
    }
  }

  SlopTokens get tokensForModal => widget.tokens;

  Future<void> _promptRenameNotebook(NoteNotebook nb) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController(text: nb.title);
    final next = await showDialog<String>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Rename Notebook',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 12),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              onSubmitted: (v) => Navigator.pop(ctx, v),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: Text(
                    'Cancel',
                    style: TextStyle(color: tokens.textMuted),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: () => Navigator.pop(ctx, ctrl.text),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: tokens.accent,
                    foregroundColor: tokens.accentFg,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  child: const Text('Save'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
    if (next != null && next.trim().isNotEmpty) {
      await widget.workspace.renameNotebook(nb.id, next.trim());
    }
  }

  Future<void> _createQuickNote() async {
    final nbs = widget.workspace.activeNotebooks;
    final nb = nbs.isNotEmpty
        ? nbs.first
        : await widget.workspace.createNotebook('Quick Notes');
    final secs = widget.workspace.sectionsForNotebook(nb.id);
    final sec = secs.isNotEmpty
        ? secs.first
        : await widget.workspace.createSection(nb.id, 'General');
    final pg = await widget.workspace.createPage(
      nb.id,
      sec.id,
      'Quick Note · ${DateFormat('MMM d').format(DateTime.now())}',
    );
    widget.onOpenPage(pg);
  }

  String _relativeTime(int tsMs) {
    if (tsMs <= 0) return 'Just now';
    final diff = DateTime.now().millisecondsSinceEpoch - tsMs;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return '${diff ~/ 60000}m ago';
    if (diff < 86400000) return '${diff ~/ 3600000}h ago';
    return '${diff ~/ 86400000}d ago';
  }
}

class _PagePreviewThumb extends StatelessWidget {
  const _PagePreviewThumb({
    required this.tokens,
    required this.page,
    required this.previewBytes,
    this.onTap,
  });

  final SlopTokens tokens;
  final NotePage? page;
  final Uint8List? previewBytes;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: Container(
          decoration: BoxDecoration(
            color: const Color(0xFFFBF6EA),
            border: Border.all(color: tokens.glassBorder),
            borderRadius: BorderRadius.circular(12),
          ),
          child: previewBytes != null && previewBytes!.isNotEmpty
              ? Image.memory(previewBytes!, fit: BoxFit.cover)
              : Padding(
                  padding: const EdgeInsets.all(10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        page?.title ?? 'Page',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Color(0xFF1F2937),
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Container(
                        height: 2,
                        width: 42,
                        color: const Color(0xFFCBD5E1),
                      ),
                      const SizedBox(height: 5),
                      Container(
                        height: 2,
                        width: 64,
                        color: const Color(0xFFE2E8F0),
                      ),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}

class _SparklinePainter extends CustomPainter {
  _SparklinePainter({required this.values, required this.color});
  final List<int> values;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final maxVal = math.max(1, values.reduce(math.max));
    final barW = (size.width / values.length) * 0.58;
    final step = size.width / values.length;

    for (var i = 0; i < values.length; i++) {
      final h = math.max(3.0, (values[i] / maxVal) * (size.height - 4));
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(i * step + 2, size.height - h, barW, h),
        const Radius.circular(3),
      );
      canvas.drawRRect(
        rect,
        Paint()
          ..color = values[i] > 0
              ? color
              : color.withValues(alpha: 0.18),
      );
    }
  }

  @override
  bool shouldRepaint(covariant _SparklinePainter oldDelegate) => true;
}
