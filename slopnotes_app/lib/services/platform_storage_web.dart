import 'dart:convert';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

import 'platform_storage.dart';
import 'web_blob_store.dart';

/// Web implementation of [PlatformStorage].
///
/// Uses a dedicated `slopnotes_flutter_v1:` namespace inside
/// `window.localStorage` plus an in-memory binary cache so the legacy
/// SlopNotes website's IndexedDB database is never modified or deleted.
class WebPlatformStorage implements PlatformStorage {
  static const String _strPrefix = 'slopnotes_flutter_v1:str:';
  static const String _binPrefix = 'slopnotes_flutter_v1:bin:';
  static const int _maxLocalStorageBytes = 1500000;

  final Map<String, Uint8List> _memoryBlobs = <String, Uint8List>{};

  String _norm(String relativePath) =>
      relativePath.replaceAll('\\', '/').replaceFirst(RegExp(r'^/+'), '');

  web.Storage get _storage => web.window.localStorage;

  @override
  Future<String?> readString(String relativePath) async {
    return _storage.getItem('$_strPrefix${_norm(relativePath)}');
  }

  @override
  Future<void> writeString(String relativePath, String contents) async {
    _storage.setItem('$_strPrefix${_norm(relativePath)}', contents);
  }

  @override
  Future<Uint8List?> readBytes(String relativePath) async {
    final key = _norm(relativePath);
    final cached = _memoryBlobs[key];
    if (cached != null) return cached;

    // Large PDFs live in IndexedDB; localStorage is only the small-blob
    // fallback for browsers where IndexedDB is unavailable.
    final indexed = await WebBlobStore.instance.read(key);
    if (indexed != null) {
      _memoryBlobs[key] = indexed;
      return indexed;
    }

    final b64 = _storage.getItem('$_binPrefix$key');
    if (b64 == null || b64.isEmpty) return null;
    try {
      final decoded = Uint8List.fromList(base64Decode(b64));
      _memoryBlobs[key] = decoded;
      await WebBlobStore.instance.write(key, decoded);
      return decoded;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> writeBytes(String relativePath, Uint8List bytes) async {
    final key = _norm(relativePath);
    _memoryBlobs[key] = bytes;
    await WebBlobStore.instance.write(key, bytes);
    if (bytes.length <= _maxLocalStorageBytes) {
      try {
        _storage.setItem('$_binPrefix$key', base64Encode(bytes));
      } catch (_) {
        // Quota exceeded; keep in-memory cache for current session.
      }
    }
  }

  @override
  Future<bool> exists(String relativePath) async {
    final key = _norm(relativePath);
    if (_memoryBlobs.containsKey(key)) return true;
    if (await WebBlobStore.instance.contains(key)) return true;
    return _storage.getItem('$_strPrefix$key') != null ||
        _storage.getItem('$_binPrefix$key') != null;
  }

  @override
  Future<void> delete(String relativePath) async {
    final key = _norm(relativePath);
    _memoryBlobs.remove(key);
    await WebBlobStore.instance.delete(key);
    _storage.removeItem('$_strPrefix$key');
    _storage.removeItem('$_binPrefix$key');
  }

  @override
  Future<String?> exportBytes({
    required Uint8List bytes,
    required String fileName,
    required String mimeType,
    String? subject,
  }) async {
    final safeName = fileName.isEmpty ? 'slopnotes-export' : fileName;
    final dataUrl = 'data:$mimeType;base64,${base64Encode(bytes)}';
    final anchor = web.document.createElement('a') as web.HTMLAnchorElement;
    anchor.href = dataUrl;
    anchor.download = safeName;
    anchor.style.display = 'none';
    web.document.body?.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return safeName;
  }
}

PlatformStorage createDefaultPlatformStorage() => WebPlatformStorage();
