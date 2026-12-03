import 'dart:convert';
import 'dart:io';
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/notes_export_service.dart';
import 'package:slopnotes_spike/services/pdf_exporter.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/desk_art.dart';
import 'package:slopnotes_spike/widgets/editor_search_bar.dart';
import 'package:slopnotes_spike/widgets/migration_wizard.dart';

import 'harness_e2e.dart';

void registerTier4RealWorldTests() {
  group('Tier 4 — Real-World End-User Scenarios (S1..S12)', () {
    testWidgets('S1 First-run onboarding, website snapshot migration & theme persistence',
        (tester) async {
      final h = await E2EAppHarness.create(seedStarterWorkspace: false);
      await h.mount(tester);
      await tester.tap(find.byTooltip('Utilities menu'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Backup'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.byType(MigrationWizardDialog), findsOneWidget);

      final raw = File('test/fixtures/website_snapshot.json').readAsStringSync();
      final pdfBytes = buildMinimalPdfBytes();
      await h.storage.writeBytes('documents/blob_ac113_pdf.pdf', pdfBytes);
      await h.storage.writeBytes('documents/blob_law_pdf_canonical.pdf', pdfBytes);

      final report = await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: h.workspaceStore,
        previewStore: h.previewStore,
        todoStore: h.todoStore,
        settingsStore: h.settingsStore,
      );
      expect(report.verified, isTrue);

      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(
          surfaceMode: SlopSurfaceMode.nord,
          shadeIndex: 1,
          themePreset: SlopThemePreset.terracotta,
          fontMode: SlopFontMode.sans,
        ),
      );

      final reopenedSettings = SettingsStore(storage: h.storage);
      await reopenedSettings.load();
      expect(reopenedSettings.settings.surfaceMode, SlopSurfaceMode.nord);
      expect(reopenedSettings.settings.shadeIndex, 1);

      final reopenedWs = WorkspaceStore(storage: h.storage);
      await reopenedWs.load();
      expect(reopenedWs.activeNotebooks.length, 3);
      expect(reopenedWs.activePages.length, 5);
    });

    testWidgets('S2 Morning study dashboard, fortnight InkTrail review & Resume Page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final ac = await h.workspaceStore.createNotebook('Accounting 116', folder: 'Term 2');
      await h.workspaceStore.toggleFavouriteNotebook(ac.id);
      await h.workspaceStore.createNotebook('Macro 101', folder: 'Term 1');
      final acPage = h.workspaceStore.pagesForNotebook(ac.id).first;
      await h.workspaceStore.renamePage(acPage.id, 'Deferred Revenue Lecture');
      await h.mount(tester);

      expect(find.text('Your fortnight'), findsOneWidget);
      expect(find.byType(InkTrail), findsOneWidget);

      await ensureAndTap(tester, find.text('Term 2').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Accounting 116'), findsWidgets);
      expect(find.text('Macro 101'), findsNothing);

      // Open Accounting 116 once and return to Dashboard so Resume Page
      // targets its most recently opened page (Deferred Revenue Lecture).
      await ensureAndTap(tester, find.text('Accounting 116').first);
      await pumpSafe(tester, const Duration(milliseconds: 150));
      await flushCanvasTimers(tester);
      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 150));

      await tester.tap(find.text('Resume Page'));
      await pumpSafe(tester, const Duration(milliseconds: 150));
      expect(find.text('Deferred Revenue Lecture'), findsWidgets);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('S3 Semester housekeeping: folders, favourites, Recycle Bin restore & purge',
        (tester) async {
      final h = await E2EAppHarness.create();
      final keep = await h.workspaceStore.createNotebook('Year 2 Core', folder: 'Year 2');
      final drop = await h.workspaceStore.createNotebook('Year 1 Electives', folder: 'Year 1');
      await h.workspaceStore.toggleFavouriteNotebook(keep.id);
      await h.workspaceStore.deleteNotebook(keep.id);
      await h.workspaceStore.deleteNotebook(drop.id);

      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.textContaining('Recycle Bin').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      // Restore Year 2 Core via Recycle Bin UI button
      await tester.tap(
        find.descendant(
          of: find.ancestor(
            of: find.text('Year 2 Core (Notebook)'),
            matching: find.byType(SlopGlassCard),
          ),
          matching: find.text('Restore'),
        ),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Empty Recycle Bin'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(h.workspaceStore.activeNotebooks.any((n) => n.id == keep.id), isTrue);
      expect(h.workspaceStore.allNotebooks.any((n) => n.id == drop.id), isFalse);
    });

    testWidgets('S4 Rapid lecture capture: Mod+N Quick Note -> ink + text + tag -> file to course',
        (tester) async {
      final h = await E2EAppHarness.create();
      final course = await h.workspaceStore.createNotebook('Corporate Finance');
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(540, 280),
        kind: PointerDeviceKind.stylus,
      );
      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Text Box'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.tap(find.byTooltip('Import / Insert'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Question'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      await tester.tap(find.byTooltip('Switch notebook'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Move this page to Corporate Finance'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      final filed = h.workspaceStore
          .pagesForNotebook(course.id)
          .where(
            (p) => ((p.webExtra?['tags'] as List?) ?? const <Object?>[])
                .whereType<Map>()
                .any((t) => t['kind'] == 'question'),
          )
          .toList();
      expect(filed, hasLength(1));
      expect(filed.single.strokeCount, 1);
      expect(filed.single.textBoxes, hasLength(1));
    });

    testWidgets('S5 Exam cram cross-notebook search via Ctrl+K and Editor Find',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb1 = await h.workspaceStore.createNotebook('Accounting 113');
      final nb2 = await h.workspaceStore.createNotebook('Accounting 116');
      final nb3 = await h.workspaceStore.createNotebook('Finance 201');
      final p1 = h.workspaceStore.pagesForNotebook(nb1.id).first;
      final p2 = h.workspaceStore.pagesForNotebook(nb2.id).first;
      final p3 = h.workspaceStore.pagesForNotebook(nb3.id).first;
      await h.workspaceStore.renamePage(p1.id, 'Lease Accounting');
      await h.workspaceStore.renamePage(p2.id, 'Consolidation');
      await h.workspaceStore.renamePage(p3.id, 'WACC Valuation');
      await h.workspaceStore.updatePageMeta(
        p2.id,
        (c) => c.copyWith(ocrText: 'goodwill impairment IFRS 3'),
      );
      final p2Payload = await h.workspaceStore.loadPagePayload(p2.id);
      p2Payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_w', x: 100, y: 300, text: 'Impairment loss journal entry'),
      ];
      await h.workspaceStore.savePagePayload(p2.id);

      await h.mount(tester);
      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'goodwill');
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.text('Consolidation').last);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      final searchField = find.descendant(
        of: find.byType(EditorSearchBar),
        matching: find.byType(TextField),
      );
      await tester.enterText(searchField, 'Impairment');
      await flushCanvasTimers(tester);

      final canvas = tester.widget<ContinuousCanvas>(find.byType(ContinuousCanvas));
      expect(canvas.searchHighlights, hasLength(1));
    });

    testWidgets('S6 Multi-section course setup & password lock protection',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Law 300');
      await h.workspaceStore.createSection(nb.id, 'Cases');
      final examSec = await h.workspaceStore.createSection(nb.id, 'Confidential Exams');
      final examPg = await h.workspaceStore.createPage(nb.id, examSec.id, 'Mock Exam');
      await h.workspaceStore.updatePageMeta(
        examPg.id,
        (c) => c.copyWith(
          webExtra: <String, Object?>{
            ...?c.webExtra,
            'sectionLockHash': computeSectionLockHash('exam2026'),
          },
        ),
      );
      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(lastOpenPageId: examPg.id),
      );
      await h.mount(tester);

      expect(find.textContaining('is locked'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);
      await tester.tap(find.text('Unlock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.textContaining('Unlock "Confidential Exams"'), findsOneWidget);
      expect(find.text('Unlock'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'exam2026');
      await tester.tap(find.text('Unlock'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('S7 Long 175p printout study, Contents TOC navigation, bookmark & relink preservation',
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
              storedPath: 'documents/ac116.pdf',
              sha256: 'ac116sha',
              pageCount: 175,
              pageSizes: List<PageSizeEntry>.generate(
                175,
                (_) => const PageSizeEntry(widthPt: 595, heightPt: 842),
              ),
              annotationExtensionPt: 240.0,
            ),
          ],
        ),
      );
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.outline = List<OutlineEntry>.generate(
        13,
        (i) => OutlineEntry(
          id: 'ch_${i + 1}',
          title: 'Chapter ${i + 1}: Topic ${i + 1}',
          pageNumber: i * 12 + 1,
          level: 1,
        ),
      );
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('p. 1 / 175', findRichText: true), findsOneWidget);
      await tester.tap(find.byTooltip('Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(ContentsDrawer), findsOneWidget);
      expect(find.text('Contents (13)'), findsOneWidget);

      await tester.tap(find.byTooltip('Pin Contents'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final addChapter = find.byWidgetPredicate(
        (w) =>
            w is Text &&
            (w.data?.contains('Add Chapter') == true ||
                w.data?.contains('Add Bookmark') == true),
      );
      await tester.tap(addChapter.first);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await drawStroke(
        tester,
        const Offset(450, 260),
        const Offset(550, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 1);
      expect(payload.outline.length, 14);
    });

    testWidgets('S8 Reusable lab report template: style page -> Save Template -> instantiate 2 copies',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await ensureAndTap(tester, find.text('Grid').first);
      await ensureAndTap(tester, find.text('A4').first);
      await ensureAndTap(tester, find.text('Save Template'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);
      final templateName = '${pg.title} Template';

      for (var i = 0; i < 2; i++) {
        await tester.tap(find.byTooltip('Back to Dashboard'));
        await pumpSafe(tester, const Duration(milliseconds: 80));
        await tester.tap(find.byTooltip('Browse Library'));
        await pumpSafe(tester, const Duration(milliseconds: 80));
        await tester.tap(find.text('Templates').first);
        await pumpSafe(tester, const Duration(milliseconds: 80));
        await tester.tap(find.text('Use').first);
        await pumpSafe(tester, const Duration(milliseconds: 120));
        await flushCanvasTimers(tester);
      }

      final copies = h.workspaceStore.activePages
          .where((p) => p.id != pg.id && p.title == '$templateName Copy')
          .toList();
      expect(copies, hasLength(2));
      for (final copy in copies) {
        expect(copy.paperTemplate, PaperTemplate.grid);
        expect(copy.webExtra?['paperSize'], 'a4');
      }
      expect(copies[0].id, isNot(equals(copies[1].id)));
    });

    testWidgets('S9 Distraction-free writing: autoFadeChrome, collapse dock, zoom/pan, undo/redo, top',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(autoFadeChromeEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Minimize Dock'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await drawStroke(
        tester,
        const Offset(360, 280),
        const Offset(540, 280),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      // Website minimised dock is a single palette orb; restore it to undo.
      expect(find.byTooltip('Undo'), findsNothing);
      await tester.tap(find.byTooltip('Show Drawing Dock'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Undo'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(payload.inkDoc.totalStrokeCount, 0);
      await tester.tap(find.byTooltip('Redo'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      expect(payload.inkDoc.totalStrokeCount, 1);

      await tester.tap(find.byTooltip('Zoom in'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      // Scroll-to-top appears only once scrolled (website `scrolledDown`).
      // Mouse pan: a finger right after the stylus is palm-rejected.
      await tester.tap(find.byTooltip('Hand'));
      await pumpSafe(tester, const Duration(milliseconds: 50));
      await drawStroke(
        tester,
        const Offset(500, 500),
        const Offset(500, 140),
        kind: PointerDeviceKind.mouse,
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.byTooltip('Scroll to top'));
      await flushCanvasTimers(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('S10 iPad 1024x768 Apple Pencil, palm rejection, Smart Ink & Ruler session',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(
          shapeSnapEnabled: true,
          highlighterStraightenEnabled: true,
          scribbleEraseEnabled: true,
          fingerDrawingEnabled: true,
        ),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester, viewport: E2EViewport.tabletLandscape);
      await h.openEditorFromDashboard(tester);

      // Palm touch cancelled when stylus lands
      final palm = await tester.startGesture(
        const Offset(250, 420),
        kind: PointerDeviceKind.touch,
      );
      await tester.pump(const Duration(milliseconds: 20));
      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final rulerRect = tester.getRect(find.byType(CanvasRulerOverlay));
      await drawStroke(
        tester,
        Offset(rulerRect.left + 60, rulerRect.bottom + 4),
        Offset(rulerRect.right - 60, rulerRect.bottom + 4),
        kind: PointerDeviceKind.stylus,
      );
      await palm.up();
      await tester.tap(find.byTooltip('Close ruler'));
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      // Inverted stylus erases stroke along the snapped line
      await drawStroke(
        tester,
        Offset(rulerRect.center.dx, rulerRect.center.dy - 12),
        Offset(rulerRect.center.dx, rulerRect.bottom + 24),
        kind: PointerDeviceKind.invertedStylus,
      );
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('S11 Diagram refactoring via Lasso & 390x844 phone companion review',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'diag_1',
          pageIndex: 0,
          points: <InkPoint>[
            for (var i = 0; i < 10; i++)
              InkPoint(
                x: 0.25 + i * 0.02,
                y: 0.11 + (i.isEven ? 0.003 : -0.003),
                pressure: 0.7,
                tilt: 0,
              ),
          ],
        ),
      ]);
      await h.mount(tester, viewport: E2EViewport.desktop);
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

      setE2EViewport(tester, E2EViewport.phone);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.text('Read-only companion'), findsOneWidget);
      expect(find.byTooltip('Lasso'), findsNothing);
    });

    testWidgets('S12 Accounting seminar worksheet (T-Account + SPL + SOFP), Obsidian, PDF & Sync',
        (tester) async {
      var synced = false;
      final h = await E2EAppHarness.create(
        notesAuthToken: 'tok_s12',
        httpHandler: (http.Request req) async {
          if (req.url.path == '/api/sync') {
            synced = true;
            return http.Response(
              jsonEncode(<String, Object?>{'cursor': '019ac8798b88:0001:srv'}),
              200,
              headers: const <String, String>{'content-type': 'application/json'},
            );
          }
          return http.Response('{}', 200);
        },
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      for (final label in const <String>[
        'T-account',
        'Profit or loss',
        'Financial position',
      ]) {
        await tester.tap(find.byTooltip('Shapes & Accounting'));
        await pumpSafe(tester, const Duration(milliseconds: 60));
        await tester.tap(find.text(label).first);
        await pumpSafe(tester, const Duration(milliseconds: 60));
      }

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Obsidian'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Stylus ink passes through accounting shapes onto canvas
      await drawStroke(
        tester,
        const Offset(450, 320),
        const Offset(560, 320),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.accountingShapes, hasLength(3));
      expect(payload.inkDoc.totalStrokeCount, 1);

      final pdf = await PdfExporter.exportPageToPdfBytes(
        page: h.workspaceStore.pageById(pg.id)!,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: h.storage,
      );
      expect(utf8.decode(pdf.take(5).toList()), '%PDF-');

      final csv = NotesExportService.slopcardsCsv(pg, payload);
      expect(csv, contains('Front,Back,Source'));

      await h.syncEngine.syncNow();
      expect(synced, isTrue);
    });
  });
}
