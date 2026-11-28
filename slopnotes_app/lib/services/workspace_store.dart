import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../models/ink.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'atomic_file.dart';

class PagePayload {
  PagePayload({
    required this.inkDoc,
    required this.textBoxes,
    required this.vectorShapes,
    required this.accountingShapes,
    required this.outline,
  });

  final InkDocument inkDoc;
  List<TextBoxItem> textBoxes;
  List<VectorShapeItem> vectorShapes;
  List<AccountingShapeItem> accountingShapes;
  List<OutlineEntry> outline;
}

class WorkspaceStore extends ChangeNotifier {
  WorkspaceStore({Directory? rootDirectory}) : _rootOverride = rootDirectory;

  final Directory? _rootOverride;
  final List<NoteNotebook> _notebooks = <NoteNotebook>[];
  final List<NoteSection> _sections = <NoteSection>[];
  final List<NotePage> _pages = <NotePage>[];
  final Map<String, int> _dailyEditCounts = <String, int>{};
  final Map<String, PagePayload> _loadedPayloads = <String, PagePayload>{};
  final Map<String, Future<void>> _saveQueues = <String, Future<void>>{};
  Future<void> _indexQueue = Future<void>.value();
  bool _loaded = false;

  bool get loaded => _loaded;

  List<NoteNotebook> get activeNotebooks => _notebooks
      .where((n) => !n.isDeleted)
      .toList()
    ..sort((a, b) => b.updatedAtMs.compareTo(a.updatedAtMs));

  List<NoteNotebook> get deletedNotebooks => _notebooks
      .where((n) => n.isDeleted)
      .toList()
    ..sort((a, b) => (b.deletedAtMs ?? 0).compareTo(a.deletedAtMs ?? 0));

  List<NoteSection> get activeSections => _sections
      .where((s) => !s.isDeleted)
      .toList()
    ..sort((a, b) => a.order.compareTo(b.order));

  List<NotePage> get activePages {
    final deletedNbIds = _notebooks
        .where((n) => n.isDeleted)
        .map((n) => n.id)
        .toSet();
    return _pages
        .where((p) => !p.isDeleted && !deletedNbIds.contains(p.notebookId))
        .toList()
      ..sort((a, b) => b.updatedAtMs.compareTo(a.updatedAtMs));
  }

  List<NotePage> get deletedPages => _pages
      .where((p) => p.isDeleted)
      .toList()
    ..sort((a, b) => (b.deletedAtMs ?? 0).compareTo(a.deletedAtMs ?? 0));

  List<NoteSection> sectionsForNotebook(String notebookId) => activeSections
      .where((s) => s.notebookId == notebookId)
      .toList()
    ..sort((a, b) => a.order.compareTo(b.order));

  List<NotePage> pagesForSection(String sectionId) => activePages
      .where((p) => p.sectionId == sectionId)
      .toList()
    ..sort((a, b) => a.order.compareTo(b.order));

  List<NotePage> pagesForNotebook(String notebookId) => activePages
      .where((p) => p.notebookId == notebookId)
      .toList()
    ..sort((a, b) => b.updatedAtMs.compareTo(a.updatedAtMs));

  NoteNotebook? notebookById(String? id) {
    if (id == null) return null;
    for (final n in _notebooks) {
      if (n.id == id) return n;
    }
    return null;
  }

  NoteSection? sectionById(String? id) {
    if (id == null) return null;
    for (final s in _sections) {
      if (s.id == id) return s;
    }
    return null;
  }

  NotePage? pageById(String? id) {
    if (id == null) return null;
    for (final pg in _pages) {
      if (pg.id == id) return pg;
    }
    return null;
  }

  int get editsLast7Days {
    final now = DateTime.now();
    var sum = 0;
    for (var i = 0; i < 7; i++) {
      final d = now.subtract(Duration(days: i));
      sum += _dailyEditCounts[_dayKey(d)] ?? 0;
    }
    return sum;
  }

