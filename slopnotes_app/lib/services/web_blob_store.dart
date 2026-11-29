import 'dart:async';
import 'dart:js_interop';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

/// Dedicated IndexedDB store for Flutter Web binary blobs.
///
/// The legacy website uses `slopnotes-idb-v1`. This store deliberately uses a
/// different name and a single object store, so migrating or clearing either
/// app can never delete the other's data. Falls back gracefully to `null`
/// when IndexedDB is unavailable (private browsing, storage disabled).
class WebBlobStore {
  WebBlobStore._();

  static const String databaseName = 'slopnotes-flutter-blobs-v1';
  static const String storeName = 'blobs';
  static const int databaseVersion = 1;

  static final WebBlobStore instance = WebBlobStore._();

  Future<web.IDBDatabase?>? _opening;

  Future<web.IDBDatabase?> _database() {
    final opening = _opening;
    if (opening != null) return opening;
    final completer = Completer<web.IDBDatabase?>();
    _opening = completer.future;
    try {
      final request = web.window.indexedDB.open(databaseName, databaseVersion);
      request.onupgradeneeded = ((web.Event event) {
        final db = request.result as web.IDBDatabase;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      }).toJS;
      request.onsuccess = ((web.Event event) {
        final db = request.result as web.IDBDatabase;
        db.onversionchange = ((web.Event event) {
          db.close();
          _opening = null;
        }).toJS;
        completer.complete(db);
      }).toJS;
      request.onerror = ((web.Event event) {
        _opening = null;
        completer.complete(null);
      }).toJS;
      request.onblocked = ((web.Event event) {
        _opening = null;
        completer.complete(null);
      }).toJS;
    } catch (_) {
      _opening = null;
      completer.complete(null);
    }
    return completer.future;
  }

  Future<Uint8List?> read(String key) async {
    final db = await _database();
    if (db == null) return null;
    try {
      final request = db
          .transaction(storeName.toJS, 'readonly')
          .objectStore(storeName)
          .get(key.toJS);
      final result = await _requestResult(request);
      if (result == null || !result.isA<JSUint8Array>()) return null;
      return (result as JSUint8Array).toDart;
    } catch (_) {
      return null;
    }
  }

  Future<bool> write(String key, Uint8List bytes) async {
    final db = await _database();
    if (db == null) return false;
    try {
      final tx = db.transaction(storeName.toJS, 'readwrite');
      tx.objectStore(storeName).put(bytes.toJS, key.toJS);
      await _transactionDone(tx);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> contains(String key) async {
    final db = await _database();
    if (db == null) return false;
    try {
      final request = db
          .transaction(storeName.toJS, 'readonly')
          .objectStore(storeName)
          .count(key.toJS);
      final result = await _requestResult(request);
      return result != null &&
          result.isA<JSNumber>() &&
          (result as JSNumber).toDartDouble > 0;
    } catch (_) {
      return false;
    }
  }

  Future<bool> delete(String key) async {
    final db = await _database();
    if (db == null) return false;
    try {
      final tx = db.transaction(storeName.toJS, 'readwrite');
      tx.objectStore(storeName).delete(key.toJS);
      await _transactionDone(tx);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<JSAny?> _requestResult(web.IDBRequest request) {
    final completer = Completer<JSAny?>();
    request.onsuccess = ((web.Event event) {
      if (!completer.isCompleted) completer.complete(request.result);
    }).toJS;
    request.onerror = ((web.Event event) {
      if (!completer.isCompleted) completer.complete(null);
    }).toJS;
    return completer.future;
  }

  Future<void> _transactionDone(web.IDBTransaction tx) {
    final completer = Completer<void>();
    tx.oncomplete = ((web.Event event) {
      if (!completer.isCompleted) completer.complete();
    }).toJS;
    tx.onerror = ((web.Event event) {
      if (!completer.isCompleted) completer.completeError(StateError('IDB write failed'));
    }).toJS;
    tx.onabort = ((web.Event event) {
      if (!completer.isCompleted) completer.completeError(StateError('IDB write aborted'));
    }).toJS;
    return completer.future;
  }
}
