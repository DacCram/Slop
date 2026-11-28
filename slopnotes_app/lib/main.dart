import 'dart:async';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'docs/document_importer.dart';
import 'models/workspace.dart';
import 'screens/dashboard_screen.dart';
import 'screens/editor_screen.dart';
import 'screens/library_screen.dart';
import 'services/platform_storage.dart';
import 'services/preview_store.dart';
import 'services/settings_store.dart';
import 'services/todo_store.dart';
import 'services/workspace_store.dart';
import 'sync/sync_engine.dart';
import 'theme/slop_theme.dart';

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

  bool _ready = false;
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
      if (_syncEngine.pendingCount > 0) {
        unawaited(_syncEngine.syncNow());
      }
    }
  }

  Future<void> _bootstrap() async {
    if (_settingsStore.loaded && _workspaceStore.loaded && _todoStore.loaded) {
      final lastId = _settingsStore.settings.lastOpenPageId;
      final lastPage = lastId != null ? _workspaceStore.pageById(lastId) : null;
      if (lastPage != null && !lastPage.isDeleted) {
        _activePageId = lastPage.id;
        _route = _AppRoute.editor;
      }
      _ready = true;
      return;
    }

    await Future.wait(<Future<void>>[
      if (!_settingsStore.loaded) _settingsStore.load(),
      if (!_workspaceStore.loaded) _workspaceStore.load(),
      if (!_todoStore.loaded) _todoStore.load(),
    ]);
    await _syncEngine.loadState();

    // Reopen restores the last opened page and edit position when available.
    final lastId = _settingsStore.settings.lastOpenPageId;
    final lastPage = lastId != null ? _workspaceStore.pageById(lastId) : null;
    if (lastPage != null && !lastPage.isDeleted) {
      _activePageId = lastPage.id;
      _route = _AppRoute.editor;
    }

    if (mounted) {
      setState(() => _ready = true);
    }
  }

  void _openPage(NotePage page) {
    setState(() {
      _activePageId = page.id;
      _route = _AppRoute.editor;
    });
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
    _openPage(pg);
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

        return MaterialApp(
          title: 'SlopNotes',
          debugShowCheckedModeBanner: false,
          theme: tokens.toThemeData(),
          home: _SlopNotesRouter(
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
            onOpenLibrary: (tab) => setState(() {
              _libraryTab = tab;
              _route = _AppRoute.library;
            }),
            onImportDocument: _importNewDocument,
            onBackDashboard: () {
              _settingsStore.update(
                _settingsStore.settings.copyWith(clearLastOpenPageId: true),
              );
              setState(() => _route = _AppRoute.dashboard);
            },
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
        );
      case _AppRoute.library:
        return LibraryScreen(
          tokens: tokens,
          workspace: workspace,
          initialTab: libraryTab,
          onBack: onBackDashboard,
          onOpenPage: onOpenPage,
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
          ),
        );
    }
  }
}
