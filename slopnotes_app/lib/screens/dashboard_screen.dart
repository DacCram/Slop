import 'dart:async';
import 'dart:math' as math;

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
import '../widgets/notes_theme_picker.dart';
import '../widgets/page_thumbnail.dart';
import '../widgets/settings_studio_dialog.dart';
import '../widgets/todo_overlay.dart';
import '../widgets/web_clipper_modal.dart';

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
    this.onQuickNote,
    this.onOpenCommandPalette,
    this.onOpenSettings,
    this.onOpenTodos,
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
  final VoidCallback? onQuickNote;
  final VoidCallback? onOpenCommandPalette;
  final VoidCallback? onOpenSettings;
  final VoidCallback? onOpenTodos;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _favouritesOnly = false;
  String? _folderFilter;
  String _sortBy = 'recent';
  bool _gridView = true;
  bool _utilitiesOpen = false;
  bool _quickNoteBusy = false;

  void _openSettings(SlopTokens tokens) {
    if (widget.onOpenSettings != null) {
      widget.onOpenSettings!();
      return;
    }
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

  void _openTodos(SlopTokens tokens) {
    if (widget.onOpenTodos != null) {
      widget.onOpenTodos!();
      return;
    }
    showSlopcardsTodoOverlay(
      context: context,
      tokens: tokens,
      todoStore: widget.todoStore,
      settingsStore: widget.settingsStore,
    );
  }

  void _openPalette(SlopTokens tokens) {
    if (widget.onOpenCommandPalette != null) {
      widget.onOpenCommandPalette!();
      return;
    }
    showCommandPalette(
      context: context,
      tokens: tokens,
      workspace: widget.workspace,
      onOpenPage: widget.onOpenPage,
      onOpenNotebook: widget.onOpenNotebook,
      onQuickNote: () => unawaited(_createQuickNote()),
      onOpenImport: widget.onImportDocument,
      onOpenLibrary: () => widget.onOpenLibrary('all'),
      onOpenSettings: () => _openSettings(tokens),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final shortcuts = OsShortcuts.detect();

    return AnimatedBuilder(
      animation: Listenable.merge(<Listenable>[
        widget.workspace,
        widget.previewStore,
        widget.todoStore,
        widget.settingsStore,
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
        }.toList()
          ..sort();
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
              final byCount =
                  (pageCounts[b.id] ?? 0).compareTo(pageCounts[a.id] ?? 0);
              if (byCount != 0) return byCount;
            }
            return b.updatedAtMs.compareTo(a.updatedAtMs);
          });

        // Website: spotlight/resume = recentPages[0], ordered by
        // max(updatedWallMs, lastViewedMap[id]).
        final orderedRecent = widget.workspace.recentPages;
        final resumePage =
            orderedRecent.isNotEmpty ? orderedRecent.first : null;
        final resumeNb = resumePage != null
            ? widget.workspace.notebookById(resumePage.notebookId)
            : null;
        final resumeSec = resumePage != null
            ? widget.workspace.sectionById(resumePage.sectionId)
            : null;

        final recentPages = orderedRecent.take(8).toList();
        final dateLabel = DateFormat('EEEE d MMMM').format(DateTime.now());

        return Scaffold(
          backgroundColor: tokens.bg,
          body: SlopDeskBackground(
            tokens: tokens,
            child: SafeArea(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final width = constraints.maxWidth;
                  final isWide = width >= 960;
                  final isTablet = width >= 640;
                  final hPad = width >= 1024 ? 40.0 : (isTablet ? 32.0 : 16.0); // website px-4 / sm:px-8 / lg:px-10
                  final contentWidth =
                      math.min(width - hPad * 2, 1600.0);
                  final rightInset = math.max(hPad, (width - contentWidth) / 2);

                  return Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      SingleChildScrollView(
                        padding: EdgeInsets.symmetric(
                          horizontal: hPad,
                          vertical: 18,
                        ),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 1600),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                _buildTopPillBar(
                                  tokens,
                                  shortcuts,
                                  width,
                                ),
                                const SizedBox(height: 32),
                                _buildHeaderRow(
                                  tokens,
                                  dateLabel,
                                  allNotebooks.length,
                                  allPages.length,
                                  openTodoCount,
                                  width,
                                ),
                                const SizedBox(height: 30),
                                if (allNotebooks.isEmpty) ...<Widget>[
                                  _buildEmptyStudio(tokens, width),
                                  const SizedBox(height: 36),
                                ] else ...<Widget>[
                                  if (isWide)
                                    Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: <Widget>[
                                        Expanded(
                                          flex: 7,
                                          child: _buildResumeCard(
                                            tokens,
                                            resumePage,
                                            resumeNb,
                                            resumeSec,
                                            isWide: true,
                                          ),
                                        ),
                                        const SizedBox(width: 20),
                                        Expanded(
                                          flex: 5,
                                          child: _buildStudioRhythmCard(
                                            tokens,
                                            openTodoCount,
                                            allPages.length,
                                            trashCount,
                                            twoColLinks: false,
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
                                      isWide: isTablet,
                                    ),
                                    const SizedBox(height: 16),
                                    _buildStudioRhythmCard(
                                      tokens,
                                      openTodoCount,
                                      allPages.length,
                                      trashCount,
                                      twoColLinks: isTablet,
                                    ),
                                  ],
                                  const SizedBox(height: 24),
                                  _buildFilterBar(tokens, folders),
                                  const SizedBox(height: 18),
                                  _buildNotebooksSection(
                                    tokens,
                                    filteredNotebooks,
                                    width >= 1320
                                        ? 4
                                        : (isWide ? 3 : (isTablet ? 2 : 1)),
                                  ),
                                  if (recentPages.isNotEmpty) ...<Widget>[
                                    const SizedBox(height: 28),
                                    Row(
                                      children: <Widget>[
                                        Text(
                                          'RECENT PAGES',
                                          style: TextStyle(
                                            color: tokens.textSubtle,
                                            fontSize: 11,
                                            fontFamily: tokens.monoFontFamily,
                                            fontWeight: FontWeight.w700,
                                            letterSpacing: 1.4,
                                          ),
                                        ),
                                        const Spacer(),
                                        GestureDetector(
                                          onTap: () =>
                                              widget.onOpenLibrary('all'),
                                          child: Text(
                                            'All Notebooks ↗',
                                            style: TextStyle(
                                              color: tokens.textMuted,
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 12),
                                    _buildRecentPagesGrid(
                                      tokens,
                                      recentPages,
                                      width >= 1320
                                          ? 4
                                          : (isWide ? 4 : (isTablet ? 2 : 1)),
                                    ),
                                  ],
                                  const SizedBox(height: 36),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (_utilitiesOpen) ...<Widget>[
                        Positioned.fill(
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onTap: _closeUtilities,
                            child: const SizedBox.expand(),
                          ),
                        ),
                        Positioned(
                          right: rightInset,
                          top: 72,
                          child: _buildUtilitiesMenu(tokens, trashCount),
                        ),
                      ],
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

  Widget _buildSyncPill(SlopTokens tokens, double width) {
    final isAuthenticated =
        widget.settingsStore.notesAuthToken.trim().isNotEmpty;
    final engine = widget.syncEngine;
    final showText = width >= 640;

    if (!isAuthenticated) {
      return _syncPillShell(
        tokens,
        tokens.textSubtle,
        showText ? 'Sign In' : '',
        () => _openSettings(tokens),
      );
    }

    if (engine == null) {
      return _syncPillShell(
        tokens,
        tokens.success,
        showText ? 'Saved locally' : '',
        () => _openSettings(tokens),
      );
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
        final label = switch (status.state) {
          SyncConnectionState.synced => 'Synced',
          SyncConnectionState.syncing => 'Syncing',
          SyncConnectionState.reconnectNeeded => 'Reconnect',
          SyncConnectionState.error => 'Error',
          SyncConnectionState.offline => 'Offline',
        };
        return _syncPillShell(
          tokens,
          color,
          showText ? label : '',
          () {
            if (status.state == SyncConnectionState.reconnectNeeded ||
                status.state == SyncConnectionState.error) {
              unawaited(engine.syncNow(forcePull: true));
            }
            _openSettings(tokens);
          },
        );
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
          padding: EdgeInsets.symmetric(
            horizontal: label.isEmpty ? 7 : 10,
            vertical: 5,
          ),
          decoration: BoxDecoration(
            color: tokens.surfaceSoft,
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
              if (label.isNotEmpty) ...<Widget>[
                const SizedBox(width: 6),
                Text(
                  label,
                  style: TextStyle(
                    color: tokens.textMuted,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTopPillBar(
    SlopTokens tokens,
    OsShortcuts shortcuts,
    double width,
  ) {
    final compact = width < 640;
    final showKbd = width >= 720;

    final leftCluster = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Container(
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            color: tokens.accentSoft,
            shape: BoxShape.circle,
            border: Border.all(color: tokens.glassBorder),
          ),
          child: Icon(
            Icons.import_contacts_outlined,
            size: 14,
            color: tokens.accent,
          ),
        ),
        const SizedBox(width: 10),
        Text(
          'SlopNotes',
          style: TextStyle(
            color: tokens.text,
            fontSize: 19,
            fontWeight: FontWeight.w600,
            fontFamily: tokens.serifFamily,
            letterSpacing: -0.3,
          ),
        ),
        const SizedBox(width: 8),
        _buildSyncPill(tokens, width),
      ],
    );

    final searchCapsule = Semantics(
      identifier: 'btn-dashboard-search',
      button: true,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: () => _openPalette(tokens),
          child: Container(
            constraints: const BoxConstraints(maxWidth: 460),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              color: tokens.surfaceSoft,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: tokens.glassBorder),
            ),
            child: Row(
              children: <Widget>[
                Icon(Icons.search, size: 15, color: tokens.textSubtle),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    width < 840 && width >= 640
                        ? 'Search notebooks…'
                        : 'Search notebooks, pages…',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textMuted, fontSize: 13),
                  ),
                ),
                if (showKbd) ...<Widget>[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.glassStrong,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: tokens.glassBorder),
                    ),
                    child: Text(
                      shortcuts.format('Mod+K'),
                      style: TextStyle(
                        color: tokens.textMuted,
                        fontSize: 10.5,
                        fontFamily: tokens.monoFontFamily,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );

    final rightOrbs = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Semantics(
          identifier: 'btn-open-library',
          button: true,
          child: SlopOrbButton(
            tokens: tokens,
            icon: Icons.folder_outlined,
            tooltip: 'Browse Library',
            size: 36,
            onTap: () => widget.onOpenLibrary('all'),
          ),
        ),
        const SizedBox(width: 6),
        Semantics(
          identifier: 'btn-dashboard-utilities',
          button: true,
          child: SlopOrbButton(
            tokens: tokens,
            icon: Icons.more_horiz,
            tooltip: 'Utilities menu',
            size: 36,
            active: _utilitiesOpen,
            onTap: () => setState(() => _utilitiesOpen = !_utilitiesOpen),
          ),
        ),
        const SizedBox(width: 6),
        NotesThemePicker(
          settings: widget.settingsStore.settings,
          tokens: tokens,
          orbSize: 36,
          onChanged: (next) => widget.settingsStore.update(next),
        ),
        const SizedBox(width: 6),
        Semantics(
          identifier: 'btn-dashboard-settings',
          button: true,
          child: SlopOrbButton(
            tokens: tokens,
            icon: Icons.settings_outlined,
            tooltip: 'Settings & Studio',
            size: 36,
            onTap: () => _openSettings(tokens),
          ),
        ),
      ],
    );

    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: compact ? 26 : 999,
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 12 : 16,
        vertical: 8,
      ),
      child: compact
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(child: leftCluster),
                    rightOrbs,
                  ],
                ),
                const SizedBox(height: 8),
                searchCapsule,
              ],
            )
          : Row(
              children: <Widget>[
                leftCluster,
                const SizedBox(width: 16),
                Expanded(child: Center(child: searchCapsule)),
                const SizedBox(width: 16),
                rightOrbs,
              ],
            ),
    );
  }

  void _closeUtilities() {
    if (_utilitiesOpen) setState(() => _utilitiesOpen = false);
  }

  Widget _buildUtilitiesMenu(SlopTokens tokens, int trashCount) {
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 28,
      padding: const EdgeInsets.all(10),
      child: SizedBox(
        width: 288,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: _utilityTile(
                    tokens,
                    icon: Icons.upload_outlined,
                    title: 'Import',
                    subtitle: 'OneNote, PDF, Office',
                    accent: true,
                    onTap: () {
                      _closeUtilities();
                      widget.onImportDocument();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _utilityTile(
                    tokens,
                    icon: Icons.cloud_outlined,
                    title: 'Backup',
                    subtitle: 'Restore or export',
                    onTap: () {
                      _closeUtilities();
                      _openBackupRestore(tokens);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: _utilityTile(
                    tokens,
                    icon: Icons.sell_outlined,
                    title: 'Find tags',
                    subtitle: 'Across every page',
                    onTap: () {
                      _closeUtilities();
                      _openFindTags(tokens);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _utilityTile(
                    tokens,
                    icon: Icons.language_outlined,
                    title: 'Web clipper',
                    subtitle: 'Save a page as PDF',
                    onTap: () {
                      _closeUtilities();
                      _openWebClipper(tokens);
                    },
                  ),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Divider(color: tokens.glassBorder, height: 1),
            ),
            Material(
              color: Colors.transparent,
              child: InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () {
                  _closeUtilities();
                  widget.onOpenLibrary('trash');
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 7,
                  ),
                  child: Row(
                    children: <Widget>[
                      Container(
                        width: 28,
                        height: 28,
                        decoration: BoxDecoration(
                          color: tokens.surfaceSoft,
                          shape: BoxShape.circle,
                          border: Border.all(color: tokens.glassBorder),
                        ),
                        child: Icon(
                          Icons.delete_outline,
                          size: 14,
                          color: tokens.textMuted,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Recycle Bin',
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (trashCount > 0)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.accentSoft,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            '$trashCount',
                            style: TextStyle(
                              color: tokens.accent,
                              fontSize: 10.5,
                              fontFamily: tokens.monoFontFamily,
                              fontWeight: FontWeight.w700,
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
    );
  }

  Widget _utilityTile(
    SlopTokens tokens, {
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
    bool accent = false,
  }) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(11),
          decoration: BoxDecoration(
            color: tokens.surfaceSoft,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: tokens.glassBorder),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: tokens.glassOrb,
                  shape: BoxShape.circle,
                  border: Border.all(color: tokens.glassBorder),
                ),
                child: Icon(
                  icon,
                  size: 16,
                  color: accent ? tokens.accent : tokens.textMuted,
                ),
              ),
              const SizedBox(height: 10),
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
              const SizedBox(height: 2),
              Text(
                subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: tokens.textSubtle, fontSize: 10.5),
              ),
            ],
          ),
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
    showWebClipperModal(
      context: context,
      tokens: tokens,
      workspace: widget.workspace,
      settingsStore: widget.settingsStore,
      onOpenPage: widget.onOpenPage,
    );
  }

  Widget _buildEmptyStudio(SlopTokens tokens, double width) {
    // Website: `lg-surface` card, py-16 / sm:py-24, gap-6, lg-orb BookOpen.
    return SlopGlassCard(
      tokens: tokens,
      borderRadius: 32,
      padding: EdgeInsets.symmetric(
        horizontal: 24,
        vertical: width >= 640 ? 96 : 64,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.import_contacts_outlined,
            size: 56,
            iconColor: tokens.accent,
            onTap: null,
          ),
          const SizedBox(height: 24),
          Text(
            'Your quiet studio awaits',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: tokens.text,
              fontSize: 30,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
              letterSpacing: -0.4,
            ),
          ),
          const SizedBox(height: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 448),
            child: Text(
              'Start with a structured notebook, sketch an instant quick note, or import your OneNote & PDF decks.',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 14,
                height: 1.625,
              ),
            ),
          ),
          const SizedBox(height: 28),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 12,
            runSpacing: 12,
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
                iconColor: tokens.accent,
                onPressed: () => unawaited(_createQuickNote()),
              ),
              SlopGlassButton(
                tokens: tokens,
                label: 'Import OneNote / PDF',
                icon: Icons.upload_outlined,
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
    if (hour < 5 || hour >= 23) return 'Working late.';
    if (hour < 12) return 'Good morning.';
    if (hour < 18) return 'Good afternoon.';
    return 'Good evening.';
  }

  Widget _buildHeaderRow(
    SlopTokens tokens,
    String dateLabel,
    int nbCount,
    int pgCount,
    int openTodoCount,
    double width,
  ) {
    final h1Size = width >= 640 ? 50.0 : 40.0;
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.end,
      spacing: 16,
      runSpacing: 14,
      children: <Widget>[
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text.rich(
              TextSpan(
                children: <InlineSpan>[
                  TextSpan(
                    text: '${_timeGreeting()} ',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  TextSpan(
                    text: dateLabel,
                    style: TextStyle(
                      color: tokens.textMuted,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w400,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Notebooks',
              style: TextStyle(
                color: tokens.text,
                fontSize: h1Size,
                height: 1.05,
                fontWeight: FontWeight.w500,
                fontFamily: tokens.serifFamily,
                letterSpacing: -0.9,
              ),
            ),
            const SizedBox(height: 3),
            SizedBox(
              width: h1Size * 4.5,
              child: InkUnderline(color: tokens.accent, height: 13),
            ),
            const SizedBox(height: 6),
            Semantics(
              identifier: 'dashboard-summary-line',
              child: Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Text(
                    '$nbCount ${nbCount == 1 ? 'notebook' : 'notebooks'}, $pgCount ${pgCount == 1 ? 'page' : 'pages'}',
                    style: TextStyle(
                      color: tokens.textMuted,
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  if (openTodoCount > 0) ...<Widget>[
                    Text(
                      ', ',
                      style: TextStyle(color: tokens.textMuted, fontSize: 12),
                    ),
                    GestureDetector(
                      onTap: () => _openTodos(tokens),
                      child: Text(
                        '$openTodoCount open to-do${openTodoCount == 1 ? '' : 's'}',
                        style: TextStyle(
                          color: tokens.accent,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
        Wrap(
          spacing: 10,
          runSpacing: 8,
          children: <Widget>[
            Semantics(
              identifier: 'btn-new-notebook-open',
              button: true,
              child: SlopGlassButton(
                tokens: tokens,
                label: 'New Notebook',
                icon: Icons.add,
                onPressed: _promptNewNotebook,
              ),
            ),
            Semantics(
              identifier: 'btn-quick-note',
              button: true,
              child: SlopGlassButton(
                tokens: tokens,
                label: 'Quick Note',
                icon: Icons.add,
                primary: true,
                accentIconOrb: true,
                onPressed: () => unawaited(_createQuickNote()),
              ),
            ),
          ],
        ),
      ],
    );
  }

  String _pageExcerpt(NotePage? page) {
    if (page == null) return 'Create a notebook or quick note to begin.';
    final texts = page.textBoxes
        .map((b) => b.text.trim())
        .where((t) => t.isNotEmpty)
        .join(' · ');
    if (texts.isNotEmpty) {
      return texts.length <= 110 ? texts : '${texts.substring(0, 109)}…';
    }
    final ocr = page.ocrText.trim();
    if (ocr.isNotEmpty) {
      return ocr.length <= 110 ? ocr : '${ocr.substring(0, 109)}…';
    }
    if (page.printouts.isNotEmpty) {
      return 'Annotated document: ${page.printouts.last.fileName}';
    }
    if (page.strokeCount > 0) {
      return '${page.strokeCount} handwritten ${page.strokeCount == 1 ? 'stroke' : 'strokes'} on ${page.paperTemplate.name} paper.';
    }
    return 'Blank ${page.paperTemplate.name} sheet ready for notes or printouts.';
  }

  Widget _buildResumeCard(
    SlopTokens tokens,
    NotePage? page,
    NoteNotebook? nb,
    NoteSection? sec, {
    required bool isWide,
  }) {
    final nbColor = hexToColor(nb?.colorHex ?? '#D97757');
    final previewStage = Container(
      height: isWide ? 216 : 172,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: tokens.matBg,
        borderRadius: BorderRadius.circular(22),
      ),
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned(
            left: 8,
            right: -2,
            top: 8,
            bottom: -4,
            child: Transform.rotate(
              angle: -0.06,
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
            left: -4,
            right: 6,
            top: 4,
            bottom: 2,
            child: Transform.rotate(
              angle: 0.045,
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
            child: Transform.rotate(
              angle: -0.015,
              child: SlopPageThumbnail(
                tokens: tokens,
                page: page,
                workspace: widget.workspace,
                previewStore: widget.previewStore,
                framed: false,
                showPrintoutBadge: false,
                borderRadius: 14,
                onTap: page != null ? () => widget.onOpenPage(page) : null,
              ),
            ),
          ),
        ],
      ),
    );

    final details = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text.rich(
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
                        text: '  edited ${_relativeTime(page.updatedAtMs).toLowerCase()}',
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12,
                        ),
                      ),
                  ],
                ),
              ),
            ),
            if (page != null && page.hasPrintouts)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: tokens.surfaceSoft,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: tokens.glassBorder),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(
                      Icons.description_outlined,
                      size: 11,
                      color: tokens.accent,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      'PDF',
                      style: TextStyle(
                        color: tokens.textMuted,
                        fontSize: 10,
                        fontFamily: tokens.monoFontFamily,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        const SizedBox(height: 10),
        if (nb != null) ...<Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 9,
                height: 9,
                decoration: BoxDecoration(
                  color: nbColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${nb.title}  /  ${sec?.title ?? 'General'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
        ],
        Text(
          page?.title ?? 'No pages yet',
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: tokens.text,
            fontSize: isWide ? 26 : 22,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
            letterSpacing: -0.3,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          _pageExcerpt(page),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: tokens.textMuted,
            fontSize: 12.5,
            height: 1.45,
          ),
        ),
        const SizedBox(height: 18),
        Wrap(
          spacing: 10,
          runSpacing: 8,
          children: <Widget>[
            SlopGlassButton(
              tokens: tokens,
              label: 'Resume Page',
              icon: Icons.north_east,
              primary: true,
              onPressed: page != null ? () => widget.onOpenPage(page) : null,
            ),
            SlopGlassButton(
              tokens: tokens,
              label: 'New Page',
              icon: Icons.add,
              onPressed: () => unawaited(_createPageInContext(page)),
            ),
          ],
        ),
      ],
    );

    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(32),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: nbColor.withValues(alpha: tokens.isDark ? 0.22 : 0.14),
            blurRadius: 42,
            spreadRadius: -6,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: SlopFolio(
        tokens: tokens,
        spineColor: nbColor,
        spineWidth: 7.5,
        borderRadius: 32,
        padding: const EdgeInsets.all(14),
        child: isWide
            ? Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  Expanded(flex: 6, child: previewStage),
                  const SizedBox(width: 20),
                  Expanded(
                    flex: 6,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: details,
                    ),
                  ),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  previewStage,
                  const SizedBox(height: 16),
                  details,
                ],
              ),
      ),
    );
  }

  Widget _buildStudioRhythmCard(
    SlopTokens tokens,
    int openTodoCount,
    int pageCount,
    int trashCount, {
    required bool twoColLinks,
  }) {
    final spark = widget.workspace.sparkline14Days;
    final edits7 = widget.workspace.editsLast7Days;
    final examLabel = _examCountdownLabel();

    final links = <Widget>[
      _rhythmRow(
        tokens,
        icon: Icons.check_box_outlined,
        label: 'Open To-dos',
        badge: '$openTodoCount',
        accentIcon: true,
        onTap: () => _openTodos(tokens),
      ),
      _rhythmRow(
        tokens,
        icon: Icons.upload_outlined,
        label: 'Import OneNote / PDF',
        onTap: widget.onImportDocument,
      ),
      _rhythmRow(
        tokens,
        icon: Icons.language_outlined,
        label: 'Web Clipper',
        onTap: () => _openWebClipper(tokens),
      ),
      _rhythmRow(
        tokens,
        icon: Icons.folder_outlined,
        label: 'Browse Full Library',
        badge: '$pageCount',
        onTap: () => widget.onOpenLibrary('all'),
      ),
      _rhythmRow(
        tokens,
        icon: Icons.delete_outline,
        label: 'Recycle Bin',
        badge: '$trashCount',
        onTap: () => widget.onOpenLibrary('trash'),
      ),
      if (widget.onOpenMigration != null)
        _rhythmRow(
          tokens,
          icon: Icons.cloud_sync_outlined,
          label: 'Migrate / Cloud Sync',
          onTap: widget.onOpenMigration!,
        ),
    ];

    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 32,
      padding: const EdgeInsets.all(20),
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
                    fontSize: 20,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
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
          const SizedBox(height: 10),
          InkTrail(
            tokens: tokens,
            height: 52,
            days: _buildInkTrailDays(spark),
          ),
          const SizedBox(height: 12),
          if (examLabel != null) ...<Widget>[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.accentSoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                children: <Widget>[
                  Icon(
                    Icons.event_available_outlined,
                    size: 15,
                    color: tokens.accent,
                  ),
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
            const SizedBox(height: 10),
          ],
          Divider(color: tokens.glassBorder, height: 1),
          const SizedBox(height: 8),
          if (twoColLinks)
            LayoutBuilder(
              builder: (context, constraints) {
                final colW = (constraints.maxWidth - 12) / 2;
                return Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  children: <Widget>[
                    for (final row in links) SizedBox(width: colW, child: row),
                  ],
                );
              },
            )
          else
            Column(children: links),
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
    bool accentIcon = false,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
        child: Row(
          children: <Widget>[
            Container(
              width: 26,
              height: 26,
              decoration: BoxDecoration(
                color: accentIcon ? tokens.accentSoft : tokens.surfaceSoft,
                shape: BoxShape.circle,
              ),
              child: Icon(
                icon,
                size: 13.5,
                color: accentIcon ? tokens.accent : tokens.textMuted,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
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
                  color: tokens.surfaceSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  badge,
                  style: TextStyle(
                    color: tokens.textMuted,
                    fontSize: 10.5,
                    fontFamily: tokens.monoFontFamily,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              )
            else
              Icon(Icons.north_east, size: 13.5, color: tokens.textSubtle),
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

    final filterPills = SingleChildScrollView(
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
    );

    final sortAndView = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        SlopGlassPill(
          tokens: tokens,
          strong: false,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
          child: DropdownButton<String>(
            value: _sortBy,
            underline: const SizedBox.shrink(),
            isDense: true,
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
        SlopGlassPill(
          tokens: tokens,
          strong: false,
          padding: const EdgeInsets.all(3),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Semantics(
                identifier: 'btn-dashboard-grid-view',
                button: true,
                child: SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.grid_view,
                  tooltip: 'Grid view',
                  size: 28,
                  active: _gridView,
                  onTap: () => setState(() => _gridView = true),
                ),
              ),
              const SizedBox(width: 4),
              Semantics(
                identifier: 'btn-dashboard-list-view',
                button: true,
                child: SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.view_list,
                  tooltip: 'List view',
                  size: 28,
                  active: !_gridView,
                  onTap: () => setState(() => _gridView = false),
                ),
              ),
            ],
          ),
        ),
      ],
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 560) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              filterPills,
              const SizedBox(height: 10),
              Align(alignment: Alignment.centerRight, child: sortAndView),
            ],
          );
        }
        return Row(
          children: <Widget>[
            Expanded(child: filterPills),
            const SizedBox(width: 12),
            sortAndView,
          ],
        );
      },
    );
  }

  Widget _buildNotebooksSection(
    SlopTokens tokens,
    List<NoteNotebook> notebooks,
    int columns,
  ) {
    if (notebooks.isEmpty) {
      return SlopGlassSurface(
        tokens: tokens,
        borderRadius: 28,
        padding: const EdgeInsets.all(28),
        child: Column(
          children: <Widget>[
            Text(
              'No notebooks in this view',
              style: TextStyle(
                color: tokens.text,
                fontSize: 17,
                fontWeight: FontWeight.w500,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 10),
            SlopGlassButton(
              tokens: tokens,
              label: 'Show all notebooks',
              onPressed: () => setState(() {
                _favouritesOnly = false;
                _folderFilter = null;
              }),
            ),
          ],
        ),
      );
    }

    if (!_gridView) {
      return SlopGlassSurface(
        tokens: tokens,
        borderRadius: 28,
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Column(
          children: <Widget>[
            for (var i = 0; i < notebooks.length; i++) ...<Widget>[
              if (i > 0) Divider(color: tokens.glassBorder, height: 1),
              _buildNotebookListRow(tokens, notebooks[i]),
            ],
          ],
        ),
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        const spacing = 18.0;
        final cardW =
            (constraints.maxWidth - spacing * (columns - 1)) / columns;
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

  Widget _buildNotebookListRow(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final lastPage = widget.workspace.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    final folder = (nb.folder ?? '').trim();

    return Semantics(
      identifier: 'notebook-card-${nb.id}',
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: () {
            if (lastPage != null && !lastPage.isDeleted) {
              widget.onOpenPage(lastPage);
            } else {
              widget.onOpenNotebook(nb);
            }
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            child: LayoutBuilder(
              builder: (context, constraints) {
                final wide = constraints.maxWidth >= 620;
                return Row(
                  children: <Widget>[
                    Container(
                      width: 6,
                      height: 20,
                      decoration: BoxDecoration(
                        color: nbColor,
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: nbColor,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        nb.badgeText,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Row(
                        children: <Widget>[
                          Flexible(
                            child: Text(
                              nb.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 16.5,
                                fontWeight: FontWeight.w500,
                                fontFamily: tokens.serifFamily,
                              ),
                            ),
                          ),
                          if (folder.isNotEmpty && wide) ...<Widget>[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: tokens.surfaceSoft,
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                folder,
                                style: TextStyle(
                                  color: tokens.textMuted,
                                  fontSize: 10.5,
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (wide) ...<Widget>[
                      const SizedBox(width: 10),
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 180),
                        child: Text(
                          lastPage != null
                              ? 'Latest: ${lastPage.title}'
                              : 'Empty notebook',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 12,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(width: 12),
                    Text(
                      '${sections.length}s · ${pages.length}p',
                      style: TextStyle(
                        color: tokens.textMuted,
                        fontSize: 11.5,
                        fontFamily: tokens.monoFontFamily,
                      ),
                    ),
                    if (wide) ...<Widget>[
                      const SizedBox(width: 10),
                      Text(
                        _relativeTime(nb.updatedAtMs),
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 11.5,
                        ),
                      ),
                    ],
                    const SizedBox(width: 8),
                    SlopOrbButton(
                      tokens: tokens,
                      icon: nb.isFavourite ? Icons.star : Icons.star_border,
                      tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
                      size: 30,
                      active: nb.isFavourite,
                      onTap: () =>
                          widget.workspace.toggleFavouriteNotebook(nb.id),
                    ),
                    const SizedBox(width: 6),
                    SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.north_east,
                      tooltip: 'Open notebook',
                      size: 30,
                      onTap: () {
                        if (lastPage != null && !lastPage.isDeleted) {
                          widget.onOpenPage(lastPage);
                        } else {
                          widget.onOpenNotebook(nb);
                        }
                      },
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildNotebookCard(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final candidateLast = widget.workspace.pageById(nb.lastPageId);
    final lastPage = (candidateLast != null && !candidateLast.isDeleted)
        ? candidateLast
        : (pages.isNotEmpty ? pages.first : null);
    final folder = (nb.folder ?? '').trim();

    final pageEdgeCount = pages.length <= 1
        ? 0
        : math.min(5, (math.log(pages.length) / math.ln2).ceil());

    final tabs = <SlopFolioSectionTab>[
      for (final sec in sections.take(6))
        SlopFolioSectionTab(
          label: sec.title,
          color: hexToColor(sec.colorHex.isNotEmpty ? sec.colorHex : nb.colorHex),
          onTap: () {
            final secPages = widget.workspace.pagesForSection(sec.id);
            if (secPages.isNotEmpty) {
              widget.onOpenPage(secPages.first);
            } else {
              widget.onOpenNotebook(nb);
            }
          },
        ),
    ];

    return Semantics(
      identifier: 'notebook-card-${nb.id}',
      child: SlopFolio(
        tokens: tokens,
        spineColor: nbColor,
        spineWidth: 7,
        borderRadius: 28,
        padding: const EdgeInsets.all(14),
        sectionTabs: tabs,
        onTap: () {
          if (lastPage != null) {
            widget.onOpenPage(lastPage);
          } else {
            widget.onOpenNotebook(nb);
          }
        },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Tooltip(
                  message: 'Change cover colour',
                  child: GestureDetector(
                    onTap: () => _promptNotebookColor(nb),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: nbColor,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        nb.badgeText,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.4,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                if (folder.isNotEmpty)
                  Flexible(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 2.5,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSoft,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        folder,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: tokens.textMuted, fontSize: 10.5),
                      ),
                    ),
                  )
                else
                  const Spacer(),
                if (folder.isNotEmpty) const Spacer(),
                SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.edit_outlined,
                  tooltip: 'Rename notebook',
                  size: 28,
                  onTap: () => _promptRenameNotebook(nb),
                ),
                const SizedBox(width: 4),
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
                  icon: Icons.delete_outline,
                  tooltip: 'Move to Recycle Bin',
                  size: 28,
                  onTap: () => widget.workspace.deleteNotebook(nb.id),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
              decoration: BoxDecoration(
                color: tokens.matBg,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Column(
                children: <Widget>[
                  for (var e = 0; e < pageEdgeCount; e++)
                    Container(
                      height: 4,
                      margin: EdgeInsets.fromLTRB(
                        (pageEdgeCount - e) * 4.0,
                        0,
                        (pageEdgeCount - e) * 4.0,
                        2,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceRaised,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: tokens.glassBorder),
                      ),
                    ),
                  SizedBox(
                    height: 120,
                    width: double.infinity,
                    child: SlopPageThumbnail(
                      tokens: tokens,
                      page: lastPage,
                      workspace: widget.workspace,
                      previewStore: widget.previewStore,
                      borderRadius: 14,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text(
              nb.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: tokens.text,
                fontSize: 18.5,
                fontWeight: FontWeight.w500,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 3),
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    '${sections.length} ${sections.length == 1 ? 'section' : 'sections'} · ${pages.length} ${pages.length == 1 ? 'page' : 'pages'}',
                    style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                  ),
                ),
                Text(
                  _relativeTime(lastPage?.updatedAtMs ?? nb.updatedAtMs),
                  style: TextStyle(
                    color: tokens.textSubtle,
                    fontSize: 11,
                    fontFamily: tokens.monoFontFamily,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Divider(color: tokens.glassBorder, height: 1),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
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
                        vertical: 5,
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
                              color: hexToColor(
                                sec.colorHex.isNotEmpty
                                    ? sec.colorHex
                                    : nb.colorHex,
                              ),
                              shape: BoxShape.circle,
                            ),
                          ),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 96),
                            child: Text(
                              sec.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: tokens.textMuted,
                                fontSize: 11,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (sections.length > 3)
                  Text(
                    '+${sections.length - 3}',
                    style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                  ),
                InkWell(
                  borderRadius: BorderRadius.circular(999),
                  onTap: () async {
                    final sec = sections.isNotEmpty
                        ? sections.first
                        : await widget.workspace.createSection(nb.id, 'General');
                    final pg = await widget.workspace.createPage(
                      nb.id,
                      sec.id,
                      'Page ${pages.length + 1}',
                    );
                    widget.onOpenPage(pg);
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.accentSoft,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '+ Page',
                      style: TextStyle(
                        color: tokens.accent,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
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
    final nbColor = hexToColor(nb?.colorHex ?? '#D97757');

    return SlopFolio(
      tokens: tokens,
      spineColor: nbColor,
      spineWidth: 5,
      borderRadius: 24,
      padding: const EdgeInsets.all(12),
      onTap: () => widget.onOpenPage(pg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            height: 108,
            width: double.infinity,
            child: Stack(
              children: <Widget>[
                Positioned.fill(
                  child: Container(
                    padding: const EdgeInsets.all(5),
                    decoration: BoxDecoration(
                      color: tokens.matBg,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: SlopPageThumbnail(
                      tokens: tokens,
                      page: pg,
                      workspace: widget.workspace,
                      previewStore: widget.previewStore,
                      showPrintoutBadge: true,
                      borderRadius: 12,
                    ),
                  ),
                ),
                Positioned(
                  right: 6,
                  top: 6,
                  child: SlopOrbButton(
                    tokens: tokens,
                    icon: Icons.delete_outline,
                    tooltip: 'Move page to Recycle Bin',
                    size: 26,
                    onTap: () => widget.workspace.deletePage(pg.id),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  pg.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (!pg.hasPrintouts && pg.strokeCount > 0)
                Text(
                  '${pg.strokeCount}s',
                  style: TextStyle(
                    color: tokens.textSubtle,
                    fontSize: 10.5,
                    fontFamily: tokens.monoFontFamily,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 3),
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
                  '${nb?.title ?? ''} · ${sec?.title ?? ''}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                ),
              ),
              const SizedBox(width: 6),
              Text(
                _relativeTime(pg.updatedAtMs),
                style: TextStyle(color: tokens.textSubtle, fontSize: 10.5),
              ),
            ],
          ),
        ],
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
        final starter = pages.first;
        if (res.starterRuling != PaperTemplate.blank) {
          await widget.workspace.updatePageMeta(
            starter.id,
            (c) => c.copyWith(paperTemplate: res.starterRuling),
            recordEdit: false,
          );
        }
        widget.onOpenPage(widget.workspace.pageById(starter.id) ?? starter);
      }
    }
  }

  SlopTokens get tokensForModal => widget.tokens;

  Future<void> _promptRenameNotebook(NoteNotebook nb) async {
    final next = await showDialog<String>(
      context: context,
      barrierColor: widget.tokens.backdrop,
      builder: (ctx) => _DashboardRenameDialog(
        tokens: widget.tokens,
        initialTitle: nb.title,
      ),
    );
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
    if (widget.onQuickNote != null) {
      widget.onQuickNote!();
      return;
    }
    if (_quickNoteBusy) return;
    _quickNoteBusy = true;
    try {
      final s = widget.settingsStore.settings;
      var nb = widget.workspace.notebookById(s.quickNotesNotebookId);
      if (nb == null || nb.isDeleted) {
        nb = widget.workspace.activeNotebooks
            .cast<NoteNotebook?>()
            .firstWhere(
              (n) => n?.title.trim().toLowerCase() == 'quick notes',
              orElse: () => null,
            );
      }
      nb ??= await widget.workspace.createNotebook(
        'Quick Notes',
        colorHex: '#D97757',
      );
      if (s.quickNotesNotebookId != nb.id) {
        await widget.settingsStore.update(
          s.copyWith(quickNotesNotebookId: nb.id),
        );
      }
      final secs = widget.workspace.sectionsForNotebook(nb.id);
      final sec = secs.isNotEmpty
          ? secs.first
          : await widget.workspace.createSection(nb.id, 'Inbox');
      final now = DateTime.now();
      final hh = now.hour.toString().padLeft(2, '0');
      final mm = now.minute.toString().padLeft(2, '0');
      final pg = await widget.workspace.createPage(
        nb.id,
        sec.id,
        'Quick Note $hh:$mm',
      );
      widget.onOpenPage(pg);
    } finally {
      _quickNoteBusy = false;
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
}

class _DashboardRenameDialog extends StatefulWidget {
  const _DashboardRenameDialog({
    required this.tokens,
    required this.initialTitle,
  });

  final SlopTokens tokens;
  final String initialTitle;

  @override
  State<_DashboardRenameDialog> createState() => _DashboardRenameDialogState();
}

class _DashboardRenameDialogState extends State<_DashboardRenameDialog> {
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
            controller: _ctrl,
            autofocus: true,
            onSubmitted: (v) => Navigator.pop(context, v),
          ),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: <Widget>[
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(
                  'Cancel',
                  style: TextStyle(color: tokens.textMuted),
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton(
                onPressed: () => Navigator.pop(context, _ctrl.text),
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
    );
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
      final rawTags = pg.webExtra?['tags'];
      final tagText = rawTags is List
          ? rawTags.map((e) => e.toString()).join(' ')
          : '';
      final haystack = <String>[
        pg.title,
        nb?.title ?? '',
        sec?.title ?? '',
        tagText,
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
            'Search notebook titles, page titles, tags, handwriting OCR and printout text on this device.',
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
