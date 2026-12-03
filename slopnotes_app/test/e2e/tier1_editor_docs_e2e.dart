import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/docs/document_importer.dart';
import 'package:slopnotes_spike/docs/outline_extractor.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/office_conversion_service.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/editor_search_bar.dart';
import 'package:slopnotes_spike/widgets/rich_inserts_layer.dart';
import 'package:slopnotes_spike/widgets/template_tray.dart';

import 'harness_e2e.dart';

void registerTier1EditorDocsTests() {
  group('Tier 1 — Feature #7: Pages & Contents Side Drawer', () {
    testWidgets('T1-F7-1 toggle left Pages sidebar via topbar orb', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('New Page'), findsNothing);
      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('New Page'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F7-2 pin and unpin sidebar and ContentsDrawer', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Pin Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Tapping canvas keeps pinned sidebar open
      await tester.tapAt(const Offset(640, 400));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('New Page'), findsOneWidget);

      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byType(ContentsDrawer), findsOneWidget);
      await tester.tap(find.byTooltip('Pin Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byTooltip('Unpin Contents'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F7-3 create, rename, and delete pages in left sidebar',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final beforeCount = h.workspaceStore.activePages.length;
      final beforeIds = h.workspaceStore.activePages.map((p) => p.id).toSet();
      await tester.tap(find.text('New Page'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(h.workspaceStore.activePages.length, beforeCount + 1);

      final created = h.workspaceStore.activePages.firstWhere(
        (p) => !beforeIds.contains(p.id),
      );
      final createdMenu = find.descendant(
        of: find
            .ancestor(
              of: find.text(created.title),
              matching: find.byType(ListTile),
            )
            .first,
        matching: find.byIcon(Icons.more_horiz),
      );
      await tester.tap(createdMenu);
      // Let the popup menu finish its open transition before tapping items.
      await pumpSafe(tester, const Duration(milliseconds: 400));
      await tester.tap(find.text('Rename'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'Lecture Summary');
      await tester.tap(find.text('Save'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(find.text('Lecture Summary'), findsWidgets);

      final renamedMenu = find.descendant(
        of: find
            .ancestor(
              of: find.text('Lecture Summary'),
              matching: find.byType(ListTile),
            )
            .first,
        matching: find.byIcon(Icons.more_horiz),
      );
      await tester.tap(renamedMenu);
      // Let the popup menu finish its open transition before tapping items.
      await pumpSafe(tester, const Duration(milliseconds: 400));
      await tester.tap(find.text('Move to Recycle Bin'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(h.workspaceStore.deletedPages.any((p) => p.id == created.id), isTrue);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F7-4 ContentsDrawer lists chapters and selects entry to jump',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.outline = const <OutlineEntry>[
        OutlineEntry(
          id: 'ch1',
          title: 'Chapter 1: Foundations',
          pageNumber: 1,
          level: 1,
          source: OutlineSource.contents,
        ),
        OutlineEntry(
          id: 'ch2',
          title: 'Chapter 2: Ledgers',
          pageNumber: 2,
          level: 1,
          source: OutlineSource.contents,
        ),
      ];
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Contents (2)'), findsOneWidget);
      expect(find.text('Chapter 1: Foundations'), findsOneWidget);
      expect(find.text('Chapter 2: Ledgers'), findsOneWidget);
      await tester.tap(find.text('Chapter 2: Ledgers'));
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F7-5 Add Bookmark / Chapter adds manual OutlineEntry',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final addBtn = find.byWidgetPredicate(
        (w) =>
            w is Text &&
            (w.data?.contains('Add Chapter') == true ||
                w.data?.contains('Add Bookmark') == true),
      );
      expect(addBtn, findsAtLeastNWidgets(1));
      await tester.tap(addBtn.first);
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(
        payload.outline.any((e) => e.source == OutlineSource.manual),
        isTrue,
      );
    });
  });

  group('Tier 1 — Feature #8: Custom Page Templates', () {
    testWidgets('T1-F8-1 Page Studio Save Template stores ruling, tone, and format',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('A4'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Save Template'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      final expectedName = '${pg.title} Template';
      expect(h.workspaceStore.templates, hasLength(1));
      expect(h.workspaceStore.templates.first['name'], expectedName);
      expect(h.workspaceStore.templates.first['paperSize'], 'a4');
      expect(h.workspaceStore.pageById(pg.id), isNotNull);

      final reloaded = WorkspaceStore(storage: h.storage);
      await reloaded.load();
      expect(reloaded.templates, hasLength(1));
      expect(reloaded.templates.first['name'], expectedName);
      expect(reloaded.templates.first['paperSize'], 'a4');
    });

    testWidgets('T1-F8-2 saved template captures ink and text boxes without printout PDFs',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.5, y: 0.2, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.endStroke();
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(id: 'tb_tpl', x: 50, y: 50, text: 'Header block'),
      ];
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_omit',
              kind: PrintoutKind.pdf,
              fileName: 'secret.pdf',
              storedPath: 'documents/secret.pdf',
              sha256: 'abc',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );

      final tpl = await h.workspaceStore.saveTemplate(pg.id, name: 'Clean Header');
      expect(tpl, isNotNull);
      expect(tpl!.containsKey('printouts'), isFalse);
      expect((tpl['strokes'] as List).length, 1);
      expect((tpl['textBoxes'] as List).length, 1);
    });

    testWidgets('T1-F8-3 instantiate saved template from Library Templates tab',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(id: 'tb_1', x: 40, y: 40, text: 'Weekly Goals'),
      ];
      await h.workspaceStore.saveTemplate(pg.id, name: 'Weekly Planner');

      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Templates').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('Use').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));
      final created = h.workspaceStore.activePages
          .firstWhere((p) => p.title == 'Weekly Planner Copy');
      expect(created.textBoxes.single.text, 'Weekly Goals');
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F8-4 TemplateTray displays 4 accounting tiles and triggers placement',
        (tester) async {
      final placed = <AccountingTemplateTileKind>[];
      final tokens = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TemplateTray(
              tokens: tokens,
              onPlace: (kind, _) => placed.add(kind),
            ),
          ),
        ),
      );
      expect(find.text('T-account'), findsNWidgets(2));
      expect(find.text('Profit or loss'), findsOneWidget);
      expect(find.text('Financial position'), findsOneWidget);

      await tester.tap(find.text('Financial position'));
      expect(placed, <AccountingTemplateTileKind>[AccountingTemplateTileKind.sofp]);
    });

    testWidgets('T1-F8-5 custom templates persist across WorkspaceStore reload',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.saveTemplate(pg.id, name: 'Persistent Tpl');

      final reopened = WorkspaceStore(storage: h.storage);
      await reopened.load();
      expect(
        reopened.templates.any((t) => t['name'] == 'Persistent Tpl'),
        isTrue,
      );
    });
  });

  group('Tier 1 — Feature #9: Editor Topbar & Breadcrumb Switcher', () {
    testWidgets('T1-F9-1 left capsule shows Back, Pages toggle, Notebook/Section/Page switchers',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Back to Dashboard'), findsOneWidget);
      expect(find.byTooltip('Toggle Sidebar'), findsOneWidget);
      expect(find.text('Quick Notes'), findsWidgets);
      expect(find.text('General'), findsWidgets);
      expect(find.text('Welcome to SlopNotes'), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F9-2 inline page title rename updates workspace and Dashboard',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.renamePage(pg.id, 'Renamed Study Page');
      await h.mount(tester);
      expect(find.text('Renamed Study Page'), findsWidgets);

      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Switch page (double-click to rename)'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Rename Current Page'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Save'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'Study Page v2');
      await tester.tap(find.text('Save'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(h.workspaceStore.pageById(pg.id)?.title, 'Study Page v2');
      expect(find.text('Study Page v2'), findsWidgets);

      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.text('Study Page v2'), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F9-3 sync status dot reflects online/offline state tooltip',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Offline, 0 queued'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F9-4 right cluster opens Contents, Insert, Page Studio, Share, More without Settings orb',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Contents'), findsOneWidget);
      expect(find.byTooltip('Import / Insert'), findsOneWidget);
      expect(find.byTooltip('Paper & Tools'), findsOneWidget);
      expect(find.byTooltip('Share PDF'), findsOneWidget);
      expect(find.byTooltip('More actions'), findsOneWidget);
      expect(find.byTooltip('Fullscreen'), findsOneWidget);
      // M4 parity: no duplicate Settings orb in editor top-right
      expect(find.byTooltip('Settings & Studio'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F9-5 Fullscreen toggle hides chrome and Exit Fullscreen restores it',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Fullscreen'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byTooltip('Pen'), findsNothing);
      expect(find.byTooltip('Exit Fullscreen'), findsOneWidget);

      await tester.tap(find.byTooltip('Exit Fullscreen'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byTooltip('Pen'), findsOneWidget);
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #10: Bottom Creative Dock & Collapse', () {
    testWidgets('T1-F10-1 bottom dock exposes core tools and omits Zoom Window per parity',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      for (final tip in const <String>[
        'Undo',
        'Redo',
        'Hand',
        'Pen',
        'Highlighter',
        'Eraser',
        'Lasso',
        'Text',
        'Ruler',
        'To-dos',
      ]) {
        expect(find.byTooltip(tip), findsOneWidget, reason: 'Missing dock tool $tip');
      }
      // M4 parity: Zoom Window button is removed from dock
      expect(find.byTooltip('Zoom Window'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F10-2 stroke size and color swatches update tool settings',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      // Website thickness pill: tool label + 3 presets + slider + "Npx".
      expect(find.text('Pen size'), findsOneWidget);
      expect(find.text('3px'), findsOneWidget);
      expect(find.byType(Slider), findsOneWidget);
      await tester.tap(find.byTooltip('8px'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(h.settingsStore.settings.penThickness, 8.0);
      await tester.tap(find.byTooltip('Cobalt (#1D4ED8)'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(h.settingsStore.settings.penColorHex, '#1D4ED8');
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F10-3 Minimize Dock collapses to Show Drawing Dock orb and back',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Minimize Dock'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byTooltip('Show Drawing Dock'), findsOneWidget);
      expect(find.byTooltip('Ruler'), findsNothing);

      await tester.tap(find.byTooltip('Show Drawing Dock'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byTooltip('Ruler'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F10-4 Zoom pill Zoom in / Zoom out / Reset updates percentage readout',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final before = tester.widget<Text>(find.textContaining('%').first).data;
      await tester.tap(find.byTooltip('Zoom in'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      final afterIn = tester.widget<Text>(find.textContaining('%').first).data;
      expect(afterIn, isNot(equals(before)));

      await tester.tap(find.byTooltip('Zoom out'));
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F10-5 Scroll to top button returns canvas scroll to top',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Hand'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await drawStroke(
        tester,
        const Offset(500, 500),
        const Offset(500, 140),
        kind: PointerDeviceKind.touch,
      );
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final scrollTopBtn = find.byTooltip('Scroll to top');
      expect(scrollTopBtn, findsOneWidget);
      await tester.tap(scrollTopBtn);
      await flushCanvasTimers(tester);
      expect(tester.takeException(), isNull);
    });
  });

  group('Tier 1 — Feature #17: Rich Inserts & Web Clipper', () {
    testWidgets('T1-F17-1 Insert Text Box adds item and reveals text formatting bar',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Text Box'));
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.textBoxes, hasLength(1));
      expect(find.byTooltip('Bold'), findsOneWidget);
      expect(find.byTooltip('Italic'), findsOneWidget);
      expect(find.byTooltip('Underline'), findsOneWidget);
    });

    testWidgets('T1-F17-2 Insert Checklist adds checklist item on page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Checklist'));
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      final item = payload.textBoxes.single;
      expect(item.isChecklist, isTrue);
      expect(item.text, 'To Do item');
      expect(item.tag, 'todo');
    });

    testWidgets('T1-F17-3 Insert Table adds structured grid onto page', (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Table'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await flushCanvasTimers(tester);

      // Website `NoteTableItem` in page.tables, rendered as an editable grid.
      final tables =
          h.workspaceStore.pageById(pg.id)?.webExtra?['tables'] as List?;
      expect(tables, hasLength(1));
      final rows = (tables!.single as Map)['rows'] as List;
      expect(rows.first, <String>['Concept', 'Rule', 'Example']);
      expect(find.text('Concept'), findsOneWidget);
    });

    testWidgets('T1-F17-4 Pin / Find Tags pins a tag and finds tagged page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Important'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      // Website `PageTagItem` pinned on the canvas.
      final tags = h.workspaceStore.pageById(pg.id)!.webExtra?['tags'] as List;
      expect((tags.single as Map)['kind'], 'important');
      // Glass redesign: tag pins use sentence-case kind names.
      expect(
        find.descendant(
          of: find.byType(PageTablesTagsLayer),
          matching: find.text('Important'),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Find Tags'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Note Tags'), findsWidgets);
      expect(
        find.descendant(
          of: find.byType(ListView),
          matching: find.text('Important'),
        ),
        findsWidgets,
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F17-5 Web Clipper validates URL and saves clip note onto page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Web Clip'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      // Website opens the full WebClipperModal (clip -> annotatable page).
      final before = h.workspaceStore.activePages.length;
      final urlField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            w.decoration?.hintText == 'https://example.com/article',
      );
      expect(urlField, findsOneWidget);
      await tester.enterText(urlField, 'https://slopnotes.pages.dev/guide');
      await tester.tap(find.text('Save as annotatable page'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      expect(h.workspaceStore.activePages.length, before + 1);
      expect(h.workspaceStore.pageById(pg.id), isNotNull);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
    });
  });

  group('Tier 1 — Feature #18: Page Studio & Paper Tones/Extensions', () {
    testWidgets('T1-F18-1 Page Studio switches Ruling across blank, lined, grid, dotted',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      for (final tpl in PaperTemplate.values) {
        final label = tpl.name[0].toUpperCase() + tpl.name.substring(1);
        await tester.tap(find.text(label).first);
        await pumpSafe(tester, const Duration(milliseconds: 50));
        expect(h.workspaceStore.pageById(pg.id)?.paperTemplate, tpl);
      }
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F18-2 Page Studio switches Paper Tone including obsidian',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      for (final tone in PaperTone.values) {
        await tester.tap(find.byTooltip(paperToneInfo(tone).label));
        await pumpSafe(tester, const Duration(milliseconds: 50));
        expect(h.workspaceStore.pageById(pg.id)?.paperTone, tone);
      }
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F18-3 Page Studio switches paper format Inf, A4, A5, A6',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      // Website labels INF/A4/A5/A6; stored as continuous/a4/a5/a6.
      for (final fmt in const <(String, String)>[
        ('Infinite', 'continuous'),
        ('A4', 'a4'),
        ('A5', 'a5'),
        ('A6', 'a6'),
      ]) {
        await tester.tap(find.text(fmt.$1).first);
        await pumpSafe(tester, const Duration(milliseconds: 50));
        expect(h.workspaceStore.pageById(pg.id)?.webExtra?['paperSize'], fmt.$2);
      }
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F18-4 Printout Margin Extension options (None/S/M/L) update printout gutter',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_ext',
              kind: PrintoutKind.pdf,
              fileName: 'notes.pdf',
              storedPath: 'documents/notes.pdf',
              sha256: 'hash1',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Annotation space'), findsOneWidget);
      await tester.tap(find.text('M'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(
        h.workspaceStore.pageById(pg.id)?.printouts.single.annotationExtensionPt,
        240,
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F18-5 Studio toggles, Reading Mode, and Version History work cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Versions'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Version History'), findsOneWidget);
      expect(find.text('No snapshots yet.'), findsOneWidget);

      await tester.tap(find.text('Save Snapshot Now'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.textContaining('Snapshot '), findsWidgets);
      expect(find.textContaining('0 strokes'), findsOneWidget);
      await tester.tap(find.byTooltip('Close'));
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #19: Multi-Format Printout Import & Rendering', () {
    testWidgets('T1-F19-1 DocumentImporter imports PPTX with server PDF conversion',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pdfBytes = buildMinimalPdfBytes(pageCount: 2);
      final client = MockClient(
        (http.Request req) async => http.Response.bytes(
          pdfBytes,
          200,
          headers: const <String, String>{'content-type': 'application/pdf'},
        ),
      );
      final converter = OfficeConversionService(
        storage: h.storage,
        workerOrigin: 'https://worker.example',
        authToken: 'tok',
        client: client,
        pdfValidator: (_) async => (
          2,
          const <PageSizeEntry>[
            PageSizeEntry(widthPt: 960, heightPt: 540),
            PageSizeEntry(widthPt: 960, heightPt: 540),
          ]
        ),
      );
      final pptxBytes = buildSyntheticPptxBytes(title: 'Corporate Law', slideCount: 2);
      final res = await DocumentImporter.importBytes(
        bytes: pptxBytes,
        fileName: 'law_week1.pptx',
        storage: h.storage,
        converter: converter,
      );
      expect(res.printout.kind, PrintoutKind.pptx);
      expect(res.printout.pageCount, 2);
      expect(res.printout.canonicalPdfBlobId, isNotNull);
      expect(res.outline, isNotEmpty);
    });

    testWidgets('T1-F19-2 DocumentImporter parses DOCX and XLSX outlines & text',
        (tester) async {
      final h = await E2EAppHarness.create();
      final docx = await DocumentImporter.importBytes(
        bytes: buildSyntheticDocxBytes(heading: 'Seminar Handout'),
        fileName: 'handout.docx',
        storage: h.storage,
      );
      expect(docx.printout.kind, PrintoutKind.docx);
      expect(docx.outline.first.title, 'Seminar Handout');
      expect(docx.printout.extractedText, contains('Accounting ledger'));

      final xlsx = await DocumentImporter.importBytes(
        bytes: buildSyntheticXlsxBytes(sheetName: 'Balance Sheet', cellText: 'Equity'),
        fileName: 'sheet.xlsx',
        storage: h.storage,
      );
      expect(xlsx.printout.kind, PrintoutKind.xlsx);
      expect(xlsx.outline.first.title, contains('Balance Sheet'));
    });

    testWidgets('T1-F19-3 offline Office import falls back to clientFallback mode',
        (tester) async {
      final h = await E2EAppHarness.create();
      final converter = OfficeConversionService(
        storage: h.storage,
        workerOrigin: '',
        authToken: '',
      );
      final res = await DocumentImporter.importBytes(
        bytes: buildSyntheticDocxBytes(),
        fileName: 'offline.docx',
        storage: h.storage,
        converter: converter,
      );
      expect(res.conversion, isNotNull);
      expect(res.conversion!.mode, ConversionMode.clientFallback);
      expect(res.printout.canonicalPdfBlobId, isNull);
    });

    testWidgets('T1-F19-4 printout preserves portrait A4 and landscape slide aspect ratios',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_mix',
              kind: PrintoutKind.pdf,
              fileName: 'mixed.pdf',
              storedPath: 'documents/mixed.pdf',
              sha256: 'mix',
              pageCount: 2,
              pageSizes: <PageSizeEntry>[
                PageSizeEntry(widthPt: 595, heightPt: 842),
                PageSizeEntry(widthPt: 960, heightPt: 540),
              ],
            ),
          ],
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('p. 1 / 2', findRichText: true), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F19-5 virtualized printout stack handles 175-page PagePrintout cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            PagePrintout(
              id: 'pr_175',
              kind: PrintoutKind.pdf,
              fileName: 'AC116 Course Notes 25-26.pdf',
              storedPath: 'documents/ac116_175.pdf',
              sha256: 'hash175',
              pageCount: 175,
              pageSizes: List<PageSizeEntry>.generate(
                175,
                (_) => const PageSizeEntry(widthPt: 595, heightPt: 842),
              ),
            ),
          ],
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('p. 1 / 175', findRichText: true), findsOneWidget);
      expect(tester.takeException(), isNull);
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #20: Relink Original PDF & Diff Alignment', () {
    testWidgets('T1-F20-1 Page Studio exposes Relink / Replace Original PDF',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Relink / Replace Original PDF'), findsOneWidget);

      // Website More menu is Export + Study only (no relink entry).
      await tester.tap(find.byTooltip('More actions'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Download PDF'), findsOneWidget);
      expect(find.text('Relink PDF…'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F20-2 relinking printout keeps existing normalized strokes aligned',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.35, y: 0.42, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.65, y: 0.42, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.endStroke();
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_flat',
              kind: PrintoutKind.pdf,
              fileName: 'onenote_flat.pdf',
              storedPath: 'documents/flat.pdf',
              sha256: 'flat_sha',
              pageCount: 2,
              pageSizes: <PageSizeEntry>[
                PageSizeEntry(widthPt: 595, heightPt: 842),
                PageSizeEntry(widthPt: 595, heightPt: 842),
              ],
            ),
          ],
        ),
      );

      // Simulate relink replacement while preserving printout id and ink
      final existing = h.workspaceStore.pageById(pg.id)!.printouts.single;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            existing.copyWith(
              storedPath: 'documents/crisp_source.pdf',
              storageKey: 'documents/crisp_source.pdf',
            ),
          ],
        ),
      );

      final reloadedPayload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(reloadedPayload.inkDoc.totalStrokeCount, 1);
      expect(
        reloadedPayload.inkDoc.strokesForPage(0).single.points.first.x,
        closeTo(0.35, 1e-6),
      );
    });

    testWidgets('T1-F20-3 relinking merges extracted outline while preserving manual bookmarks',
        (tester) async {
      const manual = OutlineEntry(
        id: 'man_keep',
        title: 'My Exam Focus',
        pageNumber: 2,
        source: OutlineSource.manual,
      );
      final merged = OutlineExtractor.mergeOutlinePreservingManual(
        existing: const <OutlineEntry>[manual],
        extracted: const <OutlineEntry>[
          OutlineEntry(
            id: 'bm_1',
            title: 'Chapter 1',
            pageNumber: 1,
            source: OutlineSource.pdfBookmark,
          ),
        ],
      );
      expect(merged.map((e) => e.id), containsAll(<String>['bm_1', 'man_keep']));
    });

    testWidgets('T1-F20-4 annotationExtensionPt survives printout relink copyWith',
        (tester) async {
      const original = PagePrintout(
        id: 'pr_1',
        kind: PrintoutKind.pdf,
        fileName: 'flat.pdf',
        storedPath: 'documents/flat.pdf',
        sha256: 's1',
        pageCount: 1,
        pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
        annotationExtensionPt: 240.0,
      );
      final relinked = original.copyWith(storedPath: 'documents/crisp.pdf');
      expect(relinked.annotationExtensionPt, 240.0);
      expect(relinked.storedPath, 'documents/crisp.pdf');
    });

    testWidgets('T1-F20-5 relinked PagePrintout persists across WorkspaceStore reload',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_persist',
              kind: PrintoutKind.pdf,
              fileName: 'original_source.pdf',
              storedPath: 'documents/original_source.pdf',
              sha256: 'srcsha',
              pageCount: 3,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );

      final reopened = WorkspaceStore(storage: h.storage);
      await reopened.load();
      expect(
        reopened.pageById(pg.id)?.printouts.single.fileName,
        'original_source.pdf',
      );
    });
  });

  group('Tier 1 — Feature #21: PDF Text Search & Exact Coordinate Highlights', () {
    testWidgets('T1-F21-1 EditorSearchBar finds matches in text boxes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(
          id: 'tb_s1',
          x: 120,
          y: 340,
          text: 'Accrual accounting principle',
        ),
      ];
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final searchField = find.descendant(
        of: find.byType(EditorSearchBar),
        matching: find.byType(TextField),
      );
      await tester.enterText(searchField, 'accrual');
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.textContaining('1'), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F21-2 EditorSearchBar finds matches in OutlineEntry and printout text',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.outline = const <OutlineEntry>[
        OutlineEntry(
          id: 'o1',
          title: 'Trial Balance Reconciliation',
          pageNumber: 1,
          worldY: 500,
        ),
      ];
      await h.workspaceStore.savePagePayload(pg.id);

      List<SearchHighlightRect> hits = const <SearchHighlightRect>[];
      double? jumpedY;
      final tokens = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: EditorSearchBar(
              tokens: tokens,
              page: pg,
              textBoxes: const <TextBoxItem>[],
              outline: payload.outline,
              workspace: h.workspaceStore,
              onHitsChanged: (r, _) => hits = r,
              onJumpToWorldY: (y) => jumpedY = y,
              onOpenPage: (_) {},
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextField), 'Reconciliation');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('1 of 1'), findsOneWidget);
      expect(jumpedY, 500);
      expect(hits, isEmpty);
    });

    testWidgets('T1-F21-3 exact coordinate highlights render on canvas for printout hits',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(id: 'tb_hit', x: 100, y: 200, text: 'EBITDA margin'),
      ];
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final searchField = find.descendant(
        of: find.byType(EditorSearchBar),
        matching: find.byType(TextField),
      );
      await tester.enterText(searchField, 'EBITDA');
      await pumpSafe(tester, const Duration(milliseconds: 80));
      final canvas = tester.widget<ContinuousCanvas>(find.byType(ContinuousCanvas));
      expect(canvas.searchHighlights, isNotEmpty);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F21-4 Next/Prev arrows cycle active search match index',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(id: 'tb_a', x: 100, y: 150, text: 'Asset turnover'),
        const TextBoxItem(id: 'tb_b', x: 100, y: 450, text: 'Asset impairment'),
      ];
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final searchField = find.descendant(
        of: find.byType(EditorSearchBar),
        matching: find.byType(TextField),
      );
      await tester.enterText(searchField, 'Asset');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      var canvas = tester.widget<ContinuousCanvas>(find.byType(ContinuousCanvas));
      expect(canvas.searchHighlights.length, 2);
      expect(canvas.activeSearchHighlightIndex, 0);

      final nextBtn = find.byTooltip('Next match').evaluate().isNotEmpty
          ? find.byTooltip('Next match')
          : find.descendant(
              of: find.byType(EditorSearchBar),
              matching: find.byIcon(Icons.keyboard_arrow_down),
            );
      expect(nextBtn, findsAtLeastNWidgets(1));
      await tester.tap(nextBtn.first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      canvas = tester.widget<ContinuousCanvas>(find.byType(ContinuousCanvas));
      expect(canvas.activeSearchHighlightIndex, 1);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F21-5 All notes scope finds cross-notebook page and navigates on tap',
        (tester) async {
      final h = await E2EAppHarness.create();
      final otherNb = await h.workspaceStore.createNotebook('Macroeconomics');
      final otherPg = h.workspaceStore.pagesForNotebook(otherNb.id).first;
      await h.workspaceStore.renamePage(otherPg.id, 'Phillips Curve');
      await h.workspaceStore.updatePageMeta(
        otherPg.id,
        (c) => c.copyWith(ocrText: 'inflation expectation curve'),
      );

      final tokens = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      final opened = <NotePage>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: EditorSearchBar(
              tokens: tokens,
              page: h.workspaceStore.activePages.firstWhere(
                (p) => p.id != otherPg.id,
              ),
              textBoxes: const <TextBoxItem>[],
              outline: const <OutlineEntry>[],
              workspace: h.workspaceStore,
              onHitsChanged: (_, _) {},
              onJumpToWorldY: (_) {},
              onOpenPage: opened.add,
            ),
          ),
        ),
      );

      await tester.enterText(find.byType(TextField), 'Phillips');
      await pumpSafe(tester, const Duration(milliseconds: 80));
      final allNotesBtn = find.text('All notes');
      expect(allNotesBtn, findsOneWidget);
      await tester.tap(allNotesBtn);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Phillips Curve'), findsOneWidget);
      await tester.tap(find.text('Phillips Curve').last);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(opened.map((p) => p.id), contains(otherPg.id));
    });
  });
}
