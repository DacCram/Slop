import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/main.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/notes_export_service.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';

void main() {
  testWidgets('Editor insert menu exposes website insert actions', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final previews = PreviewStore(storage: storage);
    final todos = TodoStore(storage: storage)..seedInMemoryForTest();

    await tester.pumpWidget(
      SlopNotesApp(
        storageOverride: storage,
        settingsStoreOverride: settings,
        workspaceStoreOverride: ws,
        previewStoreOverride: previews,
        todoStoreOverride: todos,
      ),
    );
    await tester.pump();
    await tester.tap(find.text('Resume Page'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    final page = ws.activePages.first;
    final before = ws.peekCachedPayload(page.id)?.textBoxes.length ?? 0;
    await tester.tap(find.byTooltip('Import / Insert'));
    await tester.pump();

    for (final label in <String>[
      'Picture',
      'Audio clip',
      'Text Box',
      'Checklist',
      'Table (text grid)',
      'Web Clip',
      'Pin / Find Tags',
    ]) {
      expect(find.text(label), findsOneWidget, reason: 'Missing $label');
    }

    await tester.tap(find.text('Text Box'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    final after = ws.peekCachedPayload(page.id)?.textBoxes.length ?? 0;
    expect(after, before + 1);
  });

  testWidgets('Page Studio exposes page size and export actions', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final previews = PreviewStore(storage: storage);
    final todos = TodoStore(storage: storage)..seedInMemoryForTest();

    await tester.pumpWidget(
      SlopNotesApp(
        storageOverride: storage,
        settingsStoreOverride: settings,
        workspaceStoreOverride: ws,
        previewStoreOverride: previews,
        todoStoreOverride: todos,
      ),
    );
    await tester.pump();
    await tester.tap(find.text('Resume Page'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    final page = ws.activePages.first;
    await tester.tap(find.byTooltip('Paper & Tools'));
    await tester.pump();
    for (final label in <String>[
      'PAGE STUDIO',
      'Reading Mode',
      'Relink Original PDF',
      'Export & Slopcards',
      'Version History',
      'Save Template',
      'Protect Section',
    ]) {
      expect(find.text(label), findsOneWidget, reason: 'Missing $label');
    }

    await tester.tap(find.text('A4'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(ws.pageById(page.id)?.webExtra?['paperSize'], 'A4');
  });

  test('Slopcards CSV and SVG export carry page content', () {
    final payload = PagePayload(
      inkDoc: InkDocument(),
      textBoxes: <TextBoxItem>[
        const TextBoxItem(
          id: 'tb1',
          x: 10,
          y: 20,
          text: 'Question, with comma::Answer "quoted"',
        ),
      ],
      vectorShapes: const <VectorShapeItem>[],
      accountingShapes: const <AccountingShapeItem>[],
      outline: const <OutlineEntry>[],
    );
    final page = NotePage(
      id: 'p1',
      notebookId: 'nb1',
      sectionId: 's1',
      title: 'Lecture & Notes',
      order: 1,
      createdAtMs: 1,
      updatedAtMs: 1,
    );
    final csv = NotesExportService.slopcardsCsv(page, payload);
    expect(csv, contains('"Question, with comma"'));
    expect(csv, contains('"Answer ""quoted"""'));
    final svg = NotesExportService.pageSvg(page, payload);
    expect(svg, contains('<svg'));
    expect(svg, contains('Lecture &amp; Notes'));
  });
}
