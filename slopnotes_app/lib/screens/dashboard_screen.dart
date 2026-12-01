import 'dart:async';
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
import '../widgets/desk_art.dart';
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
    this.onOpenMigration,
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
  final VoidCallback? onOpenMigration;
  final SyncEngine? syncEngine;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _favouritesOnly = false;
  String? _folderFilter;
  String _sortBy = 'recent';
  bool _gridView = true;
  bool _utilitiesOpen = false;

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
        final pageCounts = <String, int>{};
        for (final page in allPages) {
          pageCounts[page.notebookId] = (pageCounts[page.notebookId] ?? 0) + 1;
        }
        final trashCount = widget.workspace.deletedPages.length +
            widget.workspace.deletedNotebooks.length;
        final openTodoCount = widget.todoStore.openItems.length;

        final folders = <String>{
          for (final nb in allNotebooks)
            if (nb.folder != null && nb.folder!.trim().isNotEmpty)
              nb.folder!.trim(),
        }.toList()..sort();
        if (_folderFilter != null && !folders.contains(_folderFilter)) {
          _folderFilter = null;
        }
        final filteredNotebooks = allNotebooks.where((n) {
          if (_favouritesOnly && !n.isFavourite) return false;
          if (_folderFilter != null && n.folder != _folderFilter) return false;
          return true;
        }).toList()
          ..sort((a, b) {
            if (_sortBy == 'name') {
              return a.title.toLowerCase().compareTo(b.title.toLowerCase());
            }
            if (_sortBy == 'pages') {
              final byCount = (pageCounts[b.id] ?? 0)
                  .compareTo(pageCounts[a.id] ?? 0);
              if (byCount != 0) return byCount;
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
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final contentWidth = math.min(
                    constraints.maxWidth - (isWide ? 72.0 : 32.0),
                    1380.0,
                  );
                  final rightInset = (constraints.maxWidth - contentWidth) / 2;
                  return Stack(
                    children: <Widget>[
                      SingleChildScrollView(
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
                      _buildTopPillBar(
                        tokens,
                        shortcuts,
                        openTodoCount,
                      ),
                      const SizedBox(height: 22),
                      _buildHeaderRow(
                        tokens,
                        dateLabel,
                        allNotebooks.length,
                        allPages.length,
                      ),
                      const SizedBox(height: 18),
                      if (allNotebooks.isEmpty) ...<Widget>[
                        _buildEmptyStudio(tokens),
                        const SizedBox(height: 36),
                      ] else ...<Widget>[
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
                        _buildFilterBar(tokens, folders),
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
                    ],
                  ),
                ),
              ),
                      ),
                      if (_utilitiesOpen)
                        Positioned(
                          right: rightInset,
                          top: 62,
                          child: _buildUtilitiesMenu(tokens, trashCount),
                        ),
                    ],
                  );
                },
              ),
            ),
          ),
        );
      },
    );
  }

  /// The old dashboard pill was clickable and auth-aware. Mirror it here and
  /// tap through to the same sync settings the editor orb opens.
  Widget _buildSyncPill(SlopTokens tokens) {
    final engine = widget.syncEngine;
    if (engine == null) {
      return _syncPillShell(tokens, tokens.success, 'Saved locally', null);
    }
    return AnimatedBuilder(
      animation: engine,
      builder: (context, _) {
        final status = engine.status;
        final color = switch (status.state) {
          SyncConnectionState.synced => tokens.success,
          SyncConnectionState.syncing => tokens.accent,
          SyncConnectionState.error ||
          SyncConnectionState.reconnectNeeded =>
            tokens.error,
          SyncConnectionState.offline => tokens.textSubtle,
        };
        final time = status.lastSyncedAtMs == null
            ? ''
            : DateTime.fromMillisecondsSinceEpoch(status.lastSyncedAtMs!)
                .toLocal()
                .toString()
                .substring(11, 16);
        final label = switch (status.state) {
          SyncConnectionState.synced =>
            'Synced${time.isEmpty ? '' : ' $time'}',
          SyncConnectionState.syncing =>
            'Syncing ${status.pendingCount} change(s)',
          SyncConnectionState.reconnectNeeded => 'Reconnect needed',
          SyncConnectionState.error => 'Sync failed · tap to retry',
          SyncConnectionState.offline =>
            'Offline · ${status.pendingCount} queued',
        };
        return _syncPillShell(tokens, color, label, () {
          if (status.state == SyncConnectionState.reconnectNeeded ||
              status.state == SyncConnectionState.error) {
            unawaited(engine.syncNow(forcePull: true));
          }
          _openSettings(tokens);
        });
      },
    );
  }

  Widget _syncPillShell(
    SlopTokens tokens,
    Color dotColor,
    String label,
    VoidCallback? onTap,
  ) {
    return Tooltip(
      message: 'Cloud sync & backups',
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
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
                decoration: BoxDecoration(
                  color: dotColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openSettings(SlopTokens tokens) {
    showSettingsStudioDialog(
      context: context,
      tokens: tokens,
      settingsStore: widget.settingsStore,
      workspace: widget.workspace,
      previewStore: widget.previewStore,
      todoStore: widget.todoStore,
      syncEngine: widget.syncEngine,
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
          _buildSyncPill(tokens),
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
          if (widget.onOpenMigration != null) ...<Widget>[
            const SizedBox(width: 8),
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.cloud_sync,
              tooltip: 'Migrate or connect account',
              size: 34,
              onTap: widget.onOpenMigration,
            ),
          ],
          const SizedBox(width: 8),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.tune,
            tooltip: 'Settings & Studio',
            size: 34,
            onTap: () => _openSettings(tokens),
          ),
          const SizedBox(width: 8),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.more_horiz,
            tooltip: 'Utilities menu',
            size: 34,
            active: _utilitiesOpen,
            onTap: () =>
                setState(() => _utilitiesOpen = !_utilitiesOpen),
          ),
        ],
      ),
    );
  }

  void _closeUtilities() {
    if (_utilitiesOpen) setState(() => _utilitiesOpen = false);
  }

  /// Near the website's dashboard utilities popover: every row has a real
  /// local action or opens a tokenized dialog; no inert placeholders.
  Widget _buildUtilitiesMenu(SlopTokens tokens, int trashCount) {
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 22,
      padding: const EdgeInsets.all(8),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 252),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _utilityRow(
              tokens,
              icon: Icons.upload_file_outlined,
              label: 'Import OneNote / PDF',
              accent: true,
              onTap: () {
                _closeUtilities();
                widget.onImportDocument();
              },
            ),
            _utilityRow(
              tokens,
              icon: Icons.cloud_outlined,
              label: 'Backup & Restore',
              onTap: () {
                _closeUtilities();
                _openBackupRestore(tokens);
              },
            ),
            _utilityRow(
              tokens,
              icon: Icons.sell_outlined,
              label: 'Find Tags',
              onTap: () {
                _closeUtilities();
                _openFindTags(tokens);
              },
            ),
            _utilityRow(
              tokens,
              icon: Icons.public_outlined,
              label: 'Web Clipper',
              onTap: () {
                _closeUtilities();
                _openWebClipper(tokens);
              },
            ),
            Divider(color: tokens.glassBorder, height: 1),
            _utilityRow(
              tokens,
              icon: Icons.delete_outline,
              label: 'Recycle Bin',
              badge: trashCount > 0 ? '$trashCount' : null,
              danger: true,
              onTap: () {
                _closeUtilities();
                _openRecycleBin(tokens);
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _utilityRow(
    SlopTokens tokens, {
    required IconData icon,
    required String label,
    required VoidCallback onTap,
    String? badge,
    bool accent = false,
    bool danger = false,
  }) {
    final iconColor = danger
        ? tokens.error
        : (accent ? tokens.accent : tokens.textMuted);
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
        child: Row(
          children: <Widget>[
            Container(
              width: 28,
              height: 28,
              decoration: BoxDecoration(
                color: accent
                    ? tokens.accentSoft
                    : (danger ? tokens.surfaceRaised : tokens.surfaceSoft),
                shape: BoxShape.circle,
                border: Border.all(color: tokens.glassBorder),
              ),
              child: Icon(icon, size: 14, color: iconColor),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: danger ? tokens.error : tokens.text,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (badge != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: tokens.surfaceRaised,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: tokens.glassBorder),
                ),
                child: Text(
                  badge,
                  style: TextStyle(
                    color: tokens.error,
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  void _openBackupRestore(SlopTokens tokens) {
    final onMigration = widget.onOpenMigration;
    if (onMigration != null) {
      onMigration();
      return;
    }
    showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 430,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Backup & Restore',
              style: TextStyle(
                color: tokens.text,
                fontSize: 21,
                fontWeight: FontWeight.w600,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Notebooks and ink are saved locally on this device. A backup JSON can be imported from Settings & Studio; cloud backups need an account connection, which is not configured in this build.',
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 13,
                height: 1.45,
              ),
            ),
            const SizedBox(height: 18),
            Align(
              alignment: Alignment.centerRight,
              child: SlopGlassButton(
                tokens: tokens,
                label: 'Open Settings & Studio',
                icon: Icons.tune,
                primary: true,
                onPressed: () {
                  Navigator.pop(ctx);
                  _openSettings(tokens);
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _openFindTags(SlopTokens tokens) {
    showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (_) => _FindTagsDialog(
        tokens: tokens,
        workspace: widget.workspace,
        onOpenPage: widget.onOpenPage,
      ),
    );
  }

  void _openWebClipper(SlopTokens tokens) {
    showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (_) => _WebClipperDialog(
        tokens: tokens,
        onClip: _clipUrlLocally,
      ),
    );
  }

  /// Saves the pasted link as a real local note — no extension, worker or
  /// cloud fetcher is implied or called by this build.
  Future<void> _clipUrlLocally(String url) async {
    final nbs = widget.workspace.activeNotebooks;
    final nb = nbs.isNotEmpty
        ? nbs.first
        : await widget.workspace.createNotebook('Web Clips');
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final sec = sections.isNotEmpty
        ? sections.first
        : await widget.workspace.createSection(nb.id, 'General');
    final host = Uri.tryParse(url)?.host.replaceFirst(RegExp(r'^www\.'), '') ??
        'Web';
    final pg = await widget.workspace.createPage(
      nb.id,
      sec.id,
      'Clip · $host',
    );
    await widget.workspace.updatePageMeta(
      pg.id,
      (current) => current.copyWith(
        textBoxes: <TextBoxItem>[
          TextBoxItem(
            id: 'clip_${pg.id}',
            x: 56,
            y: 88,
            width: 440,
            height: 72,
            text: url,
          ),
        ],
        webExtra: <String, Object?>{
          'clippedUrl': url,
          'source': 'local-web-clipper',
        },
      ),
      recordEdit: false,
    );
    if (!mounted) return;
    widget.onOpenPage(pg);
  }

  void _openRecycleBin(SlopTokens tokens) {
    showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 470,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Text(
                  'Recycle Bin',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 21,
                    fontWeight: FontWeight.w600,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const Spacer(),
                SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.close,
                  tooltip: 'Close',
                  size: 30,
                  onTap: () => Navigator.pop(ctx),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Deleted locally on this device. Restore returns an item to your studio.',
              style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
            ),
            const SizedBox(height: 12),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 340),
              child: AnimatedBuilder(
                animation: widget.workspace,
                builder: (context, _) {
                  final deletedNotebooks = widget.workspace.deletedNotebooks;
                  final deletedNbIds =
                      deletedNotebooks.map((n) => n.id).toSet();
                  final deletedPages = widget.workspace.deletedPages
                      .where((pg) => !deletedNbIds.contains(pg.notebookId))
                      .toList();
                  if (deletedNotebooks.isEmpty && deletedPages.isEmpty) {
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 20),
                      child: Text(
                        'Nothing here yet. Deleted pages and notebooks collect here before they are emptied.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12.5,
                          height: 1.4,
                        ),
                      ),
                    );
                  }
                  return ListView(
                    shrinkWrap: true,
                    children: <Widget>[
                      for (final nb in deletedNotebooks)
                        _trashRow(
                          tokens,
                          icon: Icons.folder_off_outlined,
                          title: nb.title,
                          subtitle:
                              '${widget.workspace.allPages.where((p) => p.notebookId == nb.id).length} pages · notebook',
                          onRestore: () => widget.workspace.restoreNotebook(nb.id),
                        ),
                      for (final pg in deletedPages)
                        _trashRow(
                          tokens,
                          icon: Icons.description_outlined,
                          title: pg.title,
                          subtitle: '${widget.workspace.notebookById(pg.notebookId)?.title ?? ''} · page',
                          onRestore: () => widget.workspace.restorePage(pg.id),
                        ),
                    ],
                  );
                },
              ),
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerRight,
              child: SlopGlassButton(
                tokens: tokens,
                label: 'Done',
                primary: true,
                onPressed: () => Navigator.pop(ctx),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _trashRow(
    SlopTokens tokens, {
    required IconData icon,
    required String title,
    required String subtitle,
    required Future<void> Function() onRestore,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: tokens.glassBorder),
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 16, color: tokens.error),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: tokens.textSubtle, fontSize: 10.5),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          SlopGlassButton(
            tokens: tokens,
            label: 'Restore',
            foreground: tokens.success,
            onPressed: () => unawaited(onRestore()),
          ),
        ],
      ),
    );
  }

  /// Website-like guided first run: editorial copy plus three real CTAs.
  Widget _buildEmptyStudio(SlopTokens tokens) {
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 28,
      padding: EdgeInsets.symmetric(
        horizontal: MediaQuery.sizeOf(context).width >= 960 ? 44 : 22,
        vertical: MediaQuery.sizeOf(context).width >= 680 ? 58 : 36,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          Container(
            width: 56,
            height: 56,
            decoration: BoxDecoration(
              color: tokens.accentSoft,
              shape: BoxShape.circle,
              border: Border.all(color: tokens.glassBorder),
            ),
            child: Icon(Icons.book_outlined, size: 26, color: tokens.accent),
          ),
          const SizedBox(height: 22),
          Text(
            'Your quiet studio awaits',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: tokens.text,
              fontSize: 32,
              fontWeight: FontWeight.w600,
              fontFamily: tokens.serifFamily,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 10),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Text(
              'Start with a structured notebook, sketch an instant quick note, or bring in your OneNote & PDF decks. Everything saves locally first.',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 13.5,
                height: 1.5,
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: tokens.success,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 7),
              Text(
                'LOCAL-FIRST · NOTHING LEAVES THIS DEVICE',
                style: TextStyle(
                  color: tokens.success,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.1,
                ),
              ),
            ],
          ),
          const SizedBox(height: 28),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 10,
            runSpacing: 10,
            children: <Widget>[
              SlopGlassButton(
                tokens: tokens,
                label: 'Create Notebook',
                icon: Icons.add,
                primary: true,
                onPressed: _promptNewNotebook,
              ),
              SlopGlassButton(
                tokens: tokens,
                label: 'Quick Note',
                icon: Icons.edit_outlined,
                onPressed: _createQuickNote,
              ),
              SlopGlassButton(
                tokens: tokens,
                label: 'Import PDF / Office',
                icon: Icons.upload_file_outlined,
                onPressed: widget.onImportDocument,
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _timeGreeting() {
    final hour = DateTime.now().hour;
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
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
              '${_timeGreeting()} · $dateLabel · $nbCount ${nbCount == 1 ? 'notebook' : 'notebooks'}, $pgCount ${pgCount == 1 ? 'page' : 'pages'}',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 4),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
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
                const SizedBox(height: 2),
                SizedBox(
                  width: 170,
                  child: InkUnderline(color: tokens.accent, height: 12),
                ),
              ],
            ),
          ],
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            SlopGlassButton(
              tokens: tokens,
              label: 'New Notebook',
              icon: Icons.add,
              primary: true,
              onPressed: _promptNewNotebook,
            ),
            const SizedBox(width: 10),
            SlopGlassButton(
              tokens: tokens,
              label: 'Quick Note',
              icon: Icons.bolt_outlined,
              onPressed: _createQuickNote,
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
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: nbColor.withValues(alpha: 0.14),
            blurRadius: 36,
            spreadRadius: -4,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: SlopGlassCard(
        tokens: tokens,
        strong: true,
        borderRadius: 24,
        padding: const EdgeInsets.all(18),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            // Paper stack + desk preview
            SizedBox(
              width: 154,
              height: 194,
              child: Stack(
                clipBehavior: Clip.none,
                children: <Widget>[
                  Positioned(
                    left: 6,
                    right: -2,
                    top: 6,
                    bottom: -2,
                    child: Transform.rotate(
                      angle: 0.03,
                      child: Container(
                        decoration: BoxDecoration(
                          color: tokens.surfaceSoft,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: tokens.glassBorder),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    left: -3,
                    right: 4,
                    top: 3,
                    bottom: 2,
                    child: Transform.rotate(
                      angle: -0.02,
                      child: Container(
                        decoration: BoxDecoration(
                          color: tokens.surfaceRaised,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: tokens.glassBorder),
                        ),
                      ),
                    ),
                  ),
                  Positioned.fill(
                    child: _PagePreviewThumb(
                      tokens: tokens,
                      page: page,
                      previewBytes: page != null
                          ? widget.previewStore.cachedBytes(page.id)
                          : null,
                      onTap: page != null ? () => widget.onOpenPage(page) : null,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 18),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text.rich(
                    TextSpan(
                      children: <InlineSpan>[
                        TextSpan(
                          text: 'On your desk',
                          style: TextStyle(
                            color: tokens.accent,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        if (page != null)
                          TextSpan(
                            text: ' · edited ${_relativeTime(page.updatedAtMs)}',
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 12,
                            ),
                          ),
                      ],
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
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Resume Page',
                      icon: Icons.play_arrow_rounded,
                      primary: true,
                      onPressed:
                          page != null ? () => widget.onOpenPage(page) : null,
                    ),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'New Page',
                      icon: Icons.note_add_outlined,
                      onPressed: () => _createPageInContext(page),
                    ),
                    if (page == null)
                      SlopGlassButton(
                        tokens: tokens,
                        label: 'Import PDF / Office',
                        icon: Icons.upload_file_outlined,
                        onPressed: widget.onImportDocument,
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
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
    final examLabel = _examCountdownLabel();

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
              Expanded(
                child: Text(
                  'Your fortnight',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '$edits7 ${edits7 == 1 ? 'edit' : 'edits'} this week',
                  style: TextStyle(
                    color: tokens.accent,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          InkTrail(
            tokens: tokens,
            height: 48,
            days: _buildInkTrailDays(spark),
          ),
          const SizedBox(height: 10),
          if (examLabel != null) ...<Widget>[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.accentSoft,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: <Widget>[
                  Icon(Icons.event_available_outlined,
                      size: 15, color: tokens.accent),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      examLabel,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
          ],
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

  List<InkTrailDay> _buildInkTrailDays(List<int> spark) {
    final maxVal = spark.fold<int>(1, (a, b) => math.max(a, b));
    final today = DateTime.now();
    return <InkTrailDay>[
      for (var i = 0; i < spark.length; i++)
        () {
          final day = today.subtract(Duration(days: spark.length - 1 - i));
          final count = spark[i];
          return InkTrailDay(
            date: day.toIso8601String().substring(0, 10),
            label: DateFormat('EEE, d MMM').format(day),
            count: count,
            ratio: count > 0 ? math.max(0.22, count / maxVal) : 0.08,
            isToday: i == spark.length - 1,
          );
        }(),
    ];
  }

  String? _examCountdownLabel() {
    final now = DateTime.now();
    String? bestLabel;
    int? bestDays;
    for (final nb in widget.workspace.activeNotebooks) {
      final raw = nb.webExtra?['examCountdown'];
      if (raw is! Map) continue;
      final date = raw['targetDate']?.toString();
      if (date == null || date.isEmpty) continue;
      final target = DateTime.tryParse('${date}T09:00:00');
      if (target == null) continue;
      final days = target.difference(now).inDays;
      if (days < 0) continue;
      if (bestDays == null || days < bestDays) {
        bestDays = days;
        final name = raw['examName']?.toString();
        bestLabel = (name != null && name.isNotEmpty)
            ? '$name · $days day${days == 1 ? '' : 's'} left'
            : '${nb.title} · $days day${days == 1 ? '' : 's'} left';
      }
    }
    return bestLabel;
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

  Widget _buildFilterBar(SlopTokens tokens, List<String> folders) {
    final activeFilterKey = _favouritesOnly
        ? '__fav__'
        : (_folderFilter ?? '__all__');
    final filterOptions = <SlopLiquidOption<String>>[
      const SlopLiquidOption<String>(value: '__all__', label: 'All'),
      const SlopLiquidOption<String>(value: '__fav__', label: 'Favourites'),
      for (final folder in folders)
        SlopLiquidOption<String>(value: folder, label: folder),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SlopLiquidSegmentedRow<String>(
            tokens: tokens,
            options: filterOptions,
            selectedValue: activeFilterKey,
            onSelected: (val) => setState(() {
              if (val == '__all__') {
                _favouritesOnly = false;
                _folderFilter = null;
              } else if (val == '__fav__') {
                _favouritesOnly = true;
                _folderFilter = null;
              } else {
                _favouritesOnly = false;
                _folderFilter = val;
              }
            }),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: <Widget>[
            const Spacer(),
            SlopGlassPill(
              tokens: tokens,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
              child: DropdownButton<String>(
                value: _sortBy,
                underline: const SizedBox.shrink(),
                dropdownColor: tokens.glassStrong,
                style: TextStyle(color: tokens.text, fontSize: 12.5),
                items: const <DropdownMenuItem<String>>[
                  DropdownMenuItem(value: 'recent', child: Text('Sort: Recent')),
                  DropdownMenuItem(value: 'name', child: Text('Sort: Name')),
                  DropdownMenuItem(
                    value: 'pages',
                    child: Text('Sort: Most Pages'),
                  ),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _sortBy = v);
                },
              ),
            ),
            const SizedBox(width: 8),
            SlopLiquidSegmentedRow<bool>(
              tokens: tokens,
              compact: true,
              options: const <SlopLiquidOption<bool>>[
                SlopLiquidOption<bool>(
                  value: true,
                  label: '',
                  icon: Icons.grid_view,
                ),
                SlopLiquidOption<bool>(
                  value: false,
                  label: '',
                  icon: Icons.view_list,
                ),
              ],
              selectedValue: _gridView,
              onSelected: (v) => setState(() => _gridView = v),
            ),
          ],
        ),
      ],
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

    final pageEdgeCount = pages.isEmpty
        ? 0
        : (pages.length >= 16
            ? 4
            : pages.length >= 8
                ? 3
                : pages.length >= 4
                    ? 2
                    : 1);

    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        InkWell(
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
                padding: EdgeInsets.fromLTRB(14, 14, sections.isNotEmpty ? 20 : 14, 14),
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
                          tooltip: 'Change cover colour',
                          icon: Icons.palette_outlined,
                          size: 28,
                          onTap: () => _promptNotebookColor(nb),
                        ),
                        const SizedBox(width: 4),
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
                        Column(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            for (var e = 0; e < pageEdgeCount; e++)
                              Container(
                                width: 56 - (pageEdgeCount - 1 - e) * 4.0,
                                height: 2.5,
                                margin: const EdgeInsets.only(bottom: 1.5),
                                decoration: BoxDecoration(
                                  color: tokens.textSubtle.withValues(
                                    alpha: 0.16 + (e / math.max(1, pageEdgeCount)) * 0.18,
                                  ),
                                  borderRadius: BorderRadius.circular(2),
                                ),
                              ),
                            SizedBox(
                              width: 64,
                              height: 82,
                              child: _PagePreviewThumb(
                                tokens: tokens,
                                page: lastPage,
                                previewBytes: preview,
                              ),
                            ),
                          ],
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
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: <Widget>[
                                  Container(
                                    width: 6,
                                    height: 6,
                                    margin: const EdgeInsets.only(right: 5),
                                    decoration: BoxDecoration(
                                      color: hexToColor(sec.colorHex.isNotEmpty ? sec.colorHex : nb.colorHex),
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  Text(
                                    sec.title,
                                    style: TextStyle(
                                      color: tokens.textMuted,
                                      fontSize: 11,
                                    ),
                                  ),
                                ],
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
        ),
        if (sections.isNotEmpty)
          Positioned(
            right: -5,
            top: 46,
            bottom: 16,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.start,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: <Widget>[
                for (final sec in sections.take(6))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Tooltip(
                      message: sec.title,
                      child: InkWell(
                        borderRadius: const BorderRadius.only(
                          topRight: Radius.circular(6),
                          bottomRight: Radius.circular(6),
                        ),
                        onTap: () {
                          final secPages =
                              widget.workspace.pagesForSection(sec.id);
                          if (secPages.isNotEmpty) {
                            widget.onOpenPage(secPages.first);
                          } else {
                            widget.onOpenNotebook(nb);
                          }
                        },
                        child: Container(
                          width: 11,
                          height: 18,
                          decoration: BoxDecoration(
                            color: hexToColor(
                              sec.colorHex.isNotEmpty
                                  ? sec.colorHex
                                  : nb.colorHex,
                            ),
                            borderRadius: const BorderRadius.only(
                              topRight: Radius.circular(5),
                              bottomRight: Radius.circular(5),
                            ),
                            boxShadow: <BoxShadow>[
                              BoxShadow(
                                color: Colors.black.withValues(alpha: 0.14),
                                blurRadius: 3,
                                offset: const Offset(1, 1),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
      ],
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

  Future<void> _createPageInContext(NotePage? resume) async {
    if (resume == null) {
      await _createQuickNote();
      return;
    }
    final nb = widget.workspace.notebookById(resume.notebookId);
    if (nb == null || nb.isDeleted) {
      await _createQuickNote();
      return;
    }
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final sec = widget.workspace.sectionById(resume.sectionId) ??
        (sections.isNotEmpty ? sections.first : null);
    final sectionId = sec?.id ??
        (await widget.workspace.createSection(nb.id, 'General')).id;
    final pg = await widget.workspace.createPage(
      nb.id,
      sectionId,
      'Page · ${DateFormat('MMM d').format(DateTime.now())}',
    );
    widget.onOpenPage(pg);
  }

  Future<void> _promptNotebookColor(NoteNotebook nb) async {
    final tokens = widget.tokens;
    final chosen = await showDialog<String>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 340,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Cover Colour',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w600,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: <Widget>[
                for (final c in kNotebookColors)
                  InkWell(
                    borderRadius: BorderRadius.circular(999),
                    onTap: () => Navigator.pop(ctx, c.hex),
                    child: Container(
                      width: 34,
                      height: 34,
                      decoration: BoxDecoration(
                        color: hexToColor(c.hex),
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: nb.colorHex.toUpperCase() == c.hex.toUpperCase()
                              ? tokens.text
                              : Colors.white.withValues(alpha: 0.4),
                          width: nb.colorHex.toUpperCase() == c.hex.toUpperCase()
                              ? 2.5
                              : 1.5,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
    if (chosen != null) {
      await widget.workspace.updateNotebookColor(nb.id, chosen);
    }
  }

  Future<void> _createQuickNote() async {
    final s = widget.settingsStore.settings;
    var nb = widget.workspace.notebookById(s.quickNotesNotebookId);
    if (nb == null || nb.isDeleted) {
      nb = widget.workspace.activeNotebooks
          .cast<NoteNotebook?>()
          .firstWhere(
            (n) => n?.title.toLowerCase() == 'quick notes',
            orElse: () => null,
          );
    }
    nb ??= await widget.workspace.createNotebook('Quick Notes');
    if (s.quickNotesNotebookId != nb.id) {
      await widget.settingsStore.update(s.copyWith(quickNotesNotebookId: nb.id));
    }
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

class _FindTagsDialog extends StatefulWidget {
  const _FindTagsDialog({
    required this.tokens,
    required this.workspace,
    required this.onOpenPage,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final ValueChanged<NotePage> onOpenPage;

  @override
  State<_FindTagsDialog> createState() => _FindTagsDialogState();
}

class _FindTagsDialogState extends State<_FindTagsDialog> {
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
    final matches = widget.workspace.activePages.where((pg) {
      if (q.isEmpty) return true;
      final nb = widget.workspace.notebookById(pg.notebookId);
      final sec = widget.workspace.sectionById(pg.sectionId);
      final haystack = <String>[
        pg.title,
        nb?.title ?? '',
        sec?.title ?? '',
        pg.ocrText,
        for (final pr in pg.printouts) '${pr.fileName} ${pr.extractedText}',
      ];
      return haystack.any((text) => text.toLowerCase().contains(q));
    }).take(20).toList();

    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 540,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Text(
                'Find Tags',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 21,
                  fontWeight: FontWeight.w600,
                  fontFamily: tokens.serifFamily,
                ),
              ),
              const Spacer(),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.close,
                tooltip: 'Close',
                size: 30,
                onTap: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Search notebook titles, page titles, handwriting OCR and printout text on this device.',
            style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
          ),
          const SizedBox(height: 12),
          SlopGlassTextField(
            tokens: tokens,
            controller: _queryCtrl,
            autofocus: true,
            hintText: 'Notebook, page, tag or a word from a PDF...',
            onChanged: (v) => setState(() => _query = v),
          ),
          const SizedBox(height: 12),
          Text(
            '${matches.length} ${matches.length == 1 ? 'MATCH' : 'MATCHES'}',
            style: TextStyle(
              color: tokens.success,
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              letterSpacing: 1.1,
            ),
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 290,
            child: matches.isEmpty
                ? Center(
                    child: Text(
                      'No matches in this workspace.',
                      style: TextStyle(color: tokens.textSubtle, fontSize: 13),
                    ),
                  )
                : ListView.builder(
                    itemCount: matches.length,
                    itemBuilder: (context, idx) {
                      final pg = matches[idx];
                      final nb = widget.workspace.notebookById(pg.notebookId);
                      final sec = widget.workspace.sectionById(pg.sectionId);
                      return InkWell(
                        borderRadius: BorderRadius.circular(12),
                        onTap: () {
                          Navigator.pop(context);
                          widget.onOpenPage(pg);
                        },
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 9,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.surfaceSoft,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: tokens.glassBorder),
                          ),
                          child: Row(
                            children: <Widget>[
                              Icon(
                                Icons.description_outlined,
                                size: 16,
                                color: tokens.success,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: <Widget>[
                                    Text(
                                      pg.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: tokens.text,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      '${nb?.title ?? ''} · ${sec?.title ?? ''}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: tokens.textSubtle,
                                        fontSize: 11,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.chevron_right,
                                size: 15,
                                color: tokens.textSubtle,
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _WebClipperDialog extends StatefulWidget {
  const _WebClipperDialog({
    required this.tokens,
    required this.onClip,
  });

  final SlopTokens tokens;
  final Future<void> Function(String url) onClip;

  @override
  State<_WebClipperDialog> createState() => _WebClipperDialogState();
}

class _WebClipperDialogState extends State<_WebClipperDialog> {
  final TextEditingController _urlCtrl = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _urlCtrl.dispose();
    super.dispose();
  }

  Uri? _parsedUrl() {
    final uri = Uri.tryParse(_urlCtrl.text.trim());
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty) {
      return null;
    }
    return uri;
  }

  void _submit(BuildContext ctx) {
    final uri = _parsedUrl();
    if (uri == null) {
      setState(() => _error = 'Enter a full http:// or https:// URL.');
      return;
    }
    Navigator.pop(ctx);
    unawaited(widget.onClip(uri.toString()));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 440,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Text(
                'Web Clipper',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 21,
                  fontWeight: FontWeight.w600,
                  fontFamily: tokens.serifFamily,
                ),
              ),
              const Spacer(),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.close,
                tooltip: 'Close',
                size: 30,
                onTap: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Paste a link to save it as a local note with its URL. No browser extension or cloud fetch is configured in this build.',
            style: TextStyle(
              color: tokens.textMuted,
              fontSize: 12.5,
              height: 1.45,
            ),
          ),
          const SizedBox(height: 14),
          SlopGlassTextField(
            tokens: tokens,
            controller: _urlCtrl,
            autofocus: true,
            hintText: 'https://example.com/article',
            onChanged: (_) {
              if (_error != null) setState(() => _error = null);
            },
          ),
          if (_error != null) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: TextStyle(color: tokens.error, fontSize: 11.5),
            ),
          ],
          const SizedBox(height: 14),
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            runSpacing: 10,
            children: <Widget>[
              Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: tokens.success,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    'SAVED LOCALLY ONLY',
                    style: TextStyle(
                      color: tokens.success,
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.1,
                    ),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  SlopGlassButton(
                    tokens: tokens,
                    label: 'Cancel',
                    onPressed: () => Navigator.pop(context),
                  ),
                  const SizedBox(width: 8),
                  SlopGlassButton(
                    tokens: tokens,
                    label: 'Clip locally',
                    icon: Icons.public_outlined,
                    primary: true,
                    onPressed: () => _submit(context),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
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


