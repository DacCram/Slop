import 'dart:async';
import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'docs/document_importer.dart';
import 'models/workspace.dart';
import 'screens/dashboard_screen.dart';
import 'screens/editor_screen.dart';
import 'screens/library_screen.dart';
import 'services/office_conversion_service.dart';
import 'services/platform_storage.dart';
import 'services/preview_store.dart';
import 'services/settings_store.dart';
import 'services/todo_store.dart';
import 'services/workspace_store.dart';
import 'sync/migration_service.dart';
import 'sync/sync_engine.dart';
import 'theme/slop_theme.dart';
import 'widgets/command_palette.dart';
import 'widgets/migration_wizard.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      statusBarBrightness: Brightness.dark,
    ),
  );
  runApp(const SlopNotesApp());
}

enum _AppRoute { dashboard, library, editor }

class SlopNotesApp extends StatefulWidget {
  const SlopNotesApp({
    super.key,
    this.storageOverride,
    this.settingsStoreOverride,
    this.workspaceStoreOverride,
    this.previewStoreOverride,
    this.todoStoreOverride,
    this.syncEngineOverride,
  });

  final PlatformStorage? storageOverride;
  final SettingsStore? settingsStoreOverride;
  final WorkspaceStore? workspaceStoreOverride;
  final PreviewStore? previewStoreOverride;
  final TodoStore? todoStoreOverride;
  final SyncEngine? syncEngineOverride;

  @override
  State<SlopNotesApp> createState() => _SlopNotesAppState();
}

