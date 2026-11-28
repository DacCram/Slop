import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../models/settings.dart';
import 'atomic_file.dart';

/// Persists UI, theme, and per-tool settings atomically, keeping sensitive API
/// keys and tokens in a separate local file that is never logged or exported.
class SettingsStore extends ChangeNotifier {
  SettingsStore({Directory? rootDirectory}) : _rootOverride = rootDirectory;

  final Directory? _rootOverride;
  SlopSettings _settings = const SlopSettings();
  String _geminiApiKey = '';
  String _slopcardsToken = '';
  bool _loaded = false;

  SlopSettings get settings => _settings;
  bool get loaded => _loaded;
  String get geminiApiKey => _geminiApiKey;
  String get slopcardsToken => _slopcardsToken;

  Future<Directory> _resolveDir() async {
    if (_rootOverride != null) return _rootOverride;
    return getApplicationDocumentsDirectory();
  }

  Future<void> load() async {
    final dir = await _resolveDir();
    final settingsFile = File(p.join(dir.path, 'slopnotes_settings.json'));
    if (await settingsFile.exists()) {
      try {
        final raw = await settingsFile.readAsString();
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, Object?>) {
          _settings = SlopSettings.fromJson(decoded);
        } else if (decoded is Map) {
          _settings = SlopSettings.fromJson(decoded.cast<String, Object?>());
        }
      } catch (_) {
        // Keep defaults on corrupt file.
      }
    }

    final secureFile = File(p.join(dir.path, 'slopnotes_secure.json'));
    if (await secureFile.exists()) {
      try {
        final raw = await secureFile.readAsString();
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          _geminiApiKey = decoded['geminiApiKey']?.toString() ?? '';
          _slopcardsToken = decoded['slopcardsToken']?.toString() ?? '';
        }
      } catch (_) {
        // Ignore corrupt secure file.
      }
    }

    _loaded = true;
    notifyListeners();
  }

  Future<void> update(SlopSettings next) async {
    _settings = next;
    notifyListeners();
    final dir = await _resolveDir();
    final settingsFile = File(p.join(dir.path, 'slopnotes_settings.json'));
    await writeStringAtomic(settingsFile, jsonEncode(_settings.toJson()));
  }

  Future<void> updateSecrets({
    String? geminiApiKey,
    String? slopcardsToken,
  }) async {
    if (geminiApiKey != null) _geminiApiKey = geminiApiKey.trim();
    if (slopcardsToken != null) _slopcardsToken = slopcardsToken.trim();
    notifyListeners();
    final dir = await _resolveDir();
    final secureFile = File(p.join(dir.path, 'slopnotes_secure.json'));
    await writeStringAtomic(
      secureFile,
      jsonEncode(<String, String>{
        'geminiApiKey': _geminiApiKey,
        'slopcardsToken': _slopcardsToken,
      }),
    );
  }
}
