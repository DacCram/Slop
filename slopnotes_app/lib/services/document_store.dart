import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'atomic_file.dart';

class StoredDocument {
  const StoredDocument({
    required this.id,
    required this.name,
    required this.pdfPath,
  });

  final String id;
  final String name;
  final String pdfPath;

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'name': name,
    'pdfPath': pdfPath,
  };
}

/// Owns the imported PDF copies and the "last opened" pointer.
///
/// Importing copies the chosen PDF into the app container, so the ink survives
/// app restarts even when the original document came from iCloud Drive or a
/// security-scoped picker URL that is no longer valid.
class DocumentStore {
  DocumentStore(this.root);

  final Directory root;

  static Future<DocumentStore> create() async {
    final documents = await getApplicationDocumentsDirectory();
    final root = Directory(p.join(documents.path, 'slopnotes_spike'));
    await root.create(recursive: true);
    return DocumentStore(root);
  }

  Directory documentDirectory(String id) {
    return Directory(p.join(root.path, 'documents', id));
  }

  File pdfFile(String id) {
    return File(p.join(documentDirectory(id).path, 'source.pdf'));
  }

  File _lastFile() => File(p.join(root.path, 'last.json'));

  Future<StoredDocument?> loadLast() async {
    final lastFile = _lastFile();
    if (!await lastFile.exists()) {
      return null;
    }

    try {
      final decoded = jsonDecode(await lastFile.readAsString());
      if (decoded is! Map) {
        return null;
      }
      final id = decoded['id']?.toString();
      if (id == null || id.isEmpty) {
        return null;
      }
      final pdf = pdfFile(id);
      if (!await pdf.exists()) {
        return null;
      }
      final name = decoded['name']?.toString();
      return StoredDocument(
        id: id,
        name: name == null || name.isEmpty ? 'Printout.pdf' : name,
        pdfPath: pdf.path,
      );
    } on Object {
      return null;
    }
  }

  Future<StoredDocument> importPdf({
    required String name,
    required Uint8List bytes,
  }) async {
    final digest = await Isolate.run(
      () => sha256.convert(bytes).toString(),
    );
    final id = digest.substring(0, 16);
    final directory = documentDirectory(id);
    await directory.create(recursive: true);

    final pdf = pdfFile(id);
    if (!await pdf.exists()) {
      await writeBytesAtomic(pdf, bytes);
    }

    final safeName = name.trim().isEmpty ? 'Printout.pdf' : name.trim();
    final now = DateTime.now().toUtc().toIso8601String();
    await writeStringAtomic(
      File(p.join(directory.path, 'document.json')),
      const JsonEncoder.withIndent('  ').convert(<String, Object?>{
        'id': id,
        'name': safeName,
        'sha256': digest,
        'bytes': bytes.length,
        'importedAt': now,
      }),
    );

    final stored = StoredDocument(id: id, name: safeName, pdfPath: pdf.path);
    await _writeLast(stored);
    return stored;
  }

  Future<void> _writeLast(StoredDocument document) async {
    await writeStringAtomic(
      _lastFile(),
      jsonEncode(<String, Object?>{
        'id': document.id,
        'name': document.name,
        'openedAt': DateTime.now().toUtc().toIso8601String(),
      }),
    );
  }
}
