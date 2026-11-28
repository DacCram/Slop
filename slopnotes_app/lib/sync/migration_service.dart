import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'web_schema_mapper.dart';

class MigrationCounts {
  const MigrationCounts({
    this.notebooks = 0,
    this.sections = 0,
    this.pages = 0,
    this.printouts = 0,
    this.strokes = 0,
    this.textBoxes = 0,
    this.vectorShapes = 0,
    this.accountingShapes = 0,
    this.outlines = 0,
    this.todos = 0,
    this.previews = 0,
    this.referencedBlobs = 0,
  });

  final int notebooks;
  final int sections;
  final int pages;
  final int printouts;
  final int strokes;
  final int textBoxes;
  final int vectorShapes;
  final int accountingShapes;
  final int outlines;
  final int todos;
  final int previews;
  final int referencedBlobs;

  bool matchesOrExceeds(MigrationCounts source) {
    return notebooks >= source.notebooks &&
        sections >= source.sections &&
        pages >= source.pages &&
        printouts >= source.printouts &&
        strokes >= source.strokes &&
        textBoxes >= source.textBoxes &&
        vectorShapes >= source.vectorShapes &&
        accountingShapes >= source.accountingShapes &&
        outlines >= source.outlines &&
        todos >= source.todos &&
        previews >= source.previews;
  }

  Map<String, int> toMap() => <String, int>{
    'notebooks': notebooks,
    'sections': sections,
    'pages': pages,
    'printouts': printouts,
    'strokes': strokes,
    'textBoxes': textBoxes,
    'vectorShapes': vectorShapes,
    'accountingShapes': accountingShapes,
    'outlines': outlines,
    'todos': todos,
    'previews': previews,
    'referencedBlobs': referencedBlobs,
  };
}

class MigrationReport {
  const MigrationReport({
    required this.sourceCounts,
    required this.importedCounts,
    required this.conflictsCreated,
    required this.missingBlobIds,
    required this.warnings,
    required this.verified,
  });

  final MigrationCounts sourceCounts;
  final MigrationCounts importedCounts;
  final int conflictsCreated;
  final List<String> missingBlobIds;
  final List<String> warnings;
  final bool verified;
}

class DriveBackupMeta {
  const DriveBackupMeta({
    required this.id,
    required this.name,
    required this.createdTime,
    required this.notebookCount,
    required this.pageCount,
  });

  final String id;
  final String name;
  final String createdTime;
  final int notebookCount;
  final int pageCount;
}

/// Migrates old SlopNotes website backups or Google Drive backups into the
/// Flutter app data model with count verification and conflict copies.
class MigrationService {
  static String computeWebChecksum(String serializedState) {
    var h = 2166136261;
    for (var i = 0; i < serializedState.length; i++) {
      h ^= serializedState.codeUnitAt(i);
      h = (h * 16777619) & 0xFFFFFFFF;
    }
    return h.toRadixString(16).padLeft(8, '0');
  }

  static Future<MigrationReport> importWebBackupJson({
    required String rawJson,
    required WorkspaceStore workspace,
    PreviewStore? previewStore,
    TodoStore? todoStore,
    SettingsStore? settingsStore,
    Set<String> dirtyPageIds = const <String>{},
  }) async {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) {
      throw const FormatException('Backup JSON must be an object.');
    }
    final root = Map<String, Object?>.from(decoded);
    final warnings = <String>[];

    // Unwrap SlopnotesBackupSnapshot ({ app: 'slopnotes', version: 1, state: {...} })
    // or legacy top-level worker snapshot ({ notebooks: [...], pages: [...] }).
    Map<String, Object?> stateMap;
    if (root['state'] is Map) {
      stateMap = Map<String, Object?>.from(root['state'] as Map);
      final expectedChecksum = root['checksum']?.toString();
      if (expectedChecksum != null && expectedChecksum.isNotEmpty) {
        final normalized = <String, Object?>{
          'notebooks': stateMap['notebooks'] ?? const <Object?>[],
          'sections': stateMap['sections'] ?? const <Object?>[],
          'pages': stateMap['pages'] ?? const <Object?>[],
          'templates': stateMap['templates'] ?? const <Object?>[],
          'stats': stateMap['stats'] ?? const <String, Object?>{},
        };
        final actual = computeWebChecksum(jsonEncode(normalized));
        if (actual != expectedChecksum) {
          warnings.add(
            'Snapshot checksum mismatch (expected $expectedChecksum, got $actual); imported with best-effort verification.',
          );
        }
      }
    } else if (root['notebooks'] is List && root['pages'] is List) {
      stateMap = root;
    } else {
      throw const FormatException('Unrecognized SlopNotes backup format.');
    }

