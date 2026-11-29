import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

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
import 'package:slopnotes_spike/sync/web_schema_mapper.dart';

/// Real website backup fixture: SlopnotesBackupSnapshot v1 envelope from
/// src/notes/backup/snapshot.ts wrapping a NotesDatabaseState from
/// src/notes/data/types.ts (HLC timestamps, normalized-page ink,
/// pageTransforms, yOffset outlines and tx/ty/scale lastViewport).
const String _fixturePath =
    'test/fixtures/website_snapshot.json';

Future<String> _fixtureJson() =>
    File(_fixturePath).readAsString();

Future<Map<String, Object?>> _fixtureRoot() async =>
    Map<String, Object?>.from(jsonDecode(await _fixtureJson()) as Map);

Future<void> _seedBlob(
  MemoryPlatformStorage storage,
  String blobId,
  String extension,
) async {
  // Minimal structurally valid PDF with a real %PDF magic header.
  const pdf =
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n'
      'trailer\n<< /Size 3 /Root 1 0 R >>\n%%EOF\n';
  await storage.writeBytes(
    'documents/$blobId$extension',
    Uint8List.fromList(utf8.encode(pdf)),
  );
}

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

  test('fixture is a real SlopnotesBackupSnapshot with a valid checksum',
      () async {
    final root = await _fixtureRoot();
    expect(root['app'], 'slopnotes');
    expect(root['version'], 1);
    expect(root['id'], isA<String>());
    expect(root['createdAt'], isA<int>());
    final state = Map<String, Object?>.from(root['state'] as Map);
    expect(state.keys, <String>[
      'notebooks',
      'sections',
      'pages',
      'templates',
      'stats',
    ]);
    final normalized = <String, Object?>{
      'notebooks': state['notebooks'],
      'sections': state['sections'],
      'pages': state['pages'],
      'templates': state['templates'],
      'stats': state['stats'],
    };
    expect(
      MigrationService.computeWebChecksum(jsonEncode(normalized)),
      root['checksum'],
    );
  });

  test('imports real website snapshot with verified counts and parity',
      () async {
    final storage = MemoryPlatformStorage();
    await _seedBlob(storage, 'blob_ac113_pdf', '.pdf');
    await _seedBlob(storage, 'blob_law_pdf_canonical', '.pdf');

    final ws = WorkspaceStore(storage: storage);
    await ws.load();
    final previews = PreviewStore(storage: storage);
    final todos = TodoStore(storage: storage);
    await todos.load();
    final settings = SettingsStore(storage: storage);
    await settings.load();

    final report = await MigrationService.importWebBackupJson(
      rawJson: await _fixtureJson(),
      workspace: ws,
      previewStore: previews,
      todoStore: todos,
      settingsStore: settings,
    );

    expect(report.checksumValid, isTrue);
    expect(report.verified, isTrue, reason: report.summary);
    expect(report.warnings, isEmpty);
    expect(report.missingBlobIds, isEmpty);

    final c = report.importedCounts;
    expect(c.notebooks, 3);
    expect(c.sections, 3);
    expect(c.pages, 5, reason: 'deleted page must be excluded');
    expect(c.printouts, 2);
    expect(c.strokes, 1);
    expect(c.textBoxes, 1);
    expect(c.vectorShapes, 1);
    expect(c.accountingShapes, 1);
    expect(c.outlines, 31, reason: 'AC113 16 + AC116 13 + Law 2');
    expect(c.todos, 1, reason: 'deleted to-do must be excluded');
    expect(c.previews, 1);
    expect(c.settings, 1);
    expect(c.referencedBlobs, 2);
    expect(c.availableBlobs, 2);
    expect(c.missingBlobs, 0);

    // AC113: 16 chapters with the real bookmarks page numbers.
    final ac113 = ws.pageById('pg_ac113_w1')!;
    expect(ac113.outline, hasLength(16));
    expect(
      ac113.outline.where((o) => o.level == 1).map((o) => o.pageNumber),
      containsAll(<int>[20, 27, 65]),
    );
    expect(ac113.outline.first.title, '1: Introduction');

    // AC116: 13 Contents entries, chapter 1 -> p7, chapter 2 -> p19.
    final ac116 = ws.pageById('pg_ac116_w1')!;
    expect(ac116.outline, hasLength(13));
    expect(ac116.outline.first.pageNumber, 7);
    expect(ac116.outline[1].pageNumber, 19);

    // Law week order preserved.
    final lawWeeks = ws
        .pagesForNotebook('nb_law')
        .where((p) => !p.isDeleted)
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));
    expect(lawWeeks.map((p) => p.title), <String>['Week 1', 'Week 2', 'Week 3']);

    // Printouts render from canonical PDFs; ink is tied to the canonical page.
    expect(ac113.printouts.single.canonicalPdfBlobId, 'blob_ac113_pdf');
    expect(ac113.printouts.single.pageCount, 2);
    final law = ws.pageById('pg_law_w1')!;
    expect(law.printouts.single.blobId, 'blob_law_pptx_original');
    expect(law.printouts.single.canonicalPdfBlobId, 'blob_law_pdf_canonical');

    // Ink alignment survives the round-trip back to normalized-page coords.
    final payload = await ws.loadPagePayload('pg_ac113_w1');
    expect(payload.inkDoc.totalStrokeCount, 1);
    final webPage = WebSchemaMapper.pageToWebJson(
      ac113,
      payload,
      ac113.updatedAtHlc ?? '019ac8798b00:0003:web',
    );
    final webStroke = (webPage['strokes'] as List).single as Map;
    final points = webStroke['normalizedPoints'] as List;
    final firstPoint = points.first as Map;
    expect((firstPoint['nx'] as num).toDouble(), closeTo(0.25, 0.0001));
    expect((firstPoint['ny'] as num).toDouble(), closeTo(0.12, 0.0001));

    // Reopen last place: page pointer and exact viewport are restored.
    expect(settings.settings.lastOpenPageId, 'pg_ac113_w1');
    expect(settings.settings.lastOpenNotebookId, 'nb_ac113');
    expect(ac113.lastViewport!.scale, 1.25);
    expect(ac113.lastViewport!.worldY, 456);

    // Section password metadata and settings travel with the snapshot.
    expect(
      ws.activeSections
          .firstWhere((s) => s.id == 'sec_law')
          .webExtra?['passwordHash'],
      'sha256:demo',
    );
    expect(settings.settings.surfaceMode.name, 'fuchsia');
  });

  test('missing printout blobs fail verification and can be fetched', () async {
    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage);
    await ws.load();
    final report = await MigrationService.importWebBackupJson(
      rawJson: await _fixtureJson(),
      workspace: ws,
    );

    expect(report.verified, isFalse);
    expect(report.checksumValid, isTrue);
    expect(
      report.missingBlobIds,
      containsAll(<String>['blob_ac113_pdf', 'blob_law_pdf_canonical']),
    );
    expect(report.importedCounts.missingBlobs, 2);
    expect(
      report.warnings.any((w) => w.contains('Fetch missing files')),
      isTrue,
    );

    var progressCalls = 0;
    final client = MockClient((http.Request request) async {
      final match = RegExp(r'/api/blobs/([^/]+)$').firstMatch(request.url.path);
      if (match != null) {
        return http.Response.bytes(
          Uint8List.fromList(utf8.encode('%PDF-1.4')),
          200,
          headers: <String, String>{'Content-Type': 'application/pdf'},
        );
      }
      return http.Response('Not found', 404);
    });
    final fetched = await MigrationService.fetchMissingPrintoutBlobs(
      workspace: ws,
      workerOrigin: 'https://worker.example',
      authToken: 'test-token',
      client: client,
      onProgress: (_, int? total) => progressCalls++,
    );
    expect(fetched.fetched, 2);
    expect(fetched.failed, 0);
    expect(fetched.stillMissing, isEmpty);
    expect(progressCalls, 2);
    expect(
      await storage.exists('documents/blob_ac113_pdf.pdf'),
      isTrue,
    );

    final recheck = await MigrationService.importWebBackupJson(
      rawJson: await _fixtureJson(),
      workspace: ws,
    );
    expect(recheck.missingBlobIds, isEmpty);
    expect(recheck.verified, isTrue);
  });

  test('MigrationService creates conflict copies for dirty imported pages',
      () async {
    final storage = MemoryPlatformStorage();
    await _seedBlob(storage, 'blob_ac113_pdf', '.pdf');
    await _seedBlob(storage, 'blob_law_pdf_canonical', '.pdf');
    final ws = WorkspaceStore(storage: storage);
    await ws.load();

    await MigrationService.importWebBackupJson(
      rawJson: await _fixtureJson(),
      workspace: ws,
    );
    final report = await MigrationService.importWebBackupJson(
      rawJson: await _fixtureJson(),
      workspace: ws,
      dirtyPageIds: <String>{'pg_ac113_w1'},
    );
    expect(report.conflictsCreated, 1);
    expect(
      ws.activePages.any((p) => p.title.contains('(Conflict Copy)')),
      isTrue,
    );
  });

  test('Drive backup listing and download report progress and retry', () async {
    var listCalls = 0;
    var downloadCalls = 0;
    final client = MockClient((http.Request request) async {
      if (request.url.path.endsWith('/drive_1')) {
        downloadCalls++;
        if (downloadCalls == 1) {
          return http.Response('transient', 503);
        }
        return http.Response(await _fixtureJson(), 200);
      }
      if (request.url.path.contains('/files')) {
        listCalls++;
        final isFolderQuery =
            (request.url.queryParameters['q'] ?? '').contains('Slopnotes Backups');
        return http.Response(
          jsonEncode(<String, Object?>{
            'files': <Object?>[
              if (isFolderQuery)
                <String, Object?>{'id': 'folder_1'}
              else
                <String, Object?>{
                  'id': 'drive_1',
                  'name': 'slopnotes-backup-2026-11-28.json',
                  'createdTime': '2026-11-28T09:00:00.000Z',
                  'appProperties': <String, Object?>{
                    'notebookCount': '3',
                    'pageCount': '5',
                  },
                },
            ],
          }),
          200,
          headers: <String, String>{'Content-Type': 'application/json'},
        );
      }
      return http.Response('Not found', 404);
    });

    final backups = await MigrationService.listDriveBackups(
      driveAccessToken: 'drive-token',
      client: client,
    );
    expect(listCalls, 2, reason: 'folder lookup then backup listing');
    expect(backups, hasLength(1));
    expect(backups.first.notebookCount, 3);
    expect(backups.first.pageCount, 5);

    final progress = <int>[];
    final raw = await MigrationService.downloadDriveBackup(
      driveAccessToken: 'drive-token',
      fileId: backups.first.id,
      client: client,
      onProgress: (received, _) => progress.add(received),
    );
    expect(downloadCalls, 2, reason: 'first download must be retried');
    expect(progress, isNotEmpty);
    expect(jsonDecode(raw)['app'], 'slopnotes');
  });

  test('SyncEngine dirty-checks and performs delta sync with MockClient',
      () async {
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