  List<int> get sparkline14Days {
    final now = DateTime.now();
    return List<int>.generate(14, (idx) {
      final d = now.subtract(Duration(days: 13 - idx));
      return _dailyEditCounts[_dayKey(d)] ?? 0;
    });
  }

  Future<Directory> _resolveDir() async {
    if (_rootOverride != null) return _rootOverride;
    return getApplicationDocumentsDirectory();
  }

  Future<void> load() async {
    final dir = await _resolveDir();
    final indexFile = File(p.join(dir.path, 'workspace_index.json'));
    if (await indexFile.exists()) {
      try {
        final raw = await indexFile.readAsString();
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          _notebooks.clear();
          _sections.clear();
          _pages.clear();
          _dailyEditCounts.clear();

          if (decoded['notebooks'] is List) {
            for (final item in decoded['notebooks'] as List) {
              final nb = NoteNotebook.fromJson(item);
              if (nb != null) _notebooks.add(nb);
            }
          }
          if (decoded['sections'] is List) {
            for (final item in decoded['sections'] as List) {
              final sec = NoteSection.fromJson(item);
              if (sec != null) _sections.add(sec);
            }
          }
          if (decoded['pages'] is List) {
            for (final item in decoded['pages'] as List) {
              final pg = NotePage.fromIndexJson(item);
              if (pg != null) _pages.add(pg);
            }
          }
          if (decoded['dailyEdits'] is Map) {
            (decoded['dailyEdits'] as Map).forEach((k, v) {
              if (k != null && v is num) {
                _dailyEditCounts[k.toString()] = v.toInt();
              }
            });
          }
        }
      } catch (_) {
        // Keep clean state if index is unreadable.
      }
    }

    if (_notebooks.isEmpty) {
      await _seedStarterWorkspace();
    }

