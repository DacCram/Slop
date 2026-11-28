import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../models/settings.dart';
import 'platform_storage.dart';

/// Persists UI, theme, and per-tool settings atomically via [PlatformStorage],
/// keeping sensitive API keys and tokens in a separate local file.
class SettingsStore extends ChangeNotifier {
  SettingsStore({PlatformStorage? storage}) : _storageOverride = storage;

  final PlatformStorage? _storageOverride;
  PlatformStorage? _cachedStorage;
  SlopSettings _settings = const SlopSettings();
  String _geminiApiKey = '';
  String _slopcardsToken = '';
  String _notesAuthToken = '';
  bool _loaded = false;

  PlatformStorage get _storage =>
      _cachedStorage ??= _storageOverride ?? createDefaultPlatformStorage();

  SlopSettings get settings => _settings;
  bool get loaded => _loaded;
  String get geminiApiKey => _geminiApiKey;
  String get slopcardsToken => _slopcardsToken;
  String get notesAuthToken => _notesAuthToken;

  void seedInMemoryForTest([SlopSettings? initial]) {
    if (initial != null) _settings = initial;
    _loaded = true;
  }

  Future<void> load() async {
    final raw = await _storage.readString('slopnotes_settings.json');
    if (raw != null && raw.isNotEmpty) {
      try {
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

    final secRaw = await _storage.readString('slopnotes_secure.json');
    if (secRaw != null && secRaw.isNotEmpty) {
      try {
        final decoded = jsonDecode(secRaw);
        if (decoded is Map) {
          _geminiApiKey = decoded['geminiApiKey']?.toString() ?? '';
          _slopcardsToken = decoded['slopcardsToken']?.toString() ?? '';
          _notesAuthToken = decoded['notesAuthToken']?.toString() ?? '';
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
    await _storage.writeString(
      'slopnotes_settings.json',
      jsonEncode(_settings.toJson()),
    );
  }

  Future<void> updateSecrets({
    String? geminiApiKey,
    String? slopcardsToken,
    String? notesAuthToken,
  }) async {
    if (geminiApiKey != null) _geminiApiKey = geminiApiKey.trim();
    if (slopcardsToken != null) _slopcardsToken = slopcardsToken.trim();
    if (notesAuthToken != null) _notesAuthToken = notesAuthToken.trim();
    notifyListeners();
    await _storage.writeString(
      'slopnotes_secure.json',
      jsonEncode(<String, String>{
        'geminiApiKey': _geminiApiKey,
        'slopcardsToken': _slopcardsToken,
        'notesAuthToken': _notesAuthToken,
      }),
    );
  }
}