class _SlopNotesAppState extends State<SlopNotesApp>
    with WidgetsBindingObserver {
  late final PlatformStorage _storage;
  late final SettingsStore _settingsStore;
  late final WorkspaceStore _workspaceStore;
  late final PreviewStore _previewStore;
  late final TodoStore _todoStore;
  late final SyncEngine _syncEngine;
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();

  /// Dialogs opened from app-level callbacks must use the Navigator below
  /// `MaterialApp`; the `BuildContext` above it has no Navigator ancestor.
  BuildContext? get _dialogContext => _navigatorKey.currentContext;

  OfficeConversionService get _converter => OfficeConversionService(
        storage: _workspaceStore.storage,
        workerOrigin: _settingsStore.settings.syncApiUrl,
        authToken: _settingsStore.notesAuthToken,
      );

  bool? _overlayIsDark;

  bool _ready = false;
  bool _showMigration = false;
  bool _migrationDialogShown = false;
  _AppRoute _route = _AppRoute.dashboard;
  String _libraryTab = 'all';
  String? _activePageId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _storage = widget.storageOverride ?? createDefaultPlatformStorage();
    _settingsStore =
        widget.settingsStoreOverride ?? SettingsStore(storage: _storage);
    _workspaceStore =
        widget.workspaceStoreOverride ?? WorkspaceStore(storage: _storage);
    _previewStore =
        widget.previewStoreOverride ?? PreviewStore(storage: _storage);
    _todoStore = widget.todoStoreOverride ?? TodoStore(storage: _storage);
    _syncEngine = widget.syncEngineOverride ??
        SyncEngine(workspace: _workspaceStore, settingsStore: _settingsStore);
    _workspaceStore.onLocalMutation = _syncEngine.markDirty;
    unawaited(_bootstrap());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (widget.syncEngineOverride == null) {
      _syncEngine.dispose();
    }
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      final pid = _activePageId;
      if (pid != null) {
        _workspaceStore.savePagePayload(pid);
      }
      unawaited(_persistRoute());
      if (_syncEngine.pendingCount > 0) {
        unawaited(_syncEngine.syncNow());
      }
    }
  }

  Future<Map<String, Object?>?> _readLastRoute() async {
    final raw = await _storage.readString('last_route.json');
    if (raw == null || raw.isEmpty) return null;
    try {
      final decoded = jsonDecode(raw);
      return decoded is Map
          ? decoded.map((k, v) => MapEntry<String, Object?>(k.toString(), v))
          : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> _persistRoute() async {
    await _storage.writeString(
      'last_route.json',
      jsonEncode(<String, Object?>{
        'route': _route.name,
        'libraryTab': _libraryTab,
        'pageId': _activePageId,
      }),
    );
  }

  void _applyRouteSnapshot(Map<String, Object?>? snapshot) {
    final tab = snapshot?['libraryTab']?.toString();
    if (tab != null && tab.isNotEmpty) _libraryTab = tab;

    final pageId = snapshot?['pageId']?.toString() ??
        _settingsStore.settings.lastOpenPageId;
    final page = pageId != null ? _workspaceStore.pageById(pageId) : null;
    if (page != null && !page.isDeleted) {
      _activePageId = page.id;
      _route = _AppRoute.editor;
      return;
    }

    _activePageId = null;
    _route = snapshot?['route']?.toString() == 'library'
        ? _AppRoute.library
        : _AppRoute.dashboard;
  }

  Future<void> _bootstrap() async {
    final savedRoute = await _readLastRoute();
    if (_settingsStore.loaded && _workspaceStore.loaded && _todoStore.loaded) {
      _applyRouteSnapshot(savedRoute);
      if (mounted) {
        setState(() => _ready = true);
      } else {
        _ready = true;
      }
      return;
    }

    await Future.wait(<Future<void>>[
      if (!_settingsStore.loaded) _settingsStore.load(),
      if (!_workspaceStore.loaded) _workspaceStore.load(),
      if (!_todoStore.loaded) _todoStore.load(),
    ]);
    await _syncEngine.loadState();

    final setupDone = await _storage.exists('migration_setup_done.json');
    if (!setupDone &&
        _settingsStore.notesAuthToken.trim().isEmpty &&
        _workspaceStore.activePages.isEmpty) {
      _showMigration = true;
    }

    if (_settingsStore.notesAuthToken.trim().isNotEmpty) {
      Future<void> pullAndFetch() async {
        try {
          await _syncEngine.syncNow(forcePull: true);
          await MigrationService.fetchMissingPrintoutBlobs(
            workspace: _workspaceStore,
            workerOrigin: _settingsStore.settings.syncApiUrl,
            authToken: _settingsStore.notesAuthToken,
          );
        } catch (_) {
          // Startup must stay local-first even when the worker is offline.
        }
      }
      final pendingId = savedRoute?['pageId']?.toString();
      if (pendingId != null && _workspaceStore.pageById(pendingId) == null) {
        // Cloud-only last page: mirror the website's short restore grace period.
        await pullAndFetch().timeout(
          const Duration(seconds: 8),
          onTimeout: () {},
        );
      } else {
        unawaited(pullAndFetch());
      }
    }

    _applyRouteSnapshot(savedRoute);

    if (mounted) {
      setState(() => _ready = true);
      if (_showMigration && !_migrationDialogShown) {
        _migrationDialogShown = true;
        WidgetsBinding.instance.addPostFrameCallback((_) async {
          if (!mounted) return;
          final dialogContext = _dialogContext;
          if (dialogContext == null) return;
          await showMigrationWizard(
            context: dialogContext,
            tokens: SlopTokens.resolve(
              surfaceMode: _settingsStore.settings.surfaceMode,
              shadeIndex: _settingsStore.settings.shadeIndex,
              themePreset: _settingsStore.settings.themePreset,
              fontMode: _settingsStore.settings.fontMode,
            ),
            workspace: _workspaceStore,
            settingsStore: _settingsStore,
            syncEngine: _syncEngine,
            previewStore: _previewStore,
            todoStore: _todoStore,
            firstRun: true,
            onImported: (_) => _reopenLastPlace(),
          );
          if (mounted) setState(() => _showMigration = false);
        });
      }
    }
  }

  /// Status-bar icons must follow the active surface mode, not a permanent
  /// dark assumption (light shades need dark icons).
  void _applySystemOverlay({required bool dark}) {
    if (_overlayIsDark == dark) return;
    _overlayIsDark = dark;
    SystemChrome.setSystemUIOverlayStyle(
      SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: dark ? Brightness.light : Brightness.dark,
        statusBarBrightness: dark ? Brightness.dark : Brightness.light,
        systemNavigationBarColor: Colors.transparent,
      ),
    );
  }

  void _reopenLastPlace() {
    final lastId = _settingsStore.settings.lastOpenPageId;
    final page = lastId != null ? _workspaceStore.pageById(lastId) : null;
    if (page != null && !page.isDeleted && mounted) _openPage(page);
  }

  void _openPage(NotePage page) {
    setState(() {
      _activePageId = page.id;
      _route = _AppRoute.editor;
    });
    unawaited(_persistRoute());
    _settingsStore.update(
      _settingsStore.settings.copyWith(
        lastOpenPageId: page.id,
        lastOpenNotebookId: page.notebookId,
      ),
    );
  }

  Future<void> _openNotebook(NoteNotebook nb) async {
    final pages = _workspaceStore.pagesForNotebook(nb.id);
    final candidate = _workspaceStore.pageById(nb.lastPageId);
    final pg = (candidate != null && !candidate.isDeleted)
        ? candidate
        : (pages.isNotEmpty ? pages.first : null);
    if (pg != null) {
      _openPage(pg);
      return;
    }

    // Ensure tapping a notebook with zero active pages still opens a valid page.
    final secs = _workspaceStore.sectionsForNotebook(nb.id);
    final sec = secs.isNotEmpty
        ? secs.first
        : await _workspaceStore.createSection(nb.id, 'Notes');
    final created = await _workspaceStore.createPage(nb.id, sec.id, 'Page 1');
    if (mounted) _openPage(created);
  }

  Future<void> _importNewDocument() async {
    const typeGroup = XTypeGroup(
      label: 'Documents & Images',
      extensions: <String>[
        'pdf',
        'pptx',
        'docx',
        'xlsx',
        'png',
        'jpg',
        'jpeg',
        'webp',
      ],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[typeGroup]);
    if (file == null) return;

    final bytes = await file.readAsBytes();
    final res = await DocumentImporter.importBytes(
      bytes: bytes,
      fileName: file.name,
      storage: _workspaceStore.storage,
      nativeSourcePath: kIsWeb ? null : file.path,
      converter: _converter,
    );
    final nbs = _workspaceStore.activeNotebooks;
    final nb = nbs.isNotEmpty
        ? nbs.first
        : await _workspaceStore.createNotebook('Imported Notes');
    final secs = _workspaceStore.sectionsForNotebook(nb.id);
    final sec = secs.isNotEmpty
        ? secs.first
        : await _workspaceStore.createSection(nb.id, 'Printouts');

    final pg = await _workspaceStore.createPage(
      nb.id,
      sec.id,
      res.printout.fileName,
      printouts: <PagePrintout>[res.printout],
      outline: res.outline,
    );
    final conversion = res.conversion;
    if (conversion != null && conversion.canRetry) {
      await _converter.enqueue(
        ConversionJob(
          pageId: pg.id,
          printoutId: res.printout.id,
          originalPath: conversion.originalPath ?? '',
          fileName: file.name,
          lastError: conversion.error,
        ),
      );
    }
    _openPage(pg);
  }

  void _openCommandPalette(SlopTokens tokens) {
    final dialogContext = _dialogContext;
    if (dialogContext == null) return;
    showCommandPalette(
      context: dialogContext,
      tokens: tokens,
      workspace: _workspaceStore,
      onOpenPage: _openPage,
    );
  }

  Future<void> _createQuickNoteFromAnywhere() async {
    final nbs = _workspaceStore.activeNotebooks;
    final nb = nbs.isNotEmpty
        ? nbs.first
        : await _workspaceStore.createNotebook('Quick Notes');
    final secs = _workspaceStore.sectionsForNotebook(nb.id);
    final sec = secs.isNotEmpty
        ? secs.first
        : await _workspaceStore.createSection(nb.id, 'Notes');
    final page = await _workspaceStore.createPage(nb.id, sec.id, 'Untitled Page');
    _openPage(page);
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _settingsStore,
      builder: (context, _) {
        final s = _settingsStore.settings;
        final tokens = SlopTokens.resolve(
          surfaceMode: s.surfaceMode,
          shadeIndex: s.shadeIndex,
          themePreset: s.themePreset,
          fontMode: s.fontMode,
        );
        WidgetsBinding.instance.addPostFrameCallback((_) {
          _applySystemOverlay(dark: tokens.isDark);
        });
        final isApple = defaultTargetPlatform == TargetPlatform.iOS ||
            defaultTargetPlatform == TargetPlatform.macOS;
        SingleActivator modKey(LogicalKeyboardKey key) =>
            SingleActivator(key, meta: isApple, control: !isApple);

        return MaterialApp(
          navigatorKey: _navigatorKey,
          title: 'SlopNotes',
          debugShowCheckedModeBanner: false,
          theme: tokens.toThemeData(),
          home: CallbackShortcuts(
            bindings: <ShortcutActivator, VoidCallback>{
              modKey(LogicalKeyboardKey.keyK): () =>
                  _openCommandPalette(tokens),
              modKey(LogicalKeyboardKey.keyF): () =>
                  _openCommandPalette(tokens),
              modKey(LogicalKeyboardKey.keyN): _createQuickNoteFromAnywhere,
            },
            child: _SlopNotesRouter(
              ready: _ready,
              route: _route,
              tokens: tokens,
              libraryTab: _libraryTab,
              activePageId: _activePageId,
              workspace: _workspaceStore,
              settingsStore: _settingsStore,
              previewStore: _previewStore,
              todoStore: _todoStore,
              syncEngine: _syncEngine,
              onOpenPage: _openPage,
              onOpenNotebook: _openNotebook,
              onOpenLibrary: (tab) {
                setState(() {
                  _libraryTab = tab;
                  _route = _AppRoute.library;
                });
                unawaited(_persistRoute());
              },
            onImportDocument: _importNewDocument,
            onOpenMigration: () async {
              final dialogContext = _dialogContext;
              if (dialogContext == null) return;
              await showMigrationWizard(
                context: dialogContext,
                tokens: tokens,
                workspace: _workspaceStore,
                settingsStore: _settingsStore,
                syncEngine: _syncEngine,
                previewStore: _previewStore,
                todoStore: _todoStore,
                onImported: (_) => _reopenLastPlace(),
              );
            },
              onBackDashboard: () {
                _settingsStore.update(
                  _settingsStore.settings.copyWith(clearLastOpenPageId: true),
                );
                setState(() {
                  _activePageId = null;
                  _route = _AppRoute.dashboard;
                });
                unawaited(_persistRoute());
              },
            ),
          ),
        );
      },
    );
  }
}