    final rawNotebooks = (stateMap['notebooks'] as List?) ?? const <Object?>[];
    final rawSections = (stateMap['sections'] as List?) ?? const <Object?>[];
    final rawPages = (stateMap['pages'] as List?) ?? const <Object?>[];
    final rawTemplates = (stateMap['templates'] as List?) ?? const <Object?>[];
    final rawStats = (stateMap['stats'] as Map?) ?? const <Object?, Object?>{};

    final notebooks = <NoteNotebook>[];
    for (final item in rawNotebooks) {
      if (item is Map) {
        final nb = WebSchemaMapper.notebookFromWebJson(
          Map<String, Object?>.from(item),
        );
        if (nb != null) notebooks.add(nb);
      }
    }

    final sections = <NoteSection>[];
    for (final item in rawSections) {
      if (item is Map) {
        final sec = WebSchemaMapper.sectionFromWebJson(
          Map<String, Object?>.from(item),
        );
        if (sec != null) sections.add(sec);
      }
    }

    final parsedPages = <({NotePage page, PagePayload payload})>[];
    var srcPrintouts = 0;
    var srcStrokes = 0;
    var srcTextBoxes = 0;
    var srcVectorShapes = 0;
    var srcAccountingShapes = 0;
    var srcOutlines = 0;
    final referencedBlobs = <String>{};

    for (final item in rawPages) {
      if (item is! Map) continue;
      final m = Map<String, Object?>.from(item);
      srcPrintouts += (m['printouts'] as List?)?.length ?? 0;
      srcStrokes += (m['strokes'] as List?)?.length ?? 0;
      srcTextBoxes += (m['textBoxes'] as List?)?.length ?? 0;
      srcVectorShapes += (m['shapes'] as List?)?.length ?? 0;
      srcAccountingShapes += (m['accountingShapes'] as List?)?.length ?? 0;
      srcOutlines += (m['outline'] as List?)?.length ?? 0;

      final mapped = WebSchemaMapper.pageFromWebJson(m);
      if (mapped != null) {
        parsedPages.add(mapped);
        for (final pr in mapped.page.printouts) {
          final bId = pr.canonicalPdfBlobId ?? pr.blobId;
          if (bId != null && bId.isNotEmpty) {
            referencedBlobs.add(bId);
          }
        }
      }
    }

    // Conflict detection against existing local pages
    var conflictsCreated = 0;
    for (final entry in parsedPages) {
      final existing = workspace.pageById(entry.page.id);
      if (existing != null &&
          (dirtyPageIds.contains(existing.id) ||
              (existing.strokeCount > 0 &&
                  existing.updatedAtMs != entry.page.updatedAtMs))) {
        final copy = await workspace.createConflictCopy(existing.id);
        if (copy != null) conflictsCreated++;
      }
    }

    // Embedded binary blobs (optional in portable backups)
    final missingBlobIds = <String>[];
    final embeddedBlobs = root['blobs'] is Map
        ? Map<String, Object?>.from(root['blobs'] as Map)
        : const <String, Object?>{};
    for (final entry in parsedPages) {
      for (final pr in entry.page.printouts) {
        final bId = pr.canonicalPdfBlobId ?? pr.blobId;
        if (bId == null || bId.isEmpty) continue;
        final b64 = embeddedBlobs[bId]?.toString();
        if (b64 != null && b64.isNotEmpty) {
          try {
            final bytes = Uint8List.fromList(base64Decode(b64));
            await workspace.storage.writeBytes(pr.storedPath, bytes);
          } catch (_) {
            missingBlobIds.add(bId);
          }
        } else if (!await workspace.storage.exists(pr.storedPath)) {
          missingBlobIds.add(bId);
        }
      }
    }

