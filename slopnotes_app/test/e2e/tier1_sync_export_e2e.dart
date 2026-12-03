import 'dart:convert';
import 'dart:io';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/notes_export_service.dart';
import 'package:slopnotes_spike/services/pdf_exporter.dart';
import 'package:slopnotes_spike/sync/hlc.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/widgets/migration_wizard.dart';
import 'package:slopnotes_spike/widgets/share_pdf_popover.dart';

import 'harness_e2e.dart';

void registerTier1SyncExportTests() {
  group('Tier 1 — Feature #22: Export, Share & Backup/Restore', () {
    testWidgets('T1-F22-1 PdfExporter generates valid %PDF- binary with ink, shapes, and text',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final inkDoc = InkDocument()
        ..beginStroke(
          pageIndex: 0,
          point: const InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
        )
        ..appendPoint(
          const InkPoint(x: 0.6, y: 0.3, pressure: 0.7, tilt: 0),
        )
        ..endStroke();
      final bytes = await PdfExporter.exportPageToPdfBytes(
        page: pg,
        inkDoc: inkDoc,
        textBoxes: const <TextBoxItem>[
          TextBoxItem(id: 'tb_1', x: 80, y: 120, text: 'Exported heading'),
        ],
        vectorShapes: const <VectorShapeItem>[
          VectorShapeItem(
            id: 'vs_1',
            kind: VectorShapeKind.rect,
            x: 100,
            y: 220,
            width: 140,
            height: 80,
          ),
        ],
        accountingShapes: <AccountingShapeItem>[
          AccountingShapeItem.createBlank(
            id: 'acc_1',
            kind: AccountingShapeKind.tAccount,
            x: 100,
            y: 340,
          ),
        ],
        storage: h.storage,
      );
      expect(bytes.length, greaterThan(500));
      expect(utf8.decode(bytes.take(5).toList()), '%PDF-');
    });

    testWidgets('T1-F22-2 whole-notebook PDF zip includes one PDF per active page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Accounting Archive');
      final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
      await h.workspaceStore.createPage(nb.id, sec.id, 'Lecture 2');

      final zipBytes = await NotesExportService.notebookPdfZip(
        workspace: h.workspaceStore,
        notebookId: nb.id,
        notebookTitle: nb.title,
        storage: h.storage,
      );
      final decoded = ZipDecoder().decodeBytes(zipBytes);
      expect(decoded.files.length, 2);
      for (final file in decoded.files) {
        final content = file.content as List<int>;
        expect(utf8.decode(content.take(5).toList()), '%PDF-');
      }
    });

    testWidgets('T1-F22-3 NotesExportService produces valid Slopcards CSV and SVG',
        (tester) async {
      final pg = NotePage(
        id: 'pg_exp',
        notebookId: 'nb_exp',
        sectionId: 'sec_exp',
        title: 'Seminar 1',
        order: 0,
        createdAtMs: 1,
        updatedAtMs: 1,
      );
      final payload = await (await E2EAppHarness.create())
          .workspaceStore
          .loadPagePayload('pg_starter');
      payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_q', x: 40, y: 80, text: 'Asset::Resource controlled'),
      ];
      payload.outline = const <OutlineEntry>[
        OutlineEntry(id: 'o1', title: 'Introduction', pageNumber: 1),
      ];

      final csv = NotesExportService.slopcardsCsv(pg, payload);
      expect(csv, contains('Front,Back,Source'));
      expect(csv, contains('Asset,Resource controlled,text box'));
      expect(csv, contains('Introduction (p.1),Seminar 1,outline'));

      final svg = NotesExportService.pageSvg(pg, payload);
      expect(svg, contains('<svg'));
      expect(svg, contains('Asset::Resource controlled'));
    });

    testWidgets('T1-F22-4 Editor Share PDF popover prepares PDF and exports to MemoryPlatformStorage',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Share PDF'));
      await pumpSafe(tester, const Duration(milliseconds: 200));

      expect(find.byType(SharePdfPopover), findsOneWidget);
      expect(find.text('PDF READY'), findsOneWidget);

      await tester.tap(find.text('Share PDF').last);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(h.storage.exports, hasLength(1));
      expect(h.storage.exports.single.mimeType, 'application/pdf');
      expect(
        utf8.decode(h.storage.exports.single.bytes.take(5).toList()),
        '%PDF-',
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F22-5 snapshot export and MigrationService import round-trip preserves notebooks and strokes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final snap = buildWebBackupSnapshotJson(
        notebooks: <Map<String, Object?>>[
          <String, Object?>{
            'id': 'nb_rt',
            'title': 'Round Trip',
            'coverColor': '#D97757',
            'isFavourite': true,
            'order': 0,
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0001:web',
          },
        ],
        sections: <Map<String, Object?>>[
          <String, Object?>{
            'id': 'sec_rt',
            'notebookId': 'nb_rt',
            'title': 'Lectures',
            'color': '#D97757',
            'order': 0,
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0002:web',
          },
        ],
        pages: <Map<String, Object?>>[
          <String, Object?>{
            'id': 'pg_rt',
            'notebookId': 'nb_rt',
            'sectionId': 'sec_rt',
            'title': 'Week 1',
            'order': 0,
            'paperTemplate': 'lined',
            'paperColor': '#FBF6EA',
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0003:web',
            'strokes': <Object?>[
              <String, Object?>{
                'id': 'st_rt',
                'tool': 'pen',
                'color': '#111111',
                'widthPt': 3,
                'coordSpace': 'normalized-page',
                'normalizedPoints': <Object?>[
                  <String, Object?>{'nx': 0.2, 'ny': 0.3, 'p': 0.7},
                  <String, Object?>{'nx': 0.5, 'ny': 0.4, 'p': 0.7},
                ],
              },
            ],
          },
        ],
      );

      final report = await MigrationService.importWebBackupJson(
        rawJson: snap,
        workspace: h.workspaceStore,
        previewStore: h.previewStore,
        todoStore: h.todoStore,
        settingsStore: h.settingsStore,
      );
      expect(report.checksumValid, isTrue);
      expect(report.verified, isTrue);
      expect(h.workspaceStore.notebookById('nb_rt')?.title, 'Round Trip');
      final payload = await h.workspaceStore.loadPagePayload('pg_rt');
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T1-F22-6 Export & Slopcards sheet exposes SVG and CSV options',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_e', x: 50, y: 60, text: 'Debit::Asset increase'),
      ];
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('More actions'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      // Website More menu: Export + Study rows.
      expect(find.text('SlopCards CSV'), findsOneWidget);
      await tester.tap(find.text('SVG vector'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(h.storage.exports.single.mimeType, 'image/svg+xml');
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #23: Study, Sync, Migration & PWA/SideStore (R2)', () {
    testWidgets('T1-F23-1 HlcClock monotonic order and SyncEngine push/pull via MockClient',
        (tester) async {
      final clock = HlcClock(nodeId: 'e2e');
      final t1 = clock.tick(1000);
      final t2 = clock.tick(1000);
      expect(HlcTimestamp.compareStrings(t2, t1), greaterThan(0));

      var syncCalls = 0;
      final h = await E2EAppHarness.create(
        notesAuthToken: 'tok_sync',
        httpHandler: (http.Request req) async {
          if (req.url.path == '/api/sync') {
            syncCalls++;
            return http.Response(
              jsonEncode(<String, Object?>{
                'cursor': '019ac8798b10:0001:srv',
                'notebooks': const <Object?>[],
                'sections': const <Object?>[],
                'pages': const <Object?>[],
              }),
              200,
              headers: const <String, String>{'content-type': 'application/json'},
            );
          }
          return http.Response('{}', 200);
        },
      );
      await h.workspaceStore.createNotebook('Synced Course');
      await h.syncEngine.syncNow();
      expect(syncCalls, greaterThanOrEqualTo(1));
    });

    testWidgets('T1-F23-2 concurrent edit collision creates conflict copy without data loss',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_local', x: 20, y: 20, text: 'Local unsynced edit'),
      ];
      await h.workspaceStore.savePagePayload(pg.id);

      final snap = buildWebBackupSnapshotJson(
        notebooks: <Map<String, Object?>>[
          <String, Object?>{
            'id': pg.notebookId,
            'title': 'Quick Notes',
            'coverColor': '#D97757',
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0001:web',
          },
        ],
        sections: <Map<String, Object?>>[
          <String, Object?>{
            'id': pg.sectionId,
            'notebookId': pg.notebookId,
            'title': 'General',
            'color': '#D97757',
            'order': 0,
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0002:web',
          },
        ],
        pages: <Map<String, Object?>>[
          <String, Object?>{
            'id': pg.id,
            'notebookId': pg.notebookId,
            'sectionId': pg.sectionId,
            'title': pg.title,
            'order': 0,
            'createdAt': 1000,
            'updatedAt': '019ac8798b99:0001:web',
            'textBoxes': <Object?>[
              <String, Object?>{
                'id': 'tb_remote',
                'x': 20,
                'y': 20,
                'width': 200,
                'height': 40,
                'text': 'Remote incoming edit',
              },
            ],
          },
        ],
      );

      final report = await MigrationService.importWebBackupJson(
        rawJson: snap,
        workspace: h.workspaceStore,
        dirtyPageIds: <String>{pg.id},
      );
      expect(report.conflictsCreated, 1);
      expect(
        h.workspaceStore.activePages.any((p) => p.title.contains('Conflict')),
        isTrue,
      );
    });

    testWidgets('T1-F23-3 MigrationService imports real website_snapshot.json with 100% count verification',
        (tester) async {
      final fixtureFile = File('test/fixtures/website_snapshot.json');
      expect(fixtureFile.existsSync(), isTrue);
      final rawJson = fixtureFile.readAsStringSync();

      final h = await E2EAppHarness.create(seedStarterWorkspace: false);
      final pdfBytes = buildMinimalPdfBytes();
      await h.storage.writeBytes('documents/blob_ac113_pdf.pdf', pdfBytes);
      await h.storage.writeBytes('documents/blob_law_pdf_canonical.pdf', pdfBytes);

      final report = await MigrationService.importWebBackupJson(
        rawJson: rawJson,
        workspace: h.workspaceStore,
        previewStore: h.previewStore,
        todoStore: h.todoStore,
        settingsStore: h.settingsStore,
      );

      expect(report.checksumValid, isTrue);
      expect(report.verified, isTrue);
      expect(report.importedCounts.notebooks, 3);
      expect(report.importedCounts.pages, 5);
    });

    testWidgets('T1-F23-4 SlopcardsTodoOverlay creates, completes, and deletes tasks',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('To-dos'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.byType(Dialog), findsOneWidget);
      expect(find.text('To-Do List'), findsOneWidget);

      await tester.enterText(
        find.descendant(
          of: find.byType(Dialog),
          matching: find.byType(TextField),
        ).first,
        'Revise IFRS 15',
      );
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(h.todoStore.openItems.any((t) => t.title == 'Revise IFRS 15'), isTrue);

      final createdId = h.todoStore.openItems.first.id;
      await h.todoStore.updateTodo(createdId, (t) => t.copyWith(completed: true));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(h.todoStore.completedItems.any((t) => t.id == createdId), isTrue);

      await h.todoStore.deleteTodo(createdId);
      expect(h.todoStore.allItems, isEmpty);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F23-5 SettingsStudioDialog renders Gemini, Sync, and Backup controls',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.byTooltip('Settings & Studio'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.textContaining('Settings'), findsWidgets);
      expect(find.textContaining('Gemini'), findsWidgets);
      expect(find.byType(Dialog), findsOneWidget);
    });

    testWidgets('T1-F23-6 first-run MigrationWizardDialog renders cleanly without pumpAndSettle hang',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await tester.tap(find.byTooltip('Utilities menu'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Backup'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(MigrationWizardDialog), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
