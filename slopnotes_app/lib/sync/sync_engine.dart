import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../models/workspace.dart';
import '../services/settings_store.dart';
import '../services/workspace_store.dart';
import 'hlc.dart';
import 'web_schema_mapper.dart';

enum SyncConnectionState { offline, synced, syncing, error, reconnectNeeded }

@immutable
class SyncStatus {
  const SyncStatus({
    this.state = SyncConnectionState.offline,
    this.pendingCount = 0,
    this.lastSyncedAtMs,
    this.lastError,
  });

  final SyncConnectionState state;
  final int pendingCount;
  final int? lastSyncedAtMs;
  final String? lastError;

  SyncStatus copyWith({
    SyncConnectionState? state,
    int? pendingCount,
    int? lastSyncedAtMs,
    String? lastError,
    bool clearError = false,
  }) {
    return SyncStatus(
      state: state ?? this.state,
      pendingCount: pendingCount ?? this.pendingCount,
      lastSyncedAtMs: lastSyncedAtMs ?? this.lastSyncedAtMs,
      lastError: clearError ? null : (lastError ?? this.lastError),
    );
  }
}

/// Local-first delta sync engine targeting `worker-notes` (`/api/sync` & `/api/blobs/:id`).
///
/// - Dirty-checks every mutation and persists dirty IDs locally.
/// - Debounces sync (3.5s idle, 15s max wait).
/// - Zero periodic polling and zero full workspace reloads.
/// - Creates conflict copies if a remote page update collides with dirty local edits.
class SyncEngine extends ChangeNotifier {
  SyncEngine({
    required this.workspace,
    required this.settingsStore,
    this.httpClient,
    this.debounceDuration = const Duration(milliseconds: 3500),
    this.maxWaitDuration = const Duration(seconds: 15),
  }) : _clock = HlcClock(
          nodeId: 'flutter-${math.Random().nextInt(999999).toRadixString(36)}',
        );

  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final http.Client? httpClient;
  final Duration debounceDuration;
  final Duration maxWaitDuration;
  final HlcClock _clock;

  final Set<String> _dirtyNotebooks = <String>{};
  final Set<String> _dirtySections = <String>{};
  final Set<String> _dirtyPages = <String>{};
  final Set<String> _dirtyStats = <String>{};
  final Set<String> _pendingBlobs = <String>{};
  final Set<String> _uploadedBlobs = <String>{};

  String? _lastCursorHlc;
  int? _lastCursorWallMs;
  bool _isSyncing = false;
  Timer? _debounceTimer;
  Timer? _maxWaitTimer;
  SyncStatus _status = const SyncStatus();

  SyncStatus get status => _status;
  Set<String> get dirtyPageIds => Set<String>.unmodifiable(_dirtyPages);

  int get pendingCount =>
      _dirtyNotebooks.length +
      _dirtySections.length +
      _dirtyPages.length +
      _dirtyStats.length;