    final templates = <Map<String, Object?>>[
      for (final t in rawTemplates)
        if (t is Map) Map<String, Object?>.from(t),
    ];
    final dailyEdits = <String, int>{};
    rawStats.forEach((k, v) {
      if (k != null && v is num) dailyEdits[k.toString()] = v.toInt();
    });

    await workspace.applyImportedOrSyncedEntities(
      notebooks: notebooks,
      sections: sections,
      pages: parsedPages,
      templates: templates,
      dailyEdits: dailyEdits,
      removeStarterIfEmpty: true,
    );

    // Previews
    var srcPreviews = 0;
    var importedPreviews = 0;
    if (root['previews'] is Map && previewStore != null) {
      final prevMap = root['previews'] as Map;
      srcPreviews = prevMap.length;
      for (final e in prevMap.entries) {
        final pgId = e.key?.toString();
        final b64 = e.value?.toString();
        if (pgId == null || b64 == null || b64.isEmpty) continue;
        try {
          final clean = b64.contains(',') ? b64.split(',').last : b64;
          final bytes = Uint8List.fromList(base64Decode(clean));
          if (bytes.isNotEmpty) {
            await previewStore.savePreview(pgId, bytes);
            importedPreviews++;
          }
        } catch (_) {}
      }
    }

    // To-dos
    final rawTodos = (root['todos'] as List?) ??
        (root['tasks'] as List?) ??
        const <Object?>[];
    final parsedTodos = <SlopTodoItem>[];
    for (final item in rawTodos) {
      if (item is Map) {
        final t = WebSchemaMapper.todoFromWebJson(
          Map<String, Object?>.from(item),
        );
        if (t != null) parsedTodos.add(t);
      }
    }
    if (parsedTodos.isNotEmpty && todoStore != null) {
      await todoStore.mergeItems(parsedTodos);
    }

    // Optional settings
    if (root['settings'] is Map && settingsStore != null) {
      final sMap = Map<String, Object?>.from(root['settings'] as Map);
      final cur = settingsStore.settings;
      await settingsStore.update(
        cur.copyWith(
          surfaceMode: SlopSurfaceMode.values.firstWhere(
            (m) => m.name == sMap['surfaceMode']?.toString(),
            orElse: () => cur.surfaceMode,
          ),
          shadeIndex:
              (sMap['shadeIndex'] as num?)?.toInt() ?? cur.shadeIndex,
          themePreset: SlopThemePreset.values.firstWhere(
            (p) => p.name == sMap['themePreset']?.toString(),
            orElse: () => cur.themePreset,
          ),
          geminiModel: sMap['geminiModel']?.toString() ?? cur.geminiModel,
        ),
      );
    }

    var impPrintouts = 0;
    var impStrokes = 0;
    var impTextBoxes = 0;
    var impVectorShapes = 0;
    var impAccountingShapes = 0;
    var impOutlines = 0;
    for (final entry in parsedPages) {
      impPrintouts += entry.page.printouts.length;
      impStrokes += entry.payload.inkDoc.totalStrokeCount;
      impTextBoxes += entry.payload.textBoxes.length;
      impVectorShapes += entry.payload.vectorShapes.length;
      impAccountingShapes += entry.payload.accountingShapes.length;
      impOutlines += entry.payload.outline.length;
    }

    final sourceCounts = MigrationCounts(
      notebooks: rawNotebooks.length,
      sections: rawSections.length,
      pages: rawPages.length,
      printouts: srcPrintouts,
      strokes: srcStrokes,
      textBoxes: srcTextBoxes,
      vectorShapes: srcVectorShapes,
      accountingShapes: srcAccountingShapes,
      outlines: srcOutlines,
      todos: rawTodos.length,
      previews: srcPreviews,
      referencedBlobs: referencedBlobs.length,
    );

    final importedCounts = MigrationCounts(
      notebooks: notebooks.length,
      sections: sections.length,
      pages: parsedPages.length,
      printouts: impPrintouts,
      strokes: impStrokes,
      textBoxes: impTextBoxes,
      vectorShapes: impVectorShapes,
      accountingShapes: impAccountingShapes,
      outlines: impOutlines,
      todos: parsedTodos.length,
      previews: importedPreviews,
      referencedBlobs: referencedBlobs.length,
    );

