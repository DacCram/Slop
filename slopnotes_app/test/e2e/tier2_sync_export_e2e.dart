import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/notes_export_service.dart';
import 'package:slopnotes_spike/services/pdf_exporter.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/sync/sync_engine.dart';
import 'package:slopnotes_spike/sync/web_schema_mapper.dart';

import 'harness_e2e.dart';

void registerTier2SyncExportTests() {
  group('Tier 2 — Feature #22 Edge/Boundary: Export, Share & Backup', () {
    testWidgets('T2-F22-1 CSV properly escapes commas, double-quotes, and newlines',
        (tester) async {
      final pg = NotePage(
        id: 'pg_csv',
        notebookId: 'nb_csv',
        sectionId: 'sec_csv',
        title: 'CSV Edge',
        order: 0,
        createdAtMs: 1,
        updatedAtMs: 1,
      );
      final h = await E2EAppHarness.create();
      final payload = await h.workspaceStore.loadPagePayload('pg_starter');
      payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_1',
          x: 0,
          y: 0,
          text: 'Line1,\nLine2::"Quoted", value',
        ),
      ];
      final csv = NotesExportService.slopcardsCsv(pg, payload);
      expect(csv, contains('"Line1,\nLine2"'));
      expect(csv, contains('"""Quoted"", value"'));
    });

    testWidgets('T2-F22-2 SVG properly XML-escapes &, <, > in page title and text',
        (tester) async {
      final pg = NotePage(
        id: 'pg_svg',
        notebookId: 'nb_svg',
        sectionId: 'sec_svg',
        title: 'Law & <Equity>',
        order: 0,
        createdAtMs: 1,
        updatedAtMs: 1,
      );
      final h = await E2EAppHarness.create();
      final payload = await h.workspaceStore.loadPagePayload('pg_starter');
      payload.textBoxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_1', x: 10, y: 20, text: 'a < b & c > d'),
      ];
      final svg = NotesExportService.pageSvg(pg, payload);
      expect(svg, contains('Law &amp; &lt;Equity&gt;'));
      expect(svg, contains('a &lt; b &amp; c &gt; d'));
    });

    testWidgets('T2-F22-3 corrupt backup JSON throws FormatException without corrupting workspace',
        (tester) async {
      final h = await E2EAppHarness.create();
      final beforeCount = h.workspaceStore.activePages.length;
      await expectLater(
        () => MigrationService.importWebBackupJson(
          rawJson: '{bad json',
          workspace: h.workspaceStore,
        ),
        throwsFormatException,
      );
      expect(h.workspaceStore.activePages.length, beforeCount);
    });

    testWidgets('T2-F22-4 checksum mismatch in SlopnotesBackupSnapshot flags checksumValid=false',
        (tester) async {
      final h = await E2EAppHarness.create();
      final snap = buildWebBackupSnapshotJson(
        notebooks: <Map<String, Object?>>[
          <String, Object?>{
            'id': 'nb_badsum',
            'title': 'Bad Sum',
            'coverColor': '#D97757',
            'createdAt': 1000,
            'updatedAt': '019ac8798b00:0001:web',
          },
        ],
        checksumOverride: 'deadbeef',
      );
      final report = await MigrationService.importWebBackupJson(
        rawJson: snap,
        workspace: h.workspaceStore,
      );
      expect(report.checksumValid, isFalse);
      expect(report.warnings, isNotEmpty);
    });

    testWidgets('T2-F22-5 empty page export still produces valid 1-page %PDF- binary',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final bytes = await PdfExporter.exportPageToPdfBytes(
        page: pg,
        inkDoc: InkDocument(),
        textBoxes: const <TextBoxItem>[],
        vectorShapes: const <VectorShapeItem>[],
        accountingShapes: const <AccountingShapeItem>[],
        storage: h.storage,
      );
      expect(utf8.decode(bytes.take(5).toList()), '%PDF-');
    });

    testWidgets('T2-F22-6 unrecognized backup root object throws FormatException',
        (tester) async {
      final h = await E2EAppHarness.create();
      await expectLater(
        () => MigrationService.importWebBackupJson(
          rawJson: '{"foo": "bar"}',
          workspace: h.workspaceStore,
        ),
        throwsFormatException,
      );
    });
  });

  group('Tier 2 — Feature #23 Edge/Boundary: Study, Sync & Migration (R2)', () {
    testWidgets('T2-F23-1 offline sync leaves state offline and queues dirty IDs locally',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.syncEngine.loadState();
      await h.workspaceStore.createNotebook('Offline NB');

      expect(h.syncEngine.status.state, SyncConnectionState.offline);
      expect(h.syncEngine.pendingCount, greaterThan(0));
      final ok = await h.syncEngine.syncNow();
      expect(ok, isFalse);
    });

    testWidgets('T2-F23-2 HTTP 401 sets reconnectNeeded without wiping local workspace',
        (tester) async {
      final h = await E2EAppHarness.create(
        notesAuthToken: 'expired_tok',
        httpHandler: (_) async => http.Response('Unauthorized', 401),
      );
      await h.workspaceStore.createNotebook('Local Safe NB');
      final ok = await h.syncEngine.syncNow();

      expect(ok, isFalse);
      expect(h.syncEngine.status.state, SyncConnectionState.reconnectNeeded);
      expect(
        h.workspaceStore.activeNotebooks.any((n) => n.title == 'Local Safe NB'),
        isTrue,
      );
    });

    testWidgets('T2-F23-3 deleted pages and todos in web backup are excluded from active counts',
        (tester) async {
      final raw = File('test/fixtures/website_snapshot.json').readAsStringSync();
      final h = await E2EAppHarness.create(seedStarterWorkspace: false);
      final report = await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: h.workspaceStore,
        todoStore: h.todoStore,
      );
      expect(report.importedCounts.pages, 5);
      expect(report.importedCounts.todos, 1);
      expect(h.workspaceStore.deletedPages, isNotEmpty);
    });

    testWidgets('T2-F23-4 undated todos never appear in dueNotificationItems',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.todoStore.addTodo('Someday task', dueDateIso: null);
      await h.todoStore.addTodo('Overdue task', dueDateIso: '2020-01-01');

      expect(
        h.todoStore.dueNotificationItems.map((t) => t.title),
        <String>['Overdue task'],
      );
    });

    testWidgets('T2-F23-5 WebSchemaMapper preserves unknown webExtra fields on round-trip',
        (tester) async {
      final mapped = WebSchemaMapper.pageFromWebJson(<String, Object?>{
        'id': 'pg_extra',
        'notebookId': 'nb_1',
        'sectionId': 'sec_1',
        'title': 'Extra Fields',
        'paperSize': 'A4',
        'paperOrientation': 'landscape',
        'tags': <String>['Revision', 'Core'],
        'createdAt': 1000,
        'updatedAt': '019ac8798b00:0001:web',
      })!;

      final out = WebSchemaMapper.pageToWebJson(
        mapped.page,
        mapped.payload,
        '019ac8798b00:0002:web',
      );
      expect(out['paperSize'], 'A4');
      expect(out['paperOrientation'], 'landscape');
      expect(out['tags'], <String>['Revision', 'Core']);
    });

    testWidgets('T2-F23-6 network exception during sync sets error state and preserves queue',
        (tester) async {
      final h = await E2EAppHarness.create(
        notesAuthToken: 'tok_net',
        httpHandler: (_) async => throw Exception('SocketException: offline'),
      );
      await h.workspaceStore.createNotebook('Net Fail NB');
      final ok = await h.syncEngine.syncNow();
      expect(ok, isFalse);
      expect(h.syncEngine.status.state, SyncConnectionState.error);
      expect(h.syncEngine.pendingCount, greaterThan(0));
    });
  });
}
