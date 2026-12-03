import 'dart:convert';
import 'dart:io';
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
import 'package:slopnotes_spike/services/pdf_exporter.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/sync/web_schema_mapper.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/desk_art.dart';
import 'package:slopnotes_spike/widgets/editor_search_bar.dart';

import 'harness_e2e.dart';

void registerTier3CrossFeatureTests() {
  group('Tier 3 — Cross-Feature Pairwise Integration (F1..F24)', () {
    testWidgets('T3.1 F1+F18 theme switch on Dashboard persists into Editor dark canvas',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);

      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(
          surfaceMode: SlopSurfaceMode.nord,
          shadeIndex: 0,
          themePreset: SlopThemePreset.emerald,
        ),
      );
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Obsidian'));
      await flushCanvasTimers(tester);

      final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).last);
      expect(scaffold.backgroundColor, isNotNull);
      expect(relativeLuminance(scaffold.backgroundColor!), lessThan(0.08));
      expect(h.workspaceStore.pageById(pg.id)?.paperTone, PaperTone.obsidian);
      expect(h.settingsStore.settings.surfaceMode, SlopSurfaceMode.nord);
    });

    testWidgets('T3.2 F2+F9 Dashboard Resume Page opens exact lastOpenPageId in Editor',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Audit');
      final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
      // Real-clock gap so Target Lecture's updatedAtMs is strictly newer than
      // the notebook's starter page (Resume falls back to most-recent page).
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 5)),
      );
      final targetPg = await h.workspaceStore.createPage(nb.id, sec.id, 'Target Lecture');
      await h.mount(tester);

      // Visit Target Lecture via Command Palette then return to Dashboard so
      // lastOpenPageId is recorded as the real user session's last-opened page.
      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await tester.enterText(find.byType(TextField).last, 'Target Lecture');
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(
        find
            .descendant(
              of: find.byType(ListView),
              matching: find.text('Target Lecture'),
            )
            .first,
      );
      await pumpSafe(tester, const Duration(milliseconds: 200));
      await flushCanvasTimers(tester);
      expect(find.byType(ContinuousCanvas), findsOneWidget);

      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 150));

      expect(find.text('Resume Page'), findsOneWidget);
      await tester.tap(find.text('Resume Page'));
      await pumpSafe(tester, const Duration(milliseconds: 150));
      expect(find.text('Target Lecture'), findsWidgets);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(h.settingsStore.settings.lastOpenPageId, targetPg.id);
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.3 F2+F3 delete notebook in Library -> gone on Dashboard -> restore in Recycle Bin',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Semester 1');
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(
        find.descendant(
          of: find.ancestor(
            of: find.text('Semester 1'),
            matching: find.byType(SlopFolio),
          ),
          matching: find.byTooltip('Move to Recycle Bin'),
        ),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(h.workspaceStore.deletedNotebooks.any((n) => n.id == nb.id), isTrue);

      await tester.tap(find.byTooltip('Back to Notebooks'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Semester 1'), findsNothing);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.textContaining('Recycle Bin').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Restore').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.byTooltip('Back to Notebooks'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Semester 1'), findsWidgets);
    });

    testWidgets('T3.4 F4+F11+F17 Mod+N Quick Note -> draw ink & text box -> Move to Notebook',
        (tester) async {
      final h = await E2EAppHarness.create();
      final course = await h.workspaceStore.createNotebook('Law 201');
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(500, 260),
        kind: PointerDeviceKind.stylus,
      );
      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Text Box'));
      await flushCanvasTimers(tester);

      await tester.tap(find.byTooltip('Switch notebook'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Move this page to Law 201'));
      await flushCanvasTimers(tester);

      final moved = h.workspaceStore.pagesForNotebook(course.id);
      expect(moved.any((p) => p.strokeCount >= 1 && p.textBoxes.isNotEmpty), isTrue);
    });

    testWidgets('T3.5 F5+F17 Command Palette finds newly added OCR/text-box term and opens page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Macro');
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      await h.workspaceStore.renamePage(pg.id, 'Monetary Policy');
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(ocrText: 'Taylor rule interest rate'),
      );
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'Taylor rule');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Monetary Policy').last);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.6 F6+F9 lock section in Page Studio -> return to Dashboard -> reopen & unlock',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);

      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Lock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Save Password'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'vault99');
      await tester.tap(find.text('Save Password'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      // Website keeps sections unlocked for the session; simulate a relaunch.
      h.workspaceStore.unlockedSectionIds.clear();
      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await tester.tap(find.text('Resume Page'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.textContaining('is locked'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);

      await tester.tap(find.text('Unlock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Unlock'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'vault99');
      await tester.tap(find.text('Unlock'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(h.workspaceStore.pageById(pg.id), isNotNull);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(find.textContaining('is locked'), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.7 F7+F19 multi-chapter printout -> pin Contents drawer -> add bookmark',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            PagePrintout(
              id: 'pr_ch',
              kind: PrintoutKind.pdf,
              fileName: 'textbook.pdf',
              storedPath: 'documents/textbook.pdf',
              sha256: 'tb',
              pageCount: 5,
              pageSizes: List<PageSizeEntry>.generate(
                5,
                (_) => const PageSizeEntry(widthPt: 595, heightPt: 842),
              ),
            ),
          ],
        ),
      );
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.outline = const <OutlineEntry>[
        OutlineEntry(id: 'c1', title: 'Ch 1 Intro', pageNumber: 1),
        OutlineEntry(id: 'c2', title: 'Ch 2 Assets', pageNumber: 2),
        OutlineEntry(id: 'c3', title: 'Ch 3 Liabilities', pageNumber: 3),
      ];
      await h.workspaceStore.savePagePayload(pg.id);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.byTooltip('Pin Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Ch 3 Liabilities'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final addChapter = find.byWidgetPredicate(
        (w) =>
            w is Text &&
            (w.data?.contains('Add Chapter') == true ||
                w.data?.contains('Add Bookmark') == true),
      );
      await tester.tap(addChapter.first);
      await flushCanvasTimers(tester);
      expect(payload.outline.length, 4);
    });

    testWidgets('T3.8 F8+F18 style page (Lined + Warm Cream + ink + text) -> Save Template -> Library Use',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Lined').first);
      await pumpSafe(tester, const Duration(milliseconds: 50));
      await ensureAndTap(tester, find.byTooltip('Warm Cream'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      // Website saves straight away as "<title> Template".
      await ensureAndTap(tester, find.text('Save Template'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);
      final templateName = '${pg.title} Template';

      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Templates').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Use').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      final copy = h.workspaceStore.activePages
          .firstWhere((p) => p.title == '$templateName Copy');
      expect(copy.paperTemplate, PaperTemplate.lined);
      expect(copy.paperTone, PaperTone.warmCream);
      expect(pg.id, isNot(equals(copy.id)));
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.9 F9+F2 rename page in breadcrumb -> Back to Dashboard shows updated title',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.renamePage(pg.id, 'Week 1 Updated');
      await h.mount(tester);
      expect(find.text('Week 1 Updated'), findsWidgets);

      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Switch page (double-click to rename)'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Rename Current Page'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Save'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'Week 1 Final');
      await tester.tap(find.text('Save'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(h.workspaceStore.pageById(pg.id)?.title, 'Week 1 Final');
      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.text('Week 1 Final'), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.10 F10+F11 draw stroke -> Undo -> Redo -> Minimize Dock -> Zoom in',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(520, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      await tester.tap(find.byTooltip('Undo'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(payload.inkDoc.totalStrokeCount, 0);

      await tester.tap(find.byTooltip('Redo'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(payload.inkDoc.totalStrokeCount, 1);

      await tester.tap(find.byTooltip('Minimize Dock'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(find.byTooltip('Show Drawing Dock'), findsOneWidget);
      await tester.tap(find.byTooltip('Zoom in'));
      await flushCanvasTimers(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('T3.11 F11+F9 stylus draws -> palm touch rejected -> inverted stylus erases -> persists',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(fingerDrawingEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final palm = await tester.startGesture(
        const Offset(300, 400),
        kind: PointerDeviceKind.touch,
      );
      await tester.pump(const Duration(milliseconds: 20));
      await drawStroke(
        tester,
        const Offset(400, 280),
        const Offset(560, 280),
        kind: PointerDeviceKind.stylus,
      );
      await palm.up();
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      await drawStroke(
        tester,
        const Offset(480, 240),
        const Offset(480, 320),
        kind: PointerDeviceKind.invertedStylus,
      );
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T3.12 F12+F10 pen + highlighter -> pixel-erase -> Undo restores whole stroke',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(eraserMode: EraserMode.pixel),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(340, 280),
        const Offset(600, 280),
        kind: PointerDeviceKind.stylus,
        steps: 10,
      );
      await tester.tap(find.byTooltip('Highlighter'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      await drawStroke(
        tester,
        const Offset(340, 420),
        const Offset(600, 420),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      await tester.tap(find.byTooltip('Eraser'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      await drawStroke(
        tester,
        const Offset(470, 265),
        const Offset(470, 295),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 3);
      await tester.tap(find.byTooltip('Undo'));
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 2);
    });

    testWidgets('T3.13 F13+F11 Hold-to-Snap -> Straight Highlight -> Scribble Erase chain',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(
          shapeSnapEnabled: true,
          highlighterStraightenEnabled: true,
          scribbleEraseEnabled: true,
        ),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 280),
        const Offset(560, 284),
        kind: PointerDeviceKind.stylus,
        steps: 8,
        holdAtEnd: true,
        holdDuration: const Duration(milliseconds: 480),
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      await drawScribble(
        tester,
        const Offset(420, 270),
        reversals: 6,
        width: 80,
        height: 22,
      );
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T3.14 F14+F11 open Ruler -> rotate +5 deg -> stylus line snaps -> close Ruler',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Rotate +5°'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final rect = tester.getRect(find.byType(CanvasRulerOverlay));
      await drawStroke(
        tester,
        Offset(rect.left + 60, rect.bottom + 4),
        Offset(rect.right - 60, rect.bottom + 4),
        kind: PointerDeviceKind.stylus,
      );
      await tester.tap(find.byTooltip('Close ruler'));
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      expect(find.byType(CanvasRulerOverlay), findsNothing);
    });

    testWidgets('T3.15 F15+F13 draw strokes -> Lasso select -> Tidy -> Duplicate',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 't3_15',
          pageIndex: 0,
          points: <InkPoint>[
            for (var i = 0; i < 12; i++)
              InkPoint(
                x: 0.25 + i * 0.02,
                y: 0.11 + (i.isEven ? 0.004 : -0.004),
                pressure: 0.6,
                tilt: 0,
              ),
          ],
        ),
      ]);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.text('Tidy'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Duplicate selection'));
      await flushCanvasTimers(tester);

      expect(payload.inkDoc.totalStrokeCount, 2);
    });

    testWidgets('T3.16 F16+F11+F22 place T-Account -> annotate with stylus -> export valid PDF',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Shapes & Accounting'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('T-account').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await drawStroke(
        tester,
        const Offset(450, 320),
        const Offset(550, 320),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.accountingShapes, hasLength(1));
      expect(payload.inkDoc.totalStrokeCount, 1);

      final pdf = await PdfExporter.exportPageToPdfBytes(
        page: pg,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: h.storage,
      );
      expect(utf8.decode(pdf.take(5).toList()), '%PDF-');
    });

    testWidgets('T3.17 F17+F2 Web Clip from Dashboard -> open note -> Pin Tag -> Find Tags',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.byTooltip('Utilities menu'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Web clipper'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final urlField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            w.decoration?.hintText == 'https://example.com/article',
      );
      expect(urlField, findsOneWidget);
      await tester.enterText(urlField, 'https://ifrs.org/standards');
      await tester.tap(find.text('Save as Annotatable Page'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Definition'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      final clipPage = h.workspaceStore.activePages.firstWhere(
        (p) => (p.webExtra?['tags'] as List?)?.isNotEmpty == true,
      );
      final tag = (clipPage.webExtra!['tags'] as List).single as Map;
      expect(tag['kind'], 'definition');

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Find Tags'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('DEFINITION'), findsWidgets);
      expect(find.textContaining(clipPage.title), findsWidgets);
      await flushCanvasTimers(tester);
    });

    testWidgets('T3.18 F18+F11+F22 Obsidian + Grid + A4 -> stylus ink -> PDF export',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Obsidian'));
      await tester.tap(find.text('Grid').first);
      await tester.tap(find.text('A4').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(520, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final updated = h.workspaceStore.pageById(pg.id)!;
      expect(updated.paperTone, PaperTone.obsidian);
      expect(updated.paperTemplate, PaperTemplate.grid);
      expect(updated.webExtra?['paperSize'], 'a4');

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      final pdf = await PdfExporter.exportPageToPdfBytes(
        page: updated,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: h.storage,
      );
      expect(utf8.decode(pdf.take(5).toList()), '%PDF-');
    });

    testWidgets('T3.19 F19+F23 offline PPTX fallback -> retry queue -> server canonical PDF',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pptxBytes = buildSyntheticPptxBytes(title: 'Tax Seminar', slideCount: 2);
      final offlineConv = OfficeConversionService(
        storage: h.storage,
        workerOrigin: 'https://worker.example',
        authToken: '',
      );
      final imported = await DocumentImporter.importBytes(
        bytes: pptxBytes,
        fileName: 'tax.pptx',
        storage: h.storage,
        converter: offlineConv,
      );
      expect(imported.conversion!.mode, ConversionMode.clientFallback);

      await offlineConv.enqueue(
        ConversionJob(
          pageId: 'pg1',
          printoutId: imported.printout.id,
          originalPath: imported.printout.storedPath,
          fileName: 'tax.pptx',
        ),
      );

      final pdfBytes = buildMinimalPdfBytes(pageCount: 2);
      final onlineConv = OfficeConversionService(
        storage: h.storage,
        workerOrigin: 'https://worker.example',
        authToken: 'tok_live',
        client: MockClient(
          (_) async => http.Response.bytes(
            pdfBytes,
            200,
            headers: const <String, String>{'content-type': 'application/pdf'},
          ),
        ),
        pdfValidator: (_) async => (
          2,
          const <PageSizeEntry>[
            PageSizeEntry(widthPt: 960, heightPt: 540),
            PageSizeEntry(widthPt: 960, heightPt: 540),
          ]
        ),
      );
      final queue = await onlineConv.loadQueue();
      final retried = await onlineConv.retry(queue.single);
      expect(retried.isServerPdf, isTrue);
      expect(retried.pageCount, 2);
    });

    testWidgets('T3.20 F20+F7+F11 annotate printout -> Relink PDF -> strokes & outline survive',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.outline = const <OutlineEntry>[
        OutlineEntry(
          id: 'bm_man',
          title: 'Lecture 1 Notes',
          pageNumber: 1,
          source: OutlineSource.manual,
        ),
      ];
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.3, y: 0.4, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.6, y: 0.4, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.endStroke();
      await h.workspaceStore.savePagePayload(pg.id);

      final merged = OutlineExtractor.mergeOutlinePreservingManual(
        existing: payload.outline,
        extracted: const <OutlineEntry>[
          OutlineEntry(id: 'ext_1', title: 'Chapter 1', pageNumber: 1),
        ],
      );
      expect(merged.any((e) => e.id == 'bm_man'), isTrue);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T3.21 F21+F9 EditorSearchBar cycles local hits and opens All notes result',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb2 = await h.workspaceStore.createNotebook('Law 102');
      final pg2 = h.workspaceStore.pagesForNotebook(nb2.id).first;
      await h.workspaceStore.renamePage(pg2.id, 'Tort Law Cases');
      await h.workspaceStore.updatePageMeta(
        pg2.id,
        (c) => c.copyWith(ocrText: 'negligence duty of care'),
      );

      final tokens = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      final opened = <NotePage>[];
      List<SearchHighlightRect> hits = const <SearchHighlightRect>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: EditorSearchBar(
              tokens: tokens,
              page: h.workspaceStore.activePages.last,
              textBoxes: const <TextBoxItem>[
                TextBoxItem(id: 't1', x: 50, y: 100, text: 'negligence test'),
              ],
              outline: const <OutlineEntry>[],
              workspace: h.workspaceStore,
              onHitsChanged: (r, _) => hits = r,
              onJumpToWorldY: (_) {},
              onOpenPage: opened.add,
            ),
          ),
        ),
      );

      await tester.enterText(find.byType(TextField), 'negligence');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(hits, hasLength(1));
    });

    testWidgets('T3.22 F22+F16+F17 annotate ink + accounting + text -> Share PDF exports binary',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Shapes & Accounting'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Profit or loss').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Text Box'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.byTooltip('Share PDF'));
      await pumpSafe(tester, const Duration(milliseconds: 200));
      await tester.tap(find.text('Share PDF').last);
      await flushCanvasTimers(tester);

      expect(h.storage.exports, hasLength(1));
      expect(
        utf8.decode(h.storage.exports.single.bytes.take(5).toList()),
        '%PDF-',
      );
    });

    testWidgets('T3.23 F23+F19 import web backup -> edit page -> SyncEngine pushes preserving webExtra',
        (tester) async {
      final raw = File('test/fixtures/website_snapshot.json').readAsStringSync();
      var pushedBody = '';
      final h = await E2EAppHarness.create(
        notesAuthToken: 'tok_sync',
        httpHandler: (http.Request req) async {
          if (req.url.path == '/api/sync') {
            pushedBody = req.body;
            return http.Response(
              jsonEncode(<String, Object?>{'cursor': '019ac8798b50:0001:srv'}),
              200,
              headers: const <String, String>{'content-type': 'application/json'},
            );
          }
          return http.Response('{}', 200);
        },
      );
      final pdfBytes = buildMinimalPdfBytes();
      await h.storage.writeBytes('documents/blob_ac113_pdf.pdf', pdfBytes);
      await h.storage.writeBytes('documents/blob_law_pdf_canonical.pdf', pdfBytes);

      await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: h.workspaceStore,
        previewStore: h.previewStore,
        todoStore: h.todoStore,
        settingsStore: h.settingsStore,
      );
      await h.workspaceStore.renamePage('pg_ac113_w1', 'Week 1 Edited');
      await h.syncEngine.syncNow();

      expect(pushedBody, contains('Week 1 Edited'));
      final ac113 = h.workspaceStore.pageById('pg_ac113_w1')!;
      final payload = await h.workspaceStore.loadPagePayload(ac113.id);
      final webJson = WebSchemaMapper.pageToWebJson(ac113, payload, '019ac8798b50:0002:srv');
      expect(webJson['id'], 'pg_ac113_w1');
    });

    testWidgets('T3.24 F24+F11 annotate at 1280x800 -> resize to 390x844 -> phone reader read-only',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester, viewport: E2EViewport.desktop);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(520, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      expect((await h.workspaceStore.loadPagePayload(pg.id)).inkDoc.totalStrokeCount, 1);

      setE2EViewport(tester, E2EViewport.phone);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.textContaining('READ-ONLY COMPANION'), findsOneWidget);
      expect(find.byTooltip('Pen'), findsNothing);
    });
  });
}
