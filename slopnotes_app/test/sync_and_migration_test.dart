import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/sync/hlc.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/sync/sync_engine.dart';

void main() {
  test('HlcClock produces monotonic lexicographically ordered timestamps', () {
    final clock = HlcClock(nodeId: 'testnode');
    final h1 = clock.tick(1000);
    final h2 = clock.tick(1000);
    final parsed1 = HlcTimestamp.tryParse(h1)!;
    final parsed2 = HlcTimestamp.tryParse(h2)!;

    expect(parsed2.counter, greaterThan(parsed1.counter));
    expect(HlcTimestamp.compareStrings(h2, h1), greaterThan(0));

    final remote =
        const HlcTimestamp(millis: 5000, counter: 3, nodeId: 'remote1')
            .format();
    final afterReceive = clock.receive(remote, 1000);
    expect(HlcTimestamp.compareStrings(afterReceive, remote), greaterThan(0));
  });

  test(
    'MigrationService imports web backup with count verification and conflicts',
    () async {
      final storage = MemoryPlatformStorage();
      final ws = WorkspaceStore(storage: storage);
      await ws.load();
      final previews = PreviewStore(storage: storage);
      final todos = TodoStore(storage: storage);
      await todos.load();
      final settings = SettingsStore(storage: storage);
      await settings.load();

      final stateObj = <String, Object?>{
        'notebooks': <Object?>[
          <String, Object?>{
            'id': 'nb_ac113',
            'title': 'Accounting 113',
            'courseCode': 'AC113',
            'folder': 'Winter',
            'coverTheme': 'ruby',
            'createdAt': 1700000000000,
            'updatedAt': 1700000001000,
          },
        ],
        'sections': <Object?>[
          <String, Object?>{
            'id': 'sec_1',
            'notebookId': 'nb_ac113',
            'title': 'Lectures',
            'order': 0,
            'updatedAt': 1700000001000,
          },
        ],
        'pages': <Object?>[
          <String, Object?>{
            'id': 'pg_1',
            'notebookId': 'nb_ac113',
            'sectionId': 'sec_1',
            'title': 'Week 1',
            'order': 0,
            'paperTemplate': 'ruled',
            'updatedAt': 1700000002000,
            'lastViewport': <String, Object?>{
              'zoom': 1.25,
              'worldX': -40.0,
              'worldY': 120.0,
            },
            'printouts': <Object?>[
              <String, Object?>{
                'id': 'pr_1',
                'title': 'Syllabus.pdf',
                'blobId': 'blob_pdf_1',
                'canonicalPdfBlobId': 'blob_pdf_1',
                'pageRange': <int>[1, 2],
                'x': 220,
                'y': 40,
                'width': 680,
                'height': 880,
              },
            ],
            'strokes': <Object?>[
              <String, Object?>{
                'id': 'st_1',
                'tool': 'pen',
                'color': '#F43F5E',
                'size': 3.0,
                'points': <Object?>[
                  <String, Object?>{'x': 240, 'y': 100, 'p': 0.5},
                  <String, Object?>{'x': 300, 'y': 140, 'p': 0.7},
                ],
              },
            ],
            'textBoxes': <Object?>[
              <String, Object?>{
                'id': 'tb_1',
                'x': 260,
                'y': 200,
                'width': 240,
                'height': 90,
                'text': 'Assets = Liabilities + Equity',
              },
            ],
            'shapes': <Object?>[
              <String, Object?>{
                'id': 'vs_1',
                'kind': 'rect',
                'x': 240,
                'y': 260,
                'width': 200,
                'height': 100,
                'color': '#FFFFFF',
                'strokeWidth': 2.0,
              },
            ],
            'accountingShapes': <Object?>[
              <String, Object?>{
                'id': 'as_1',
                'kind': 't_account',
                'x': 260,
                'y': 400,
                'width': 260,
                'height': 180,
                'title': 'Cash',
              },
            ],
            'outline': <Object?>[
              <String, Object?>{
                'id': 'ol_1',
                'title': 'Balance Sheet',
                'y': 80,
              },
            ],
          },
        ],
      };
      final serialized = jsonEncode(stateObj);
      final backup = jsonEncode(<String, Object?>{
        'format': 'slopnotes-backup',
        'version': 2,
        'checksum': MigrationService.computeWebChecksum(serialized),
        'state': stateObj,
        'todos': <Object?>[
          <String, Object?>{
            'id': 'td_1',
            'title': 'Review AC113 Ch. 2',
            'done': false,
            'dueDate': '2026-12-01',
          },
        ],
        'previews': <String, Object?>{
          'pg_1': 'data:image/png;base64,iVBORw0KGgo=',
        },
        'lastViewed': <String, Object?>{
          'notebookId': 'nb_ac113',
          'pageId': 'pg_1',
        },
      });

      final report = await MigrationService.importWebBackupJson(
        rawJson: backup,
        workspace: ws,
        previewStore: previews,
        todoStore: todos,
        settingsStore: settings,
      );

      expect(report.verified, isTrue);
      expect(report.importedCounts.notebooks, 1);
      expect(report.importedCounts.sections, 1);
      expect(report.importedCounts.pages, 1);
      expect(report.importedCounts.printouts, 1);
      expect(report.importedCounts.strokes, 1);
      expect(report.importedCounts.textBoxes, 1);
      expect(report.importedCounts.vectorShapes, 1);
      expect(report.importedCounts.accountingShapes, 1);
      expect(report.importedCounts.outlines, 1);
      expect(report.importedCounts.todos, 1);
      expect(report.importedCounts.previews, 1);
      expect(ws.activeNotebooks.any((n) => n.courseCode == 'AC113'), isTrue);

      final importedPage = ws.pageById('pg_1')!;
      expect(importedPage.printouts.first.canonicalPdfBlobId, 'blob_pdf_1');
      expect(importedPage.printouts.first.pageRange, <int>[1, 2]);
      final importedPayload = await ws.loadPagePayload('pg_1');
      expect(importedPayload.inkDoc.totalStrokeCount, 1);

      final conflictReport = await MigrationService.importWebBackupJson(
        rawJson: backup,
        workspace: ws,
        dirtyPageIds: <String>{'pg_1'},
      );
      expect(conflictReport.conflictsCreated, 1);
      expect(
        ws.activePages.any((p) => p.title.contains('(Conflict Copy)')),
        isTrue,
      );
    },
  );

  test('SyncEngine dirty-checks and performs delta sync with MockClient', () async {
    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    await settings.updateSecrets(notesAuthToken: 'test-token-123');

    var syncCalls = 0;
    final mockClient = MockClient((http.Request request) async {
      if (request.url.path == '/api/sync') {
        syncCalls++;
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        final changeset = body['changeset'] as Map<String, dynamic>;
        expect(changeset['notebooks'], isNotEmpty);
        return http.Response(
          jsonEncode(<String, Object?>{
            'notebooks': <Object?>[],
            'sections': <Object?>[],
            'pages': <Object?>[],
            'stats': <String, Object?>{},
            'serverCursor': <String, Object?>{
              'hlc': '000001700000009999:0001:server',
              'wallTime': 1700000099999,
            },
          }),
          200,
          headers: <String, String>{'Content-Type': 'application/json'},
        );
      }
      return http.Response('Not found', 404);
    });

    final engine = SyncEngine(
      workspace: ws,
      settingsStore: settings,
      httpClient: mockClient,
      debounceDuration: const Duration(milliseconds: 50),
      maxWaitDuration: const Duration(milliseconds: 100),
    );
    addTearDown(engine.dispose);

    final firstNb = ws.activeNotebooks.first;
    engine.markDirty('notebooks', firstNb.id);
    expect(engine.pendingCount, greaterThan(0));

    final ok = await engine.syncNow();
    expect(ok, isTrue);
    expect(syncCalls, 1);
    expect(engine.pendingCount, 0);

    final ok2 = await engine.syncNow();
    expect(ok2, isTrue);
    expect(syncCalls, 1);
  });
}
