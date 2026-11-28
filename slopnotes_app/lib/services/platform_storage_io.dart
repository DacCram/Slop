import 'dart:io';
import 'dart:typed_data';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'atomic_file.dart';
import 'native_bridge.dart';
import 'platform_storage.dart';

PlatformStorage createDefaultPlatformStorage() => IoPlatformStorage();

class IoPlatformStorage implements PlatformStorage {
  IoPlatformStorage({Directory? rootDirectory}) : _rootOverride = rootDirectory;

  final Directory? _rootOverride;
  Directory? _cachedDir;

  Future<Directory> resolveRoot() async {
    if (_rootOverride != null) return _rootOverride;
    return _cachedDir ??= await getApplicationDocumentsDirectory();
  }

  Future<File> _fileFor(String relativePath) async {
    final dir = await resolveRoot();
    final parts = relativePath
        .replaceAll('\\', '/')
        .split('/')
        .where((s) => s.isNotEmpty)
        .toList();
    return File(p.joinAll(<String>[dir.path, ...parts]));
  }

  @override
  Future<bool> exists(String relativePath) async {
    final f = await _fileFor(relativePath);
    return f.exists();
  }

  @override
  Future<String?> readString(String relativePath) async {
    final f = await _fileFor(relativePath);
    if (!await f.exists()) return null;
    return f.readAsString();
  }

  @override
  Future<void> writeString(String relativePath, String contents) async {
    final f = await _fileFor(relativePath);
    await writeStringAtomic(f, contents);
  }

  @override
  Future<Uint8List?> readBytes(String relativePath) async {
    final f = await _fileFor(relativePath);
    if (!await f.exists()) return null;
    return f.readAsBytes();
  }

  @override
  Future<void> writeBytes(String relativePath, Uint8List bytes) async {
    final f = await _fileFor(relativePath);
    await writeBytesAtomic(f, bytes);
  }

  @override
  Future<void> delete(String relativePath) async {
    final f = await _fileFor(relativePath);
    if (await f.exists()) {
      await f.delete();
    }
  }

  @override
  Future<String?> exportBytes({
    required Uint8List bytes,
    required String fileName,
    required String mimeType,
    String? subject,
  }) async {
    final outFile = await _fileFor('exports/$fileName');
    await writeBytesAtomic(outFile, bytes);
    await NativeBridge.shareFile(outFile.path, subject: subject);
    return outFile.path;
  }
}
