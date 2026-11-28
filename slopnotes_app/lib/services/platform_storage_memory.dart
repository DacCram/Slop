import 'dart:convert';
import 'dart:typed_data';

import 'platform_storage.dart';

/// Pure in-memory [PlatformStorage] for deterministic widget & unit tests.
class MemoryPlatformStorage implements PlatformStorage {
  final Map<String, Uint8List> _files = <String, Uint8List>{};
  final List<({String fileName, String mimeType, Uint8List bytes})> exports =
      <({String fileName, String mimeType, Uint8List bytes})>[];

  String _norm(String path) => path.replaceAll('\\', '/');

  @override
  Future<bool> exists(String relativePath) async =>
      _files.containsKey(_norm(relativePath));

  @override
  Future<String?> readString(String relativePath) async {
    final bytes = _files[_norm(relativePath)];
    if (bytes == null) return null;
    return utf8.decode(bytes);
  }

  @override
  Future<void> writeString(String relativePath, String contents) async {
    _files[_norm(relativePath)] = Uint8List.fromList(utf8.encode(contents));
  }

  @override
  Future<Uint8List?> readBytes(String relativePath) async {
    final bytes = _files[_norm(relativePath)];
    if (bytes == null) return null;
    return Uint8List.fromList(bytes);
  }

  @override
  Future<void> writeBytes(String relativePath, Uint8List bytes) async {
    _files[_norm(relativePath)] = Uint8List.fromList(bytes);
  }

  @override
  Future<void> delete(String relativePath) async {
    _files.remove(_norm(relativePath));
  }

  @override
  Future<String?> exportBytes({
    required Uint8List bytes,
    required String fileName,
    required String mimeType,
    String? subject,
  }) async {
    exports.add((fileName: fileName, mimeType: mimeType, bytes: bytes));
    return 'memory://exports/$fileName';
  }
}