  Future<void> loadState() async {
    final raw = await workspace.storage.readString('sync_state.json');
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          _lastCursorHlc = decoded['cursorHlc']?.toString();
          _lastCursorWallMs = (decoded['cursorWallMs'] as num?)?.toInt();
          if (_lastCursorHlc != null) _clock.receive(_lastCursorHlc!);
          _dirtyNotebooks.addAll(_toStrList(decoded['dirtyNotebooks']));
          _dirtySections.addAll(_toStrList(decoded['dirtySections']));
          _dirtyPages.addAll(_toStrList(decoded['dirtyPages']));
          _dirtyStats.addAll(_toStrList(decoded['dirtyStats']));
          _pendingBlobs.addAll(_toStrList(decoded['pendingBlobs']));
          _uploadedBlobs.addAll(_toStrList(decoded['uploadedBlobs']));
        }
      } catch (_) {}
    }

    final hasToken = settingsStore.notesAuthToken.trim().isNotEmpty;
    _status = SyncStatus(
      state: hasToken ? SyncConnectionState.synced : SyncConnectionState.offline,
      pendingCount: pendingCount,
      lastSyncedAtMs: _lastCursorWallMs,
    );
    notifyListeners();
  }

  List<String> _toStrList(Object? raw) {
    if (raw is! List) return const <String>[];
    return <String>[for (final x in raw) if (x != null) x.toString()];
  }

  Future<void> _persistState() async {
    await workspace.storage.writeString(
      'sync_state.json',
      jsonEncode(<String, Object?>{
        if (_lastCursorHlc != null) 'cursorHlc': _lastCursorHlc,
        if (_lastCursorWallMs != null) 'cursorWallMs': _lastCursorWallMs,
        'dirtyNotebooks': _dirtyNotebooks.toList(),
        'dirtySections': _dirtySections.toList(),
        'dirtyPages': _dirtyPages.toList(),
        'dirtyStats': _dirtyStats.toList(),
        'pendingBlobs': _pendingBlobs.toList(),
        'uploadedBlobs': _uploadedBlobs.toList(),
      }),
    );
  }

  void markDirty(String kind, String id) {
    var added = false;
    switch (kind) {
      case 'notebooks':
        added = _dirtyNotebooks.add(id);
      case 'sections':
        added = _dirtySections.add(id);
      case 'pages':
        added = _dirtyPages.add(id);
      case 'stats':
        added = _dirtyStats.add(id);
      case 'blobs':
        added = _pendingBlobs.add(id);
    }

    if (added) {
      _status = _status.copyWith(pendingCount: pendingCount);
      notifyListeners();
      unawaited(_persistState());
    }

    if (settingsStore.notesAuthToken.trim().isNotEmpty) {
      _debounceTimer?.cancel();
      _debounceTimer = Timer(debounceDuration, () {
        _clearTimers();
        unawaited(syncNow());
      });
      _maxWaitTimer ??= Timer(maxWaitDuration, () {
        _clearTimers();
        unawaited(syncNow());
      });
    }
  }

  void _clearTimers() {
    _debounceTimer?.cancel();
    _debounceTimer = null;
    _maxWaitTimer?.cancel();
    _maxWaitTimer = null;
  }

  @override
  void dispose() {
    _clearTimers();
    super.dispose();
  }

  String _baseUrl() =>
      settingsStore.settings.syncApiUrl.trim().replaceAll(RegExp(r'/+$'), '');

  Future<({bool success, String? error})> connectWithSetupToken({
    required String setupToken,
    required String email,
  }) async {
    final base = _baseUrl();
    if (base.isEmpty) {
      return (success: false, error: 'Missing sync endpoint URL');
    }
    final client = httpClient ?? http.Client();
    try {
      final res = await client.post(
        Uri.parse('$base/api/auth/setup-token'),
        headers: const <String, String>{'Content-Type': 'application/json'},
        body: jsonEncode(<String, String>{
          'setupToken': setupToken.trim(),
          'email': email.trim(),
        }),
      );
      if (res.statusCode < 200 || res.statusCode >= 300) {
        final err = (jsonDecode(res.body) as Map?)?['error']?.toString();
        return (success: false, error: err ?? 'HTTP ${res.statusCode}');
      }
      final data = jsonDecode(res.body) as Map;
      final token = data['token']?.toString() ?? '';
      final resolvedEmail = data['email']?.toString() ?? email.trim();
      if (token.isEmpty) {
        return (success: false, error: 'No token returned');
      }
      await settingsStore.update(
        settingsStore.settings.copyWith(syncUserEmail: resolvedEmail),
      );
      await settingsStore.updateSecrets(notesAuthToken: token);
      _status = _status.copyWith(
        state: SyncConnectionState.synced,
        clearError: true,
      );
      notifyListeners();
      return (success: true, error: null);
    } catch (e) {
      return (success: false, error: e.toString());
    } finally {
      if (httpClient == null) client.close();
    }
  }

  Future<({bool success, String? error})> _storeConnectedToken({
    required String token,
    required String email,
  }) async {
    if (token.trim().isEmpty) {
      return (success: false, error: 'No token returned');
    }
    await settingsStore.update(
      settingsStore.settings.copyWith(syncUserEmail: email.trim()),
    );
    await settingsStore.updateSecrets(notesAuthToken: token.trim());
    _status = _status.copyWith(
      state: SyncConnectionState.synced,
      clearError: true,
    );
    notifyListeners();
    return (success: true, error: null);
  }

  /// Exchanges a short-lived pairing code created by the signed-in website.
  Future<({bool success, String? error})> connectWithPairingCode({
    required String code,
  }) async {
    final base = _baseUrl();
    if (base.isEmpty) {
      return (success: false, error: 'Missing sync endpoint URL');
    }
    final client = httpClient ?? http.Client();
    try {
      final res = await client.post(
        Uri.parse('$base/api/auth/pair/token'),
        headers: const <String, String>{'Content-Type': 'application/json'},
        body: jsonEncode(<String, String>{'code': code.trim().toUpperCase()}),
      );
      final data = jsonDecode(res.body) as Map?;
      if (res.statusCode != 200) {
        return (
          success: false,
          error: data?['error']?.toString() ?? 'HTTP ${res.statusCode}',
        );
      }
      if (data?['status']?.toString() == 'pending') {
        return (success: false, error: 'Waiting for approval on the website');
      }
      return await _storeConnectedToken(
        token: data?['token']?.toString() ?? '',
        email: data?['email']?.toString() ?? '',
      );
    } catch (e) {
      return (success: false, error: e.toString());
    } finally {
      if (httpClient == null) client.close();
    }
  }

  /// Starts the OAuth device flow. The user approves on the website while
  /// signed in with Google; the app polls for the short-lived session token.
  Future<
      ({
        bool success,
        String? error,
        String? deviceCode,
        String? userCode,
        String? verificationUrl,
        int intervalSeconds,
      })> startDeviceAuth() async {
    final base = _baseUrl();
    if (base.isEmpty) {
      return (
        success: false,
        error: 'Missing sync endpoint URL',
        deviceCode: null,
        userCode: null,
        verificationUrl: null,
        intervalSeconds: 5,
      );
    }
    final client = httpClient ?? http.Client();
    try {
      final res = await client.post(
        Uri.parse('$base/api/auth/device/start'),
        headers: const <String, String>{'Content-Type': 'application/json'},
        body: '{}',
      );
      final data = jsonDecode(res.body) as Map?;
      if (res.statusCode >= 200 && res.statusCode < 300) {
        return (
          success: true,
          error: null,
          deviceCode: data?['deviceCode']?.toString(),
          userCode: data?['userCode']?.toString(),
          verificationUrl: data?['verificationUrl']?.toString(),
          intervalSeconds: (data?['interval'] as num?)?.toInt() ?? 5,
        );
      }
      return (
        success: false,
        error: data?['error']?.toString() ?? 'HTTP ${res.statusCode}',
        deviceCode: null,
        userCode: null,
        verificationUrl: null,
        intervalSeconds: 5,
      );
    } catch (e) {
      return (
        success: false,
        error: e.toString(),
        deviceCode: null,
        userCode: null,
        verificationUrl: null,
        intervalSeconds: 5,
      );
    } finally {
      if (httpClient == null) client.close();
    }
  }

  Future<({bool success, bool pending, String? error})> pollDeviceAuth({
    required String deviceCode,
  }) async {
    final base = _baseUrl();
    if (base.isEmpty) {
      return (success: false, pending: false, error: 'Missing sync endpoint URL');
    }
    final client = httpClient ?? http.Client();
    try {
      final res = await client.post(
        Uri.parse('$base/api/auth/device/token'),
        headers: const <String, String>{'Content-Type': 'application/json'},
        body: jsonEncode(<String, String>{'deviceCode': deviceCode.trim()}),
      );
      final data = jsonDecode(res.body) as Map?;
      if (res.statusCode == 200) {
        final connected = await _storeConnectedToken(
          token: data?['token']?.toString() ?? '',
          email: data?['email']?.toString() ?? '',
        );
        return (
          success: connected.success,
          pending: false,
          error: connected.error,
        );
      }
      if (res.statusCode == 202) {
        return (success: false, pending: true, error: null);
      }
      return (
        success: false,
        pending: false,
        error: data?['error']?.toString() ?? 'HTTP ${res.statusCode}',
      );
    } catch (e) {
      return (success: false, pending: false, error: e.toString());
    } finally {
      if (httpClient == null) client.close();
    }
  }

  Future<bool> syncNow({bool forcePull = false}) async {
    final token = settingsStore.notesAuthToken.trim();
    final base = _baseUrl();
    if (token.isEmpty || base.isEmpty || _isSyncing) return false;
    final hasDirty = pendingCount > 0 || _lastCursorHlc == null;
    if (!forcePull && !hasDirty) return true;

    _clearTimers();
    _isSyncing = true;
    _status = _status.copyWith(
      state: SyncConnectionState.syncing,
      clearError: true,
    );
    notifyListeners();

    final client = httpClient ?? http.Client();
    try {
      final isInitial = _lastCursorHlc == null;

      final nbList = <Map<String, Object?>>[];
      for (final nb in workspace.allNotebooks) {
        if (!isInitial && !_dirtyNotebooks.contains(nb.id)) continue;
        final hlc = _clock.tick(nb.updatedAtMs);
        nbList.add(<String, Object?>{
          'id': nb.id,
          'updatedAt': hlc,
          'deleted': nb.isDeleted,
          if (nb.deletedAtMs != null) 'deletedAt': nb.deletedAtMs.toString(),
          'dataJson': jsonEncode(WebSchemaMapper.notebookToWebJson(nb, hlc)),
        });
      }

      final secList = <Map<String, Object?>>[];
      for (final sec in workspace.allSections) {
        if (!isInitial && !_dirtySections.contains(sec.id)) continue;
        final hlc = _clock.tick(sec.updatedAtMs);
        secList.add(<String, Object?>{
          'id': sec.id,
          'notebookId': sec.notebookId,
          'updatedAt': hlc,
          'deleted': sec.isDeleted,
          if (sec.deletedAtMs != null) 'deletedAt': sec.deletedAtMs.toString(),
          'dataJson': jsonEncode(WebSchemaMapper.sectionToWebJson(sec, hlc)),
        });
      }

      final pgList = <Map<String, Object?>>[];
      for (final pg in workspace.allPages) {
        if (!isInitial && !_dirtyPages.contains(pg.id)) continue;
        final payload = await workspace.loadPagePayload(pg.id);
        final hlc = _clock.tick(pg.updatedAtMs);
        pgList.add(<String, Object?>{
          'id': pg.id,
          'notebookId': pg.notebookId,
          'sectionId': pg.sectionId,
          'title': pg.title,
          'ocrText': pg.ocrText,
          'updatedAt': hlc,
          'deleted': pg.isDeleted,
          if (pg.deletedAtMs != null) 'deletedAt': pg.deletedAtMs.toString(),
          'dataJson': jsonEncode(
            WebSchemaMapper.pageToWebJson(pg, payload, hlc),
          ),
        });
      }

      final statsMap = <String, Map<String, Object?>>{};
      final statDays = isInitial
          ? workspace.dailyEditCounts.keys
          : _dirtyStats.toList();
      for (final day in statDays) {
        final count = workspace.dailyEditCounts[day];
        if (count != null) {
          statsMap[day] = <String, Object?>{
            'count': count,
            'updatedAt': _clock.tick(),
          };
        }
      }

      final body = jsonEncode(<String, Object?>{
        'clientCursor': <String, Object?>{
          'hlc': _lastCursorHlc ?? '0',
          'wallTime': _lastCursorWallMs ?? 0,
        },
        'changeset': <String, Object?>{
          'notebooks': nbList,
          'sections': secList,
          'pages': pgList,
          'templates': const <Object?>[],
          'stats': statsMap,
        },
      });

      final res = await client
          .post(
            Uri.parse('$base/api/sync'),
            headers: <String, String>{
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $token',
            },
            body: body,
          )
          .timeout(const Duration(seconds: 15));

      if (res.statusCode == 401) {
        _status = _status.copyWith(
          state: SyncConnectionState.reconnectNeeded,
          lastError: 'Session expired. Reconnect to resume sync.',
        );
        notifyListeners();
        return false;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw StateError('Sync failed (HTTP ${res.statusCode})');
      }

      final resp = jsonDecode(res.body) as Map;
      final serverCursor = resp['serverCursor'] as Map?;
      final remoteChanges = (resp['changeset'] as Map?) ?? const <String, Object?>{};

      final serverHlc = serverCursor?['hlc']?.toString();
      if (serverHlc != null) _clock.receive(serverHlc);

      final incomingNbs = <NoteNotebook>[];
      for (final r in (remoteChanges['notebooks'] as List?) ?? const <Object?>[]) {
        if (r is! Map) continue;
        final data = jsonDecode(r['dataJson']?.toString() ?? '{}');
        if (data is Map) {
          final nb = WebSchemaMapper.notebookFromWebJson(
            Map<String, Object?>.from(data),
          );
          if (nb != null) incomingNbs.add(nb);
        }
      }

      final incomingSecs = <NoteSection>[];
      for (final r in (remoteChanges['sections'] as List?) ?? const <Object?>[]) {
        if (r is! Map) continue;
        final data = jsonDecode(r['dataJson']?.toString() ?? '{}');
        if (data is Map) {
          final sec = WebSchemaMapper.sectionFromWebJson(
            Map<String, Object?>.from(data),
          );
          if (sec != null) incomingSecs.add(sec);
        }
      }

      final incomingPages = <({NotePage page, PagePayload payload})>[];
      for (final r in (remoteChanges['pages'] as List?) ?? const <Object?>[]) {
        if (r is! Map) continue;
        final data = jsonDecode(r['dataJson']?.toString() ?? '{}');
        if (data is Map) {
          final mapped = WebSchemaMapper.pageFromWebJson(
            Map<String, Object?>.from(data),
          );
          if (mapped != null) {
            if (_dirtyPages.contains(mapped.page.id)) {
              await workspace.createConflictCopy(mapped.page.id);
            }
            incomingPages.add(mapped);
          }
        }
      }

      final incomingStats = <String, int>{};
      final rawStats = remoteChanges['stats'];
      if (rawStats is Map) {
        rawStats.forEach((day, entry) {
          if (day != null && entry is Map && entry['count'] is num) {
            incomingStats[day.toString()] = (entry['count'] as num).toInt();
          }
        });
      }

      if (incomingNbs.isNotEmpty ||
          incomingSecs.isNotEmpty ||
          incomingPages.isNotEmpty ||
          incomingStats.isNotEmpty) {
        await workspace.applyImportedOrSyncedEntities(
          notebooks: incomingNbs,
          sections: incomingSecs,
          pages: incomingPages,
          dailyEdits: incomingStats,
        );
      }

      // Clear sent dirty IDs
      for (final n in nbList) {
        _dirtyNotebooks.remove(n['id']);
      }
      for (final s in secList) {
        _dirtySections.remove(s['id']);
      }
      for (final p in pgList) {
        _dirtyPages.remove(p['id']);
      }
      for (final d in statsMap.keys) {
        _dirtyStats.remove(d);
      }

      if (serverHlc != null) _lastCursorHlc = serverHlc;
      _lastCursorWallMs = (serverCursor?['wallTime'] as num?)?.toInt() ??
          DateTime.now().millisecondsSinceEpoch;
      await _persistState();

      await _flushPendingBlobs(client, base, token);

      _status = SyncStatus(
        state: SyncConnectionState.synced,
        pendingCount: pendingCount,
        lastSyncedAtMs: _lastCursorWallMs,
      );
      notifyListeners();
      return true;
    } catch (e) {
      _status = _status.copyWith(
        state: SyncConnectionState.error,
        pendingCount: pendingCount,
        lastError: e.toString(),
      );
      notifyListeners();
      return false;
    } finally {
      _isSyncing = false;
      if (httpClient == null) client.close();
    }
  }

  Future<void> _flushPendingBlobs(
    http.Client client,
    String base,
    String token,
  ) async {
    // blobId -> (local storage path, display name)
    final candidates = <String, ({String path, String name})>{};
    for (final pg in workspace.activePages) {
      for (final pr in pg.printouts) {
        final bId = pr.canonicalPdfBlobId ?? pr.blobId;
        if (bId != null && bId.isNotEmpty && !_uploadedBlobs.contains(bId)) {
          candidates[bId] = (path: pr.storedPath, name: pr.fileName);
        }
      }
      // Pictures and audio clips inserted on this device (website
      // `PageImageItem.blobId` / `AudioClipMeta.blobId`).
      for (final key in const <String>['images', 'audioClips']) {
        final list = pg.webExtra?[key];
        if (list is! List) continue;
        for (final item in list) {
          if (item is! Map) continue;
          final bId = item['blobId']?.toString();
          if (bId == null || bId.isEmpty || _uploadedBlobs.contains(bId)) {
            continue;
          }
          candidates[bId] = (
            path: assetBlobPath(bId),
            name: item['fileName']?.toString() ?? bId,
          );
        }
      }
    }

    for (final entry in candidates.entries) {
      final blobId = entry.key;
      final pr = entry.value;
      final bytes = await workspace.storage.readBytes(pr.path);
      if (bytes == null || bytes.isEmpty) continue;

      final uri = Uri.parse('$base/api/blobs/${Uri.encodeComponent(blobId)}');
      try {
        final headRes = await client.head(
          uri,
          headers: <String, String>{'Authorization': 'Bearer $token'},
        );
        if (headRes.statusCode == 200) {
          _uploadedBlobs.add(blobId);
          _pendingBlobs.remove(blobId);
          continue;
        }
        final putRes = await client.put(
          uri,
          headers: <String, String>{
            'Authorization': 'Bearer $token',
            'Content-Type': 'application/octet-stream',
            'X-Blob-Name': Uri.encodeComponent(pr.name),
          },
          body: bytes,
        );
        if (putRes.statusCode >= 200 && putRes.statusCode < 300) {
          _uploadedBlobs.add(blobId);
          _pendingBlobs.remove(blobId);
        }
      } catch (_) {}
    }
    await _persistState();
  }

  /// Local storage path for a page asset blob (picture or audio clip).
  static String assetBlobPath(String blobId) => 'blobs/$blobId';

  /// Loads a page asset blob from local storage, downloading it from
  /// `/api/blobs/:id` when this device has not seen it yet.
  Future<Uint8List?> ensureAssetBlob(String blobId) async {
    final path = assetBlobPath(blobId);
    final existing = await workspace.storage.readBytes(path);
    if (existing != null && existing.isNotEmpty) return existing;
    final token = settingsStore.notesAuthToken.trim();
    final base = _baseUrl();
    if (blobId.isEmpty || token.isEmpty || base.isEmpty) return null;
    final client = httpClient ?? http.Client();
    try {
      final res = await client.get(
        Uri.parse('$base/api/blobs/${Uri.encodeComponent(blobId)}'),
        headers: <String, String>{'Authorization': 'Bearer $token'},
      );
      if (res.statusCode != 200 || res.bodyBytes.isEmpty) return null;
      await workspace.storage.writeBytes(path, res.bodyBytes);
      _uploadedBlobs.add(blobId);
      return res.bodyBytes;
    } catch (_) {
      return null;
    } finally {
      if (httpClient == null) client.close();
    }
  }

  /// Downloads a missing printout original from `/api/blobs/:id` on demand.
  Future<Uint8List?> ensureBlobAvailable(PagePrintout pr) async {
    final existing = await workspace.storage.readBytes(pr.storedPath);
    if (existing != null && existing.isNotEmpty) return existing;

    final blobId = pr.canonicalPdfBlobId ?? pr.blobId;
    final token = settingsStore.notesAuthToken.trim();
    final base = _baseUrl();
    if (blobId == null || blobId.isEmpty || token.isEmpty || base.isEmpty) {
      return null;
    }

    final client = httpClient ?? http.Client();
    try {
      final res = await client.get(
        Uri.parse('$base/api/blobs/${Uri.encodeComponent(blobId)}'),
        headers: <String, String>{'Authorization': 'Bearer $token'},
      );
      if (res.statusCode != 200 || res.bodyBytes.isEmpty) return null;
      await workspace.storage.writeBytes(pr.storedPath, res.bodyBytes);
      _uploadedBlobs.add(blobId);
      return res.bodyBytes;
    } catch (_) {
      return null;
    } finally {
      if (httpClient == null) client.close();
    }
  }
}
