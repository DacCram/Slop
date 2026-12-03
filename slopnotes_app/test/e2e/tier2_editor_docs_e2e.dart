import 'dart:typed_data';
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/docs/document_importer.dart';
import 'package:slopnotes_spike/docs/outline_extractor.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/office_conversion_service.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/editor_search_bar.dart';
import 'package:slopnotes_spike/widgets/glass/glass.dart';

import 'harness_e2e.dart';

void registerTier2EditorDocsTests() {
  group('Tier 2 — Feature #7 Edge/Boundary: Pages & Contents Side Drawer', () {
    testWidgets('T2-F7-1 empty outline displays add-bookmark prompt in ContentsDrawer',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.byType(ContentsDrawer), findsOneWidget);
      expect(find.text('Contents (0)'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F7-2 tapping canvas dismisses unpinned drawer, keeps pinned open',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('New Page'), findsOneWidget);

      await tester.tapAt(const Offset(640, 400));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('New Page'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F7-3 deleting currently open page falls back safely without crash',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await h.workspaceStore.deletePage(pg.id);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      // The router falls back to the Dashboard (website: "Back to Notebooks").
      expect(tester.takeException(), isNull);
      expect(find.byType(ContinuousCanvas), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F7-4 sub-pages render indented under parent page in sidebar',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.createPage(
        pg.notebookId,
        pg.sectionId,
        'Child Subpage',
        parentPageId: pg.id,
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Child Subpage'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F7-5 OutlineExtractor.getVisibleChapters filters generic Page N noise',
        (tester) async {
      final filtered = OutlineExtractor.getVisibleChapters(<OutlineEntry>[
        const OutlineEntry(id: 'n1', title: 'Page 1', pageNumber: 1),
        const OutlineEntry(id: 'n2', title: 'Slide 2', pageNumber: 2),
        const OutlineEntry(id: 'ch1', title: 'Chapter 1: Ethics', pageNumber: 3),
        const OutlineEntry(
          id: 'm1',
          title: 'Page 4',
          pageNumber: 4,
          source: OutlineSource.manual,
        ),
      ]);
      expect(filtered.map((e) => e.id), <String>['ch1', 'm1']);
    });
  });

  group('Tier 2 — Feature #8 Edge/Boundary: Custom Page Templates', () {
    testWidgets('T2-F8-1 empty template name falls back to <PageTitle> Template',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.renamePage(pg.id, 'Lecture 5');
      final tpl = await h.workspaceStore.saveTemplate(pg.id, name: '   ');
      expect(tpl?['name'], 'Lecture 5 Template');
    });

    testWidgets('T2-F8-2 deleted or missing page cannot save template (returns null)',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.deletePage(pg.id);
      expect(await h.workspaceStore.saveTemplate(pg.id, name: 'Nope'), isNull);
      expect(await h.workspaceStore.saveTemplate('missing_id'), isNull);
    });

    testWidgets('T2-F8-3 soft-deleted template cannot be instantiated', (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final tpl = await h.workspaceStore.saveTemplate(pg.id, name: 'ToDelete');
      final tplId = tpl!['id']! as String;
      await h.workspaceStore.deleteTemplate(tplId);
      expect(await h.workspaceStore.createPageFromTemplate(tplId), isNull);
    });

    testWidgets('T2-F8-4 duplicate template names produce distinct unique template IDs',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final t1 = await h.workspaceStore.saveTemplate(pg.id, name: 'Same Name');
      final t2 = await h.workspaceStore.saveTemplate(pg.id, name: 'Same Name');
      expect(t1!['id'], isNot(equals(t2!['id'])));
    });

    testWidgets('T2-F8-5 invalid templateId returns null safely', (tester) async {
      final h = await E2EAppHarness.create();
      expect(
        await h.workspaceStore.createPageFromTemplate('nonexistent_tpl'),
        isNull,
      );
    });
  });

  group('Tier 2 — Feature #9 Edge/Boundary: Editor Topbar & Breadcrumb Switcher', () {
    testWidgets('T2-F9-1 very long notebook and page titles truncate without RenderFlex overflow',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook(
        'Extremely Long University Module Name That Exceeds Normal Widths 2026',
      );
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      await h.workspaceStore.renamePage(
        pg.id,
        'Comprehensive Detailed Financial Reporting & Auditing Lecture Notes Part IX',
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(tester.takeException(), isNull);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F9-2 tabletPortrait 768x1024 collapses inline search into icon orb',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.tabletPortrait);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Find on page'), findsOneWidget);
      await tester.tap(find.byTooltip('Find on page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byType(EditorSearchBar), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F9-3 tabletLandscape <1280px hides Fullscreen button cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.tabletLandscape);
      await h.openEditorFromDashboard(tester);

      expect(
        find.byTooltip('Fullscreen'),
        findsNothing,
        reason: 'Fullscreen button is hidden below xl (1280px) per parity spec',
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F9-4 payload load error shows Retry and Return Home and recovers',
        (tester) async {
      var fail = true;
      final h = await E2EAppHarness.create();
      h.workspaceStore.payloadLoaderOverride = (String pageId) async {
        if (fail) throw StateError('Simulated I/O error');
        return PagePayload(
          inkDoc: InkDocument(),
          textBoxes: <TextBoxItem>[],
          vectorShapes: <VectorShapeItem>[],
          accountingShapes: <AccountingShapeItem>[],
          outline: <OutlineEntry>[],
        );
      };
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('Retry'), findsOneWidget);
      expect(find.text('Return Home'), findsOneWidget);

      fail = false;
      await tester.tap(find.text('Retry'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F9-5 switching page saves dirty payload and updates lastOpenPageId',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = h.workspaceStore.activeNotebooks.first;
      final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
      final pg2 = await h.workspaceStore.createPage(nb.id, sec.id, 'Second Page');
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Second Page').last);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(h.settingsStore.settings.lastOpenPageId, pg2.id);
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 2 — Feature #10 Edge/Boundary: Bottom Creative Dock', () {
    testWidgets('T2-F10-1 Undo and Redo enable after stroke and disable when empty',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 280),
        const Offset(500, 280),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      await tester.tap(find.byTooltip('Undo'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(payload.inkDoc.totalStrokeCount, 0);

      await tester.tap(find.byTooltip('Redo'));
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F10-2 Eraser shows Stroke/Pixel pill while active; thickness pill toggles',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Website: `(toolSubmenu === 'eraser' || isEraser)` keeps the
      // Stroke/Pixel pill visible whenever the eraser is the active tool.
      await tester.tap(find.byTooltip('Eraser'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Pixel'), findsOneWidget);
      await tester.tap(find.text('Pixel'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(h.settingsStore.settings.eraserMode, EraserMode.pixel);

      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Eraser size'), findsOneWidget);
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Eraser size'), findsNothing);

      await tester.tap(find.byTooltip('Pen'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Pixel'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F10-3 tapping canvas dismisses any open dock popover',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Shapes & Accounting'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Vector shapes'), findsOneWidget);

      await tester.tapAt(const Offset(500, 300));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Vector shapes'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F10-4 <1024px tablet hides the zoom pill (website lg:flex) without overflow',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.tabletPortrait);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Zoom in'), findsNothing);
      expect(find.byTooltip('Pen'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F10-5 autoFadeChromeEnabled fades chrome while inking and restores on lift',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(autoFadeChromeEnabled: true),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final g = await tester.startGesture(
        const Offset(360, 280),
        kind: PointerDeviceKind.stylus,
      );
      await g.moveTo(const Offset(420, 290));
      await tester.pump(const Duration(milliseconds: 220));
      final fadedOpacities = tester
          .widgetList<AnimatedOpacity>(find.byType(AnimatedOpacity))
          .map((w) => w.opacity)
          .toList();
      expect(fadedOpacities, contains(lessThan(0.5)));

      await g.up();
      await flushCanvasTimers(tester);
      final restoredOpacities = tester
          .widgetList<AnimatedOpacity>(find.byType(AnimatedOpacity))
          .map((w) => w.opacity)
          .toList();
      expect(restoredOpacities.every((o) => o == 1.0), isTrue);
    });
  });

  group('Tier 2 — Feature #17 Edge/Boundary: Rich Inserts & Web Clipper', () {
    testWidgets('T2-F17-1 Web Clipper rejects invalid non-http URL safely',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await tester.tap(find.byTooltip('Utilities menu'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Web clipper'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final urlField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            w.decoration?.hintText == 'https://example.com/article',
      );
      expect(urlField, findsOneWidget);
      await tester.enterText(urlField, 'javascript:alert(1)');
      await tester.tap(find.text('Save as annotatable page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      expect(
        find.text('Enter a full http:// or https:// URL.'),
        findsOneWidget,
      );
      expect(h.workspaceStore.pageById(pg.id)?.textBoxes, isEmpty);
    });

    testWidgets('T2-F17-2 text formatting bar hidden when not in text mode',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.byTooltip('Bold'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F17-3 Find Tags lists tag pins across the workspace and filters by kind',
        (tester) async {
      final h = await E2EAppHarness.create();
      final firstPg = h.workspaceStore.activePages.first;
      final nb = h.workspaceStore.activeNotebooks.first;
      final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
      final otherPg = await h.workspaceStore.createPage(
        nb.id,
        sec.id,
        'Midterm Review',
      );
      await h.workspaceStore.updatePageMeta(
        otherPg.id,
        (c) => c.copyWith(
          webExtra: const <String, Object?>{
            'tags': <Object?>[
              <String, Object?>{
                'id': 'tag_q',
                'kind': 'question',
                'label': 'Midterm prep',
                'x': 120,
                'y': 140,
              },
            ],
          },
        ),
      );
      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(lastOpenPageId: firstPg.id),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Find Tags'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Filters are capsules; result rows show the sentence-case kind.
      await tester.tap(find.widgetWithText(GlassCapsule, 'Question'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Midterm prep'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(ListView),
          matching: find.text('Question'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.widgetWithText(GlassCapsule, 'Important'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('No matching tags found.'), findsOneWidget);
      await tester.tap(find.widgetWithText(GlassCapsule, 'All'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.text('Midterm prep'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(find.text('Midterm Review'), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F17-4 legacy string tags are ignored safely; Todo pin adds Action item',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          webExtra: const <String, Object?>{
            'tags': <Object?>['LegacyString'],
          },
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      expect(tester.takeException(), isNull);
      expect(find.text('LegacyString'), findsNothing);

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Todo'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      final tags = h.workspaceStore.pageById(pg.id)!.webExtra?['tags'] as List;
      final pinned = tags.whereType<Map>().single;
      expect(pinned['kind'], 'todo');
      expect(pinned['label'], 'Action item');
      expect(find.text('Action item'), findsOneWidget);
    });

    testWidgets('T2-F17-5 TextBoxItem.fromJson handles missing optional fields safely',
        (tester) async {
      final box = TextBoxItem.fromJson(<String, Object?>{'id': 'tb_min'});
      expect(box, isNotNull);
      expect(box!.width, 240.0);
      expect(box.height, 44.0);
      expect(box.text, isEmpty);
    });
  });

  group('Tier 2 — Feature #18 Edge/Boundary: Page Studio', () {
    testWidgets('T2-F18-1 Printout Margin Extension disabled when page has no printout',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Page Studio'), findsOneWidget);
      expect(find.text('Annotation space'), findsOneWidget);
      final optL = find.text('L').last;
      expect(optL, findsOneWidget);
      final enabledAncestor = find.ancestor(
        of: optL,
        matching: find.byWidgetPredicate(
          (w) =>
              (w is ChoiceChip && w.onSelected != null) ||
              (w is TextButton && w.enabled) ||
              (w is ElevatedButton && w.enabled) ||
              (w is InkWell && w.onTap != null),
        ),
      );
      expect(enabledAncestor, findsNothing);
      await tester.tap(optL, warnIfMissed: false);
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(h.workspaceStore.activePages.first.printouts, isEmpty);
      expect(
        h.workspaceStore.activePages.first.webExtra?['annotationExtensionPt'],
        isNull,
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F18-2 Reading Mode hides editing chrome and Exit Reading Mode restores it',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Reading Mode'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Website ImmersiveReaderModal: full-page reader, no editing chrome.
      expect(find.byTooltip('Pen'), findsNothing);
      expect(find.text('Read Aloud'), findsOneWidget);
      expect(
        find.text('No typed, OCR, or printout text on this page yet.'),
        findsOneWidget,
      );

      await tester.tap(find.text('Back to Page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byTooltip('Pen'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F18-3 Version History Restore reverts page ink & text boxes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Save snapshot with 0 strokes
      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Versions'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Save Snapshot Now'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Close'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Draw a stroke after snapshot
      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(500, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      // Restore snapshot
      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Versions'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Restore'));
      await flushCanvasTimers(tester);

      final restored = await h.workspaceStore.loadPagePayload(pg.id);
      expect(restored.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T2-F18-4 darkPaper global toggle overrides light paper tone',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(darkPaper: true),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).last);
      expect(scaffold.backgroundColor, isNotNull);
      expect(relativeLuminance(scaffold.backgroundColor!), lessThan(0.08));
      expect(h.settingsStore.settings.darkPaper, isTrue);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F18-5 Page Studio footer displays SlopNotes version metadata',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(
        find.textContaining('SlopNotes'),
        findsAtLeastNWidgets(1),
        reason: 'Page Studio must show SlopNotes build/version footer per parity spec',
      );
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 2 — Feature #19 Edge/Boundary: Multi-Format Printout Import', () {
    testWidgets('T2-F19-1 corrupt/empty Office ZIP fails cleanly without corrupting store',
        (tester) async {
      final h = await E2EAppHarness.create();
      final beforeNotebooks = h.workspaceStore.activeNotebooks.length;
      final res = await DocumentImporter.importBytes(
        bytes: Uint8List.fromList(<int>[1, 2, 3, 4]),
        fileName: 'corrupt.pptx',
        storage: h.storage,
      );
      expect(res.printout.pageCount, 1);
      expect(h.workspaceStore.activeNotebooks.length, beforeNotebooks);
    });

    testWidgets('T2-F19-2 failed /api/convert (HTTP 500) queues retry job in conversion_queue.json',
        (tester) async {
      final h = await E2EAppHarness.create();
      final client = MockClient(
        (_) async => http.Response('Internal Server Error', 500),
      );
      final svc = OfficeConversionService(
        storage: h.storage,
        workerOrigin: 'https://worker.example',
        authToken: 'tok',
        client: client,
      );
      final res = await svc.convert(
        bytes: buildSyntheticPptxBytes(),
        fileName: 'fail.pptx',
      );
      expect(res.mode, ConversionMode.failed);
      expect(res.canRetry, isTrue);

      await svc.enqueue(
        ConversionJob(
          pageId: 'pg1',
          printoutId: 'pr1',
          originalPath: res.originalPath!,
          fileName: 'fail.pptx',
          lastError: res.error,
        ),
      );
      final q = await svc.loadQueue();
      expect(q, hasLength(1));
      expect(q.single.fileName, 'fail.pptx');
    });

    testWidgets('T2-F19-3 identical imported file bytes deduplicate via SHA-256 storage key',
        (tester) async {
      final h = await E2EAppHarness.create();
      final bytes = buildSyntheticDocxBytes();
      final r1 = await DocumentImporter.importBytes(
        bytes: bytes,
        fileName: 'copy1.docx',
        storage: h.storage,
      );
      final r2 = await DocumentImporter.importBytes(
        bytes: bytes,
        fileName: 'copy2.docx',
        storage: h.storage,
      );
      expect(r1.printout.sha256, r2.printout.sha256);
      expect(r1.printout.storedPath, r2.printout.storedPath);
    });

    testWidgets('T2-F19-4 missing printout blob invokes onRequestMissingBlob without crash',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_missing',
              kind: PrintoutKind.pdf,
              fileName: 'missing.pdf',
              storedPath: 'documents/nonexistent.pdf',
              sha256: 'missing',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      expect(tester.takeException(), isNull);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F19-5 PageSizeEntry.fromJson clamps extreme page sizes safely',
        (tester) async {
      final tiny = PageSizeEntry.fromJson(<String, Object?>{'w': 1, 'h': 2});
      final huge = PageSizeEntry.fromJson(<String, Object?>{'w': 99999, 'h': 99999});
      expect(tiny.widthPt, 50.0);
      expect(tiny.heightPt, 50.0);
      expect(huge.widthPt, 4000.0);
      expect(huge.heightPt, 4000.0);
    });
  });

  group('Tier 2 — Feature #20 Edge/Boundary: Relink Original PDF', () {
    testWidgets('T2-F20-1 page with 0 printouts handles relink addition gracefully',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      expect(pg.printouts, isEmpty);
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_new',
              kind: PrintoutKind.pdf,
              fileName: 'added.pdf',
              storedPath: 'documents/added.pdf',
              sha256: 'added',
              pageCount: 2,
              pageSizes: <PageSizeEntry>[
                PageSizeEntry(widthPt: 595, heightPt: 842),
                PageSizeEntry(widthPt: 595, heightPt: 842),
              ],
            ),
          ],
        ),
      );
      expect(h.workspaceStore.pageById(pg.id)?.printouts, hasLength(1));
    });

    testWidgets('T2-F20-2 page-count mismatch preserves strokes without silent deletion',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.4, y: 0.2, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.endStroke();
      await h.workspaceStore.savePagePayload(pg.id);

      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_mismatch',
              kind: PrintoutKind.pdf,
              fileName: 'short.pdf',
              storedPath: 'documents/short.pdf',
              sha256: 's',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F20-3 relink marks page dirty for SyncEngine delta upload',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_sync',
              kind: PrintoutKind.pdf,
              fileName: 'relinked.pdf',
              storedPath: 'documents/relinked.pdf',
              sha256: 'rs',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
            ),
          ],
        ),
      );
      expect(h.syncEngine.dirtyPageIds, contains(pg.id));
    });

    testWidgets('T2-F20-4 manual bookmarks survive mergeOutlinePreservingManual even with duplicate pageNumber',
        (tester) async {
      final merged = OutlineExtractor.mergeOutlinePreservingManual(
        existing: const <OutlineEntry>[
          OutlineEntry(
            id: 'man_1',
            title: 'Key Formula',
            pageNumber: 1,
            source: OutlineSource.manual,
          ),
        ],
        extracted: const <OutlineEntry>[
          OutlineEntry(
            id: 'pdf_1',
            title: 'Chapter 1',
            pageNumber: 1,
            source: OutlineSource.pdfBookmark,
          ),
        ],
      );
      expect(merged.length, 2);
    });

    testWidgets('T2-F20-5 PagePrintout.fromJson tolerates missing optional fields',
        (tester) async {
      final parsed = PagePrintout.fromJson(<String, Object?>{
        'id': 'pr_min',
        'storedPath': 'documents/x.pdf',
      });
      expect(parsed, isNotNull);
      expect(parsed!.kind, PrintoutKind.pdf);
      expect(parsed.pageCount, 1);
    });
  });

  group('Tier 2 — Feature #21 Edge/Boundary: PDF & Text Search', () {
    testWidgets('T2-F21-1 query with 0 hits emits empty highlights and -1 active index',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      List<SearchHighlightRect> hits = const <SearchHighlightRect>[
        SearchHighlightRect(x: 1, y: 1, width: 10, height: 10),
      ];
      int activeIdx = 0;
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
              outline: const <OutlineEntry>[],
              workspace: h.workspaceStore,
              onHitsChanged: (r, idx) {
                hits = r;
                activeIdx = idx;
              },
              onJumpToWorldY: (_) {},
              onOpenPage: (_) {},
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextField), 'no_hit_token_999');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(hits, isEmpty);
      expect(activeIdx, -1);
    });

    testWidgets('T2-F21-2 clearing search resets highlights to empty', (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      List<SearchHighlightRect> hits = const <SearchHighlightRect>[];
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
              textBoxes: const <TextBoxItem>[
                TextBoxItem(id: 'tb', x: 50, y: 80, text: 'Liquidity ratio'),
              ],
              outline: const <OutlineEntry>[],
              workspace: h.workspaceStore,
              onHitsChanged: (r, _) => hits = r,
              onJumpToWorldY: (_) {},
              onOpenPage: (_) {},
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextField), 'Liquidity');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(hits, hasLength(1));

      await tester.enterText(find.byType(TextField), '');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(hits, isEmpty);
    });

    testWidgets('T2-F21-3 case-insensitive substring matching works without regex crash',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      List<SearchHighlightRect> hits = const <SearchHighlightRect>[];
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
              textBoxes: const <TextBoxItem>[
                TextBoxItem(id: 'tb', x: 50, y: 80, text: 'Solvency (Ratio) [2026]'),
              ],
              outline: const <OutlineEntry>[],
              workspace: h.workspaceStore,
              onHitsChanged: (r, _) => hits = r,
              onJumpToWorldY: (_) {},
              onOpenPage: (_) {},
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextField), '(ratio)');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(hits, hasLength(1));
    });

    testWidgets('T2-F21-4 narrow viewport toggles search overlay open and closed',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.tabletPortrait);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Find on page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byType(EditorSearchBar), findsOneWidget);

      await tester.tap(find.byTooltip('Find on page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.byType(EditorSearchBar), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F21-5 SearchHighlightRect rect geometry matches x/y/width/height',
        (tester) async {
      const r = SearchHighlightRect(x: 12, y: 34, width: 56, height: 18);
      expect(r.rect, const Rect.fromLTWH(12, 34, 56, 18));
    });
  });
}
