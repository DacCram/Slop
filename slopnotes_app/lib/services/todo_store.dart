import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../models/workspace.dart';
import 'platform_storage.dart';

/// Local-first Slopcards To-dos store with optional Slopcards API sync when a
/// token and endpoint are configured.
class TodoStore extends ChangeNotifier {
  TodoStore({PlatformStorage? storage}) : _storageOverride = storage;

  final PlatformStorage? _storageOverride;
  PlatformStorage? _cachedStorage;
  final List<SlopTodoItem> _items = <SlopTodoItem>[];
  bool _loaded = false;
  bool _syncing = false;
  String? _lastSyncError;

  PlatformStorage get _storage =>
      _cachedStorage ??= _storageOverride ?? createDefaultPlatformStorage();

  bool get loaded => _loaded;
  bool get syncing => _syncing;
  String? get lastSyncError => _lastSyncError;

  List<SlopTodoItem> get allItems => List<SlopTodoItem>.unmodifiable(_items);

  List<SlopTodoItem> get openItems => _items
      .where((t) => !t.completed)
      .toList()
    ..sort((a, b) {
      if (a.urgent != b.urgent) return a.urgent ? -1 : 1;
      return a.order.compareTo(b.order);
    });

  List<SlopTodoItem> get completedItems => _items
      .where((t) => t.completed)
      .toList()
    ..sort((a, b) => b.updatedAtMs.compareTo(a.updatedAtMs));

  /// Only tasks with an explicit due date ever trigger a due notification.
  List<SlopTodoItem> get dueNotificationItems =>
      _items.where((t) => t.isDueOrOverdue).toList();

  void seedInMemoryForTest([List<SlopTodoItem> initial = const <SlopTodoItem>[]]) {
    if (initial.isNotEmpty) {
      _items
        ..clear()
        ..addAll(initial);
    }
    _loaded = true;
  }

  Future<void> load() async {
    final raw = await _storage.readString('slopcards_todos.json');
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is List) {
          _items.clear();
          for (final item in decoded) {
            final parsed = SlopTodoItem.fromJson(item);
            if (parsed != null) _items.add(parsed);
          }
        }
      } catch (_) {
        // Ignore corrupt file.
      }
    }
    _loaded = true;
    notifyListeners();
  }

  Future<SlopTodoItem> addTodo(
    String title, {
    bool urgent = false,
    String? dueDateIso,
    String notes = '',
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final item = SlopTodoItem(
      id: 'td_${now}_${math.Random().nextInt(9999)}',
      title: title.trim().isEmpty ? 'Untitled task' : title.trim(),
      order: _items.length,
      createdAtMs: now,
      updatedAtMs: now,
      urgent: urgent,
      dueDateIso: dueDateIso,
      notes: notes,
    );
    _items.insert(0, item);
    _reindex();
    notifyListeners();
    await _persist();
    return item;
  }

  Future<void> replaceAll(List<SlopTodoItem> items) async {
    _items
      ..clear()
      ..addAll(items);
    _loaded = true;
    notifyListeners();
    await _persist();
  }

  Future<void> mergeItems(List<SlopTodoItem> incoming) async {
    for (final item in incoming) {
      final idx = _items.indexWhere((t) => t.id == item.id);
      if (idx < 0) {
        _items.add(item);
      } else if (item.updatedAtMs > _items[idx].updatedAtMs) {
        _items[idx] = item;
      }
    }
    _loaded = true;
    notifyListeners();
    await _persist();
  }

  Future<void> updateTodo(
    String id,
    SlopTodoItem Function(SlopTodoItem current) transform,
  ) async {
    final idx = _items.indexWhere((t) => t.id == id);
    if (idx < 0) return;
    _items[idx] = transform(_items[idx]).copyWith(
      updatedAtMs: DateTime.now().millisecondsSinceEpoch,
    );
    notifyListeners();
    await _persist();
  }

  Future<void> deleteTodo(String id) async {
    _items.removeWhere((t) => t.id == id);
    _reindex();
    notifyListeners();
    await _persist();
  }

  Future<void> addSubtask(String todoId, String title) async {
    final clean = title.trim();
    if (clean.isEmpty) return;
    await updateTodo(todoId, (t) {
      final sub = SlopSubtask(
        id: 'st_${DateTime.now().microsecondsSinceEpoch}',
        title: clean,
      );
      return t.copyWith(subtasks: <SlopSubtask>[...t.subtasks, sub]);
    });
  }

  Future<void> toggleSubtask(String todoId, String subtaskId) async {
    await updateTodo(todoId, (t) {
      return t.copyWith(
        subtasks: <SlopSubtask>[
          for (final s in t.subtasks)
            if (s.id == subtaskId) s.copyWith(completed: !s.completed) else s,
        ],
      );
    });
  }

  Future<void> reorderOpen(int oldIndex, int newIndex) async {
    final open = openItems;
    if (oldIndex < 0 ||
        oldIndex >= open.length ||
        newIndex < 0 ||
        newIndex >= open.length) {
      return;
    }
    final moved = open.removeAt(oldIndex);
    open.insert(newIndex, moved);
    for (var i = 0; i < open.length; i++) {
      final idx = _items.indexWhere((t) => t.id == open[i].id);
      if (idx >= 0) {
        _items[idx] = _items[idx].copyWith(order: i);
      }
    }
    notifyListeners();
    await _persist();
  }

  /// Optional sync with Slopcards API if both endpoint URL and token exist.
  Future<void> syncWithSlopcards({
    required String apiUrl,
    required String token,
  }) async {
    final cleanUrl = apiUrl.trim();
    final cleanToken = token.trim();
    if (cleanUrl.isEmpty || cleanToken.isEmpty) return;
    _syncing = true;
    _lastSyncError = null;
    notifyListeners();

    try {
      final uri = Uri.parse(cleanUrl);
      final res = await http
          .get(
            uri,
            headers: <String, String>{
              'Authorization': 'Bearer $cleanToken',
              'Accept': 'application/json',
            },
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          for (final raw in decoded) {
            final parsed = SlopTodoItem.fromJson(raw);
            if (parsed == null) continue;
            final idx = _items.indexWhere((t) => t.id == parsed.id);
            if (idx < 0) {
              _items.add(parsed);
            } else if (parsed.updatedAtMs > _items[idx].updatedAtMs) {
              _items[idx] = parsed;
            }
          }
          await _persist();
        }
      } else {
        _lastSyncError = 'Sync returned HTTP ${res.statusCode}';
      }
    } catch (_) {
      _lastSyncError = 'Offline or unreachable';
    } finally {
      _syncing = false;
      notifyListeners();
    }
  }

  void _reindex() {
    for (var i = 0; i < _items.length; i++) {
      _items[i] = _items[i].copyWith(order: i);
    }
  }

  Future<void> _persist() async {
    await _storage.writeString(
      'slopcards_todos.json',
      jsonEncode(<Object?>[for (final t in _items) t.toJson()]),
    );
  }
}
