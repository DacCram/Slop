import 'package:flutter/foundation.dart';

import 'platform_storage.dart';

/// Stores and retrieves PNG previews of the last viewed viewport for each page
/// so Dashboard & Notebook cards match the exact last-viewed place.
class PreviewStore extends ChangeNotifier {
  PreviewStore({PlatformStorage? storage}) : _storageOverride = storage;

  final PlatformStorage? _storageOverride;
  PlatformStorage? _cachedStorage;
  final Map<String, Uint8List> _memoryCache = <String, Uint8List>{};

  PlatformStorage get _storage =>
      _cachedStorage ??= _storageOverride ?? createDefaultPlatformStorage();

  Uint8List? cachedBytes(String pageId) => _memoryCache[pageId];

  /// Number of page previews currently stored on this device.
  int get count => _memoryCache.length;

  Future<Uint8List?> loadPreview(String pageId) async {
    final mem = _memoryCache[pageId];
    if (mem != null) return mem;
    try {
      final bytes = await _storage.readBytes('previews/$pageId.png');
      if (bytes == null || bytes.isEmpty) return null;
      _memoryCache[pageId] = bytes;
      return bytes;
    } catch (_) {
      return null;
    }
  }

  Future<void> savePreview(String pageId, Uint8List pngBytes) async {
    if (pngBytes.isEmpty) return;
    _memoryCache[pageId] = pngBytes;
    notifyListeners();
    await _storage.writeBytes('previews/$pageId.png', pngBytes);
  }
}
