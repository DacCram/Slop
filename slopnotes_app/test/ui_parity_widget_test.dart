import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/screens/dashboard_screen.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/sync/sync_engine.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/accounting_shape_layer.dart';
import 'package:slopnotes_spike/widgets/migration_wizard.dart';
import 'package:slopnotes_spike/widgets/new_notebook_modal.dart';

void main() {
  testWidgets(
      'Dashboard renders SlopNotes wordmark, Resume card, Studio Rhythm and Notebooks',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final settings = SettingsStore();
    final ws = WorkspaceStore()..seedInMemoryForTest();
    final previews = PreviewStore();
    final todos = TodoStore();

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: DashboardScreen(
          tokens: tokens,
          workspace: ws,
          settingsStore: settings,
          previewStore: previews,
          todoStore: todos,
          onOpenPage: (_) {},
          onOpenNotebook: (_) {},
          onOpenLibrary: (_) {},
          onImportDocument: () {},
        ),
      ),
    );

    expect(find.text('SlopNotes'), findsOneWidget);
    expect(find.text('Notebooks'), findsOneWidget);
    expect(find.textContaining('On your desk'), findsOneWidget);
    expect(find.text('Your fortnight'), findsOneWidget);
    expect(find.text('Recent pages'), findsOneWidget);
  });

  testWidgets('AccountingShapeLayer ignores pointer when inkToolActive is true',
      (WidgetTester tester) async {
    var tapped = false;
    final blank = AccountingShapeItem.createBlank(
      id: 't1',
      kind: AccountingShapeKind.tAccount,
      x: 20,
      y: 20,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Stack(
            children: <Widget>[
              AccountingShapeLayer(
                shapes: <AccountingShapeItem>[blank],
                inkToolActive: true,
                selectedId: null,
                darkPaper: false,
                onSelect: (_) => tapped = true,
                onUpdate: (_) {},
                onDelete: (_) {},
              ),
            ],
          ),
        ),
      ),
    );

    await tester.tap(find.text('Dr'));
    await tester.pump();
    expect(tapped, isFalse);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );
    expect(tokens.isDark, isTrue);
  });

  test('Default System + Coral + Sans theme and Fuchsia + Ruby have readable contrast', () {
    final defaultTokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );
    expect(defaultTokens.bg.toARGB32(), 0xFFFAF9F5);
    expect(contrastRatio(defaultTokens.text, defaultTokens.bg), greaterThanOrEqualTo(4.5));
    expect(contrastRatio(defaultTokens.accent, defaultTokens.bg), greaterThanOrEqualTo(4.5));
    expect(defaultTokens.fontFamily, 'Plus Jakarta Sans');
    expect(defaultTokens.serifFamily, 'Newsreader');

    final fuchsiaTokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );
    expect(fuchsiaTokens.bg.toARGB32(), 0xFF1B0A18);
    expect(contrastRatio(fuchsiaTokens.text, fuchsiaTokens.bg), greaterThanOrEqualTo(4.5));
    expect(contrastRatio(fuchsiaTokens.text, fuchsiaTokens.surface), greaterThanOrEqualTo(4.5));
    expect(contrastRatio(fuchsiaTokens.accent, fuchsiaTokens.bg), greaterThanOrEqualTo(4.5));
    expect(fuchsiaTokens.fontFamily, 'Newsreader');
  });

  testWidgets('NewNotebookModal matches old-site fields and default preview', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () {
                  showNewNotebookModal(
                    context: ctx,
                    tokens: tokens,
                    initialColorHex: '#F43F5E',
                  );
                },
                child: const Text('Open Modal'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open Modal'));
    await tester.pumpAndSettle();

    expect(find.text('NO'), findsOneWidget);
    expect(find.text('Untitled Notebook'), findsOneWidget);
    expect(find.text('1 section, 1 page'), findsOneWidget);
    expect(find.text('Title'), findsOneWidget);
    expect(find.text('Code (optional)'), findsOneWidget);
    expect(find.text('Folder (optional)'), findsOneWidget);
    expect(find.text('Cover colour'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
    expect(find.text('Create notebook'), findsOneWidget);
  });

  testWidgets('NewNotebookModal renders without overflow on 390x844 phone width', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

    NewNotebookResult? result;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () async {
                  result = await showNewNotebookModal(
                    context: ctx,
                    tokens: tokens,
                    initialColorHex: '#D97757',
                    existingFolders: const <String>['University', 'Personal'],
                  );
                },
                child: const Text('Open Modal'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open Modal'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);

    await tester.enterText(find.byType(TextField).first, 'Corporate Finance');
    await tester.pump();
    await tester.tap(find.text('University'));
    await tester.pump();
    expect(tester.takeException(), isNull);

    await tester.tap(find.text('Create notebook'));
    await tester.pumpAndSettle();
    expect(result?.title, 'Corporate Finance');
    expect(result?.folder, 'University');
  });

  testWidgets(
      'MigrationWizardDialog Export .json Backup round-trips with valid checksum, deleted notebooks, and todos',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final todos = TodoStore(storage: storage)..seedInMemoryForTest();

    late NoteNotebook deletedNb;
    late NotePage deletedNbPage;
    late NotePage activePage;

    await tester.runAsync(() async {
      final activeNb = await ws.createNotebook('Accounting 113', courseCode: 'AC113');
      activePage = ws.pagesForNotebook(activeNb.id).first;
      final payload = await ws.loadPagePayload(activePage.id);
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.2, y: 0.2, pressure: 1.0, tilt: 0.0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.4, y: 0.3, pressure: 0.8, tilt: 0.0),
      );
      payload.inkDoc.endStroke();
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(
          id: 'tb_uni',
          x: 50,
          y: 120,
          width: 240,
          height: 44,
          text: 'Assets — £1,000',
        ),
      ];
      payload.vectorShapes = <VectorShapeItem>[
        const VectorShapeItem(
          id: 'vs_1',
          kind: VectorShapeKind.rect,
          x: 40,
          y: 80,
          width: 120,
          height: 60,
          strokeWidth: 2.0,
        ),
      ];
      payload.accountingShapes = <AccountingShapeItem>[
        AccountingShapeItem.createBlank(
          id: 'acc_1',
          kind: AccountingShapeKind.tAccount,
          x: 200,
          y: 150,
        ),
      ];
      payload.outline = <OutlineEntry>[
        const OutlineEntry(
          id: 'ol_1',
          title: 'Balance Sheet',
          pageNumber: 1,
          worldY: -0.0,
        ),
      ];
      await ws.savePagePayload(activePage.id);
      await ws.saveViewport(
        activePage.id,
        const PersistedViewport(
          tx: 0,
          ty: 0,
          scale: 1.0,
          worldY: 280.0,
          updatedAtMs: 1700000000000,
        ),
      );

      final extraDeletedPage = await ws.createPage(
        activeNb.id,
        ws.sectionsForNotebook(activeNb.id).first.id,
        'Trashed Page',
      );
      await ws.deletePage(extraDeletedPage.id);

      deletedNb = await ws.createNotebook('Old Module');
      deletedNbPage = ws.pagesForNotebook(deletedNb.id).first;
      await ws.deleteNotebook(deletedNb.id);

      await todos.replaceAll(<SlopTodoItem>[
        const SlopTodoItem(
          id: 'td_1',
          title: 'Revise Week 4',
          order: 0,
          createdAtMs: 1700000000000,
          updatedAtMs: 1700000001000,
          urgent: true,
          dueDateIso: '2026-12-10',
          notes: 'Bring calculator',
          subtasks: <SlopSubtask>[
            SlopSubtask(id: 'sub_1', title: 'Part A', completed: true),
            SlopSubtask(id: 'sub_2', title: 'Part B', completed: false),
          ],
        ),
        const SlopTodoItem(
          id: 'td_2',
          title: 'Archived reading',
          order: 1,
          createdAtMs: 1700000002000,
          updatedAtMs: 1700000003000,
          completed: true,
        ),
      ]);
    });

    final syncEngine = SyncEngine(
      workspace: ws,
      settingsStore: settings,
      httpClient: MockClient((_) async => http.Response('{}', 200)),
    );
    addTearDown(syncEngine.dispose);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Scaffold(
          body: MigrationWizardDialog(
            tokens: tokens,
            workspace: ws,
            settingsStore: settings,
            syncEngine: syncEngine,
            todoStore: todos,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final exportBtn = find.text('Export .json backup');
    await tester.ensureVisible(exportBtn);
    await tester.tap(exportBtn);
    await tester.pumpAndSettle();

    expect(storage.exports, hasLength(1));
    final exported = storage.exports.single;
    expect(exported.mimeType, 'application/json');
    expect(exported.fileName, endsWith('.json'));

    final rawJson = utf8.decode(exported.bytes);
    final root = Map<String, Object?>.from(jsonDecode(rawJson) as Map);
    expect(root['app'], 'slopnotes');
    expect(root['version'], 1);
    expect(root['notebookCount'], ws.activeNotebooks.length);
    expect(root['pageCount'], ws.activePages.length);

    final state = Map<String, Object?>.from(root['state'] as Map);
    expect(state.keys.toList(), <String>[
      'notebooks',
      'sections',
      'pages',
      'templates',
      'stats',
    ]);
    expect(state.containsKey('todos'), isFalse);

    // JS JSON.stringify parity: integral numbers must not carry `.0` (including `-0.0`).
    final serializedState = jsonEncode(state);
    expect(
      RegExp(r':\s*-?\d+\.0(?=[,}\]])').hasMatch(serializedState),
      isFalse,
      reason: 'Exported state must serialize integral doubles without .0',
    );
    expect(serializedState, contains('"opacity":1'));
    expect(serializedState, contains('"x":50'));
    expect(serializedState, contains('"width":240'));
    expect(serializedState, contains('"height":44'));
    expect(serializedState, contains('"scale":1'));
    expect(serializedState, contains('"worldY":280'));
    expect(serializedState, contains('"yOffset":0'));
    expect(
      root['checksum'],
      MigrationService.computeWebChecksum(serializedState),
    );

    final exportedPages = (state['pages'] as List)
        .cast<Map<String, Object?>>();
    final exportedDeletedNbPage = exportedPages.firstWhere(
      (p) => p['id'] == deletedNbPage.id,
    );
    expect(exportedDeletedNbPage['deleted'], isTrue);

    final exportedTodos = (root['todos'] as List).cast<Map<String, Object?>>();
    expect(exportedTodos, hasLength(2));
    expect(exportedTodos.first['done'], isFalse);
    expect(exportedTodos.first['priority'], 'urgent');
    expect(exportedTodos.first['details'], 'Bring calculator');
    expect(
      ((exportedTodos.first['subtasks'] as List).first as Map)['done'],
      isTrue,
    );

    // Round-trip into fresh stores
    late MigrationReport report;
    late WorkspaceStore ws2;
    late TodoStore todos2;
    await tester.runAsync(() async {
      final storage2 = MemoryPlatformStorage();
      ws2 = WorkspaceStore(storage: storage2)..seedInMemoryForTest();
      todos2 = TodoStore(storage: storage2)..seedInMemoryForTest();
      final settings2 = SettingsStore(storage: storage2)..seedInMemoryForTest();
      report = await MigrationService.importWebBackupJson(
        rawJson: rawJson,
        workspace: ws2,
        todoStore: todos2,
        settingsStore: settings2,
      );
    });

    expect(report.checksumValid, isTrue);
    expect(report.verified, isTrue, reason: report.warnings.join('; '));
    expect(report.warnings, isEmpty);
    expect(ws2.activeNotebooks.length, ws.activeNotebooks.length);
    expect(ws2.activePages.length, ws.activePages.length);
    expect(ws2.deletedNotebooks.map((n) => n.id), contains(deletedNb.id));
    expect(ws2.pageById(activePage.id)?.textBoxes.single.text, 'Assets — £1,000');
    expect(ws2.pageById(activePage.id)?.strokeCount, 1);

    expect(todos2.allItems.length, todos.allItems.length);
    final importedFirst = todos2.allItems.firstWhere((t) => t.id == 'td_1');
    expect(importedFirst.title, 'Revise Week 4');
    expect(importedFirst.urgent, isTrue);
    expect(importedFirst.dueDateIso, '2026-12-10');
    expect(importedFirst.notes, 'Bring calculator');
    expect(importedFirst.subtasks, hasLength(2));
    expect(importedFirst.subtasks[0].completed, isTrue);
    expect(importedFirst.subtasks[1].completed, isFalse);
    final importedSecond = todos2.allItems.firstWhere((t) => t.id == 'td_2');
    expect(importedSecond.completed, isTrue);
  });
}
