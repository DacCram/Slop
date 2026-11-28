import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'docs/document_importer.dart';
import 'models/workspace.dart';
import 'screens/dashboard_screen.dart';
import 'screens/editor_screen.dart';
import 'screens/library_screen.dart';
import 'services/preview_store.dart';
import 'services/settings_store.dart';
import 'services/todo_store.dart';
import 'services/workspace_store.dart';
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
    this.settingsStoreOverride,
    this.workspaceStoreOverride,
    this.previewStoreOverride,
    this.todoStoreOverride,
  });

  final SettingsStore? settingsStoreOverride;
  final WorkspaceStore? workspaceStoreOverride;
  final PreviewStore? previewStoreOverride;
  final TodoStore? todoStoreOverride;

  @override
  State<SlopNotesApp> createState() => _SlopNotesAppState();
}

class _SlopNotesAppState extends State<SlopNotesApp>
    with WidgetsBindingObserver {
  late final SettingsStore _settingsStore;
  late final WorkspaceStore _workspaceStore;
  late final PreviewStore _previewStore;
  late final TodoStore _todoStore;

  bool _ready = false;
  _AppRoute _route = _AppRoute.dashboard;
  String _libraryTab = 'all';
  String? _activePageId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _settingsStore = widget.settingsStoreOverride ?? SettingsStore();
    _workspaceStore = widget.workspaceStoreOverride ?? WorkspaceStore();
    _previewStore = widget.previewStoreOverride ?? PreviewStore();
    _todoStore = widget.todoStoreOverride ?? TodoStore();
    _bootstrap();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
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

  void _openNotebook(NoteNotebook nb) {
    final pages = _workspaceStore.pagesForNotebook(nb.id);
    final pg = _workspaceStore.pageById(nb.lastPageId) ??
        (pages.isNotEmpty ? pages.first : null);
    if (pg != null) {
      _openPage(pg);
    }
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

    final res = await DocumentImporter.importFile(file.path);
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

        Widget home;
        if (!_ready) {
          home = Scaffold(
            backgroundColor: tokens.bg,
            body: const Center(child: CircularProgressIndicator()),
          );
        } else {
          switch (_route) {
            case _AppRoute.dashboard:
              home = DashboardScreen(
                tokens: tokens,
                workspace: _workspaceStore,
                settingsStore: _settingsStore,
                previewStore: _previewStore,
                todoStore: _todoStore,
                onOpenPage: _openPage,
                onOpenNotebook: _openNotebook,
                onOpenLibrary: (tab) => setState(() {
                  _libraryTab = tab;
                  _route = _AppRoute.library;
                }),
                onImportDocument: _importNewDocument,
              );
            case _AppRoute.library:
              home = LibraryScreen(
                tokens: tokens,
                workspace: _workspaceStore,
                initialTab: _libraryTab,
                onBack: () => setState(() => _route = _AppRoute.dashboard),
                onOpenPage: _openPage,
              );
            case _AppRoute.editor:
              home = EditorScreen(
                tokens: tokens,
                pageId: _activePageId!,
                workspace: _workspaceStore,
                settingsStore: _settingsStore,
                previewStore: _previewStore,
                todoStore: _todoStore,
                onSelectPage: _openPage,
                onBackDashboard: () {
                  _settingsStore.update(
                    _settingsStore.settings.copyWith(clearLastOpenPageId: true),
                  );
                  setState(() => _route = _AppRoute.dashboard);
                },
              );
          }
        }

        return MaterialApp(
          title: 'SlopNotes',
          debugShowCheckedModeBanner: false,
          theme: tokens.toThemeData(),
          home: home,
        );
      },
    );
  }
}
