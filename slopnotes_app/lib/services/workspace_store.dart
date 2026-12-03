import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../models/ink.dart';
import '../models/workspace.dart';
import '../sync/web_schema_mapper.dart';
import '../theme/slop_theme.dart';
import 'platform_storage.dart';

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
  WorkspaceStore({PlatformStorage? storage}) : _storageOverride = storage;

  final PlatformStorage? _storageOverride;
  PlatformStorage? _cachedStorage;
  final List<NoteNotebook> _notebooks = <NoteNotebook>[];
  final List<NoteSection> _sections = <NoteSection>[];

  /// Sections unlocked during this app session (website `unlockedSectionIds`:
  /// in-memory only, so locks re-apply on the next launch).
  final Set<String> unlockedSectionIds = <String>{};
  final List<NotePage> _pages = <NotePage>[];
  final List<Map<String, Object?>> _templates = <Map<String, Object?>>[];
  final Map<String, int> _dailyEditCounts = <String, int>{};
  final Map<String, PagePayload> _loadedPayloads = <String, PagePayload>{};
  final Map<String, Future<void>> _saveQueues = <String, Future<void>>{};
  Future<void> _indexQueue = Future<void>.value();
  bool _loaded = false;

  /// Optional callback invoked whenever local data changes (for debounced sync).
  void Function(String kind, String id)? onLocalMutation;

  /// Optional test hook to simulate payload load errors.
  Future<PagePayload> Function(String pageId)? payloadLoaderOverride;

  PlatformStorage get storage =>
      _cachedStorage ??= _storageOverride ?? createDefaultPlatformStorage();

  bool get loaded => _loaded;

  List<NoteNotebook> get allNotebooks => List<NoteNotebook>.unmodifiable(_notebooks);
  List<NoteSection> get allSections => List<NoteSection>.unmodifiable(_sections);
  List<NotePage> get allPages => List<NotePage>.unmodifiable(_pages);
  List<Map<String, Object?>> get templates =>
      List<Map<String, Object?>>.unmodifiable(_templates);
  Map<String, int> get dailyEditCounts =>
      Map<String, int>.unmodifiable(_dailyEditCounts);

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

  /// Website `lastViewedMap`: when each page was last opened on this device.
  final Map<String, int> _lastViewedMs = <String, int>{};

  /// Website recency: `max(updatedWallMs, lastViewedMap[id])`.
  int pageRecencyMs(NotePage page) =>
      math.max(page.updatedAtMs, _lastViewedMs[page.id] ?? 0);

  /// Website `recentPages` order (most recently edited or viewed first).
  List<NotePage> get recentPages {
    final list = activePages;
    final indexed = <(int, NotePage)>[
      for (var i = 0; i < list.length; i++) (i, list[i]),
    ]..sort((a, b) {
        final byRecency = pageRecencyMs(b.$2).compareTo(pageRecencyMs(a.$2));
        return byRecency != 0 ? byRecency : a.$1.compareTo(b.$1);
      });
    return <NotePage>[for (final e in indexed) e.$2];
  }

  /// Website `markPageViewed`; persisted like the site's localStorage map.
  void markPageViewed(String pageId) {
    _lastViewedMs[pageId] = DateTime.now().millisecondsSinceEpoch;
    notifyListeners();
    unawaited(
      storage
          .writeString('last_viewed.json', jsonEncode(_lastViewedMs))
          .catchError((Object _) {}),
    );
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

  PagePayload? peekCachedPayload(String pageId) => _loadedPayloads[pageId];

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

  Future<void> load() async {
    try {
      final viewed = await storage.readString('last_viewed.json');
      if (viewed != null && viewed.isNotEmpty) {
        final decoded = jsonDecode(viewed);
        if (decoded is Map) {
          _lastViewedMs
            ..clear()
            ..addAll(<String, int>{
              for (final e in decoded.entries)
                if (e.value is num) e.key.toString(): (e.value as num).toInt(),
            });
        }
      }
    } catch (_) {}
    final raw = await storage.readString('workspace_index.json');
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          _notebooks.clear();
          _sections.clear();
          _pages.clear();
          _templates.clear();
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
          if (decoded['templates'] is List) {
            for (final item in decoded['templates'] as List) {
              if (item is Map) {
                _templates.add(Map<String, Object?>.from(item));
              }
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

    // Website `buildSeedState`: a fresh install starts empty (Dashboard shows
    // the "Your quiet studio awaits" Empty Studio card), no starter notebook.

    _loaded = true;
    notifyListeners();
  }

  Future<void> _seedStarterWorkspace({bool persist = true}) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    const nbId = 'nb_starter';
    const secId = 'sec_starter';
    const pgId = 'pg_starter';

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
      folder: folder?.trim().isEmpty ?? true ? null : folder!.trim(),
      createdAtMs: now,
      updatedAtMs: now,
      lastPageId: pgId,
      order: _notebooks.length,
    );
    final sec = NoteSection(
      id: secId,
      notebookId: nbId,
      title: 'General',
      colorHex: chosenColor,
      order: 0,
      createdAtMs: now,
      updatedAtMs: now,
    );
    final pg = NotePage(
      id: pgId,
      notebookId: nbId,
      sectionId: secId,
      // Website createNotebookWithStarter: "<notebook> Notes", lined paper.
      title: '${nb.title} Notes',
      order: 0,
      createdAtMs: now,
      updatedAtMs: now,
      paperTemplate: PaperTemplate.lined,
      paperTone: PaperTone.ivory,
    );

    _notebooks.add(nb);
    _sections.add(sec);
    _pages.add(pg);
    _recordEdit();
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('notebooks', nb.id);
    onLocalMutation?.call('sections', sec.id);
    onLocalMutation?.call('pages', pg.id);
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
    onLocalMutation?.call('notebooks', notebookId);
  }

  Future<void> updateNotebookColor(String notebookId, String colorHex) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    _notebooks[idx] = _notebooks[idx].copyWith(
      colorHex: colorHex,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('notebooks', notebookId);
  }

  Future<void> toggleFavouriteNotebook(String notebookId) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    _notebooks[idx] = _notebooks[idx].copyWith(
      isFavourite: !_notebooks[idx].isFavourite,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('notebooks', notebookId);
  }

  Future<void> deleteNotebook(String notebookId) async {
    final idx = _notebooks.indexWhere((n) => n.id == notebookId);
    if (idx < 0) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    _notebooks[idx] = _notebooks[idx].copyWith(
      deletedAtMs: now,
      updatedAtMs: now,
    );
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('notebooks', notebookId);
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
    onLocalMutation?.call('notebooks', notebookId);
  }

  Future<void> permanentlyDeleteNotebook(String notebookId) async {
    _notebooks.removeWhere((n) => n.id == notebookId);
    _sections.removeWhere((s) => s.notebookId == notebookId);
    final removedPages = _pages
        .where((pg) => pg.notebookId == notebookId)
        .map((pg) => pg.id)
        .toList();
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
    onLocalMutation?.call('sections', sec.id);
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
    onLocalMutation?.call('sections', sectionId);
  }

  /// Website `setSectionPassword`: stores the SHA-256 hex `passwordHash` on
  /// the section (synced via `webExtra`); null removes the lock.
  Future<void> setSectionPasswordHash(String sectionId, String? hash) async {
    final idx = _sections.indexWhere((s) => s.id == sectionId);
    if (idx < 0) return;
    final extra = Map<String, Object?>.from(
      _sections[idx].webExtra ?? const <String, Object?>{},
    );
    if (hash == null || hash.isEmpty) {
      extra.remove('passwordHash');
    } else {
      extra['passwordHash'] = hash;
    }
    _sections[idx] = _sections[idx].copyWith(
      webExtra: extra,
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('sections', sectionId);
  }

  Future<NotePage> createPage(
    String notebookId,
    String sectionId,
    String title, {
    String? parentPageId,
    // Website createPage defaults: lined ruling, default (ivory) paper.
    PaperTemplate paperTemplate = PaperTemplate.lined,
    PaperTone paperTone = PaperTone.ivory,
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
    onLocalMutation?.call('pages', pg.id);
    return pg;
  }

  /// Creates a real, editable page seeded from a saved page template.
  ///
  /// Templates migrated from the website carry web-schema ink, text boxes and
  /// paper colours, so the existing web mapper is reused to copy their content
  /// into the new page payload instead of only copying the title.
  Future<NotePage?> createPageFromTemplate(
    String templateId, {
    String? notebookId,
    String? sectionId,
    String? title,
  }) async {
    final tplIdx = _templates.indexWhere(
      (t) => t['id']?.toString() == templateId && t['deleted'] != true,
    );
    if (tplIdx < 0) return null;
    final tpl = _templates[tplIdx];

    final targetNotebookId = notebookId ?? activeNotebooks.firstOrNull?.id;
    final nb = targetNotebookId == null ? null : notebookById(targetNotebookId);
    if (nb == null || nb.isDeleted) return null;

    late final String targetSectionId;
    if (sectionId != null && sectionById(sectionId) != null) {
      targetSectionId = sectionId;
    } else {
      final sections = sectionsForNotebook(nb.id);
      targetSectionId = sections.isNotEmpty
          ? sections.first.id
          : (await createSection(nb.id, 'General')).id;
    }

    final rawName = tpl['name']?.toString().trim() ?? '';
    final baseName = rawName.isEmpty ? 'Template' : rawName;
    final cleanTitle = title?.trim() ?? '';
    final pageTitle = cleanTitle.isEmpty ? '$baseName Copy' : cleanTitle;

    final paperName = tpl['paperTemplate']?.toString() ?? 'blank';
    final paperTemplate = PaperTemplate.values.firstWhere(
      (p) => p.name == paperName,
      orElse: () => PaperTemplate.blank,
    );

    final pg = await createPage(
      nb.id,
      targetSectionId,
      pageTitle,
      paperTemplate: paperTemplate,
      paperTone: _paperToneFromTemplateColor(tpl['paperColor']?.toString()),
    );

    // Normalise both web ({width, height, color}) and local ({w, h, colorHex})
    // text-box keys before handing the template to the web parser.
    final textBoxes = <Object?>[];
    final rawTextBoxes = tpl['textBoxes'];
    if (rawTextBoxes is List) {
      for (final item in rawTextBoxes) {
        if (item is! Map) continue;
        final box = Map<String, Object?>.from(item);
        box.putIfAbsent('width', () => box['w'] ?? 240);
        box.putIfAbsent('height', () => box['h'] ?? 44);
        box.putIfAbsent('color', () => box['colorHex'] ?? '#1A1A1A');
        textBoxes.add(box);
      }
    }

    final mapped = WebSchemaMapper.pageFromWebJson(<String, Object?>{
      ...tpl,
      'id': pg.id,
      'notebookId': pg.notebookId,
      'sectionId': pg.sectionId,
      'title': pg.title,
      'textBoxes': textBoxes,
    });
    if (mapped != null) {
      _loadedPayloads[pg.id] = mapped.payload;
      final pgIdx = _pages.indexWhere((p) => p.id == pg.id);
      if (pgIdx >= 0) {
        _pages[pgIdx] = _pages[pgIdx].copyWith(
          strokeCount: mapped.payload.inkDoc.totalStrokeCount,
          textBoxes: mapped.payload.textBoxes,
          vectorShapes: mapped.payload.vectorShapes,
          accountingShapes: mapped.payload.accountingShapes,
          webExtra: <String, Object?>{
            ...?mapped.page.webExtra,
            'templateId': templateId,
          },
        );
      }
      // Queued writer updates the index, stroke count and edit stats itself.
      await savePagePayload(pg.id);
    }

    return pageById(pg.id) ?? pg;
  }

  /// Saves the current page's paper setup and content as a reusable template.
  /// The stored map uses the website's template keys so imports/sync stay
  /// compatible, while printout blobs are intentionally omitted: a template
  /// carries layout and ink, not another notebook's source document.
  Future<Map<String, Object?>?> saveTemplate(
    String pageId, {
    String? name,
  }) async {
    final page = pageById(pageId);
    if (page == null || page.isDeleted) return null;

    await savePagePayload(pageId);
    final payload = await loadPagePayload(pageId);
    final web = WebSchemaMapper.pageToWebJson(page, payload, '');
    final now = DateTime.now();
    final cleanName = name?.trim() ?? '';
    final id = _newId('tpl');
    final template = <String, Object?>{
      'id': id,
      'name': cleanName.isEmpty ? '${page.title} Template' : cleanName,
      'paperTemplate': page.paperTemplate.name,
      'paperSize': page.webExtra?['paperSize'] ?? 'Inf',
      'paperOrientation': page.webExtra?['paperOrientation'] ?? 'portrait',
      'paperColor': _paperColorFromTone(page.paperTone),
      'lineColor': _lineColorFromTone(page.paperTone),
      'createdAt': now.millisecondsSinceEpoch,
      'updatedAt': now.toUtc().toIso8601String(),
      'strokes': web['strokes'] ?? const <Object?>[],
      'textBoxes': web['textBoxes'] ?? const <Object?>[],
      'shapes': web['shapes'] ?? const <Object?>[],
      'accountingShapes': web['accountingShapes'] ?? const <Object?>[],
      'tables': page.webExtra?['tables'] ?? const <Object?>[],
      'tags': page.webExtra?['tags'] ?? const <Object?>[],
      'sourcePageId': page.id,
    };
    _templates.add(template);
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('templates', id);
    return template;
  }

  /// Soft-deletes a custom template, mirroring the website's `deleted` flag.
  Future<void> deleteTemplate(String templateId) async {
    final idx = _templates.indexWhere((t) => t['id']?.toString() == templateId);
    if (idx < 0 || _templates[idx]['deleted'] == true) return;
    final next = Map<String, Object?>.from(_templates[idx]);
    next['deleted'] = true;
    _templates[idx] = next;
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('templates', templateId);
  }

  String _paperColorFromTone(PaperTone tone) => switch (tone) {
        PaperTone.obsidian => '#161518',
        PaperTone.sage => '#F1F4EE',
        PaperTone.ivory => '#FAF9F5',
        PaperTone.warmCream => '#FBF6EA',
      };

  String _lineColorFromTone(PaperTone tone) => switch (tone) {
        PaperTone.obsidian => '#4A4641',
        PaperTone.sage => '#B8C4B8',
        PaperTone.ivory => '#D8D3C7',
        PaperTone.warmCream => '#C9C0AC',
      };

  PaperTone _paperToneFromTemplateColor(Object? rawColor) {
    final color = rawColor?.toString().toUpperCase() ?? '';
    return switch (color) {
      '#161518' || '#141413' || '#1A1A19' || '#1B0A18' => PaperTone.obsidian,
      '#FAF9F5' || '#FDFCF9' || '#FFFFFF' => PaperTone.ivory,
      '#F1F4EE' => PaperTone.sage,
      _ => PaperTone.warmCream,
    };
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
    onLocalMutation?.call('pages', pageId);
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
    onLocalMutation?.call('pages', pageId);
  }

  /// Moves an active page into [targetNotebookId]'s first active section
  /// (creating a `'General'` section if the target notebook has none).
  Future<NotePage?> movePageToNotebook(
    String pageId,
    String targetNotebookId,
  ) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return null;
    final current = _pages[idx];
    if (current.notebookId == targetNotebookId) return current;
    final targetNb = notebookById(targetNotebookId);
    if (targetNb == null || targetNb.isDeleted) return null;

    var targetSecs = sectionsForNotebook(targetNotebookId);
    final NoteSection targetSec;
    if (targetSecs.isNotEmpty) {
      targetSec = targetSecs.first;
    } else {
      targetSec = await createSection(targetNotebookId, 'General');
    }

    final now = DateTime.now().millisecondsSinceEpoch;
    final siblingCount = pagesForSection(targetSec.id).length;
    final updated = current.copyWith(
      notebookId: targetNotebookId,
      sectionId: targetSec.id,
      clearParentPageId: true,
      order: siblingCount,
      updatedAtMs: now,
    );
    _pages[idx] = updated;
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('pages', pageId);
    return updated;
  }

  Future<void> deletePage(String pageId) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    _pages[idx] = _pages[idx].copyWith(
      deletedAtMs: now,
      updatedAtMs: now,
    );
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('pages', pageId);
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
    onLocalMutation?.call('pages', pageId);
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

    if (payloadLoaderOverride != null) {
      final loaded = await payloadLoaderOverride!(pageId);
      _loadedPayloads[pageId] = loaded;
      return loaded;
    }

    var inkDoc = InkDocument();
    var textBoxes = <TextBoxItem>[];
    var vectorShapes = <VectorShapeItem>[];
    var accountingShapes = <AccountingShapeItem>[];
    var outline = <OutlineEntry>[];

    final raw = await storage.readString('pages/$pageId.json');
    if (raw != null && raw.isNotEmpty) {
      try {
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
    await storage.writeString('pages/$pageId.json', jsonEncode(data));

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
      onLocalMutation?.call('pages', pageId);
    }
  }

  Future<void> saveViewport(String pageId, PersistedViewport vp) async {
    final idx = _pages.indexWhere((pg) => pg.id == pageId);
    if (idx < 0) return;
    _pages[idx] = _pages[idx].copyWith(lastViewport: vp);
    await _persistIndex();
  }

  /// Creates a non-destructive conflict copy of a local page before applying
  /// an incoming divergent remote/migrated version.
  Future<NotePage?> createConflictCopy(String pageId) async {
    final existing = pageById(pageId);
    if (existing == null) return null;
    final existingPayload = await loadPagePayload(pageId);
    final now = DateTime.now().millisecondsSinceEpoch;
    final copyId = _newId('pg_conflict');

    final copiedStrokes = <int, List<InkStroke>>{};
    for (final i in existingPayload.inkDoc.pageIndices) {
      final s = existingPayload.inkDoc.strokesForPage(i);
      if (s.isNotEmpty) {
        copiedStrokes[i] = List<InkStroke>.of(s);
      }
    }

    final copyPage = NotePage(
      id: copyId,
      notebookId: existing.notebookId,
      sectionId: existing.sectionId,
      parentPageId: existing.parentPageId,
      title: '${existing.title} (Conflict Copy)',
      order: existing.order + 1,
      createdAtMs: now,
      updatedAtMs: now,
      paperTemplate: existing.paperTemplate,
      paperTone: existing.paperTone,
      printouts: List<PagePrintout>.of(existing.printouts),
      outline: List<OutlineEntry>.of(existingPayload.outline),
      textBoxes: List<TextBoxItem>.of(existingPayload.textBoxes),
      vectorShapes: List<VectorShapeItem>.of(existingPayload.vectorShapes),
      accountingShapes:
          List<AccountingShapeItem>.of(existingPayload.accountingShapes),
      lastViewport: existing.lastViewport,
      strokeCount: existingPayload.inkDoc.totalStrokeCount,
      ocrText: existing.ocrText,
      webExtra: existing.webExtra == null
          ? null
          : Map<String, Object?>.from(existing.webExtra!),
    );

    _pages.add(copyPage);
    _loadedPayloads[copyId] = PagePayload(
      inkDoc: InkDocument(pages: copiedStrokes),
      textBoxes: List<TextBoxItem>.of(existingPayload.textBoxes),
      vectorShapes: List<VectorShapeItem>.of(existingPayload.vectorShapes),
      accountingShapes:
          List<AccountingShapeItem>.of(existingPayload.accountingShapes),
      outline: List<OutlineEntry>.of(existingPayload.outline),
    );
    await _writePagePayload(copyId);
    notifyListeners();
    await _persistIndex();
    onLocalMutation?.call('pages', copyId);
    return copyPage;
  }

  /// Upserts notebooks, sections, pages + payloads, templates, and stats
  /// from sync or migration without full reload.
  Future<void> applyImportedOrSyncedEntities({
    List<NoteNotebook> notebooks = const <NoteNotebook>[],
    List<NoteSection> sections = const <NoteSection>[],
    List<({NotePage page, PagePayload payload})> pages =
        const <({NotePage page, PagePayload payload})>[],
    List<Map<String, Object?>> templates = const <Map<String, Object?>>[],
    Map<String, int> dailyEdits = const <String, int>{},
    bool removeStarterIfEmpty = false,
  }) async {
    if (removeStarterIfEmpty &&
        _notebooks.length == 1 &&
        _notebooks.first.id == 'nb_starter' &&
        _pages.length == 1 &&
        _pages.first.id == 'pg_starter' &&
        _pages.first.strokeCount == 0 &&
        notebooks.isNotEmpty) {
      _notebooks.clear();
      _sections.clear();
      _pages.clear();
      _loadedPayloads.remove('pg_starter');
    }

    for (final nb in notebooks) {
      final idx = _notebooks.indexWhere((e) => e.id == nb.id);
      if (idx < 0) {
        _notebooks.add(nb);
      } else {
        _notebooks[idx] = nb;
      }
    }

    for (final sec in sections) {
      final idx = _sections.indexWhere((e) => e.id == sec.id);
      if (idx < 0) {
        _sections.add(sec);
      } else {
        _sections[idx] = sec;
      }
    }

    for (final entry in pages) {
      final pg = entry.page;
      final idx = _pages.indexWhere((e) => e.id == pg.id);
      if (idx < 0) {
        _pages.add(pg);
      } else {
        _pages[idx] = pg;
      }
      _loadedPayloads[pg.id] = entry.payload;
      final data = <String, Object?>{
        'version': 2,
        'ink': entry.payload.inkDoc.toJsonMap(),
        'textBoxes': <Object?>[
          for (final tb in entry.payload.textBoxes) tb.toJson(),
        ],
        'vectorShapes': <Object?>[
          for (final vs in entry.payload.vectorShapes) vs.toJson(),
        ],
        'accountingShapes': <Object?>[
          for (final acc in entry.payload.accountingShapes) acc.toJson(),
        ],
        'outline': <Object?>[
          for (final o in entry.payload.outline) o.toJson(),
        ],
      };
      await storage.writeString('pages/${pg.id}.json', jsonEncode(data));
    }

    for (final tpl in templates) {
      final id = tpl['id']?.toString();
      if (id == null) continue;
      final idx = _templates.indexWhere((t) => t['id']?.toString() == id);
      if (idx < 0) {
        _templates.add(tpl);
      } else {
        _templates[idx] = tpl;
      }
    }

    dailyEdits.forEach((day, count) {
      final cur = _dailyEditCounts[day] ?? 0;
      if (count > cur) _dailyEditCounts[day] = count;
    });

    _loaded = true;
    notifyListeners();
    await _persistIndex();
  }

  Future<void> _deletePagePayloadFile(String pageId) async {
    await storage.delete('pages/$pageId.json');
  }

  Future<void> _persistIndex() {
    _indexQueue = _indexQueue.then((_) async {
      final payload = <String, Object?>{
        'version': 2,
        'notebooks': <Object?>[for (final nb in _notebooks) nb.toJson()],
        'sections': <Object?>[for (final sec in _sections) sec.toJson()],
        'pages': <Object?>[for (final pg in _pages) pg.toIndexJson()],
        if (_templates.isNotEmpty) 'templates': _templates,
        'dailyEdits': _dailyEditCounts,
      };
      await storage.writeString('workspace_index.json', jsonEncode(payload));
    }).catchError((_) {});
    return _indexQueue;
  }

  void _recordEdit() {
    final key = _dayKey(DateTime.now());
    _dailyEditCounts[key] = (_dailyEditCounts[key] ?? 0) + 1;
    onLocalMutation?.call('stats', key);
  }

  String _dayKey(DateTime dt) {
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '${dt.year}-$m-$d';
  }

  String _newId(String prefix) =>
      '${prefix}_${DateTime.now().microsecondsSinceEpoch}_${math.Random().nextInt(9999)}';
}
