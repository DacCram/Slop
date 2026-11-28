import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/ink.dart';
import 'atomic_file.dart';

class InkStoreException implements Exception {
  InkStoreException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Serializes ink writes per document. A stroke's save is queued behind any
/// earlier save, so the newest snapshot always wins and a failed write cannot
/// poison the queue for later strokes.
class InkStore {
  InkStore(this.root);

  final Directory root;
  Future<void> _tail = Future<void>.value();

  File inkFile(String documentId) {
    return File(
      p.join(root.path, 'documents', documentId, 'ink.json'),
    );
  }

  Future<InkDocument> load(String documentId) async {
    // A save may still be queued when a document is reopened quickly. Waiting
    // for the queue means a reopen can never read a snapshot older than the
    // last committed stroke.
    await _tail;
    final file = inkFile(documentId);
    if (!await file.exists()) {
      return InkDocument();
    }
    try {
      return InkDocument.decode(await file.readAsString());
    } on Object catch (error) {
      throw InkStoreException('Ink file could not be read: $error');
    }
  }

  Future<void> save(String documentId, Map<String, Object?> data) {
    final file = inkFile(documentId);
    final payload = jsonEncode(data);
    final result = _tail.then((_) => writeStringAtomic(file, payload));
    _tail = result.catchError((Object _) {});
    return result;
  }
}
