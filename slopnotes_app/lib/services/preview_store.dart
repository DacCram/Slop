import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'atomic_file.dart';

/// Stores and retrieves high-resolution PNG previews of the last viewed
/// viewport for each page so Dashboard & Notebook cards match the exact
/// last-viewed place and open back into it.
class PreviewStore extends ChangeNotifier {
  PreviewStore({Directory? rootDirectory}) : _rootOverride = rootDirectory;

  final Directory? _rootOverride;
  final Map<String, Uint8List> _memoryCache = <String, Uint8List>{};

  Future<Directory> _resolveDir() async {
    if (_rootOverride != null) return _rootOverride;
    return getApplicationDocumentsDirectory();
  }

  Uint8List? cachedBytes(String pageId) => _memoryCache[pageId];

  Future<Uint8List?> loadPreview(String pageId) async {
    final mem = _memoryCache[pageId];
    if (mem != null) return mem;
    final dir = await _resolveDir();
    final file = File(p.join(dir.path, 'previews', '$pageId.png'));
    if (!await file.exists()) return null;
    try {
      final bytes = await file.readAsBytes();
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
    final dir = await _resolveDir();
    final file = File(p.join(dir.path, 'previews', '$pageId.png'));
    await writeBytesAtomic(file, pngBytes);
  }
}
