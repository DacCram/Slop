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

void main() {
  late SlopTokens tokens;

  setUp(() {
    tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.sepia,
      shadeIndex: 4,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.defaultFont,
    );
  });

  Widget buildDashboard({
    required WorkspaceStore workspace,
    List<NotePage> opened = const <NotePage>[],
    int importCount = 0,
    VoidCallback? onImport,
    VoidCallback? onMigration,
  }) {
    final storage = MemoryPlatformStorage();
    return MaterialApp(
      theme: tokens.toThemeData(),
      home: DashboardScreen(
        tokens: tokens,
        workspace: workspace,
        settingsStore: SettingsStore(storage: storage)..seedInMemoryForTest(),
        previewStore: PreviewStore(storage: storage),
        todoStore: TodoStore(storage: storage)..seedInMemoryForTest(),
        onOpenPage: opened.add,
        onOpenNotebook: (_) {},
        onOpenLibrary: (_) {},
        onImportDocument: onImport ?? () {},
        onOpenMigration: onMigration,
      ),
    );
  }

  Future<void> openUtilities(WidgetTester tester) async {
    await tester.tap(find.byTooltip('Utilities menu'));
    await tester.pump();
  }

  testWidgets('Utilities menu exposes every audited action and import works',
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
      'Import OneNote / PDF',
      'Backup & Restore',
      'Find Tags',
      'Web Clipper',
    ]) {
      expect(find.text(label), findsOneWidget, reason: 'Missing $label');
    }
    expect(find.text('Recycle Bin'), findsNWidgets(2));

    await tester.tap(find.text('Import OneNote / PDF'));
    await tester.pump();
    expect(imports, 1);
    expect(find.text('Import OneNote / PDF'), findsNothing);
  });

  testWidgets('Backup & Restore uses the migration callback when available',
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
    await tester.tap(find.text('Backup & Restore'));
    await tester.pump();
    expect(migrations, 1);
  });

  testWidgets('Backup & Restore explains the local-only fallback',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    await tester.pumpWidget(buildDashboard(workspace: ws));

    await openUtilities(tester);
    await tester.tap(find.text('Backup & Restore'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('cloud backups need an account connection'),
      findsOneWidget,
    );
    expect(find.text('Open Settings & Studio'), findsOneWidget);
  });

  testWidgets('Find Tags searches OCR and opens the matching page',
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
    await tester.tap(find.text('Find Tags'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), 'quantum');
    await tester.pumpAndSettle();
    expect(find.text('Quantum Ledger'), findsWidgets);
    expect(find.text('1 MATCH'), findsOneWidget);

    await tester.tap(find.text('Quantum Ledger').last);
    await tester.pumpAndSettle();
    expect(opened.map((p) => p.id), contains(page.id));
  });

  testWidgets('Web Clipper validates URLs and saves a local note',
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
    await tester.tap(find.text('Web Clipper'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Clip locally'));
    await tester.pump();
    expect(
      find.text('Enter a full http:// or https:// URL.'),
      findsOneWidget,
    );

    await tester.enterText(
      find.byType(TextField),
      'https://example.com/study-notes',
    );
    await tester.tap(find.text('Clip locally'));
    await tester.pumpAndSettle();

    expect(opened, hasLength(1));
    expect(opened.first.title, contains('example.com'));
    expect(
      ws.pageById(opened.first.id)?.textBoxes
          .any((box) => box.text == 'https://example.com/study-notes'),
      isTrue,
    );
  });

  testWidgets('Recycle Bin lists deletions and restores through store APIs',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    final oldNb = await ws.createNotebook('Old Lab');
    await ws.deleteNotebook(oldNb.id);
    final oldPage = ws.activePages.first;
    await ws.deletePage(oldPage.id);

    await tester.pumpWidget(buildDashboard(workspace: ws));
    await openUtilities(tester);
    await tester.tap(find.text('Recycle Bin').last);
    await tester.pumpAndSettle();

    expect(find.text('Old Lab'), findsOneWidget);
    expect(find.text(oldPage.title), findsWidgets);
    expect(find.text('Restore'), findsNWidgets(2));

    await tester.tap(find.text('Restore').first);
    await tester.pumpAndSettle();
    expect(ws.activeNotebooks.map((n) => n.title), contains('Old Lab'));

    await tester.tap(find.text('Restore').first);
    await tester.pumpAndSettle();
    expect(ws.activePages.map((p) => p.id), contains(oldPage.id));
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
    expect(find.text('Import PDF / Office'), findsOneWidget);
    expect(
      find.text('LOCAL-FIRST · NOTHING LEAVES THIS DEVICE'),
      findsOneWidget,
    );
    expect(find.text('RESUME'), findsNothing);

    await tester.tap(find.text('Quick Note').last);
    await tester.pumpAndSettle();
    expect(ws.activeNotebooks, hasLength(1));
    expect(opened, hasLength(1));
  });
}
