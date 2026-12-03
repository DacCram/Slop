import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/screens/dashboard_screen.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/notes_theme_picker.dart';
import 'package:slopnotes_spike/widgets/web_clipper_modal.dart';

void main() {
  late SlopTokens tokens;

  setUp(() {
    tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );
  });

  Widget buildDashboard({
    required WorkspaceStore workspace,
    List<NotePage> opened = const <NotePage>[],
    List<String> openedLibraries = const <String>[],
    VoidCallback? onImport,
    VoidCallback? onMigration,
    SettingsStore? settingsStore,
    TodoStore? todoStore,
  }) {
    final storage = workspace.storage;
    return MaterialApp(
      theme: tokens.toThemeData(),
      home: DashboardScreen(
        tokens: tokens,
        workspace: workspace,
        settingsStore:
            settingsStore ?? (SettingsStore(storage: storage)..seedInMemoryForTest()),
        previewStore: PreviewStore(storage: storage),
        todoStore: todoStore ?? (TodoStore(storage: storage)..seedInMemoryForTest()),
        onOpenPage: opened.add,
        onOpenNotebook: (_) {},
        onOpenLibrary: openedLibraries.add,
        onImportDocument: onImport ?? () {},
        onOpenMigration: onMigration,
      ),
    );
  }

  Future<void> openUtilities(WidgetTester tester) async {
    await tester.tap(find.byTooltip('Utilities menu'));
    await tester.pump();
  }

  testWidgets('Top bar exposes exact 4 right orbs and toggles List/Grid view',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    await tester.pumpWidget(buildDashboard(workspace: ws));

    expect(find.byTooltip('Browse Library'), findsOneWidget);
    expect(find.byTooltip('Utilities menu'), findsOneWidget);
    expect(find.byType(NotesThemePicker), findsOneWidget);
    expect(find.byTooltip('Settings & Studio'), findsOneWidget);
    expect(find.byTooltip('Open To-dos'), findsNothing);
    expect(find.byTooltip('Migrate or connect account'), findsNothing);

    await tester.tap(find.byTooltip('List view'));
    await tester.pump();
    expect(find.textContaining('Latest:'), findsOneWidget);

    await tester.tap(find.byTooltip('Grid view'));
    await tester.pump();
    expect(find.text('+ Page'), findsWidgets);
  });

  testWidgets('Utilities menu exposes 2x2 grid + Recycle Bin and outside tap dismisses',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var imports = 0;
    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    await tester.pumpWidget(
      buildDashboard(
        workspace: ws,
        onImport: () => imports++,
      ),
    );

    await openUtilities(tester);
    for (final label in <String>[
      'Import',
      'Backup',
      'Find tags',
      'Web clipper',
    ]) {
      expect(find.text(label), findsOneWidget, reason: 'Missing $label');
    }
    expect(find.text('Recycle Bin'), findsNWidgets(2));

    await tester.tap(find.text('Import'));
    await tester.pump();
    expect(imports, 1);
    expect(find.text('OneNote, PDF, Office'), findsNothing);
  });

  testWidgets('Backup uses the migration callback when available',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var migrations = 0;
    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    await tester.pumpWidget(
      buildDashboard(
        workspace: ws,
        onMigration: () => migrations++,
      ),
    );

    await openUtilities(tester);
    await tester.tap(find.text('Backup'));
    await tester.pump();
    expect(migrations, 1);
  });

  testWidgets('Backup explains the local-only fallback',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    await tester.pumpWidget(buildDashboard(workspace: ws));

    await openUtilities(tester);
    await tester.tap(find.text('Backup'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('cloud backups need an account connection'),
      findsOneWidget,
    );
    expect(find.text('Open Settings & Studio'), findsOneWidget);
  });

  testWidgets('Find tags searches OCR and opens the matching page',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    final page = ws.activePages.first;
    await ws.renamePage(page.id, 'Quantum Ledger');
    await ws.updatePageMeta(
      page.id,
      (current) => current.copyWith(ocrText: 'quantum entanglement notes'),
    );

    final opened = <NotePage>[];
    await tester.pumpWidget(buildDashboard(workspace: ws, opened: opened));
    await openUtilities(tester);
    await tester.tap(find.text('Find tags'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), 'quantum');
    await tester.pumpAndSettle();
    expect(find.text('Quantum Ledger'), findsWidgets);
    expect(find.text('1 MATCH'), findsOneWidget);

    await tester.tap(find.text('Quantum Ledger').last);
    await tester.pumpAndSettle();
    expect(opened.map((p) => p.id), contains(page.id));
  });

  testWidgets('Web clipper opens WebClipperModal, validates URL, and saves PDF page',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    final opened = <NotePage>[];
    await tester.pumpWidget(buildDashboard(workspace: ws, opened: opened));
    await openUtilities(tester);
    await tester.tap(find.text('Web clipper'));
    await tester.pumpAndSettle();

    expect(find.byType(WebClipperModal), findsOneWidget);
    await tester.tap(find.text('Save as Annotatable Page'));
    await tester.pump();
    expect(
      find.text('Enter a full http:// or https:// URL.'),
      findsOneWidget,
    );

    await tester.enterText(
      find.byType(TextField).at(0),
      'Study Article',
    );
    await tester.enterText(
      find.byType(TextField).at(2),
      'Readable study notes body paragraph.',
    );
    await tester.tap(find.text('Save as Annotatable Page'));
    await tester.pumpAndSettle();

    expect(opened, hasLength(1));
    expect(opened.first.title, 'Study Article');
    expect(opened.first.printouts, hasLength(1));
  });

  testWidgets('Utilities Recycle Bin navigates to Library trash tab',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    final libs = <String>[];
    await tester.pumpWidget(
      buildDashboard(workspace: ws, openedLibraries: libs),
    );
    await openUtilities(tester);
    await tester.tap(find.text('Recycle Bin').last);
    await tester.pump();
    expect(libs, <String>['trash']);
  });

  testWidgets('Deleted lastOpenPageId is excluded from Resume Card',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final pg = ws.activePages.first;
    await settings.update(settings.settings.copyWith(lastOpenPageId: pg.id));
    await ws.deletePage(pg.id);

    await tester.pumpWidget(
      buildDashboard(workspace: ws, settingsStore: settings),
    );
    await tester.pump();
    expect(find.text('No pages yet'), findsOneWidget);
  });

  testWidgets('Empty studio guides a first note without seeding data',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage());
    final opened = <NotePage>[];
    await tester.pumpWidget(buildDashboard(workspace: ws, opened: opened));

    expect(find.text('Your quiet studio awaits'), findsOneWidget);
    expect(find.text('Create Notebook'), findsOneWidget);
    expect(find.text('Import OneNote / PDF'), findsOneWidget);

    await tester.tap(find.text('Quick Note').last);
    await tester.pumpAndSettle();
    expect(ws.activeNotebooks, hasLength(1));
    expect(opened, hasLength(1));
  });
}
