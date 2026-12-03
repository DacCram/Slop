import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/services.dart';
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
import '../widgets/glass/glass.dart';
import '../widgets/new_notebook_modal.dart';
import '../widgets/notes_theme_picker.dart';
import '../widgets/page_thumbnail.dart';
import '../widgets/settings_studio_dialog.dart';
import '../widgets/todo_overlay.dart';
import '../widgets/web_clipper_modal.dart';

// "Ink on glass" dashboard layout constants. Chrome (top capsule, popovers,
// selectors) is liquid glass; content (page thumbnails, notebook covers) is
// opaque paper lying on the desk.
const double _kBarTop = 12;
const double _kBarHeight = 56;
const double _kSearchRowHeight = 44;
const double _kMaxContentWidth = 1440;
const double _kSectionGap = 48;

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

  static const Map<String, String> _sortLabels = <String, String>{
    'recent': 'Recent',
    'name': 'Name',
    'pages': 'Most pages',
  };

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
          if (_folderFilter != null && n.folder?.trim() != _folderFilter) {
            return false;
          }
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
              bottom: false,
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final width = constraints.maxWidth;
                  final compact = width < 640;
                  final hPad =
                      width >= 1024 ? 40.0 : (compact ? 16.0 : 32.0);
                  final contentWidth = math.max(
                    0.0,
                    math.min(width - hPad * 2, _kMaxContentWidth),
                  );
                  final sideInset =
                      math.max(hPad, (width - contentWidth) / 2);
                  final chromeHeight = compact
                      ? _kBarHeight + 8 + _kSearchRowHeight
                      : _kBarHeight;
                  final contentTop =
                      _kBarTop + chromeHeight + (compact ? 24.0 : 36.0);
                  final bottomInset = MediaQuery.paddingOf(context).bottom;

                  final content = Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      _buildHeader(
                        tokens,
                        dateLabel,
                        allNotebooks.length,
                        allPages.length,
                        openTodoCount,
                        contentWidth,
                      ),
                      SizedBox(height: compact ? 32 : 44),
                      if (allNotebooks.isEmpty)
                        _buildEmptyStudio(tokens, contentWidth)
                      else ...<Widget>[
                        _buildDeskRow(
                          tokens,
                          resumePage,
                          resumeNb,
                          resumeSec,
                          openTodoCount,
                          allPages.length,
                          trashCount,
                          contentWidth,
                        ),
                        const SizedBox(height: _kSectionGap + 8),
                        _buildFilterBar(
                          tokens,
                          folders,
                          narrow: contentWidth < 600,
                        ),
                        const SizedBox(height: 22),
                        _buildNotebooksSection(
                          tokens,
                          filteredNotebooks,
                          contentWidth,
                        ),
                        if (recentPages.isNotEmpty) ...<Widget>[
                          const SizedBox(height: _kSectionGap + 8),
                          _buildRecentHeader(tokens),
                          const SizedBox(height: 18),
                          _buildRecentPagesGrid(
                            tokens,
                            recentPages,
                            contentWidth,
                          ),
                        ],
                      ],
                    ],
                  );

                  return Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      SingleChildScrollView(
                        padding: EdgeInsets.fromLTRB(
                          sideInset,
                          contentTop,
                          sideInset,
                          56 + bottomInset,
                        ),
                        child: content,
                      ),
                      // Soft desk fade so content scrolling up under the
                      // floating glass capsule does not show a hard edge.
                      Positioned(
                        top: 0,
                        left: 0,
                        right: 0,
                        height: _kBarTop + _kBarHeight * 0.5,
                        child: IgnorePointer(
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: <Color>[
                                  tokens.deskTop,
                                  tokens.deskTop.withValues(alpha: 0),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                      Positioned(
                        top: _kBarTop,
                        left: sideInset,
                        right: sideInset,
                        child: _buildTopBar(
                          tokens,
                          shortcuts,
                          width,
                          compact: compact,
                        ),
                      ),
                      if (_utilitiesOpen) ...<Widget>[
                        Positioned.fill(
                          child: GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: _closeUtilities,
                            child: const SizedBox.expand(),
                          ),
                        ),
                        Positioned(
                          right: sideInset,
                          top: _kBarTop + _kBarHeight + 8,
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

  // ---------------------------------------------------------------------------
  // Shared bits
  // ---------------------------------------------------------------------------

  Widget _sectionTitle(SlopTokens tokens, String text, {double size = 24}) {
    return Text(
      text,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        color: tokens.text,
        fontSize: size,
        height: 1.15,
        fontWeight: FontWeight.w500,
        fontFamily: tokens.serifFamily,
        letterSpacing: -0.3,
      ),
    );
  }

  Widget _countBadge(SlopTokens tokens, int count, {bool accent = false}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1.5),
      decoration: BoxDecoration(
        color: accent ? tokens.accentSoft : tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        '$count',
        style: TextStyle(
          color: accent ? tokens.accent : tokens.textMuted,
          fontSize: 11,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  Widget _dot(Color color, {double size = 8}) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );
  }

  /// Rounded menu row used inside glass popovers: circular glyph, label,
  /// optional detail line and trailing widget; capsule highlight on hover.
  Widget _menuRow(
    SlopTokens tokens, {
    required IconData icon,
    required String label,
    String? detail,
    required VoidCallback onTap,
    bool accentIcon = false,
    bool danger = false,
    Widget? trailing,
  }) {
    final fg = danger ? tokens.error : tokens.text;
    return GlassPressable(
      onPressed: onTap,
      pressScale: 0.98,
      builder: (context, state) {
        final highlighted = state.hovered || state.pressed || state.focused;
        return Container(
          constraints: BoxConstraints(minHeight: detail == null ? 44 : 54),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
          decoration: BoxDecoration(
            color: highlighted ? tokens.surfaceSoftHover : Colors.transparent,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: danger
                      ? tokens.error.withValues(alpha: 0.10)
                      : (accentIcon ? tokens.accentSoft : tokens.surfaceSoft),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  icon,
                  size: 17,
                  color: danger
                      ? tokens.error
                      : (accentIcon ? tokens.accent : tokens.textMuted),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: fg,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (detail != null) ...<Widget>[
                      const SizedBox(height: 1),
                      Text(
                        detail,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 11.5,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (trailing != null) ...<Widget>[
                const SizedBox(width: 8),
                trailing,
                const SizedBox(width: 6),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _hairline(SlopTokens tokens, {double vertical = 6}) {
    return Padding(
      padding: EdgeInsets.symmetric(vertical: vertical, horizontal: 10),
      child: Container(height: 1, color: tokens.glassBorder),
    );
  }

  // ---------------------------------------------------------------------------
  // Top glass capsule
  // ---------------------------------------------------------------------------

  Widget _buildSyncPill(SlopTokens tokens, double width) {
    final isAuthenticated =
        widget.settingsStore.notesAuthToken.trim().isNotEmpty;
    final engine = widget.syncEngine;
    // Mid widths (640-759) share the bar with the inline search, so the
    // pill collapses to its dot there as well as on phones.
    final showText = width >= 760;

    if (!isAuthenticated) {
      return _syncPillShell(
        tokens,
        tokens.textSubtle,
        showText ? 'Sign in' : '',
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
    final dot = Container(
      width: 8,
      height: 8,
      decoration: BoxDecoration(
        color: dotColor,
        shape: BoxShape.circle,
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: dotColor.withValues(alpha: 0.35),
            blurRadius: 6,
          ),
        ],
      ),
    );
    if (label.isEmpty) {
      return GlassOrb(
        tokens: tokens,
        iconBuilder: (_, _) => dot,
        size: 32,
        variant: GlassOrbVariant.plain,
        tooltip: 'Cloud sync & backups',
        onPressed: onTap,
      );
    }
    return GlassCapsule(
      tokens: tokens,
      label: label,
      leading: dot,
      variant: GlassCapsuleVariant.ghost,
      background: tokens.surfaceSoft,
      foreground: tokens.textMuted,
      height: 30,
      fontSize: 12,
      tooltip: 'Cloud sync & backups',
      onPressed: onTap,
    );
  }

  Widget _buildSearchButton(
    SlopTokens tokens,
    OsShortcuts shortcuts, {
    required String hint,
    required bool showKbd,
    required bool standalone,
  }) {
    return Semantics(
      identifier: 'btn-dashboard-search',
      button: true,
      child: GlassPressable(
        onPressed: () => _openPalette(tokens),
        pressScale: 0.99,
        builder: (context, state) {
          final row = Row(
            children: <Widget>[
              Icon(Icons.search_rounded, size: 18, color: tokens.textMuted),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  hint,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: tokens.textMuted, fontSize: 13.5),
                ),
              ),
              if (showKbd)
                Container(
                  margin: const EdgeInsets.only(left: 8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.glassStrong,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Text(
                    shortcuts.format('Mod+K'),
                    style: TextStyle(
                      color: tokens.textSubtle,
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
            ],
          );
          if (standalone) {
            return GlassSurface(
              tokens: tokens,
              radius: 999,
              strong: true,
              height: _kSearchRowHeight,
              borderColor: state.focused ? tokens.accent : null,
              padding: const EdgeInsets.only(left: 16, right: 8),
              child: row,
            );
          }
          return Container(
            height: 40,
            padding: const EdgeInsets.only(left: 14, right: 6),
            decoration: BoxDecoration(
              color: state.hovered || state.pressed
                  ? tokens.surfaceSoftHover
                  : tokens.surfaceSoft,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: state.focused ? tokens.accent : tokens.glassBorder,
                width: state.focused ? 2 : 1,
              ),
            ),
            child: row,
          );
        },
      ),
    );
  }

  Widget _buildTopBar(
    SlopTokens tokens,
    OsShortcuts shortcuts,
    double width, {
    required bool compact,
  }) {
    final orbSize = compact ? 36.0 : 40.0;
    final orbGap = GlassMetrics.isTouchPlatform(context) ? 2.0 : 6.0;

    final brand = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (width >= 420 && (compact || width >= 760)) ...<Widget>[
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: tokens.accentSoft,
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.import_contacts_outlined,
              size: 16,
              color: tokens.accent,
            ),
          ),
          const SizedBox(width: 10),
        ],
        Flexible(
          child: Text(
            'SlopNotes',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: tokens.text,
              fontSize: 20,
              fontWeight: FontWeight.w600,
              fontFamily: tokens.serifFamily,
              letterSpacing: -0.3,
            ),
          ),
        ),
        const SizedBox(width: 8),
        _buildSyncPill(tokens, width),
      ],
    );

    final orbs = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Semantics(
          identifier: 'btn-open-library',
          button: true,
          child: GlassOrb(
            tokens: tokens,
            icon: Icons.folder_open_outlined,
            tooltip: 'Browse Library',
            size: orbSize,
            onPressed: () => widget.onOpenLibrary('all'),
          ),
        ),
        SizedBox(width: orbGap),
        Semantics(
          identifier: 'btn-dashboard-utilities',
          button: true,
          child: GlassOrb(
            tokens: tokens,
            icon: Icons.more_horiz_rounded,
            tooltip: 'Utilities menu',
            size: orbSize,
            active: _utilitiesOpen,
            onPressed: () => setState(() => _utilitiesOpen = !_utilitiesOpen),
          ),
        ),
        SizedBox(width: orbGap),
        NotesThemePicker(
          settings: widget.settingsStore.settings,
          tokens: tokens,
          orbSize: orbSize,
          onChanged: (next) => widget.settingsStore.update(next),
        ),
        SizedBox(width: orbGap),
        Semantics(
          identifier: 'btn-dashboard-settings',
          button: true,
          child: GlassOrb(
            tokens: tokens,
            icon: Icons.settings_outlined,
            tooltip: 'Settings & Studio',
            size: orbSize,
            onPressed: () => _openSettings(tokens),
          ),
        ),
      ],
    );

    if (compact) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          GlassSurface(
            tokens: tokens,
            radius: 999,
            strong: true,
            height: _kBarHeight,
            padding: const EdgeInsets.only(left: 14, right: 6),
            child: Row(
              children: <Widget>[
                Expanded(child: brand),
                orbs,
              ],
            ),
          ),
          const SizedBox(height: 8),
          _buildSearchButton(
            tokens,
            shortcuts,
            hint: 'Search notebooks, pages…',
            showKbd: false,
            standalone: true,
          ),
        ],
      );
    }

    return GlassSurface(
      tokens: tokens,
      radius: 999,
      strong: true,
      height: _kBarHeight,
      padding: const EdgeInsets.only(left: 12, right: 8),
      child: Row(
        children: <Widget>[
          brand,
          const SizedBox(width: 16),
          Expanded(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: _buildSearchButton(
                  tokens,
                  shortcuts,
                  hint: width < 840
                      ? 'Search notebooks…'
                      : 'Search notebooks, pages…',
                  showKbd: width >= 900,
                  standalone: false,
                ),
              ),
            ),
          ),
          const SizedBox(width: 16),
          orbs,
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Utilities popover
  // ---------------------------------------------------------------------------

  void _closeUtilities() {
    if (_utilitiesOpen) setState(() => _utilitiesOpen = false);
  }

  Widget _buildUtilitiesMenu(SlopTokens tokens, int trashCount) {
    return Focus(
      autofocus: true,
      onKeyEvent: (node, event) {
        if (event is KeyDownEvent &&
            event.logicalKey == LogicalKeyboardKey.escape) {
          _closeUtilities();
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: GlassPopover(
        tokens: tokens,
        width: 300,
        padding: const EdgeInsets.all(8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _menuRow(
              tokens,
              icon: Icons.upload_outlined,
              label: 'Import',
              detail: 'OneNote, PDF, Office',
              accentIcon: true,
              onTap: () {
                _closeUtilities();
                widget.onImportDocument();
              },
            ),
            _menuRow(
              tokens,
              icon: Icons.cloud_outlined,
              label: 'Backup',
              detail: 'Restore or export',
              onTap: () {
                _closeUtilities();
                _openBackupRestore(tokens);
              },
            ),
            _menuRow(
              tokens,
              icon: Icons.sell_outlined,
              label: 'Find tags',
              detail: 'Across every page',
              onTap: () {
                _closeUtilities();
                _openFindTags(tokens);
              },
            ),
            _menuRow(
              tokens,
              icon: Icons.language_outlined,
              label: 'Web clipper',
              detail: 'Save a page as PDF',
              onTap: () {
                _closeUtilities();
                _openWebClipper(tokens);
              },
            ),
            _hairline(tokens),
            _menuRow(
              tokens,
              icon: Icons.delete_outline,
              label: 'Recycle Bin',
              trailing: trashCount > 0
                  ? _countBadge(tokens, trashCount, accent: true)
                  : null,
              onTap: () {
                _closeUtilities();
                widget.onOpenLibrary('trash');
              },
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
            _sectionTitle(tokens, 'Backup & restore', size: 22),
            const SizedBox(height: 10),
            Text(
              'Notebooks and ink are saved locally on this device. A backup JSON can be imported from Settings & Studio; cloud backups need an account connection, which is not configured in this build.',
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 13.5,
                height: 1.5,
              ),
            ),
            const SizedBox(height: 20),
            Align(
              alignment: Alignment.centerRight,
              child: GlassCapsule(
                tokens: tokens,
                label: 'Open Settings & Studio',
                icon: Icons.tune_rounded,
                variant: GlassCapsuleVariant.primary,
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

  // ---------------------------------------------------------------------------
  // Title area
  // ---------------------------------------------------------------------------

  String _timeGreeting() {
    final hour = DateTime.now().hour;
    if (hour < 5 || hour >= 23) return 'Working late.';
    if (hour < 12) return 'Good morning.';
    if (hour < 18) return 'Good afternoon.';
    return 'Good evening.';
  }

  Widget _buildHeader(
    SlopTokens tokens,
    String dateLabel,
    int nbCount,
    int pgCount,
    int openTodoCount,
    double width,
  ) {
    final compact = width < 600;
    final h1Size = compact ? 44.0 : 58.0;
    final summaryStyle = TextStyle(
      color: tokens.textMuted,
      fontSize: 13,
      fontWeight: FontWeight.w500,
    );

    final titleBlock = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text.rich(
          TextSpan(
            children: <InlineSpan>[
              TextSpan(
                text: '${_timeGreeting()} ',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
              TextSpan(
                text: dateLabel,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 14,
                  fontWeight: FontWeight.w400,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        Text(
          'Notebooks',
          style: TextStyle(
            color: tokens.text,
            fontSize: h1Size,
            height: 1.02,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
            letterSpacing: -1.1,
          ),
        ),
        const SizedBox(height: 2),
        SizedBox(
          width: h1Size * 3.7,
          child: InkUnderline(color: tokens.accent, height: 12, animate: false),
        ),
        const SizedBox(height: 10),
        Semantics(
          identifier: 'dashboard-summary-line',
          child: Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Text(
                '$nbCount ${nbCount == 1 ? 'notebook' : 'notebooks'}, $pgCount ${pgCount == 1 ? 'page' : 'pages'}',
                style: summaryStyle,
              ),
              if (openTodoCount > 0) ...<Widget>[
                Text(', ', style: summaryStyle),
                GlassPressable(
                  onPressed: () => _openTodos(tokens),
                  pressScale: 1,
                  builder: (context, state) => Text(
                    '$openTodoCount open to-do${openTodoCount == 1 ? '' : 's'}',
                    style: summaryStyle.copyWith(
                      color: tokens.accent,
                      fontWeight: FontWeight.w600,
                      decoration: TextDecoration.underline,
                      decorationColor: tokens.accent.withValues(
                        alpha: state.hovered ? 1 : 0.4,
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );

    final actions = Wrap(
      spacing: 10,
      runSpacing: 10,
      children: <Widget>[
        Semantics(
          identifier: 'btn-new-notebook-open',
          button: true,
          child: GlassCapsule(
            tokens: tokens,
            label: 'New Notebook',
            icon: Icons.add_rounded,
            height: 44,
            fontSize: 14,
            onPressed: () => unawaited(_promptNewNotebook()),
          ),
        ),
        Semantics(
          identifier: 'btn-quick-note',
          button: true,
          child: GlassCapsule(
            tokens: tokens,
            label: 'Quick Note',
            icon: Icons.edit_outlined,
            variant: GlassCapsuleVariant.primary,
            height: 44,
            fontSize: 14,
            onPressed: () => unawaited(_createQuickNote()),
          ),
        ),
      ],
    );

    if (compact) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          titleBlock,
          const SizedBox(height: 22),
          actions,
        ],
      );
    }
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: <Widget>[
        Expanded(child: titleBlock),
        const SizedBox(width: 20),
        Padding(
          padding: const EdgeInsets.only(bottom: 2),
          child: actions,
        ),
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Empty studio
  // ---------------------------------------------------------------------------

  Widget _buildEmptyStudio(SlopTokens tokens, double width) {
    final roomy = width >= 600;
    return Padding(
      padding: EdgeInsets.symmetric(vertical: roomy ? 40 : 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          _buildEmptyEmblem(tokens),
          const SizedBox(height: 36),
          Text(
            'Your quiet studio awaits',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: tokens.text,
              fontSize: roomy ? 36 : 29,
              height: 1.1,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
              letterSpacing: -0.6,
            ),
          ),
          const SizedBox(height: 12),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: Text(
              'Start with a structured notebook, sketch an instant quick note, or import your OneNote & PDF decks.',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 14.5,
                height: 1.6,
              ),
            ),
          ),
          const SizedBox(height: 30),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 12,
            runSpacing: 12,
            children: <Widget>[
              GlassCapsule(
                tokens: tokens,
                label: 'Create Notebook',
                icon: Icons.add_rounded,
                variant: GlassCapsuleVariant.primary,
                height: 44,
                fontSize: 14,
                onPressed: () => unawaited(_promptNewNotebook()),
              ),
              GlassCapsule(
                tokens: tokens,
                label: 'Quick Note',
                icon: Icons.edit_outlined,
                iconColor: tokens.accent,
                height: 44,
                fontSize: 14,
                onPressed: () => unawaited(_createQuickNote()),
              ),
              GlassCapsule(
                tokens: tokens,
                label: 'Import OneNote / PDF',
                icon: Icons.upload_outlined,
                height: 44,
                fontSize: 14,
                onPressed: widget.onImportDocument,
              ),
            ],
          ),
        ],
      ),
    );
  }

  /// Two ruled sheets on the desk with an ink-blue pen orb: the empty
  /// studio's emblem (paper is content, so it stays opaque).
  Widget _buildEmptyEmblem(SlopTokens tokens) {
    return SizedBox(
      width: 230,
      height: 196,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: <Widget>[
          Positioned(
            left: 62,
            top: 18,
            child: Transform.rotate(
              angle: 0.10,
              child: RuledSheet(
                tokens: tokens,
                width: 128,
                height: 160,
                showMargin: false,
              ),
            ),
          ),
          Positioned(
            left: 36,
            top: 10,
            child: Transform.rotate(
              angle: -0.06,
              child: RuledSheet(tokens: tokens, width: 136, height: 170),
            ),
          ),
          Positioned(
            right: 34,
            bottom: 6,
            child: Container(
              width: 54,
              height: 54,
              decoration: BoxDecoration(
                color: tokens.accent,
                shape: BoxShape.circle,
                boxShadow: <BoxShadow>[
                  BoxShadow(
                    color: tokens.accent.withValues(alpha: 0.30),
                    blurRadius: 18,
                    offset: const Offset(0, 8),
                  ),
                ],
              ),
              child: Icon(Icons.edit_rounded, color: tokens.accentFg, size: 24),
            ),
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Continue writing + Your fortnight
  // ---------------------------------------------------------------------------

  Widget _buildDeskRow(
    SlopTokens tokens,
    NotePage? resumePage,
    NoteNotebook? resumeNb,
    NoteSection? resumeSec,
    int openTodoCount,
    int pageCount,
    int trashCount,
    double contentWidth,
  ) {
    if (contentWidth >= 900) {
      const gap = 56.0;
      final heroWidth = (contentWidth - gap) * 7 / 12;
      final sideWidth = contentWidth - gap - heroWidth;
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: heroWidth,
            child: _buildContinueWriting(
              tokens,
              resumePage,
              resumeNb,
              resumeSec,
              width: heroWidth,
            ),
          ),
          const SizedBox(width: gap),
          SizedBox(
            width: sideWidth,
            child: _buildFortnight(
              tokens,
              openTodoCount,
              pageCount,
              trashCount,
            ),
          ),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _buildContinueWriting(
          tokens,
          resumePage,
          resumeNb,
          resumeSec,
          width: contentWidth,
        ),
        const SizedBox(height: _kSectionGap),
        _buildFortnight(tokens, openTodoCount, pageCount, trashCount),
      ],
    );
  }

  String _pageExcerpt(NotePage? page) {
    if (page == null) return 'Create a notebook or quick note to begin.';
    final texts = page.textBoxes
        .map((b) => b.text.trim())
        .where((t) => t.isNotEmpty)
        .join('  ');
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

  /// The last page lying on the desk: a large opaque thumbnail with a sheet
  /// peeking out underneath and a ribbon bookmark in the notebook colour.
  Widget _buildHeroStage(
    SlopTokens tokens,
    NotePage? page,
    Color nbColor, {
    required double height,
  }) {
    return SizedBox(
      height: height,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned(
            left: 12,
            right: -8,
            top: 10,
            bottom: -6,
            child: Transform.rotate(
              angle: 0.035,
              child: Container(
                decoration: BoxDecoration(
                  color: tokens.surfaceRaised,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: tokens.glassBorder),
                ),
              ),
            ),
          ),
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                boxShadow: <BoxShadow>[
                  BoxShadow(
                    color: tokens.glassShadow,
                    blurRadius: 30,
                    offset: const Offset(0, 14),
                  ),
                  BoxShadow(
                    color: nbColor.withValues(
                      alpha: tokens.isDark ? 0.18 : 0.10,
                    ),
                    blurRadius: 40,
                    spreadRadius: -8,
                    offset: const Offset(0, 18),
                  ),
                ],
              ),
              child: SlopPageThumbnail(
                tokens: tokens,
                page: page,
                workspace: widget.workspace,
                previewStore: widget.previewStore,
                framed: false,
                showPrintoutBadge: false,
                borderRadius: 18,
                onTap: page != null ? () => widget.onOpenPage(page) : null,
              ),
            ),
          ),
          Positioned(
            top: -5,
            right: 26,
            child: IgnorePointer(
              child: Container(
                width: 14,
                height: 38,
                decoration: BoxDecoration(
                  color: nbColor,
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(3),
                    bottom: Radius.circular(7),
                  ),
                  boxShadow: <BoxShadow>[
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.16),
                      blurRadius: 6,
                      offset: const Offset(0, 3),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildContinueWriting(
    SlopTokens tokens,
    NotePage? page,
    NoteNotebook? nb,
    NoteSection? sec, {
    required double width,
  }) {
    final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');
    final stacked = width < 480;
    final stage = _buildHeroStage(
      tokens,
      page,
      nbColor,
      height: stacked ? 196 : 236,
    );

    final details = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text.rich(
          TextSpan(
            children: <InlineSpan>[
              TextSpan(
                text: 'On your desk',
                style: TextStyle(
                  color: tokens.accent,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (page != null)
                TextSpan(
                  text:
                      ', edited ${_relativeTime(page.updatedAtMs).toLowerCase()}',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 13),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        if (nb != null) ...<Widget>[
          Row(
            children: <Widget>[
              _dot(nbColor, size: 9),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  '${nb.title} / ${sec?.title ?? 'General'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.textMuted,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (page != null && page.hasPrintouts) ...<Widget>[
                const SizedBox(width: 8),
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
                    'PDF',
                    style: TextStyle(
                      color: tokens.accent,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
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
            fontSize: stacked ? 26 : 30,
            height: 1.12,
            fontWeight: FontWeight.w500,
            fontFamily: tokens.serifFamily,
            letterSpacing: -0.4,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          _pageExcerpt(page),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: tokens.textMuted,
            fontSize: 13.5,
            height: 1.5,
          ),
        ),
        const SizedBox(height: 22),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: <Widget>[
            GlassCapsule(
              tokens: tokens,
              label: 'Resume Page',
              icon: Icons.north_east_rounded,
              variant: GlassCapsuleVariant.primary,
              height: 44,
              fontSize: 14,
              onPressed: page != null ? () => widget.onOpenPage(page) : null,
            ),
            GlassCapsule(
              tokens: tokens,
              label: 'New Page',
              icon: Icons.add_rounded,
              height: 44,
              fontSize: 14,
              onPressed: () => unawaited(_createPageInContext(page)),
            ),
          ],
        ),
      ],
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _sectionTitle(tokens, 'Continue writing'),
        const SizedBox(height: 20),
        if (stacked) ...<Widget>[
          stage,
          const SizedBox(height: 26),
          details,
        ] else
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              SizedBox(width: math.min(360.0, width * 0.47), child: stage),
              const SizedBox(width: 32),
              Expanded(child: details),
            ],
          ),
      ],
    );
  }

  Widget _buildFortnight(
    SlopTokens tokens,
    int openTodoCount,
    int pageCount,
    int trashCount,
  ) {
    final spark = widget.workspace.sparkline14Days;
    final edits7 = widget.workspace.editsLast7Days;
    final examLabel = _examCountdownLabel();
    final days = _buildInkTrailDays(spark);
    final firstDay = DateTime.now().subtract(
      Duration(days: math.max(0, spark.length - 1)),
    );

    Widget link({
      required IconData icon,
      required String label,
      required VoidCallback onPressed,
      int? count,
      bool accent = false,
    }) {
      return GlassCapsule(
        tokens: tokens,
        label: label,
        icon: icon,
        iconColor: accent ? tokens.accent : tokens.textMuted,
        height: 38,
        fontSize: 13,
        trailing: count == null ? null : _countBadge(tokens, count),
        onPressed: onPressed,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(child: _sectionTitle(tokens, 'Your fortnight')),
            const SizedBox(width: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
              decoration: BoxDecoration(
                color: tokens.accentSoft,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                '$edits7 ${edits7 == 1 ? 'edit' : 'edits'} this week',
                style: TextStyle(
                  color: tokens.accent,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        InkTrail(tokens: tokens, height: 66, days: days),
        const SizedBox(height: 6),
        Row(
          children: <Widget>[
            Text(
              DateFormat('d MMM').format(firstDay),
              style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
            ),
            const Spacer(),
            Text(
              'Today',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        if (examLabel != null) ...<Widget>[
          const SizedBox(height: 16),
          Align(
            alignment: Alignment.centerLeft,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: tokens.accentSoft,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    Icons.event_available_outlined,
                    size: 16,
                    color: tokens.accent,
                  ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      examLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 22),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: <Widget>[
            link(
              icon: Icons.check_circle_outline_rounded,
              label: 'Open to-dos',
              count: openTodoCount,
              accent: true,
              onPressed: () => _openTodos(tokens),
            ),
            link(
              icon: Icons.upload_outlined,
              label: 'Import OneNote / PDF',
              onPressed: widget.onImportDocument,
            ),
            link(
              icon: Icons.language_outlined,
              label: 'Clip a web page',
              onPressed: () => _openWebClipper(tokens),
            ),
            link(
              icon: Icons.folder_open_outlined,
              label: 'Browse full library',
              count: pageCount,
              onPressed: () => widget.onOpenLibrary('all'),
            ),
            link(
              icon: Icons.delete_outline,
              label: 'Recycle Bin',
              count: trashCount,
              onPressed: () => widget.onOpenLibrary('trash'),
            ),
            if (widget.onOpenMigration != null)
              link(
                icon: Icons.cloud_sync_outlined,
                label: 'Migrate / cloud sync',
                onPressed: widget.onOpenMigration!,
              ),
          ],
        ),
      ],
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
        final subject =
            (name != null && name.isNotEmpty) ? name : '${nb.title} exam';
        bestLabel = days == 0
            ? '$subject is today'
            : '$subject in $days day${days == 1 ? '' : 's'}';
      }
    }
    return bestLabel;
  }

  // ---------------------------------------------------------------------------
  // Notebooks: filter, sort, grid/list
  // ---------------------------------------------------------------------------

  Future<void> _openSortMenu(BuildContext anchorContext) async {
    final tokens = widget.tokens;
    final chosen = await GlassPopover.show<String>(
      context: context,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorContext),
      width: 236,
      padding: const EdgeInsets.all(10),
      title: 'Sort notebooks by',
      builder: (ctx) => BeadSelector<String>(
        tokens: tokens,
        axis: Axis.vertical,
        thickness: 216,
        trackStyle: BeadTrackStyle.inset,
        fontSize: 13.5,
        options: <BeadOption<String>>[
          for (final entry in _sortLabels.entries)
            BeadOption<String>(value: entry.key, label: entry.value),
        ],
        selected: _sortBy,
        onSelected: (v) => Navigator.of(ctx).pop(v),
      ),
    );
    if (!mounted || chosen == null) return;
    setState(() => _sortBy = chosen);
  }

  Widget _buildFilterBar(
    SlopTokens tokens,
    List<String> folders, {
    required bool narrow,
  }) {
    final activeFilterKey =
        _favouritesOnly ? '__fav__' : (_folderFilter ?? '__all__');

    final filter = SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      child: BeadSelector<String>(
        tokens: tokens,
        thickness: 42,
        fontSize: 13.5,
        options: <BeadOption<String>>[
          const BeadOption<String>(value: '__all__', label: 'All'),
          const BeadOption<String>(
            value: '__fav__',
            label: 'Favourites',
            icon: Icons.star_outline_rounded,
          ),
          for (final folder in folders)
            BeadOption<String>(value: folder, label: folder),
        ],
        selected: activeFilterKey,
        iconSize: 16,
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

    const gridKey = ValueKey<String>('dashboard-view-grid');
    const listKey = ValueKey<String>('dashboard-view-list');
    final viewRail = GlassRail(
      tokens: tokens,
      axis: Axis.horizontal,
      padding: const EdgeInsets.all(4),
      spacing: 2,
      activeKey: _gridView ? gridKey : listKey,
      children: <Widget>[
        Semantics(
          key: gridKey,
          identifier: 'btn-dashboard-grid-view',
          button: true,
          child: GlassOrb(
            tokens: tokens,
            icon: Icons.grid_view_rounded,
            tooltip: 'Grid view',
            size: 34,
            variant: GlassOrbVariant.plain,
            active: _gridView,
            activeStyle: GlassOrbActiveStyle.tint,
            onPressed: () => setState(() => _gridView = true),
          ),
        ),
        Semantics(
          key: listKey,
          identifier: 'btn-dashboard-list-view',
          button: true,
          child: GlassOrb(
            tokens: tokens,
            icon: Icons.view_agenda_outlined,
            tooltip: 'List view',
            size: 34,
            variant: GlassOrbVariant.plain,
            active: !_gridView,
            activeStyle: GlassOrbActiveStyle.tint,
            onPressed: () => setState(() => _gridView = false),
          ),
        ),
      ],
    );

    final sortAndView = Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Builder(
          builder: (anchorContext) => GlassCapsule(
            tokens: tokens,
            label: _sortLabels[_sortBy] ?? 'Recent',
            icon: Icons.swap_vert_rounded,
            iconColor: tokens.textMuted,
            trailingIcon: Icons.expand_more_rounded,
            tooltip: 'Sort notebooks',
            height: 42,
            onPressed: () => unawaited(_openSortMenu(anchorContext)),
          ),
        ),
        const SizedBox(width: 8),
        viewRail,
      ],
    );

    if (narrow) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          filter,
          const SizedBox(height: 12),
          Align(alignment: Alignment.centerRight, child: sortAndView),
        ],
      );
    }
    return Row(
      children: <Widget>[
        Expanded(child: filter),
        const SizedBox(width: 16),
        sortAndView,
      ],
    );
  }

  Widget _buildNotebooksSection(
    SlopTokens tokens,
    List<NoteNotebook> notebooks,
    double contentWidth,
  ) {
    if (notebooks.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 36),
        child: Column(
          children: <Widget>[
            _sectionTitle(tokens, 'No notebooks in this view', size: 20),
            const SizedBox(height: 14),
            GlassCapsule(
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
      return DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(28),
          boxShadow: <BoxShadow>[
            BoxShadow(
              color: tokens.glassShadow,
              blurRadius: 28,
              offset: const Offset(0, 12),
            ),
          ],
        ),
        child: Material(
          color: tokens.paper,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(28),
            side: BorderSide(color: tokens.glassBorder),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(
              children: <Widget>[
                for (var i = 0; i < notebooks.length; i++) ...<Widget>[
                  if (i > 0)
                    Padding(
                      padding: const EdgeInsets.only(left: 70, right: 20),
                      child: Container(height: 1, color: tokens.glassBorder),
                    ),
                  _buildNotebookListRow(tokens, notebooks[i]),
                ],
              ],
            ),
          ),
        ),
      );
    }

    const spacing = 22.0;
    const minCover = 212.0;
    final columns =
        ((contentWidth + spacing) / (minCover + spacing)).floor().clamp(1, 5);
    final coverWidth = (contentWidth - spacing * (columns - 1)) / columns;
    return Wrap(
      spacing: spacing,
      runSpacing: spacing + 6,
      children: <Widget>[
        for (final nb in notebooks)
          SizedBox(
            width: coverWidth,
            child: _buildNotebookCover(tokens, nb, coverWidth),
          ),
      ],
    );
  }

  void _openNotebook(NoteNotebook nb, NotePage? lastPage) {
    if (lastPage != null && !lastPage.isDeleted) {
      widget.onOpenPage(lastPage);
    } else {
      widget.onOpenNotebook(nb);
    }
  }

  void _openSection(NoteNotebook nb, NoteSection sec) {
    final secPages = widget.workspace.pagesForSection(sec.id);
    if (secPages.isNotEmpty) {
      widget.onOpenPage(secPages.first);
    } else {
      widget.onOpenNotebook(nb);
    }
  }

  Future<void> _addPageToNotebook(
    NoteNotebook nb,
    List<NoteSection> sections,
    int pageCount,
  ) async {
    final sec = sections.isNotEmpty
        ? sections.first
        : await widget.workspace.createSection(nb.id, 'General');
    final pg = await widget.workspace.createPage(
      nb.id,
      sec.id,
      'Page ${pageCount + 1}',
    );
    widget.onOpenPage(pg);
  }

  Color _onColor(Color c) =>
      c.computeLuminance() > 0.55 ? const Color(0xFF1B1F27) : Colors.white;

  /// Circular course / initials badge in the cover colour. Tapping it opens
  /// the cover colour ring.
  Widget _coverBadge(
    SlopTokens tokens,
    NoteNotebook nb,
    Color color, {
    double size = 40,
  }) {
    return Builder(
      builder: (anchorContext) => GlassPressable(
        tooltip: 'Change cover colour',
        onPressed: () => unawaited(
          _promptNotebookColor(
            nb,
            anchor: GlassPopover.rectOf(anchorContext),
          ),
        ),
        builder: (context, state) => Container(
          width: size,
          height: size,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
            border: Border.all(
              color: state.focused
                  ? tokens.accent
                  : Colors.white.withValues(alpha: 0.35),
              width: state.focused ? 2 : 1.5,
            ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: color.withValues(alpha: state.hovered ? 0.45 : 0.30),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Padding(
            padding: EdgeInsets.all(size * 0.17),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                nb.badgeText,
                maxLines: 1,
                style: TextStyle(
                  color: _onColor(color),
                  fontSize: size * 0.34,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.2,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  String _countLabel(int sections, int pages) {
    final p = '$pages ${pages == 1 ? 'page' : 'pages'}';
    if (sections <= 1) return p;
    return '$p in $sections sections';
  }

  /// A notebook cover on the desk: opaque paper, cover-colour spine down the
  /// left edge, page edges peeking out to the right (more pages, more edges),
  /// a circular course badge, the latest page showing through a window.
  Widget _buildNotebookCover(
    SlopTokens tokens,
    NoteNotebook nb,
    double coverWidth,
  ) {
    final nbColor = hexToColor(nb.colorHex);
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final candidateLast = widget.workspace.pageById(nb.lastPageId);
    final lastPage = (candidateLast != null && !candidateLast.isDeleted)
        ? candidateLast
        : (pages.isNotEmpty ? pages.first : null);
    final folder = (nb.folder ?? '').trim();
    final edges = pages.length <= 1
        ? 0
        : math.min(3, (math.log(pages.length) / math.ln2).ceil());
    const spineWidth = 12.0;
    const radius = 22.0;
    const edgeStep = 3.5;
    final innerWidth = coverWidth - edges * edgeStep - spineWidth - 30;
    final thumbHeight = (innerWidth * 0.64).clamp(104.0, 176.0);

    final cover = DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadow,
            blurRadius: 22,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: Material(
        color: tokens.paper,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radius),
          side: BorderSide(color: tokens.glassBorder),
        ),
        child: InkWell(
          onTap: () => _openNotebook(nb, lastPage),
          child: Stack(
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  spineWidth + 14,
                  14,
                  14,
                  14,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        _coverBadge(tokens, nb, nbColor),
                        const SizedBox(width: 10),
                        Expanded(
                          child: folder.isEmpty
                              ? const SizedBox.shrink()
                              : Text(
                                  folder,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: tokens.textSubtle,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                        ),
                        GlassOrb(
                          tokens: tokens,
                          icon: nb.isFavourite
                              ? Icons.star_rounded
                              : Icons.star_outline_rounded,
                          tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
                          size: 32,
                          variant: GlassOrbVariant.plain,
                          active: nb.isFavourite,
                          activeStyle: GlassOrbActiveStyle.tint,
                          onPressed: () =>
                              widget.workspace.toggleFavouriteNotebook(nb.id),
                        ),
                        Builder(
                          builder: (anchorContext) => GlassOrb(
                            tokens: tokens,
                            icon: Icons.more_horiz_rounded,
                            tooltip: 'Notebook options',
                            size: 32,
                            variant: GlassOrbVariant.plain,
                            onPressed: () => unawaited(
                              _openNotebookMenu(anchorContext, nb),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      height: thumbHeight,
                      child: SlopPageThumbnail(
                        tokens: tokens,
                        page: lastPage,
                        workspace: widget.workspace,
                        previewStore: widget.previewStore,
                        borderRadius: 14,
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      nb.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 19,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                        fontFamily: tokens.serifFamily,
                        letterSpacing: -0.2,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            _countLabel(sections.length, pages.length),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          _relativeTime(
                            lastPage?.updatedAtMs ?? nb.updatedAtMs,
                          ),
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 11.5,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        for (final sec in sections.take(3))
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 150),
                            child: GlassCapsule(
                              tokens: tokens,
                              label: sec.title,
                              leading: _dot(
                                hexToColor(
                                  sec.colorHex.isNotEmpty
                                      ? sec.colorHex
                                      : nb.colorHex,
                                ),
                                size: 7,
                              ),
                              variant: GlassCapsuleVariant.ghost,
                              background: tokens.surfaceSoft,
                              foreground: tokens.textMuted,
                              height: 30,
                              fontSize: 12,
                              onPressed: () => _openSection(nb, sec),
                            ),
                          ),
                        if (sections.length > 3)
                          Text(
                            '+${sections.length - 3}',
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 12,
                            ),
                          ),
                        GlassCapsule(
                          tokens: tokens,
                          label: '+ Page',
                          variant: GlassCapsuleVariant.ghost,
                          background: tokens.accentSoft,
                          foreground: tokens.accent,
                          height: 30,
                          fontSize: 12,
                          onPressed: () => unawaited(
                            _addPageToNotebook(nb, sections, pages.length),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              Positioned(
                left: 0,
                top: 0,
                bottom: 0,
                width: spineWidth,
                child: IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.centerLeft,
                        end: Alignment.centerRight,
                        colors: <Color>[
                          Color.alphaBlend(
                            Colors.black.withValues(alpha: 0.10),
                            nbColor,
                          ),
                          nbColor,
                          Color.alphaBlend(
                            Colors.white.withValues(alpha: 0.22),
                            nbColor,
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
      ),
    );

    return Semantics(
      identifier: 'notebook-card-${nb.id}',
      child: Stack(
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
          Padding(
            padding: EdgeInsets.only(right: edges * edgeStep),
            child: cover,
          ),
        ],
      ),
    );
  }

  Future<void> _openNotebookMenu(
    BuildContext anchorContext,
    NoteNotebook nb,
  ) async {
    final tokens = widget.tokens;
    final anchor = GlassPopover.rectOf(anchorContext);
    final action = await GlassPopover.show<String>(
      context: context,
      tokens: tokens,
      anchorRect: anchor,
      width: 248,
      padding: const EdgeInsets.all(8),
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _menuRow(
            tokens,
            icon: Icons.edit_outlined,
            label: 'Rename notebook',
            onTap: () => Navigator.of(ctx).pop('rename'),
          ),
          _menuRow(
            tokens,
            icon: Icons.palette_outlined,
            label: 'Change cover colour',
            onTap: () => Navigator.of(ctx).pop('colour'),
          ),
          _menuRow(
            tokens,
            icon: nb.isFavourite
                ? Icons.star_rounded
                : Icons.star_outline_rounded,
            label: nb.isFavourite ? 'Unfavourite' : 'Favourite',
            onTap: () => Navigator.of(ctx).pop('favourite'),
          ),
          _hairline(tokens, vertical: 4),
          _menuRow(
            tokens,
            icon: Icons.delete_outline,
            label: 'Move to Recycle Bin',
            danger: true,
            onTap: () => Navigator.of(ctx).pop('delete'),
          ),
        ],
      ),
    );
    if (!mounted || action == null) return;
    switch (action) {
      case 'rename':
        await _promptRenameNotebook(nb);
      case 'colour':
        await _promptNotebookColor(nb, anchor: anchor);
      case 'favourite':
        await widget.workspace.toggleFavouriteNotebook(nb.id);
      case 'delete':
        await widget.workspace.deleteNotebook(nb.id);
    }
  }

  Widget _buildNotebookListRow(SlopTokens tokens, NoteNotebook nb) {
    final nbColor = hexToColor(nb.colorHex);
    final pages = widget.workspace.pagesForNotebook(nb.id);
    final sections = widget.workspace.sectionsForNotebook(nb.id);
    final lastPage = widget.workspace.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    final folder = (nb.folder ?? '').trim();

    return Semantics(
      identifier: 'notebook-card-${nb.id}',
      child: InkWell(
        onTap: () => _openNotebook(nb, lastPage),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 12, 10),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final wide = constraints.maxWidth >= 620;
              return Row(
                children: <Widget>[
                  Container(
                    width: 4,
                    height: 30,
                    decoration: BoxDecoration(
                      color: nbColor,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  const SizedBox(width: 10),
                  _coverBadge(tokens, nb, nbColor, size: 36),
                  const SizedBox(width: 12),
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
                              fontSize: 17,
                              fontWeight: FontWeight.w500,
                              fontFamily: tokens.serifFamily,
                            ),
                          ),
                        ),
                        if (folder.isNotEmpty && wide) ...<Widget>[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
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
                                fontSize: 11,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (wide) ...<Widget>[
                    const SizedBox(width: 12),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 200),
                      child: Text(
                        lastPage != null
                            ? 'Latest: ${lastPage.title}'
                            : 'Empty notebook',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 14),
                  Text(
                    wide
                        ? _countLabel(sections.length, pages.length)
                        : '${pages.length} ${pages.length == 1 ? 'page' : 'pages'}',
                    style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
                  ),
                  if (wide) ...<Widget>[
                    const SizedBox(width: 12),
                    SizedBox(
                      width: 64,
                      child: Text(
                        _relativeTime(nb.updatedAtMs),
                        textAlign: TextAlign.right,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 8),
                  GlassOrb(
                    tokens: tokens,
                    icon: nb.isFavourite
                        ? Icons.star_rounded
                        : Icons.star_outline_rounded,
                    tooltip: nb.isFavourite ? 'Unfavourite' : 'Favourite',
                    size: 32,
                    variant: GlassOrbVariant.plain,
                    active: nb.isFavourite,
                    activeStyle: GlassOrbActiveStyle.tint,
                    onPressed: () =>
                        widget.workspace.toggleFavouriteNotebook(nb.id),
                  ),
                  Builder(
                    builder: (anchorContext) => GlassOrb(
                      tokens: tokens,
                      icon: Icons.more_horiz_rounded,
                      tooltip: 'Notebook options',
                      size: 32,
                      variant: GlassOrbVariant.plain,
                      onPressed: () =>
                          unawaited(_openNotebookMenu(anchorContext, nb)),
                    ),
                  ),
                  GlassOrb(
                    tokens: tokens,
                    icon: Icons.north_east_rounded,
                    tooltip: 'Open notebook',
                    size: 32,
                    variant: GlassOrbVariant.plain,
                    onPressed: () => _openNotebook(nb, lastPage),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Recent pages
  // ---------------------------------------------------------------------------

  Widget _buildRecentHeader(SlopTokens tokens) {
    return Row(
      children: <Widget>[
        Expanded(child: _sectionTitle(tokens, 'Recent pages')),
        GlassCapsule(
          tokens: tokens,
          label: 'All notebooks',
          variant: GlassCapsuleVariant.ghost,
          trailingIcon: Icons.north_east_rounded,
          foreground: tokens.textMuted,
          height: 34,
          fontSize: 13,
          onPressed: () => widget.onOpenLibrary('all'),
        ),
      ],
    );
  }

  Widget _buildRecentPagesGrid(
    SlopTokens tokens,
    List<NotePage> pages,
    double contentWidth,
  ) {
    const spacing = 18.0;
    const minTile = 168.0;
    final columns =
        ((contentWidth + spacing) / (minTile + spacing)).floor().clamp(1, 4);
    final tileWidth = (contentWidth - spacing * (columns - 1)) / columns;
    final thumbHeight = (tileWidth * 0.66).clamp(104.0, 172.0);
    return Wrap(
      spacing: spacing,
      runSpacing: spacing + 8,
      children: <Widget>[
        for (final pg in pages)
          SizedBox(
            width: tileWidth,
            child: _buildRecentPageTile(tokens, pg, thumbHeight),
          ),
      ],
    );
  }

  Widget _buildRecentPageTile(
    SlopTokens tokens,
    NotePage pg,
    double thumbHeight,
  ) {
    final nb = widget.workspace.notebookById(pg.notebookId);
    final sec = widget.workspace.sectionById(pg.sectionId);
    final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');

    return GlassPressable(
      onPressed: () => widget.onOpenPage(pg),
      pressScale: 0.98,
      builder: (context, state) {
        final lifted = state.hovered || state.focused;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            SizedBox(
              height: thumbHeight,
              width: double.infinity,
              child: Stack(
                children: <Widget>[
                  Positioned.fill(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(18),
                        border: state.focused
                            ? Border.all(color: tokens.accent, width: 2)
                            : null,
                        boxShadow: <BoxShadow>[
                          BoxShadow(
                            color: tokens.glassShadow,
                            blurRadius: lifted ? 26 : 18,
                            offset: Offset(0, lifted ? 12 : 8),
                          ),
                        ],
                      ),
                      child: SlopPageThumbnail(
                        tokens: tokens,
                        page: pg,
                        workspace: widget.workspace,
                        previewStore: widget.previewStore,
                        showPrintoutBadge: true,
                        borderRadius: 18,
                      ),
                    ),
                  ),
                  Positioned(
                    right: 8,
                    top: 8,
                    child: GlassOrb(
                      tokens: tokens,
                      icon: Icons.delete_outline,
                      tooltip: 'Move page to Recycle Bin',
                      size: 30,
                      onPressed: () => widget.workspace.deletePage(pg.id),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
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
                _dot(nbColor, size: 7),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    '${nb?.title ?? ''} / ${sec?.title ?? ''}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textSubtle, fontSize: 12),
                  ),
                ),
                const SizedBox(width: 6),
                Text(
                  _relativeTime(pg.updatedAtMs),
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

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

  /// Cover colour picker: a ring of colour circles around a preview of the
  /// badge, anchored to [anchor] when given, otherwise in a glass dialog.
  Future<void> _promptNotebookColor(NoteNotebook nb, {Rect? anchor}) async {
    final tokens = widget.tokens;
    final colors = <Color>[for (final c in kNotebookColors) hexToColor(c.hex)];
    final labels = <String>[for (final c in kNotebookColors) c.label];
    final current = hexToColor(nb.colorHex);
    const ringRadius = 62.0;
    const swatch = 34.0;
    final diameter =
        ColorRing.diameterFor(radius: ringRadius, swatchSize: swatch);

    Widget ring(BuildContext ctx) => Center(
          child: SizedBox(
            width: diameter,
            height: diameter,
            child: ColorRing(
              tokens: tokens,
              colors: colors,
              labels: labels,
              selected: current,
              radius: ringRadius,
              swatchSize: swatch,
              onSelected: (picked) {
                final idx = colors.indexOf(picked);
                Navigator.of(ctx).pop(
                  idx >= 0 ? kNotebookColors[idx].hex : null,
                );
              },
              center: Container(
                width: 46,
                height: 46,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: current,
                  shape: BoxShape.circle,
                ),
                child: Padding(
                  padding: const EdgeInsets.all(8),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      nb.badgeText,
                      style: TextStyle(
                        color: _onColor(current),
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );

    final String? chosen;
    if (anchor != null && anchor != Rect.zero) {
      chosen = await GlassPopover.show<String>(
        context: context,
        tokens: tokens,
        anchorRect: anchor,
        width: diameter + 24,
        padding: const EdgeInsets.all(12),
        title: 'Cover colour',
        builder: ring,
      );
    } else {
      chosen = await showDialog<String>(
        context: context,
        barrierColor: tokens.backdrop,
        builder: (ctx) => SlopGlassModal(
          tokens: tokens,
          maxWidth: 320,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _sectionTitle(tokens, 'Cover colour', size: 20),
              const SizedBox(height: 12),
              ring(ctx),
            ],
          ),
        ),
      );
    }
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
            'Rename notebook',
            style: TextStyle(
              color: tokens.text,
              fontSize: 21,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
            ),
          ),
          const SizedBox(height: 14),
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
              Expanded(
                child: Text(
                  'Find tags',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 22,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
              GlassOrb(
                tokens: tokens,
                icon: Icons.close_rounded,
                tooltip: 'Close',
                size: 34,
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Search notebook titles, page titles, tags, handwriting OCR and printout text on this device.',
            style: TextStyle(
              color: tokens.textMuted,
              fontSize: 13,
              height: 1.45,
            ),
          ),
          const SizedBox(height: 14),
          GlassSearchCapsule(
            tokens: tokens,
            controller: _queryCtrl,
            autofocus: true,
            blur: false,
            height: 44,
            hintText: 'Notebook, page, tag or a word from a PDF...',
            onChanged: (v) => setState(() => _query = v),
            onClear: () => setState(() {
              _queryCtrl.clear();
              _query = '';
            }),
          ),
          const SizedBox(height: 14),
          Text(
            '${matches.length} ${matches.length == 1 ? 'match' : 'matches'}',
            style: TextStyle(
              color: tokens.textMuted,
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 6),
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
                      final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');
                      return GlassPressable(
                        onPressed: () {
                          Navigator.pop(context);
                          widget.onOpenPage(pg);
                        },
                        pressScale: 0.98,
                        builder: (context, state) => Container(
                          margin: const EdgeInsets.only(bottom: 4),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: state.hovered || state.focused
                                ? tokens.surfaceSoftHover
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Row(
                            children: <Widget>[
                              Container(
                                width: 34,
                                height: 34,
                                decoration: BoxDecoration(
                                  color: nbColor.withValues(alpha: 0.14),
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  Icons.description_outlined,
                                  size: 16,
                                  color: nbColor,
                                ),
                              ),
                              const SizedBox(width: 12),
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
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      '${nb?.title ?? ''} / ${sec?.title ?? ''}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: tokens.textSubtle,
                                        fontSize: 11.5,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.chevron_right_rounded,
                                size: 18,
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
