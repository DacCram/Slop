import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/sync_engine.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';
import 'mobile_reader_view.dart';
import 'notes_theme_picker.dart';
import 'page_thumbnail.dart';

enum _MobileTab { desk, recent, search }

/// Read-only phone companion ("ink on glass").
///
/// Feature parity with `c0ba99e:src/notes/mobile/MobileShell.tsx`: sync status,
/// backups, theme and settings in the header; Continue reading; folder filter;
/// notebook accordion; recent pages; search; To-Do; read-only reader. The look
/// is the app's own: a floating glass header capsule, notebook covers with
/// circular course badges, and a bottom glass tab bar marked by a sliding bead.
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
  /// Sentinel folder-filter value for "All".
  static const String _allFolders = '';

  /// Header capsule height (orb hit targets plus capsule padding).
  static const double _headerHeight = 56;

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
          duration: GlassMetrics.motion(context, GlassMetrics.bead),
          curve: GlassMetrics.beadCurve,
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

  bool get _isAuthenticated =>
      widget.settingsStore.notesAuthToken.trim().isNotEmpty;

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
        final gutter = compact ? 10.0 : 16.0;

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: Stack(
                children: <Widget>[
                  // Content scrolls beneath the floating glass chrome.
                  Positioned.fill(
                    child: SingleChildScrollView(
                      controller: _scrollCtrl,
                      padding: EdgeInsets.fromLTRB(
                        gutter,
                        8 + _headerHeight + 18,
                        gutter,
                        104,
                      ),
                      child: Center(
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 720),
                          child: LayoutBuilder(
                            builder: (context, constraints) => switch (_tab) {
                              _MobileTab.desk => _buildNotebooksTab(
                                  tokens,
                                  activeNbs,
                                  activePages,
                                  folders,
                                  constraints.maxWidth,
                                ),
                              _MobileTab.recent => _buildRecentTab(
                                  tokens,
                                  activePages,
                                  constraints.maxWidth,
                                ),
                              _MobileTab.search => _buildSearchTab(
                                  tokens,
                                  activeNbs,
                                  activePages,
                                ),
                            },
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    left: compact ? 8 : 12,
                    right: compact ? 8 : 12,
                    top: 8,
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 720),
                        child: _buildHeader(tokens, compact),
                      ),
                    ),
                  ),
                  // Keep the tab bar last so `find.text('<tab>').last` hits it.
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 12,
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 400),
                        child: _buildTabBar(tokens, openTodoCount),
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

  // ---------------------------------------------------------------------------
  // Header capsule
  // ---------------------------------------------------------------------------

  Widget _buildHeader(SlopTokens tokens, bool compact) {
    final isAuthenticated = _isAuthenticated;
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
    final orbSize = compact ? 34.0 : 38.0;

    return GlassSurface(
      tokens: tokens,
      radius: GlassMetrics.capsuleRadius,
      padding: const EdgeInsets.fromLTRB(6, 5, 6, 5),
      child: SizedBox(
        height: _headerHeight - 10,
        child: Row(
          children: <Widget>[
            ExcludeSemantics(
              child: Container(
                width: compact ? 32 : 36,
                height: compact ? 32 : 36,
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.import_contacts_outlined,
                  size: compact ? 15 : 17,
                  color: tokens.accent,
                ),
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
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  fontFamily: tokens.serifFamily,
                  letterSpacing: -0.2,
                ),
              ),
              const SizedBox(width: 8),
            ],
            // Sync status capsule (website: sync pill opens Settings).
            Expanded(
              child: Align(
                alignment: Alignment.centerLeft,
                child: GlassCapsule(
                  tokens: tokens,
                  label: syncLabel,
                  variant: GlassCapsuleVariant.ghost,
                  background: tokens.surfaceSoft,
                  foreground: tokens.textMuted,
                  height: 30,
                  fontSize: 12,
                  tooltip: isAuthenticated
                      ? 'Sync status: $syncLabel'
                      : 'Sign in to sync',
                  leading: !isAuthenticated
                      ? Icon(
                          Icons.cloud_off_outlined,
                          size: 13,
                          color: tokens.textSubtle,
                        )
                      : Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: dotColor,
                            shape: BoxShape.circle,
                          ),
                        ),
                  onPressed: widget.onOpenSettings,
                ),
              ),
            ),
            const SizedBox(width: 4),
            GlassOrb(
              tokens: tokens,
              icon: Icons.cloud_outlined,
              tooltip: 'Cloud backups & sync',
              size: orbSize,
              variant: GlassOrbVariant.plain,
              onPressed: widget.onOpenMigration,
            ),
            NotesThemePicker(
              settings: widget.settingsStore.settings,
              tokens: tokens,
              orbSize: orbSize,
              orbVariant: GlassOrbVariant.plain,
              onChanged: (next) => widget.settingsStore.update(next),
            ),
            GlassOrb(
              tokens: tokens,
              icon: Icons.settings_outlined,
              tooltip: 'Settings & Studio',
              size: orbSize,
              variant: GlassOrbVariant.plain,
              onPressed: widget.onOpenSettings,
            ),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Notebooks tab
  // ---------------------------------------------------------------------------

  Widget _buildNotebooksTab(
    SlopTokens tokens,
    List<NoteNotebook> activeNbs,
    List<NotePage> activePages,
    List<String> folders,
    double contentWidth,
  ) {
    // Website: `latestPage = recentPages[0]`.
    final continuePage = activePages.firstOrNull;
    final continueNb = continuePage != null
        ? widget.workspace.notebookById(continuePage.notebookId)
        : null;
    final isAuthenticated = _isAuthenticated;
    final syncState = widget.syncEngine?.status.state;
    final syncNeedsAttention = isAuthenticated &&
        (syncState == SyncConnectionState.error ||
            syncState == SyncConnectionState.reconnectNeeded);

    final visibleNbs = _folderFilter == null
        ? activeNbs
        : activeNbs.where((n) => n.folder?.trim() == _folderFilter).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _PageHeading(tokens: tokens, title: 'Notebooks'),
        const SizedBox(height: 6),
        Wrap(
          spacing: 10,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            Text(
              '${activeNbs.length} ${activeNbs.length == 1 ? 'notebook' : 'notebooks'}',
              style: TextStyle(color: tokens.textMuted, fontSize: 13),
            ),
            _ReadOnlyChip(tokens: tokens),
          ],
        ),
        const SizedBox(height: 18),
        if (syncNeedsAttention) ...<Widget>[
          _buildSyncCard(tokens, reconnect: true),
          const SizedBox(height: 14),
        ],
        if (continuePage != null) ...<Widget>[
          _buildContinueHero(tokens, continuePage, continueNb, contentWidth),
          const SizedBox(height: 18),
        ],
        if (folders.isNotEmpty) ...<Widget>[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            clipBehavior: Clip.none,
            child: BeadSelector<String>(
              tokens: tokens,
              thickness: 40,
              fontSize: 12.5,
              selected: _folderFilter ?? _allFolders,
              options: <BeadOption<String>>[
                const BeadOption<String>(value: _allFolders, label: 'All'),
                for (final f in folders) BeadOption<String>(value: f, label: f),
              ],
              onSelected: (value) => setState(() {
                // Re-selecting the active folder returns to All (website).
                _folderFilter = value == _allFolders || value == _folderFilter
                    ? null
                    : value;
              }),
            ),
          ),
          const SizedBox(height: 16),
        ],
        if (activeNbs.isEmpty)
          isAuthenticated
              ? _EmptyCard(
                  tokens: tokens,
                  icon: Icons.import_contacts_outlined,
                  title: 'No notebooks yet',
                  body:
                      'Create a notebook on your iPad or PC and it will appear here.',
                )
              : _buildSyncCard(tokens)
        else ...<Widget>[
          for (final nb in visibleNbs) ...<Widget>[
            _buildNotebookCover(tokens, nb),
            const SizedBox(height: 12),
          ],
          if (!isAuthenticated) ...<Widget>[
            const SizedBox(height: 6),
            _buildSyncCard(tokens),
          ],
        ],
      ],
    );
  }

  /// Sign-in (or reconnect) card. Website: "Sync your notebooks" empty state.
  Widget _buildSyncCard(SlopTokens tokens, {bool reconnect = false}) {
    final title = reconnect ? 'Sync needs attention' : 'Sync your notebooks';
    final body = reconnect
        ? 'Reconnect to keep this phone up to date with your iPad and PC.'
        : 'Sign in with Google or your PWA Setup Token to pull notebooks from your iPad & PC.';
    final tint = reconnect ? tokens.error : tokens.accent;
    return GlassSurface(
      key: const ValueKey<String>('mobile-sync-card'),
      tokens: tokens,
      blur: false,
      radius: 28,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: tint.withValues(alpha: 0.12),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  reconnect ? Icons.sync_problem_rounded : Icons.cloud_sync_outlined,
                  size: 19,
                  color: tint,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 18,
                        fontWeight: FontWeight.w500,
                        fontFamily: tokens.serifFamily,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      body,
                      style: TextStyle(
                        color: tokens.textMuted,
                        fontSize: 12.5,
                        height: 1.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          GlassCapsule(
            tokens: tokens,
            label: reconnect ? 'Reconnect' : 'Sign in & Sync',
            variant: GlassCapsuleVariant.primary,
            icon: reconnect ? Icons.sync_rounded : Icons.login_rounded,
            expand: true,
            height: 44,
            onPressed: widget.onOpenMigration,
          ),
        ],
      ),
    );
  }

  Widget _buildContinueHero(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    double contentWidth,
  ) {
    final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');
    final thumbHeight = (contentWidth * 0.46).clamp(120.0, 200.0);
    final narrow = contentWidth < 340;
    void open() => _openReader(page);
    final info = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          'Continue reading',
          style: TextStyle(
            color: tokens.accent,
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          page.title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: tokens.text,
            fontSize: 20,
            height: 1.2,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
          ),
        ),
        const SizedBox(height: 4),
        Row(
          children: <Widget>[
            _Dot(color: nbColor, size: 8),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                nb?.title ?? 'Notebook',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12.5,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Flexible(
              child: Text(
                _relativeTime(page.updatedAtMs),
                key: const ValueKey<String>(
                  'mobile-continue-time',
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.textSubtle,
                  fontSize: 12,
                ),
              ),
            ),
          ],
        ),
      ],
    );
    final continueButton = GlassCapsule(
      tokens: tokens,
      label: 'Continue',
      variant: GlassCapsuleVariant.primary,
      trailingIcon: Icons.arrow_forward_rounded,
      tooltip: 'Continue reading',
      expand: narrow,
      onPressed: open,
    );

    return _PaperCard(
      key: const ValueKey<String>('mobile-continue-hero'),
      tokens: tokens,
      radius: 28,
      padding: const EdgeInsets.all(10),
      onTap: open,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SizedBox(
            height: thumbHeight,
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                SlopPageThumbnail(
                  tokens: tokens,
                  page: page,
                  workspace: widget.workspace,
                  previewStore: widget.previewStore,
                  showPrintoutBadge: true,
                  borderRadius: GlassMetrics.thumbRadius + 2,
                ),
                if (nb != null)
                  Positioned(
                    left: 10,
                    top: 10,
                    child: _CourseBadge(notebook: nb, tokens: tokens, size: 34),
                  ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(6, 12, 4, 4),
            child: narrow
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      info,
                      const SizedBox(height: 12),
                      continueButton,
                    ],
                  )
                : Row(
                    children: <Widget>[
                      Expanded(child: info),
                      const SizedBox(width: 10),
                      continueButton,
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildNotebookCover(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final expanded = _expandedNbId == nb.id;
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);

    return _PaperCard(
      tokens: tokens,
      radius: 26,
      spineColor: nbColor,
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          GlassPressable(
            selected: expanded,
            onPressed: () => setState(
              () => _expandedNbId = expanded ? null : nb.id,
            ),
            builder: (context, state) => AnimatedContainer(
              duration: GlassMetrics.motion(context, GlassMetrics.press),
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: state.hovered ? tokens.surfaceSoftHover : null,
                borderRadius: BorderRadius.circular(20),
                border: state.focused
                    ? Border.all(color: tokens.accent, width: 2)
                    : null,
              ),
              child: Row(
                children: <Widget>[
                  _CourseBadge(notebook: nb, tokens: tokens, size: 42),
                  const SizedBox(width: 12),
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
                            fontSize: 18,
                            height: 1.2,
                            fontWeight: FontWeight.w500,
                            fontFamily: tokens.serifFamily,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${pages.length} ${pages.length == 1 ? 'page' : 'pages'}',
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 12,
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
                      color: expanded ? tokens.graphite : tokens.surfaceSoft,
                      shape: BoxShape.circle,
                    ),
                    child: AnimatedRotation(
                      turns: expanded ? 0.5 : 0,
                      duration:
                          GlassMetrics.motion(context, GlassMetrics.bead),
                      curve: GlassMetrics.beadCurve,
                      child: Icon(
                        Icons.expand_more_rounded,
                        size: 19,
                        color: expanded ? tokens.onGraphite : tokens.textMuted,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (expanded) ...<Widget>[
            const SizedBox(height: 6),
            if (pages.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
                child: Text(
                  'No pages in this notebook.',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 12.5),
                ),
              )
            else if (sections.length <= 1)
              for (final pg in pages)
                _PageRow(
                  tokens: tokens,
                  page: pg,
                  workspace: widget.workspace,
                  previewStore: widget.previewStore,
                  subtitle: _relativeTime(pg.updatedAtMs),
                  onTap: () => _openReader(pg),
                )
            else
              for (final sec in sections) ...<Widget>[
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 10, 8, 4),
                  child: Row(
                    children: <Widget>[
                      _Dot(color: hexToColor(sec.colorHex), size: 8),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          sec.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                for (final pg in widget.workspace.pagesForSection(sec.id))
                  _PageRow(
                    tokens: tokens,
                    page: pg,
                    workspace: widget.workspace,
                    previewStore: widget.previewStore,
                    subtitle: _relativeTime(pg.updatedAtMs),
                    onTap: () => _openReader(pg),
                  ),
              ],
          ],
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Recent tab
  // ---------------------------------------------------------------------------

  Widget _buildRecentTab(
    SlopTokens tokens,
    List<NotePage> activePages,
    double contentWidth,
  ) {
    final cols = contentWidth >= 560 ? 3 : (contentWidth >= 330 ? 2 : 1);
    final pages = activePages.take(20).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _PageHeading(tokens: tokens, title: 'Recent pages'),
        const SizedBox(height: 4),
        Text(
          'Tap any page to read',
          style: TextStyle(color: tokens.textMuted, fontSize: 13),
        ),
        const SizedBox(height: 18),
        if (pages.isEmpty)
          _EmptyCard(
            tokens: tokens,
            icon: Icons.schedule_rounded,
            title: 'No recent pages yet',
            body: 'Pages you open or edit on any device show up here.',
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
                      child: _buildRecentCard(tokens, pg, cardW),
                    ),
                ],
              );
            },
          ),
      ],
    );
  }

  Widget _buildRecentCard(SlopTokens tokens, NotePage pg, double cardWidth) {
    final nb = widget.workspace.notebookById(pg.notebookId);
    final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');
    final thumbHeight = ((cardWidth - 16) * 0.72).clamp(96.0, 180.0);
    return _PaperCard(
      tokens: tokens,
      radius: 24,
      padding: const EdgeInsets.all(8),
      onTap: () => _openReader(pg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            height: thumbHeight,
            width: double.infinity,
            child: SlopPageThumbnail(
              tokens: tokens,
              page: pg,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              showPrintoutBadge: true,
              borderRadius: GlassMetrics.thumbRadius,
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 9, 4, 3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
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
                const SizedBox(height: 4),
                Row(
                  children: <Widget>[
                    _Dot(color: nbColor, size: 7),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        nb?.title ?? '',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 11.5,
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      _relativeTime(pg.updatedAtMs),
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 11,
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

  // ---------------------------------------------------------------------------
  // Search tab
  // ---------------------------------------------------------------------------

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
        _PageHeading(tokens: tokens, title: 'Search'),
        const SizedBox(height: 14),
        GlassSearchCapsule(
          tokens: tokens,
          controller: _searchCtrl,
          height: 46,
          blur: false,
          hintText: 'Search titles, notebooks, printout text...',
          onChanged: (v) => setState(() => _searchQuery = v),
          onClear: () {
            _searchCtrl.clear();
            setState(() => _searchQuery = '');
          },
        ),
        const SizedBox(height: 18),
        if (q.isEmpty)
          _SearchHint(
            tokens: tokens,
            text:
                'Search page titles, typed notes, handwriting and printout text.',
          )
        else if (nbHits.isEmpty && pgHits.isEmpty)
          _SearchHint(tokens: tokens, text: 'No matching pages.')
        else ...<Widget>[
          if (nbHits.isNotEmpty) ...<Widget>[
            _SectionLabel(tokens: tokens, text: 'Notebooks'),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: <Widget>[
                for (final nb in nbHits)
                  GlassCapsule(
                    tokens: tokens,
                    label: nb.title,
                    height: 38,
                    fontSize: 12.5,
                    leading: _Dot(color: hexToColor(nb.colorHex), size: 9),
                    onPressed: () {
                      setState(() {
                        _expandedNbId = nb.id;
                        _folderFilter = null;
                        _tab = _MobileTab.desk;
                      });
                      if (_scrollCtrl.hasClients) _scrollCtrl.jumpTo(0);
                    },
                  ),
              ],
            ),
            const SizedBox(height: 18),
          ],
          if (pgHits.isNotEmpty) ...<Widget>[
            _SectionLabel(tokens: tokens, text: 'Pages'),
            const SizedBox(height: 4),
            _PaperCard(
              tokens: tokens,
              radius: 26,
              padding: const EdgeInsets.all(6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  for (final pg in pgHits)
                    _PageRow(
                      tokens: tokens,
                      page: pg,
                      workspace: widget.workspace,
                      previewStore: widget.previewStore,
                      highlight: q,
                      subtitle:
                          widget.workspace.notebookById(pg.notebookId)?.title ??
                              _relativeTime(pg.updatedAtMs),
                      onTap: () => _openReader(pg),
                    ),
                ],
              ),
            ),
          ],
        ],
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Bottom tab bar
  // ---------------------------------------------------------------------------

  Widget _buildTabBar(SlopTokens tokens, int openTodoCount) {
    final activeIndex = switch (_tab) {
      _MobileTab.desk => 0,
      _MobileTab.recent => 1,
      _MobileTab.search => 2,
    };
    return GlassSurface(
      key: const ValueKey<String>('mobile-tab-bar'),
      tokens: tokens,
      strong: true,
      radius: GlassMetrics.capsuleRadius,
      padding: const EdgeInsets.all(5),
      child: GlassBeadFlex(
        tokens: tokens,
        expand: true,
        activeIndex: activeIndex,
        children: <Widget>[
          _TabItem(
            tokens: tokens,
            icon: Icons.import_contacts_outlined,
            label: 'Notebooks',
            active: _tab == _MobileTab.desk,
            onTap: () => _switchTab(_MobileTab.desk),
          ),
          _TabItem(
            tokens: tokens,
            icon: Icons.schedule_rounded,
            label: 'Recent',
            active: _tab == _MobileTab.recent,
            onTap: () => _switchTab(_MobileTab.recent),
          ),
          _TabItem(
            tokens: tokens,
            icon: Icons.search_rounded,
            label: 'Search',
            active: _tab == _MobileTab.search,
            onTap: () => _switchTab(_MobileTab.search),
          ),
          _TabItem(
            tokens: tokens,
            icon: Icons.check_circle_outline_rounded,
            label: 'To-Do',
            active: false,
            badgeCount: openTodoCount,
            semanticLabel:
                openTodoCount > 0 ? 'To-Do, $openTodoCount open' : 'To-Do',
            onTap: widget.onOpenTodos,
          ),
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// Private building blocks
// -----------------------------------------------------------------------------

/// Serif page heading (sentence case).
class _PageHeading extends StatelessWidget {
  const _PageHeading({required this.tokens, required this.title});

  final SlopTokens tokens;
  final String title;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      header: true,
      child: Text(
        title,
        style: TextStyle(
          color: tokens.text,
          fontSize: 32,
          height: 1.1,
          fontWeight: FontWeight.w500,
          fontFamily: tokens.serifFamily,
          letterSpacing: -0.6,
        ),
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel({required this.tokens, required this.text});

  final SlopTokens tokens;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: Text(
        text,
        style: TextStyle(
          color: tokens.textMuted,
          fontSize: 13,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _SearchHint extends StatelessWidget {
  const _SearchHint({required this.tokens, required this.text});

  final SlopTokens tokens;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: Text(
        text,
        style: TextStyle(color: tokens.textMuted, fontSize: 13, height: 1.5),
      ),
    );
  }
}

/// Small capsule marking the phone as a read-only companion.
class _ReadOnlyChip extends StatelessWidget {
  const _ReadOnlyChip({required this.tokens});

  final SlopTokens tokens;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: tokens.accentSoft,
        borderRadius: BorderRadius.circular(GlassMetrics.capsuleRadius),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(Icons.visibility_outlined, size: 13, color: tokens.accent),
          const SizedBox(width: 5),
          Text(
            'Read-only companion',
            style: TextStyle(
              color: tokens.accent,
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _Dot extends StatelessWidget {
  const _Dot({required this.color, this.size = 8});

  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );
  }
}

/// Circular course badge in the notebook's cover colour.
class _CourseBadge extends StatelessWidget {
  const _CourseBadge({
    required this.notebook,
    required this.tokens,
    this.size = 40,
  });

  final NoteNotebook notebook;
  final SlopTokens tokens;
  final double size;

  @override
  Widget build(BuildContext context) {
    final color = hexToColor(notebook.colorHex);
    final ink = color.computeLuminance() > 0.55
        ? const Color(0xFF1B1F27)
        : Colors.white;
    return Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(size * 0.16),
      decoration: BoxDecoration(
        color: color,
        shape: BoxShape.circle,
        border: Border.all(color: Colors.white.withValues(alpha: 0.7), width: 1.5),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(
          notebook.badgeText,
          maxLines: 1,
          style: TextStyle(
            color: ink,
            fontSize: 12,
            fontWeight: FontWeight.w800,
            letterSpacing: 0.2,
          ),
        ),
      ),
    );
  }
}

/// Opaque paper card for content (covers, page cards). Glass is for chrome
/// only; content sits on paper with a hairline and one soft shadow.
class _PaperCard extends StatelessWidget {
  const _PaperCard({
    super.key,
    required this.tokens,
    required this.child,
    this.radius = 26,
    this.padding = const EdgeInsets.all(12),
    this.spineColor,
    this.onTap,
  });

  final SlopTokens tokens;
  final Widget child;
  final double radius;
  final EdgeInsetsGeometry padding;
  final Color? spineColor;
  final VoidCallback? onTap;

  Widget _card({bool hovered = false, bool focused = false}) {
    final shape = BorderRadius.circular(radius);
    return Container(
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: shape,
        border: Border.all(
          color: focused
              ? tokens.accent
              : (hovered ? tokens.glassBorderStrong : tokens.glassBorder),
          width: focused ? 2 : 1,
        ),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: hovered ? 22 : 18,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: shape,
        child: spineColor == null
            ? Padding(padding: padding, child: child)
            : Stack(
                children: <Widget>[
                  Positioned(
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: 6,
                    child: ColoredBox(color: spineColor!),
                  ),
                  Padding(
                    padding: const EdgeInsets.only(left: 6),
                    child: Padding(padding: padding, child: child),
                  ),
                ],
              ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tap = onTap;
    if (tap == null) return _card();
    return GlassPressable(
      onPressed: tap,
      pressScale: 0.98,
      builder: (context, state) =>
          _card(hovered: state.hovered, focused: state.focused),
    );
  }
}

class _EmptyCard extends StatelessWidget {
  const _EmptyCard({
    required this.tokens,
    required this.icon,
    required this.title,
    required this.body,
  });

  final SlopTokens tokens;
  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return GlassSurface(
      tokens: tokens,
      blur: false,
      radius: 28,
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
      child: Column(
        children: <Widget>[
          Container(
            width: 48,
            height: 48,
            decoration: BoxDecoration(
              color: tokens.accentSoft,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, size: 22, color: tokens.accent),
          ),
          const SizedBox(height: 12),
          Text(
            title,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: tokens.text,
              fontSize: 18,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            body,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: tokens.textMuted,
              fontSize: 12.5,
              height: 1.55,
            ),
          ),
        ],
      ),
    );
  }
}

/// A page row: real thumbnail, title (optionally with marker-highlighted
/// search hits) and a quiet subtitle.
class _PageRow extends StatelessWidget {
  const _PageRow({
    required this.tokens,
    required this.page,
    required this.workspace,
    required this.previewStore,
    required this.subtitle,
    required this.onTap,
    this.highlight = '',
  });

  final SlopTokens tokens;
  final NotePage page;
  final WorkspaceStore workspace;
  final PreviewStore previewStore;
  final String subtitle;
  final VoidCallback onTap;
  final String highlight;

  Widget _title() {
    final style = TextStyle(
      color: tokens.text,
      fontSize: 14,
      fontWeight: FontWeight.w600,
    );
    final title = page.title;
    final q = highlight;
    final lower = title.toLowerCase();
    if (q.isEmpty || !lower.contains(q)) {
      return Text(
        title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: style,
      );
    }
    final spans = <TextSpan>[];
    var start = 0;
    while (true) {
      final hit = lower.indexOf(q, start);
      if (hit < 0) {
        spans.add(TextSpan(text: title.substring(start)));
        break;
      }
      if (hit > start) spans.add(TextSpan(text: title.substring(start, hit)));
      spans.add(
        TextSpan(
          text: title.substring(hit, hit + q.length),
          style: TextStyle(
            color: tokens.markerInk,
            backgroundColor: tokens.marker,
          ),
        ),
      );
      start = hit + q.length;
    }
    return Text.rich(
      TextSpan(children: spans),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: style,
    );
  }

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      onPressed: onTap,
      pressScale: 0.98,
      builder: (context, state) => Container(
        constraints: const BoxConstraints(minHeight: 60),
        padding: const EdgeInsets.all(6),
        decoration: BoxDecoration(
          color: state.hovered || state.pressed ? tokens.surfaceSoftHover : null,
          borderRadius: BorderRadius.circular(20),
          border: state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
        ),
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 64,
              height: 46,
              child: SlopPageThumbnail(
                tokens: tokens,
                page: page,
                workspace: workspace,
                previewStore: previewStore,
                borderRadius: 12,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  _title(),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            Icon(
              Icons.chevron_right_rounded,
              size: 20,
              color: tokens.textSubtle,
            ),
          ],
        ),
      ),
    );
  }
}

/// One bottom-bar tab: glyph over a sentence-case label. The sliding glass
/// bead behind the active tab is drawn by the parent [GlassBeadFlex].
class _TabItem extends StatelessWidget {
  const _TabItem({
    required this.tokens,
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
    this.badgeCount = 0,
    this.semanticLabel,
  });

  final SlopTokens tokens;
  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;
  final int badgeCount;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      onPressed: onTap,
      selected: active,
      semanticLabel: semanticLabel,
      builder: (context, state) {
        final iconColor = active ? tokens.accent : tokens.textMuted;
        final labelColor = active ? tokens.text : tokens.textMuted;
        return Container(
          height: 50,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: state.hovered && !active ? tokens.surfaceSoftHover : null,
            borderRadius: BorderRadius.circular(GlassMetrics.capsuleRadius),
            border: state.focused
                ? Border.all(color: tokens.accent, width: 2)
                : null,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Stack(
                clipBehavior: Clip.none,
                children: <Widget>[
                  Icon(icon, size: 20, color: iconColor),
                  if (badgeCount > 0)
                    Positioned(
                      left: 13,
                      top: -6,
                      child: GlassBadge(tokens: tokens, count: badgeCount),
                    ),
                ],
              ),
              const SizedBox(height: 3),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: labelColor,
                  fontSize: 10.5,
                  fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
