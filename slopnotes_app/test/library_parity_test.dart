import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/screens/library_screen.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/glass/glass.dart';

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

  Widget buildLibrary({
    required WorkspaceStore workspace,
    required String initialTab,
    required List<NotePage> opened,
    List<NoteNotebook> openedNotebooks = const <NoteNotebook>[],
  }) {
    return MaterialApp(
      theme: tokens.toThemeData(),
      home: LibraryScreen(
        tokens: tokens,
        workspace: workspace,
        initialTab: initialTab,
        onBack: () {},
        onOpenPage: opened.add,
        onOpenNotebook: openedNotebooks.add,
      ),
    );
  }

  Finder fieldWithHint(String hint) {
    return find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.hintText == hint,
    );
  }

  Future<WorkspaceStore> workspaceWithTemplate() {
    final ws = WorkspaceStore(storage: MemoryPlatformStorage());
    return ws.applyImportedOrSyncedEntities(
      notebooks: <NoteNotebook>[
        NoteNotebook(
          id: 'nb_test',
          title: 'Study Lab',
          colorHex: '#D97757',
          createdAtMs: 100,
          updatedAtMs: 100,
        ),
      ],
      templates: <Map<String, Object?>>[
        <String, Object?>{
          'id': 'tpl_test',
          'name': 'Exam Review',
          'paperTemplate': 'lined',
          'paperSize': 'A4',
          'paperOrientation': 'portrait',
          'paperColor': '#FBF6EA',
          'lineColor': '#B8C4B8',
          'createdAt': 42,
          'updatedAt': '2026-01-01T00:00:00.000Z',
          'strokes': <Object?>[
            <String, Object?>{
              'id': 'st_test',
              'tool': 'pen',
              'color': '#111111',
              'points': <Object?>[
                <String, Object?>{
                  'x': 12.0,
                  'y': 24.0,
                  'p': 0.8,
                  'tx': 0.1,
                  'ty': 0.0,
                },
              ],
            },
          ],
          'textBoxes': <Object?>[
            <String, Object?>{
              'id': 'tb_test',
              'x': 20.0,
              'y': 30.0,
              'width': 180.0,
              'height': 40.0,
              'text': 'Template body',
              'fontSize': 15.0,
              'color': '#1A1A1A',
            },
          ],
          'tables': <Object?>[],
        },
      ],
    ).then((_) => ws);
  }

  testWidgets('Templates tab matches website copy and Use/Delete are live', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final emptyWs = WorkspaceStore(storage: MemoryPlatformStorage());
    final opened = <NotePage>[];
    await tester.pumpWidget(
      buildLibrary(
        workspace: emptyWs,
        initialTab: 'templates',
        opened: opened,
      ),
    );

    expect(
      find.text(
        'No custom templates saved yet. Use Page Studio > Save Template inside any page.',
      ),
      findsOneWidget,
    );

    final ws = await workspaceWithTemplate();
    final openedFromTemplate = <NotePage>[];
    await tester.pumpWidget(
      buildLibrary(
        workspace: ws,
        initialTab: 'templates',
        opened: openedFromTemplate,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Exam Review'), findsOneWidget);
    expect(find.text('Lined'), findsOneWidget);
    expect(find.text('A4'), findsOneWidget);
    expect(
      find.text(
        'No custom templates saved yet. Use Page Studio > Save Template inside any page.',
      ),
      findsNothing,
    );

    await tester.tap(find.widgetWithText(GlassCapsule, 'Use'));
    await tester.pumpAndSettle();

    expect(openedFromTemplate, hasLength(1));
    final created = openedFromTemplate.single;
    expect(created.title, 'Exam Review Copy');
    expect(ws.pageById(created.id), isNotNull);
    expect(
      ws.pageById(created.id)!.textBoxes.map((box) => box.text),
      contains('Template body'),
    );
    expect(
      ws.peekCachedPayload(created.id)!.inkDoc.totalStrokeCount,
      1,
    );

    await tester.tap(find.widgetWithText(GlassCapsule, 'Delete'));
    await tester.pumpAndSettle();

    expect(ws.templates.single['deleted'], isTrue);
    expect(find.text('Exam Review'), findsNothing);
    expect(
      find.text(
        'No custom templates saved yet. Use Page Studio > Save Template inside any page.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('Notebook sort, view, folders and creation controls are live', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage());
    await ws.applyImportedOrSyncedEntities(
      notebooks: <NoteNotebook>[
        NoteNotebook(
          id: 'nb_zebra',
          title: 'Zebra Notes',
          colorHex: '#7C3AED',
          createdAtMs: 200,
          updatedAtMs: 200,
          folder: 'Science',
        ),
        NoteNotebook(
          id: 'nb_alpha',
          title: 'Alpha Notes',
          colorHex: '#D97757',
          createdAtMs: 100,
          updatedAtMs: 100,
          folder: 'Arts',
        ),
      ],
    );

    final opened = <NotePage>[];
    final openedNotebooks = <NoteNotebook>[];
    await tester.pumpWidget(
      buildLibrary(
        workspace: ws,
        initialTab: 'all',
        opened: opened,
        openedNotebooks: openedNotebooks,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('library-notebook-grid')), findsOneWidget);
    expect(find.byKey(const Key('library-notebook-list')), findsNothing);

    await tester.tap(find.byTooltip('List view'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('library-notebook-grid')), findsNothing);
    expect(find.byKey(const Key('library-notebook-list')), findsOneWidget);

    expect(
      tester.getCenter(find.text('Zebra Notes')).dy,
      lessThan(tester.getCenter(find.text('Alpha Notes')).dy),
    );

    await tester.tap(find.byKey(const ValueKey('library-sort')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('library-sort-name')));
    await tester.pumpAndSettle();

    expect(
      tester.getCenter(find.text('Alpha Notes')).dy,
      lessThan(tester.getCenter(find.text('Zebra Notes')).dy),
    );

    await tester.tap(find.widgetWithText(GlassCapsule, 'Science'));
    await tester.pumpAndSettle();
    expect(find.text('Alpha Notes'), findsNothing);
    expect(find.text('Zebra Notes'), findsOneWidget);

    await tester.enterText(fieldWithHint('New folder...'), 'Music');
    await tester.tap(find.widgetWithText(GlassCapsule, 'Folder'));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(GlassCapsule, 'Music'), findsOneWidget);
    expect(
      tester.widget<TextField>(fieldWithHint('Folder (optional)')).controller!.text,
      'Music',
    );

    await tester.enterText(fieldWithHint('New notebook name...'), 'Jazz History');
    await tester.tap(find.widgetWithText(GlassCapsule, 'Notebook'));
    await tester.pumpAndSettle();

    final created = ws.activeNotebooks.firstWhere(
      (nb) => nb.title == 'Jazz History',
    );
    expect(created.folder, 'Music');

    // Switch back to Grid view and verify delete-to-trash orb on card
    await tester.tap(find.byTooltip('Grid view'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Move to Recycle Bin'), findsWidgets);
    await tester.tap(find.byTooltip('Move to Recycle Bin').first);
    await tester.pumpAndSettle();
    expect(ws.deletedNotebooks, isNotEmpty);

    // Switch to Recycle Bin via SlopLiquidSegmentedRow
    await tester.tap(find.textContaining('Recycle Bin').first);
    await tester.pumpAndSettle();
    expect(find.text('Empty Recycle Bin'), findsOneWidget);
  });

  test('Save Template round-trips page content into a new page', () async {
    final ws = WorkspaceStore(storage: MemoryPlatformStorage());
    final notebook = NoteNotebook(
      id: 'nb_template_source',
      title: 'Template Source',
      colorHex: '#D97757',
      createdAtMs: 10,
      updatedAtMs: 10,
    );
    final section = NoteSection(
      id: 'sec_template_source',
      notebookId: notebook.id,
      title: 'Notes',
      colorHex: '#D97757',
      order: 1,
      createdAtMs: 10,
      updatedAtMs: 10,
    );
    final page = NotePage(
      id: 'pg_template_source',
      notebookId: notebook.id,
      sectionId: section.id,
      title: 'Exam Layout',
      order: 1,
      createdAtMs: 10,
      updatedAtMs: 10,
      webExtra: <String, Object?>{
        'paperSize': 'A4',
        'paperOrientation': 'portrait',
      },
    );
    final payload = PagePayload(
      inkDoc: InkDocument(pages: <int, List<InkStroke>>{
        0: <InkStroke>[
          InkStroke(
            id: 'st_template',
            pageIndex: 0,
            points: <InkPoint>[
              InkPoint(x: 0.4, y: 0.5, pressure: 0.8, tilt: 0),
              InkPoint(x: 0.6, y: 0.7, pressure: 0.8, tilt: 0),
            ],
          ),
        ],
      }),
      textBoxes: <TextBoxItem>[
        const TextBoxItem(
          id: 'tb_template',
          x: 120,
          y: 180,
          text: 'Exam answer',
        ),
      ],
      vectorShapes: const <VectorShapeItem>[],
      accountingShapes: const <AccountingShapeItem>[],
      outline: const <OutlineEntry>[],
    );
    await ws.applyImportedOrSyncedEntities(
      notebooks: <NoteNotebook>[notebook],
      sections: <NoteSection>[section],
      pages: <({NotePage page, PagePayload payload})>[
        (page: page, payload: payload),
      ],
    );

    final template = await ws.saveTemplate(page.id, name: 'Exam Review');
    expect(template, isNotNull);
    expect(template!['name'], 'Exam Review');
    expect(template['paperTemplate'], 'blank');
    expect(template['paperSize'], 'A4');
    expect(ws.templates.any((t) => t['id'] == template['id']), isTrue);

    final created = await ws.createPageFromTemplate(
      template['id']!.toString(),
      notebookId: notebook.id,
      sectionId: section.id,
    );
    expect(created, isNotNull);
    final copied = await ws.loadPagePayload(created!.id);
    expect(copied.textBoxes.single.text, 'Exam answer');
    expect(copied.inkDoc.totalStrokeCount, 1);
  });
}
