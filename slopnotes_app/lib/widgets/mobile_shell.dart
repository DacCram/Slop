import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/sync_engine.dart';
import '../theme/slop_theme.dart';
import 'desk_art.dart';
import 'mobile_reader_view.dart';
import 'notes_theme_picker.dart';
import 'page_thumbnail.dart';

enum _MobileTab { desk, recent, search }

/// Read-only phone companion shell matching `ca6c104:MobileShell.tsx` and
/// `36_phone_mobile_shell.png`.
class MobileShell extends StatefulWidget {
  const MobileShell({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.settingsStore,
    required this.previewStore,
    required this.todoStore,
    required this.onOpenSettings,
    required this.onOpenMigration,
    required this.onOpenTodos,
    this.syncEngine,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final PreviewStore previewStore;
  final TodoStore todoStore;
  final VoidCallback onOpenSettings;
  final VoidCallback onOpenMigration;
  final VoidCallback onOpenTodos;
  final SyncEngine? syncEngine;

  @override
  State<MobileShell> createState() => _MobileShellState();
}

class _MobileShellState extends State<MobileShell> {
  final ScrollController _scrollCtrl = ScrollController();
  final TextEditingController _searchCtrl = TextEditingController();

  _MobileTab _tab = _MobileTab.desk;
  String? _folderFilter;
  String? _expandedNbId;
  bool _initializedExpanded = false;
  String _searchQuery = '';
  String? _readerPageId;

  @override
  void dispose() {
    _scrollCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _openReader(NotePage page) {
    widget.workspace.markPageViewed(page.id);
    setState(() => _readerPageId = page.id);
  }

  void _switchTab(_MobileTab next) {
    if (_tab == next) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          0,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
      return;
    }
    setState(() => _tab = next);
    if (_scrollCtrl.hasClients) {
      _scrollCtrl.jumpTo(0);
    }
  }

  String _relativeTime(int tsMs) {
    if (tsMs <= 0) return 'Just now';
    final diff = DateTime.now().millisecondsSinceEpoch - tsMs;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return '${diff ~/ 60000}m ago';
    if (diff < 86400000) return '${diff ~/ 3600000}h ago';
    return '${diff ~/ 86400000}d ago';
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return AnimatedBuilder(
      animation: Listenable.merge(<Listenable>[
        widget.workspace,
        widget.previewStore,
        widget.todoStore,
        widget.settingsStore,
        if (widget.syncEngine != null) widget.syncEngine!,
      ]),
      builder: (context, _) {
        final readerPage = _readerPageId != null
            ? widget.workspace.pageById(_readerPageId)
            : null;
        if (readerPage != null && !readerPage.isDeleted) {
          return MobileReaderView(
            tokens: tokens,
            page: readerPage,
            notebook: widget.workspace.notebookById(readerPage.notebookId),
            workspace: widget.workspace,
            onClose: () => setState(() => _readerPageId = null),
          );
        }

        final activeNbs = widget.workspace.activeNotebooks;
        // Website MobileShell: `recentPages` (edited or viewed recency).
        final activePages = widget.workspace.recentPages;
        if (!_initializedExpanded && activeNbs.isNotEmpty) {
          _expandedNbId = activeNbs.first.id;
          _initializedExpanded = true;
        }
        if (_expandedNbId != null &&
            !activeNbs.any((n) => n.id == _expandedNbId)) {
          _expandedNbId = activeNbs.firstOrNull?.id;
        }

        final folders = <String>{
          for (final nb in activeNbs)
            if ((nb.folder ?? '').trim().isNotEmpty) nb.folder!.trim(),
        }.toList()
          ..sort();
        if (_folderFilter != null && !folders.contains(_folderFilter)) {
          _folderFilter = null;
        }

        final openTodoCount = widget.todoStore.openItems.length;
        final width = MediaQuery.sizeOf(context).width;
        final compact = width < 360;

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: Stack(
                children: <Widget>[
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Padding(
                        padding: EdgeInsets.fromLTRB(
                          compact ? 10 : 14,
                          8,
                          compact ? 10 : 14,
                          6,
                        ),
                        child: _buildHeader(tokens, compact),
                      ),
                      Expanded(
                        child: SingleChildScrollView(
                          controller: _scrollCtrl,
                          padding: EdgeInsets.fromLTRB(
                            compact ? 10 : 16,
                            6,
                            compact ? 10 : 16,
                            92,
                          ),
                          child: switch (_tab) {
                            _MobileTab.desk => _buildNotebooksTab(
                                tokens,
                                activeNbs,
                                activePages,
                                folders,
                              ),
                            _MobileTab.recent => _buildRecentTab(
                                tokens,
                                activePages,
                                width,
                              ),
                            _MobileTab.search => _buildSearchTab(
                                tokens,
                                activeNbs,
                                activePages,
                              ),
                          },
                        ),
                      ),
                    ],
                  ),
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 12,
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 384),
                        child: _buildBottomCapsule(tokens, openTodoCount),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildHeader(SlopTokens tokens, bool compact) {
    final isAuthenticated =
        widget.settingsStore.notesAuthToken.trim().isNotEmpty;
    final syncState = widget.syncEngine?.status.state;
    final syncLabel = !isAuthenticated
        ? 'Sign in'
        : switch (syncState) {
            SyncConnectionState.synced => 'Synced',
            SyncConnectionState.syncing => 'Syncing',
            SyncConnectionState.reconnectNeeded => 'Reconnect',
            SyncConnectionState.error => 'Error',
            _ => 'Offline',
          };
    final dotColor = !isAuthenticated
        ? tokens.textSubtle
        : switch (syncState) {
            SyncConnectionState.synced => tokens.success,
            SyncConnectionState.syncing => tokens.accent,
            SyncConnectionState.error ||
            SyncConnectionState.reconnectNeeded =>
              tokens.error,
            _ => tokens.textSubtle,
          };
    final orbSize = compact ? 32.0 : 36.0;

    return SlopGlassPill(
      tokens: tokens,
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 8 : 10,
        vertical: 6,
      ),
      child: Row(
        children: <Widget>[
          // Logo, wordmark and sync pill share the left side; only the pill
          // shrinks (website keeps "SlopNotes" whole on phones).
          Expanded(
            child: Row(
              children: <Widget>[
          Container(
            width: compact ? 28 : 32,
            height: compact ? 28 : 32,
            decoration: BoxDecoration(
              color: tokens.accentSoft,
              shape: BoxShape.circle,
              border: Border.all(color: tokens.glassBorder),
            ),
            child: Icon(
              Icons.import_contacts_outlined,
              size: compact ? 13 : 15,
              color: tokens.accent,
            ),
          ),
          const SizedBox(width: 8),
          if (!compact) ...<Widget>[
            Text(
                'SlopNotes',
                maxLines: 1,
                softWrap: false,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                  fontFamily: tokens.serifFamily,
                ),
            ),
            const SizedBox(width: 6),
          ],
          Flexible(
            child: GestureDetector(
              onTap: widget.onOpenSettings,
              child: Container(
                padding: EdgeInsets.symmetric(
                  horizontal: compact ? 7 : 9,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: tokens.surfaceSoft,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: tokens.glassBorder),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    if (!isAuthenticated)
                      Icon(Icons.wifi_off, size: 11, color: tokens.textSubtle)
                    else
                      Container(
                        width: 7,
                        height: 7,
                        decoration: BoxDecoration(
                          color: dotColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                    const SizedBox(width: 5),
                    Flexible(
                      child: Text(
                        syncLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
              ],
            ),
          ),
          const SizedBox(width: 6),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.cloud_outlined,
            tooltip: 'Cloud backups & sync',
            size: orbSize,
            onTap: widget.onOpenMigration,
          ),
          SizedBox(width: compact ? 4 : 6),
          NotesThemePicker(
            settings: widget.settingsStore.settings,
            tokens: tokens,
            orbSize: orbSize,
            onChanged: (next) => widget.settingsStore.update(next),
          ),
          SizedBox(width: compact ? 4 : 6),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.settings_outlined,
            tooltip: 'Settings & Studio',
            size: orbSize,
            onTap: widget.onOpenSettings,
          ),
        ],
      ),
    );
  }

  Widget _buildNotebooksTab(
    SlopTokens tokens,
    List<NoteNotebook> activeNbs,
    List<NotePage> activePages,
    List<String> folders,
  ) {
    // Website: `latestPage = recentPages[0]`.
    final continuePage = activePages.firstOrNull;
    final continueNb = continuePage != null
        ? widget.workspace.notebookById(continuePage.notebookId)
        : null;
    final isAuthenticated =
        widget.settingsStore.notesAuthToken.trim().isNotEmpty;

    final visibleNbs = _folderFilter == null
        ? activeNbs
        : activeNbs.where((n) => n.folder?.trim() == _folderFilter).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          'Notebooks',
          style: TextStyle(
            color: tokens.text,
            fontSize: 30,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
            letterSpacing: -0.5,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          '${activeNbs.length} ${activeNbs.length == 1 ? 'NOTEBOOK' : 'NOTEBOOKS'} · READ-ONLY COMPANION',
          style: TextStyle(
            color: tokens.textSubtle,
            fontSize: 10.5,
            fontFamily: tokens.monoFontFamily,
            letterSpacing: 1.0,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 14),
        if (continuePage != null) ...<Widget>[
          SlopFolio(
            tokens: tokens,
            spineColor: hexToColor(continueNb?.colorHex ?? '#D97757'),
            spineWidth: 6,
            borderRadius: 26,
            padding: const EdgeInsets.all(10),
            onTap: () => _openReader(continuePage),
            child: Row(
              children: <Widget>[
                Container(
                  width: 72,
                  height: 54,
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color: tokens.matBg,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: SlopPageThumbnail(
                    tokens: tokens,
                    page: continuePage,
                    workspace: widget.workspace,
                    previewStore: widget.previewStore,
                    borderRadius: 10,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          Text(
                            'CONTINUE',
                            style: TextStyle(
                              color: tokens.accent,
                              fontSize: 9.5,
                              fontFamily: tokens.monoFontFamily,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.7,
                            ),
                          ),
                          Expanded(
                            child: Text(
                              ' · ${_relativeTime(continuePage.updatedAtMs).toUpperCase()}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: tokens.accent,
                                fontSize: 9.5,
                                fontFamily: tokens.monoFontFamily,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.7,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        continuePage.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                          fontFamily: tokens.serifFamily,
                        ),
                      ),
                      Text(
                        continueNb?.title ?? '',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 11.5,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.north_east,
                  tooltip: 'Continue reading',
                  size: 34,
                  onTap: () => _openReader(continuePage),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (folders.isNotEmpty) ...<Widget>[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: <Widget>[
                _folderChip(
                  tokens,
                  label: 'All',
                  selected: _folderFilter == null,
                  onTap: () => setState(() => _folderFilter = null),
                ),
                for (final f in folders) ...<Widget>[
                  const SizedBox(width: 8),
                  _folderChip(
                    tokens,
                    label: f,
                    selected: _folderFilter == f,
                    onTap: () => setState(
                      () => _folderFilter = _folderFilter == f ? null : f,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (activeNbs.isEmpty)
          SlopGlassSurface(
            tokens: tokens,
            borderRadius: 28,
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  isAuthenticated
                      ? 'No notebooks yet'
                      : 'Sync your notebooks',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 18,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  isAuthenticated
                      ? 'Create a notebook on your iPad or PC and it will appear here.'
                      : 'Sign in with Google or your PWA Setup Token to pull notebooks from your iPad & PC.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.textMuted,
                    fontSize: 12,
                    height: 1.625,
                  ),
                ),
                if (!isAuthenticated) ...<Widget>[
                  const SizedBox(height: 12),
                  SlopGlassButton(
                    tokens: tokens,
                    label: 'Sign in & Sync',
                    primary: true,
                    expand: true,
                    onPressed: widget.onOpenMigration,
                  ),
                ],
              ],
            ),
          )
        else
          for (final nb in visibleNbs) ...<Widget>[
            _buildAccordionNotebook(tokens, nb),
            const SizedBox(height: 12),
          ],
      ],
    );
  }

  Widget _folderChip(
    SlopTokens tokens, {
    required String label,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 38),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? tokens.activeBg : tokens.glassOrb,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? Colors.transparent : tokens.glassBorder,
          ),
        ),
        alignment: Alignment.center,
        child: Text(
          label,
          style: TextStyle(
            color: selected ? tokens.activeInk : tokens.text,
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }

  Widget _buildAccordionNotebook(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final expanded = _expandedNbId == nb.id;
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);

    return SlopFolio(
      tokens: tokens,
      spineColor: nbColor,
      spineWidth: 6,
      borderRadius: 26,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            borderRadius: BorderRadius.circular(18),
            onTap: () => setState(
              () => _expandedNbId = expanded ? null : nb.id,
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: nbColor,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      nb.badgeText,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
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
                            fontSize: 17,
                            fontWeight: FontWeight.w500,
                            fontFamily: tokens.serifFamily,
                          ),
                        ),
                        Text(
                          '${pages.length} ${pages.length == 1 ? 'page' : 'pages'}',
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 11.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: tokens.surfaceSoft,
                      shape: BoxShape.circle,
                      border: Border.all(color: tokens.glassBorder),
                    ),
                    child: Icon(
                      expanded
                          ? Icons.keyboard_arrow_down
                          : Icons.chevron_right,
                      size: 18,
                      color: tokens.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (expanded) ...<Widget>[
            const SizedBox(height: 10),
            Divider(color: tokens.glassBorder, height: 1),
            const SizedBox(height: 10),
            if (pages.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(
                  'No pages in this notebook.',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 12),
                ),
              )
            else if (sections.length <= 1)
              for (final pg in pages) ...<Widget>[
                _buildAccordionPageRow(tokens, pg),
                const SizedBox(height: 8),
              ]
            else
              for (final sec in sections) ...<Widget>[
                Padding(
                  padding: const EdgeInsets.only(bottom: 6, top: 2),
                  child: Text(
                    sec.title.toUpperCase(),
                    style: TextStyle(
                      color: tokens.textSubtle,
                      fontSize: 10,
                      fontFamily: tokens.monoFontFamily,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.0,
                    ),
                  ),
                ),
                for (final pg in widget.workspace.pagesForSection(sec.id)) ...<Widget>[
                  _buildAccordionPageRow(tokens, pg),
                  const SizedBox(height: 8),
                ],
              ],
          ],
        ],
      ),
    );
  }

  Widget _buildAccordionPageRow(SlopTokens tokens, NotePage pg) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: () => _openReader(pg),
        child: Container(
          constraints: const BoxConstraints(minHeight: 52),
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: tokens.surfaceSoft,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: tokens.glassBorder),
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 56,
                height: 40,
                child: SlopPageThumbnail(
                  tokens: tokens,
                  page: pg,
                  workspace: widget.workspace,
                  previewStore: widget.previewStore,
                  borderRadius: 10,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      pg.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    Text(
                      _relativeTime(pg.updatedAtMs),
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 10.5,
                        fontFamily: tokens.monoFontFamily,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildRecentTab(
    SlopTokens tokens,
    List<NotePage> activePages,
    double width,
  ) {
    final cols = width >= 560 ? 2 : 1;
    final pages = activePages.take(20).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          'Recent Pages',
          style: TextStyle(
            color: tokens.text,
            fontSize: 26,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          'Tap any page to read',
          style: TextStyle(color: tokens.textSubtle, fontSize: 12),
        ),
        const SizedBox(height: 14),
        if (pages.isEmpty)
          SlopGlassSurface(
            tokens: tokens,
            borderRadius: 24,
            padding: const EdgeInsets.all(24),
            child: Text(
              'No recent pages yet.',
              textAlign: TextAlign.center,
              style: TextStyle(color: tokens.textMuted),
            ),
          )
        else
          LayoutBuilder(
            builder: (context, constraints) {
              const gap = 12.0;
              final cardW = (constraints.maxWidth - gap * (cols - 1)) / cols;
              return Wrap(
                spacing: gap,
                runSpacing: gap,
                children: <Widget>[
                  for (final pg in pages)
                    SizedBox(
                      width: cardW,
                      child: _buildRecentCard(tokens, pg),
                    ),
                ],
              );
            },
          ),
      ],
    );
  }

  Widget _buildRecentCard(SlopTokens tokens, NotePage pg) {
    final nb = widget.workspace.notebookById(pg.notebookId);
    final nbColor = hexToColor(nb?.colorHex ?? '#D97757');
    return SlopFolio(
      tokens: tokens,
      spineColor: nbColor,
      spineWidth: 5,
      borderRadius: 24,
      padding: const EdgeInsets.all(10),
      onTap: () => _openReader(pg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            height: 112,
            width: double.infinity,
            child: SlopPageThumbnail(
              tokens: tokens,
              page: pg,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              showPrintoutBadge: true,
              borderRadius: 14,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            pg.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: tokens.text,
              fontSize: 14,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 2),
          Row(
            children: <Widget>[
              Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(
                  color: nbColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 5),
              Expanded(
                child: Text(
                  nb?.title ?? '',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                ),
              ),
              Text(
                _relativeTime(pg.updatedAtMs),
                style: TextStyle(
                  color: tokens.textSubtle,
                  fontSize: 10.5,
                  fontFamily: tokens.monoFontFamily,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildSearchTab(
    SlopTokens tokens,
    List<NoteNotebook> activeNbs,
    List<NotePage> activePages,
  ) {
    final q = _searchQuery.trim().toLowerCase();
    final nbHits = q.isEmpty
        ? const <NoteNotebook>[]
        : activeNbs
            .where(
              (n) =>
                  n.title.toLowerCase().contains(q) ||
                  (n.courseCode?.toLowerCase().contains(q) ?? false) ||
                  (n.folder?.toLowerCase().contains(q) ?? false),
            )
            .take(8)
            .toList();

    final pgHits = q.isEmpty
        ? const <NotePage>[]
        : activePages.where((pg) {
            final nb = widget.workspace.notebookById(pg.notebookId);
            final sec = widget.workspace.sectionById(pg.sectionId);
            return pg.title.toLowerCase().contains(q) ||
                (nb?.title.toLowerCase().contains(q) ?? false) ||
                (sec?.title.toLowerCase().contains(q) ?? false) ||
                pg.ocrText.toLowerCase().contains(q) ||
                pg.textBoxes.any((b) => b.text.toLowerCase().contains(q)) ||
                pg.printouts.any(
                  (pr) =>
                      pr.fileName.toLowerCase().contains(q) ||
                      pr.extractedText.toLowerCase().contains(q),
                );
          }).take(20).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          'Search',
          style: TextStyle(
            color: tokens.text,
            fontSize: 26,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
          ),
        ),
        const SizedBox(height: 10),
        SlopGlassTextField(
          tokens: tokens,
          controller: _searchCtrl,
          hintText: 'Search titles, notebooks, printout text...',
          onChanged: (v) => setState(() => _searchQuery = v),
        ),
        const SizedBox(height: 16),
        if (q.isEmpty)
          Text(
            'Search page titles, typed notes, handwriting and printout text.',
            style: TextStyle(color: tokens.textMuted, fontSize: 13),
          )
        else if (nbHits.isEmpty && pgHits.isEmpty)
          Text(
            'No matching pages.',
            style: TextStyle(color: tokens.textMuted, fontSize: 13),
          )
        else ...<Widget>[
          if (nbHits.isNotEmpty) ...<Widget>[
            Text(
              'NOTEBOOKS',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 10,
                fontFamily: tokens.monoFontFamily,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.0,
              ),
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: <Widget>[
                  for (final nb in nbHits) ...<Widget>[
                    GestureDetector(
                      onTap: () {
                        setState(() {
                          _expandedNbId = nb.id;
                          _tab = _MobileTab.desk;
                        });
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 7,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.surfaceSoft,
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: tokens.glassBorder),
                        ),
                        child: Text(
                          nb.title,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],
          if (pgHits.isNotEmpty) ...<Widget>[
            Text(
              'PAGES',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 10,
                fontFamily: tokens.monoFontFamily,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.0,
              ),
            ),
            const SizedBox(height: 8),
            for (final pg in pgHits) ...<Widget>[
              _buildAccordionPageRow(tokens, pg),
              const SizedBox(height: 8),
            ],
          ],
        ],
      ],
    );
  }

  Widget _buildBottomCapsule(SlopTokens tokens, int openTodoCount) {
    return SlopGlassSurface(
      tokens: tokens,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.all(5),
      child: Row(
        children: <Widget>[
          Expanded(
            child: _bottomTabItem(
              tokens,
              icon: Icons.import_contacts_outlined,
              label: 'Notebooks',
              active: _tab == _MobileTab.desk,
              onTap: () => _switchTab(_MobileTab.desk),
            ),
          ),
          Expanded(
            child: _bottomTabItem(
              tokens,
              icon: Icons.schedule,
              label: 'Recent',
              active: _tab == _MobileTab.recent,
              onTap: () => _switchTab(_MobileTab.recent),
            ),
          ),
          Expanded(
            child: _bottomTabItem(
              tokens,
              icon: Icons.search,
              label: 'Search',
              active: _tab == _MobileTab.search,
              onTap: () => _switchTab(_MobileTab.search),
            ),
          ),
          Expanded(
            child: _bottomTabItem(
              tokens,
              icon: Icons.check_box_outlined,
              label: 'To-Do',
              active: false,
              badgeCount: openTodoCount,
              onTap: widget.onOpenTodos,
            ),
          ),
        ],
      ),
    );
  }

  Widget _bottomTabItem(
    SlopTokens tokens, {
    required IconData icon,
    required String label,
    required bool active,
    required VoidCallback onTap,
    int badgeCount = 0,
  }) {
    final fg = active ? tokens.activeInk : tokens.textMuted;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 4),
          decoration: BoxDecoration(
            color: active ? tokens.activeBg : Colors.transparent,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.center,
            children: <Widget>[
              Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(icon, size: 17, color: fg),
                  const SizedBox(height: 2),
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: fg,
                      fontSize: 10,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                    ),
                  ),
                ],
              ),
              if (badgeCount > 0)
                Positioned(
                  right: math.max(4, 10),
                  top: -2,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 4.5,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.accent,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      badgeCount > 99 ? '99+' : '$badgeCount',
                      style: TextStyle(
                        color: tokens.accentFg,
                        fontSize: 8.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