    final verified = importedCounts.matchesOrExceeds(sourceCounts);
    if (!verified) {
      warnings.add('Imported entity counts are lower than source backup.');
    }

    return MigrationReport(
      sourceCounts: sourceCounts,
      importedCounts: importedCounts,
      conflictsCreated: conflictsCreated,
      missingBlobIds: missingBlobIds.toSet().toList(),
      warnings: warnings,
      verified: verified,
    );
  }

  static Future<String?> fetchDriveAccessToken({
    required String workerOrigin,
    required String authToken,
    http.Client? client,
  }) async {
    final c = client ?? http.Client();
    try {
      final res = await c.get(
        Uri.parse('${workerOrigin.replaceAll(RegExp(r'/+$'), '')}/api/auth/drive-token'),
        headers: <String, String>{'Authorization': 'Bearer $authToken'},
      );
      if (res.statusCode < 200 || res.statusCode >= 300) return null;
      final decoded = jsonDecode(res.body);
      if (decoded is Map) {
        return decoded['accessToken']?.toString();
      }
      return null;
    } finally {
      if (client == null) c.close();
    }
  }

  static Future<List<DriveBackupMeta>> listDriveBackups({
    required String driveAccessToken,
    http.Client? client,
  }) async {
    final c = client ?? http.Client();
    try {
      final folderQuery = Uri.encodeQueryComponent(
        "name = 'Slopnotes Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
      );
      final folderRes = await c.get(
        Uri.parse(
          'https://www.googleapis.com/drive/v3/files?q=$folderQuery&fields=files(id)',
        ),
        headers: <String, String>{'Authorization': 'Bearer $driveAccessToken'},
      );
      if (folderRes.statusCode != 200) return const <DriveBackupMeta>[];
      final folderJson = jsonDecode(folderRes.body) as Map;
      final folders = (folderJson['files'] as List?) ?? const <Object?>[];
      if (folders.isEmpty) return const <DriveBackupMeta>[];
      final folderId = (folders.first as Map)['id']?.toString();
      if (folderId == null) return const <DriveBackupMeta>[];

      final filesQuery = Uri.encodeQueryComponent(
        "'$folderId' in parents and mimeType = 'application/json' and trashed = false",
      );
      final filesRes = await c.get(
        Uri.parse(
          'https://www.googleapis.com/drive/v3/files?q=$filesQuery&orderBy=createdTime desc&fields=files(id,name,createdTime,appProperties)',
        ),
        headers: <String, String>{'Authorization': 'Bearer $driveAccessToken'},
      );
      if (filesRes.statusCode != 200) return const <DriveBackupMeta>[];
      final filesJson = jsonDecode(filesRes.body) as Map;
      final files = (filesJson['files'] as List?) ?? const <Object?>[];
      return <DriveBackupMeta>[
        for (final f in files)
          if (f is Map)
            DriveBackupMeta(
              id: f['id']?.toString() ?? '',
              name: f['name']?.toString() ?? 'backup.json',
              createdTime: f['createdTime']?.toString() ?? '',
              notebookCount: int.tryParse(
                    (f['appProperties'] as Map?)?['notebookCount']?.toString() ??
                        '0',
                  ) ??
                  0,
              pageCount: int.tryParse(
                    (f['appProperties'] as Map?)?['pageCount']?.toString() ??
                        '0',
                  ) ??
                  0,
            ),
      ];
    } finally {
      if (client == null) c.close();
    }
  }

  static Future<String> downloadDriveBackup({
    required String driveAccessToken,
    required String fileId,
    http.Client? client,
  }) async {
    final c = client ?? http.Client();
    try {
      final res = await c.get(
        Uri.parse('https://www.googleapis.com/drive/v3/files/$fileId?alt=media'),
        headers: <String, String>{'Authorization': 'Bearer $driveAccessToken'},
      );
      if (res.statusCode != 200) {
        throw StateError('Drive download failed (HTTP ${res.statusCode})');
      }
      return res.body;
    } finally {
      if (client == null) c.close();
    }
  }
}