class _SlopNotesRouter extends StatelessWidget {
  const _SlopNotesRouter({
    required this.ready,
    required this.route,
    required this.tokens,
    required this.libraryTab,
    required this.activePageId,
    required this.workspace,
    required this.settingsStore,
    required this.previewStore,
    required this.todoStore,
    required this.syncEngine,
    required this.onOpenPage,
    required this.onOpenNotebook,
    required this.onOpenLibrary,
    required this.onImportDocument,
    required this.onOpenMigration,
    required this.onBackDashboard,
  });

  final bool ready;
  final _AppRoute route;
  final SlopTokens tokens;
  final String libraryTab;
  final String? activePageId;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final PreviewStore previewStore;
  final TodoStore todoStore;
  final SyncEngine syncEngine;
  final ValueChanged<NotePage> onOpenPage;
  final ValueChanged<NoteNotebook> onOpenNotebook;
  final ValueChanged<String> onOpenLibrary;
  final VoidCallback onImportDocument;
  final VoidCallback onOpenMigration;
  final VoidCallback onBackDashboard;

  @override
  Widget build(BuildContext context) {
    if (!ready) {
      return Scaffold(
        backgroundColor: tokens.bg,
        body: SlopDeskBackground(
          tokens: tokens,
          child: Center(
            child: CircularProgressIndicator(color: tokens.accent),
          ),
        ),
      );
    }

    switch (route) {
      case _AppRoute.dashboard:
        return DashboardScreen(
          tokens: tokens,
          workspace: workspace,
          settingsStore: settingsStore,
          previewStore: previewStore,
          todoStore: todoStore,
          syncEngine: syncEngine,
          onOpenPage: onOpenPage,
          onOpenNotebook: onOpenNotebook,
          onOpenLibrary: onOpenLibrary,
          onImportDocument: onImportDocument,
          onOpenMigration: onOpenMigration,
        );
      case _AppRoute.library:
        return LibraryScreen(
          tokens: tokens,
          workspace: workspace,
          initialTab: libraryTab,
          onBack: onBackDashboard,
          onOpenPage: onOpenPage,
          onOpenNotebook: onOpenNotebook,
        );
      case _AppRoute.editor:
        final pid = activePageId;
        if (pid == null) {
          return DashboardScreen(
            tokens: tokens,
            workspace: workspace,
            settingsStore: settingsStore,
            previewStore: previewStore,
            todoStore: todoStore,
            syncEngine: syncEngine,
            onOpenPage: onOpenPage,
            onOpenNotebook: onOpenNotebook,
            onOpenLibrary: onOpenLibrary,
            onImportDocument: onImportDocument,
          onOpenMigration: onOpenMigration,
          );
        }
        return KeyedSubtree(
          key: ValueKey<String>('editor-$pid'),
          child: EditorScreen(
            tokens: tokens,
            pageId: pid,
            workspace: workspace,
            settingsStore: settingsStore,
            previewStore: previewStore,
            todoStore: todoStore,
            onSelectPage: onOpenPage,
            onBackDashboard: onBackDashboard,
            onRequestMissingBlob: syncEngine.ensureBlobAvailable,
            syncEngine: syncEngine,
          ),
        );
    }
  }
}
