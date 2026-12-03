import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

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
import 'services/theme_boot_sync.dart';
import 'services/todo_store.dart';
import 'services/workspace_store.dart';
import 'sync/migration_service.dart';
import 'sync/sync_engine.dart';
import 'theme/slop_theme.dart';
import 'widgets/command_palette.dart';
import 'widgets/migration_wizard.dart';
import 'widgets/mobile_shell.dart';
import 'widgets/settings_studio_dialog.dart';
import 'widgets/todo_overlay.dart';

/// Matches `ca6c104:useNotesViewport.ts` phone companion activation rule:
/// touch phones (`shortSide <= 600`) or desktop viewports resized to `<= 480px`.
bool isPhoneCompanionViewport(Size size, {bool isTouch = false}) {
  final shortSide = math.min(size.width, size.height);
  if (isTouch) return shortSide <= 600.0;
  return size.width <= 480.0;
}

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
  final FocusNode _shortcutFocusNode =
      FocusNode(debugLabel: 'SlopNotesGlobalShortcuts');

  /// Dialogs opened from app-level callbacks must use the Navigator below
  /// `MaterialApp`; the `BuildContext` above it has no Navigator ancestor.
  BuildContext? get _dialogContext => _navigatorKey.currentContext;

  OfficeConversionService get _converter => OfficeConversionService(
        storage: _workspaceStore.storage,
        workerOrigin: _settingsStore.settings.syncApiUrl,
        authToken: _settingsStore.notesAuthToken,
      );

  bool? _overlayIsDark;
  String? _lastSyncedWebTheme;

  bool _ready = false;
  bool _showMigration = false;
  bool _migrationDialogShown = false;
  bool _quickNoteBusy = false;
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
    _shortcutFocusNode.dispose();
    if (widget.syncEngineOverride == null) {
      _syncEngine.dispose();
    }
    super.dispose();
  }

  @override
  void didChangePlatformBrightness() {
    super.didChangePlatformBrightness();
    if (mounted) {
      setState(() {});
    }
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
    final nb =
        page != null ? _workspaceStore.notebookById(page.notebookId) : null;
    if (page != null && !page.isDeleted && nb != null && !nb.isDeleted) {
      _activePageId = page.id;
      _route = _AppRoute.editor;
      return;
    }

    _activePageId = null;
    _route = snapshot?['route']?.toString() == 'library'
        ? _AppRoute.library
        : _AppRoute.dashboard;
  }

  SlopTokens _resolveCurrentTokens(BuildContext context) {
    final s = _settingsStore.settings;
    final brightness =
        MediaQuery.maybePlatformBrightnessOf(context) ?? Brightness.light;
    return SlopTokens.resolve(
      surfaceMode: s.surfaceMode,
      shadeIndex: s.effectiveShadeFor(s.surfaceMode),
      themePreset: s.themePreset,
      fontMode: s.fontMode,
      platformBrightness: brightness,
    );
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

    // Website parity: a fresh install lands on the Dashboard Empty Studio
    // ("Your quiet studio awaits"); migration/sync stays one tap away in
    // Utilities -> Migrate / Cloud Sync instead of auto-opening.
    _showMigration = false;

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
            tokens: _resolveCurrentTokens(dialogContext),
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
  void _applySystemOverlay(SlopTokens tokens) {
    final dark = tokens.isDark;
    if (_overlayIsDark != dark) {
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

    final signature = '${formatThemeBootHex(tokens.bg)}:${dark ? 'dark' : 'light'}';
    if (_lastSyncedWebTheme != signature) {
      _lastSyncedWebTheme = signature;
      syncWebThemeBoot(bgColor: tokens.bg, isDark: dark);
    }
  }

  void _reopenLastPlace() {
    final lastId = _settingsStore.settings.lastOpenPageId;
    final page = lastId != null ? _workspaceStore.pageById(lastId) : null;
    if (page != null && !page.isDeleted && mounted) _openPage(page);
  }

  void _openPage(NotePage page) {
    _workspaceStore.markPageViewed(page.id);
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

  Future<void> openNotebook(NoteNotebook nb) async {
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
        : await _workspaceStore.createSection(nb.id, 'General');
    final created = await _workspaceStore.createPage(nb.id, sec.id, 'Page 1');
    if (mounted) _openPage(created);
  }

  Future<void> openQuickNote() async {
    if (_quickNoteBusy) return;
    _quickNoteBusy = true;
    try {
      final s = _settingsStore.settings;
      var nb = _workspaceStore.notebookById(s.quickNotesNotebookId);
      if (nb == null || nb.isDeleted) {
        nb = _workspaceStore.activeNotebooks
            .cast<NoteNotebook?>()
            .firstWhere(
              (n) => n?.title.trim().toLowerCase() == 'quick notes',
              orElse: () => null,
            );
      }
      nb ??= await _workspaceStore.createNotebook(
        'Quick Notes',
        colorHex: '#D97757',
      );
      if (s.quickNotesNotebookId != nb.id) {
        await _settingsStore.update(s.copyWith(quickNotesNotebookId: nb.id));
      }
      final secs = _workspaceStore.sectionsForNotebook(nb.id);
      final sec = secs.isNotEmpty
          ? secs.first
          : await _workspaceStore.createSection(nb.id, 'Inbox');
      final now = DateTime.now();
      final hh = now.hour.toString().padLeft(2, '0');
      final mm = now.minute.toString().padLeft(2, '0');
      final page = await _workspaceStore.createPage(
        nb.id,
        sec.id,
        'Quick Note $hh:$mm',
      );
      if (mounted) _openPage(page);
    } finally {
      _quickNoteBusy = false;
    }
  }

  void openLibrary([String tab = 'all']) {
    setState(() {
      _libraryTab = tab;
      _route = _AppRoute.library;
    });
    unawaited(_persistRoute());
  }

  void openDashboard() {
    _settingsStore.update(
      _settingsStore.settings.copyWith(clearLastOpenPageId: true),
    );
    setState(() {
      _activePageId = null;
      _route = _AppRoute.dashboard;
    });
    unawaited(_persistRoute());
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
    if (mounted) _openPage(pg);
  }

  void openCommandPalette(SlopTokens tokens) {
    final dialogContext = _dialogContext;
    if (dialogContext == null) return;
    showCommandPalette(
      context: dialogContext,
      tokens: tokens,
      workspace: _workspaceStore,
      onOpenPage: _openPage,
      onOpenNotebook: (nb) => unawaited(openNotebook(nb)),
      onQuickNote: () => unawaited(openQuickNote()),
      onOpenImport: () => unawaited(_importNewDocument()),
      onOpenLibrary: () => openLibrary('all'),
      onOpenSettings: () => openSettings(tokens),
    );
  }

  void openSettings(SlopTokens tokens) {
    final dialogContext = _dialogContext;
    if (dialogContext == null) return;
    showSettingsStudioDialog(
      context: dialogContext,
      tokens: tokens,
      settingsStore: _settingsStore,
      workspace: _workspaceStore,
      previewStore: _previewStore,
      todoStore: _todoStore,
      syncEngine: _syncEngine,
    );
  }

  Future<void> openMigration(SlopTokens tokens) async {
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
  }

  void openTodos(SlopTokens tokens) {
    final dialogContext = _dialogContext;
    if (dialogContext == null) return;
    showSlopcardsTodoOverlay(
      context: dialogContext,
      tokens: tokens,
      todoStore: _todoStore,
      settingsStore: _settingsStore,
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _settingsStore,
      builder: (context, _) {
        final tokens = _resolveCurrentTokens(context);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _applySystemOverlay(tokens);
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
                  openCommandPalette(tokens),
              modKey(LogicalKeyboardKey.keyF): () =>
                  openCommandPalette(tokens),
              modKey(LogicalKeyboardKey.keyN): () =>
                  unawaited(openQuickNote()),
            },
            child: Focus(
              focusNode: _shortcutFocusNode,
              autofocus: true,
              canRequestFocus: true,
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
                openPage: _openPage,
                openNotebook: (nb) => unawaited(openNotebook(nb)),
                openQuickNote: () => unawaited(openQuickNote()),
                openLibrary: openLibrary,
                openDashboard: openDashboard,
                openCommandPalette: () => openCommandPalette(tokens),
                openSettings: () => openSettings(tokens),
                openMigration: () => unawaited(openMigration(tokens)),
                openTodos: () => openTodos(tokens),
                onImportDocument: () => unawaited(_importNewDocument()),
              ),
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
    required this.openPage,
    required this.openNotebook,
    required this.openQuickNote,
    required this.openLibrary,
    required this.openDashboard,
    required this.openCommandPalette,
    required this.openSettings,
    required this.openMigration,
    required this.openTodos,
    required this.onImportDocument,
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
  final ValueChanged<NotePage> openPage;
  final ValueChanged<NoteNotebook> openNotebook;
  final VoidCallback openQuickNote;
  final ValueChanged<String> openLibrary;
  final VoidCallback openDashboard;
  final VoidCallback openCommandPalette;
  final VoidCallback openSettings;
  final VoidCallback openMigration;
  final VoidCallback openTodos;
  final VoidCallback onImportDocument;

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

    final mediaSize = MediaQuery.sizeOf(context);
    final isTouch = defaultTargetPlatform == TargetPlatform.iOS ||
        defaultTargetPlatform == TargetPlatform.android;
    if (isPhoneCompanionViewport(mediaSize, isTouch: isTouch)) {
      return MobileShell(
        tokens: tokens,
        workspace: workspace,
        settingsStore: settingsStore,
        previewStore: previewStore,
        todoStore: todoStore,
        syncEngine: syncEngine,
        onOpenSettings: openSettings,
        onOpenMigration: openMigration,
        onOpenTodos: openTodos,
      );
    }

    Widget buildDashboard() => DashboardScreen(
          tokens: tokens,
          workspace: workspace,
          settingsStore: settingsStore,
          previewStore: previewStore,
          todoStore: todoStore,
          syncEngine: syncEngine,
          onOpenPage: openPage,
          onOpenNotebook: openNotebook,
          onOpenLibrary: openLibrary,
          onImportDocument: onImportDocument,
          onOpenMigration: openMigration,
          onQuickNote: openQuickNote,
          onOpenCommandPalette: openCommandPalette,
          onOpenSettings: openSettings,
          onOpenTodos: openTodos,
        );

    switch (route) {
      case _AppRoute.dashboard:
        return buildDashboard();
      case _AppRoute.library:
        return LibraryScreen(
          tokens: tokens,
          workspace: workspace,
          previewStore: previewStore,
          initialTab: libraryTab,
          onBack: openDashboard,
          onOpenPage: openPage,
          onOpenNotebook: openNotebook,
        );
      case _AppRoute.editor:
        final pid = activePageId;
        final activePage = pid != null ? workspace.pageById(pid) : null;
        if (pid == null || activePage == null || activePage.isDeleted) {
          return buildDashboard();
        }
        return KeyedSubtree(
          // One editor instance across page switches (website EditorView).
          key: const ValueKey<String>('editor'),
          child: EditorScreen(
            tokens: tokens,
            pageId: pid,
            workspace: workspace,
            settingsStore: settingsStore,
            previewStore: previewStore,
            todoStore: todoStore,
            onSelectPage: openPage,
            onBackDashboard: openDashboard,
            onRequestMissingBlob: syncEngine.ensureBlobAvailable,
            syncEngine: syncEngine,
          ),
        );
    }
  }
}