    _loaded = true;
    notifyListeners();
  }

  Future<void> _seedStarterWorkspace({bool persist = true}) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final nbId = 'nb_starter';
    final secId = 'sec_starter';
    final pgId = 'pg_starter';

    _notebooks.add(
      NoteNotebook(
        id: nbId,
        title: 'Quick Notes',
        courseCode: 'QN',
        colorHex: kNotebookColors[0].hex,
        createdAtMs: now,
        updatedAtMs: now,
        lastPageId: pgId,
      ),
    );
    _sections.add(
      NoteSection(
        id: secId,
        notebookId: nbId,
        title: 'General',
        colorHex: kNotebookColors[0].hex,
        order: 0,
        createdAtMs: now,
        updatedAtMs: now,
      ),
    );
    _pages.add(
      NotePage(
        id: pgId,
        notebookId: nbId,
        sectionId: secId,
        title: 'Welcome to SlopNotes',
        order: 0,
        createdAtMs: now,
        updatedAtMs: now,
        paperTone: PaperTone.warmCream,
      ),
    );
    if (persist) {
      await _persistIndex();
    }
  }

  /// Synchronous in-memory seed for widget tests (avoids disk I/O in FakeAsync).
  void seedInMemoryForTest() {
    if (_notebooks.isEmpty) {
      _seedStarterWorkspace(persist: false);
    }
    _loaded = true;
  }

  String _pickDistinctColor() {
    final used = activeNotebooks.map((n) => n.colorHex.toLowerCase()).toSet();
    for (final c in kNotebookColors) {
      if (!used.contains(c.hex.toLowerCase())) return c.hex;
    }
    return kNotebookColors[_notebooks.length % kNotebookColors.length].hex;
  }

  Future<NoteNotebook> createNotebook(
    String title, {
    String? courseCode,
    String? folder,
    String? colorHex,
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final chosenColor = colorHex ?? _pickDistinctColor();
    final nbId = _newId('nb');
    final secId = _newId('sec');
    final pgId = _newId('pg');

    final nb = NoteNotebook(
      id: nbId,
      title: title.trim().isEmpty ? 'Untitled Notebook' : title.trim(),
      courseCode: courseCode?.trim().isEmpty ?? true ? null : courseCode!.trim(),
      colorHex: chosenColor,
      folder: folder,
      createdAtMs: now,
      updatedAtMs: now,
      lastPageId: pgId,
    );
    final sec = NoteSection(
      id: secId,
      notebookId: nbId,
      title: 'Notes',
      colorHex: chosenColor,
      order: 0,
      createdAtMs: now,
      updatedAtMs: now,
    );
    final pg = NotePage(
      id: pgId,
      notebookId: nbId,
      sectionId: secId,
      title: 'Page 1',
      order: 0,
      createdAtMs: now,
      updatedAtMs: now,
    );

    _notebooks.add(nb);
    _sections.add(sec);
    _pages.add(pg);
    _recordEdit();
    notifyListeners();
    await _persistIndex();
    return nb;
  }

  Future<void> renameNotebook(String notebookId, String nextTitle) async {
    final clean = nextTitle.trim();
    if (clean.isEmpty) return;
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    _notebooks[idx] = _notebooks[idx].copyWith(
      title: clean,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<void> toggleFavouriteNotebook(String notebookId) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    _notebooks[idx] = _notebooks[idx].copyWith(
      isFavourite: !_notebooks[idx].isFavourite,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<void> deleteNotebook(String notebookId) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    _notebooks[idx] = _notebooks[idx].copyWith(deletedAtMs: now);
    notifyListeners();
    await _persistIndex();
  }

  Future<void> restoreNotebook(String notebookId) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    _notebooks[idx] = _notebooks[idx].copyWith(
      clearDeletedAt: true,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<void> permanentlyDeleteNotebook(String notebookId) async {
    _notebooks.removeWhere((n) => n.id == notebookId);
    _sections.removeWhere((s) => s.notebookId == notebookId);
    final removedPages =
        _pages.where((pg) => pg.notebookId == notebookId).map((pg) => pg.id).toList();
    _pages.removeWhere((pg) => pg.notebookId == notebookId);
    notifyListeners();
    await _persistIndex();
    for (final pid in removedPages) {
      await _deletePagePayloadFile(pid);
    }
  }

  Future<NoteSection> createSection(String notebookId, String title) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final nb = notebookById(notebookId);
    final existing = sectionsForNotebook(notebookId);
    final sec = NoteSection(
      id: _newId('sec'),
      notebookId: notebookId,
      title: title.trim().isEmpty ? 'Section ${existing.length + 1}' : title.trim(),
      colorHex: nb?.colorHex ?? kNotebookColors[0].hex,
      order: existing.length,
      createdAtMs: now,
      updatedAtMs: now,
    );
    _sections.add(sec);
    notifyListeners();
    await _persistIndex();
    return sec;
  }

  Future<void> renameSection(String sectionId, String title) async {
    final clean = title.trim();
    if (clean.isEmpty) return;
    final idx = _sections.indexWhere((s) => s.id == sectionId);
    if (idx < 0) return;
    _sections[idx] = _sections[idx].copyWith(
      title: clean,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<NotePage> createPage(
    String notebookId,
    String sectionId,
    String title, {
    String? parentPageId,
    PaperTemplate paperTemplate = PaperTemplate.blank,
    PaperTone paperTone = PaperTone.warmCream,
    List<PagePrintout> printouts = const <PagePrintout>[],
    List<OutlineEntry> outline = const <OutlineEntry>[],
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final existing = pagesForSection(sectionId);
    final pg = NotePage(
      id: _newId('pg'),
      notebookId: notebookId,
      sectionId: sectionId,
      parentPageId: parentPageId,
      title: title.trim().isEmpty ? 'Untitled Page' : title.trim(),
      order: existing.length,
      createdAtMs: now,
      updatedAtMs: now,
      paperTemplate: paperTemplate,
      paperTone: paperTone,
      printouts: printouts,
      outline: outline,
    );
    _pages.add(pg);
    final nbIdx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (nbIdx >= 0) {
      _notebooks[nbIdx] = _notebooks[nbIdx].copyWith(
        lastPageId: pg.id,
        updatedAtMs: now,
      );
    }
    _recordEdit();
    notifyListeners();
    await _persistIndex();
    if (outline.isNotEmpty) {
      final payload = await loadPagePayload(pg.id);
      payload.outline = List<OutlineEntry>.of(outline);
      await savePagePayload(pg.id);
    }
    return pg;
  }

  Future<void> renamePage(String pageId, String title) async {
    final clean = title.trim();
    if (clean.isEmpty) return;
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    _pages[idx] = _pages[idx].copyWith(
      title: clean,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<void> updatePageMeta(
    String pageId,
    NotePage Function(NotePage current) transform, {
    bool recordEdit = true,
  }) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    final next = transform(_pages[idx]);
    _pages[idx] = next;
    final nbIdx = _notebooks.indexWhere((n) => n.id == next.notebookId);
    if (nbIdx >= 0) {
      _notebooks[nbIdx] = _notebooks[nbIdx].copyWith(
        lastPageId: next.id,
        updatedAtMs: math.max(_notebooks[nbIdx].updatedAtMs, next.updatedAtMs),
      );
    }
    if (recordEdit) _recordEdit();
    notifyListeners();
    await _persistIndex();
  }

  Future<void> deletePage(String pageId) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    _pages[idx] = _pages[idx].copyWith(deletedAtMs: now);
    notifyListeners();
    await _persistIndex();
  }

  Future<void> restorePage(String pageId) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    _pages[idx] = _pages[idx].copyWith(
      clearDeletedAt: true,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
  }

  Future<void> permanentlyDeletePage(String pageId) async {
    _pages.removeWhere((pg) => pg.id == pageId);
    _loadedPayloads.remove(pageId);
    notifyListeners();
    await _persistIndex();
    await _deletePagePayloadFile(pageId);
  }

  Future<void> emptyRecycleBin() async {
    final deletedNbIds =
        _notebooks.where((n) => n.isDeleted).map((n) => n.id).toSet();
    final deletedPgIds = _pages
        .where((pg) => pg.isDeleted || deletedNbIds.contains(pg.notebookId))
        .map((pg) => pg.id)
        .toList();
    _notebooks.removeWhere((n) => n.isDeleted);
    _sections.removeWhere((s) => deletedNbIds.contains(s.notebookId));
    _pages.removeWhere(
      (pg) => pg.isDeleted || deletedNbIds.contains(pg.notebookId),
    );
    for (final pid in deletedPgIds) {
      _loadedPayloads.remove(pid);
    }
    notifyListeners();
    await _persistIndex();
    for (final pid in deletedPgIds) {
      await _deletePagePayloadFile(pid);
    }
  }

  Future<PagePayload> loadPagePayload(String pageId) async {
    final cached = _loadedPayloads[pageId];
    if (cached != null) return cached;

    final dir = await _resolveDir();
    final file = File(p.join(dir.path, 'pages', '$pageId.json'));
    var inkDoc = InkDocument();
    var textBoxes = <TextBoxItem>[];
    var vectorShapes = <VectorShapeItem>[];
    var accountingShapes = <AccountingShapeItem>[];
    var outline = <OutlineEntry>[];

    if (await file.exists()) {
      try {
        final raw = await file.readAsString();
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          if (decoded['ink'] != null) {
            inkDoc = InkDocument.fromJsonString(jsonEncode(decoded['ink']));
          }
          if (decoded['textBoxes'] is List) {
            textBoxes = <TextBoxItem>[
              for (final tb in decoded['textBoxes'] as List)
                ?TextBoxItem.fromJson(tb),
            ];
          }
          if (decoded['vectorShapes'] is List) {
            vectorShapes = <VectorShapeItem>[
              for (final vs in decoded['vectorShapes'] as List)
                ?VectorShapeItem.fromJson(vs),
            ];
          }
          if (decoded['accountingShapes'] is List) {
            accountingShapes = <AccountingShapeItem>[
              for (final acc in decoded['accountingShapes'] as List)
                ?AccountingShapeItem.fromJson(acc),
            ];
          }
          if (decoded['outline'] is List) {
            outline = <OutlineEntry>[
              for (final o in decoded['outline'] as List)
                ?OutlineEntry.fromJson(o),
            ];
          }
        }
      } catch (_) {
        // Return clean empty payload if file is unreadable.
      }
    }

    final payload = PagePayload(
      inkDoc: inkDoc,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      outline: outline,
    );
    _loadedPayloads[pageId] = payload;
    return payload;
  }

  Future<void> savePagePayload(String pageId) {
    final prev = _saveQueues[pageId] ?? Future<void>.value();
    final next = prev.then((_) => _writePagePayload(pageId));
    _saveQueues[pageId] = next.catchError((_) {});
    return next;
  }

  Future<void> _writePagePayload(String pageId) async {
    final payload = _loadedPayloads[pageId];
    if (payload == null) return;
    final dir = await _resolveDir();
    final file = File(p.join(dir.path, 'pages', '$pageId.json'));
    final data = <String, Object?>{
      'version': 2,
      'ink': payload.inkDoc.toJsonMap(),
      'textBoxes': <Object?>[for (final tb in payload.textBoxes) tb.toJson()],
      'vectorShapes': <Object?>[
        for (final vs in payload.vectorShapes) vs.toJson(),
      ],
      'accountingShapes': <Object?>[
        for (final acc in payload.accountingShapes) acc.toJson(),
      ],
      'outline': <Object?>[for (final o in payload.outline) o.toJson()],
    };
    await writeStringAtomic(file, jsonEncode(data));

    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx >= 0) {
      final now = DateTime.now().millisecondsSinceEpoch;
      _pages[idx] = _pages[idx].copyWith(
        strokeCount: payload.inkDoc.totalStrokeCount,
        outline: payload.outline,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        updatedAtMs: now,
      );
      _recordEdit();
      notifyListeners();
      await _persistIndex();
    }
  }

  Future<void> saveViewport(String pageId, PersistedViewport vp) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    _pages[idx] = _pages[idx].copyWith(lastViewport: vp);
    await _persistIndex();
  }

  Future<void> _deletePagePayloadFile(String pageId) async {
    final dir = await _resolveDir();
    final file = File(p.join(dir.path, 'pages', '$pageId.json'));
    if (await file.exists()) {
      await file.delete();
    }
  }

  Future<void> _persistIndex() {
    _indexQueue = _indexQueue.then((_) async {
      final dir = await _resolveDir();
      final indexFile = File(p.join(dir.path, 'workspace_index.json'));
      final payload = <String, Object?>{
        'version': 2,
        'notebooks': <Object?>[for (final nb in _notebooks) nb.toJson()],
        'sections': <Object?>[for (final sec in _sections) sec.toJson()],
        'pages': <Object?>[for (final pg in _pages) pg.toIndexJson()],
        'dailyEdits': _dailyEditCounts,
      };
      await writeStringAtomic(indexFile, jsonEncode(payload));
    }).catchError((_) {});
    return _indexQueue;
  }

  void _recordEdit() {
    final key = _dayKey(DateTime.now());
    _dailyEditCounts[key] = (_dailyEditCounts[key] ?? 0) + 1;
  }

  String _dayKey(DateTime dt) {
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '${dt.year}-$m-$d';
  }

  String _newId(String prefix) =>
      '${prefix}_${DateTime.now().microsecondsSinceEpoch}_${math.Random().nextInt(9999)}';
}
