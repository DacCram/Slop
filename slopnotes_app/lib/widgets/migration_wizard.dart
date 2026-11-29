import 'dart:async';
import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:material_ui/material_ui.dart';

import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/migration_service.dart';
import '../sync/sync_engine.dart';
import '../theme/slop_theme.dart';

/// First-run migration wizard. Three routes, no master-key entry:
///  * connect an account (Google sign-in on the website + pairing/device code),
///  * import a website backup JSON file,
///  * list and import the latest Google Drive backup.
Future<void> showMigrationWizard({
  required BuildContext context,
  required SlopTokens tokens,
  required WorkspaceStore workspace,
  required SettingsStore settingsStore,
  required SyncEngine syncEngine,
  PreviewStore? previewStore,
  TodoStore? todoStore,
  bool firstRun = false,
  ValueChanged<MigrationReport>? onImported,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    barrierDismissible: !firstRun,
    builder: (ctx) => MigrationWizardDialog(
      tokens: tokens,
      workspace: workspace,
      settingsStore: settingsStore,
      syncEngine: syncEngine,
      previewStore: previewStore,
      todoStore: todoStore,
      firstRun: firstRun,
      onImported: onImported,
    ),
  );
}

class MigrationWizardDialog extends StatefulWidget {
  const MigrationWizardDialog({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.settingsStore,
    required this.syncEngine,
    this.previewStore,
    this.todoStore,
    this.firstRun = false,
    this.onImported,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final SyncEngine syncEngine;
  final PreviewStore? previewStore;
  final TodoStore? todoStore;
  final bool firstRun;
  final ValueChanged<MigrationReport>? onImported;

  @override
  State<MigrationWizardDialog> createState() => _MigrationWizardDialogState();
}

class _MigrationWizardDialogState extends State<MigrationWizardDialog> {
  final TextEditingController _pairCtrl = TextEditingController();
  bool _busy = false;
  String? _notice;
  MigrationReport? _report;
  List<DriveBackupMeta> _driveBackups = const <DriveBackupMeta>[];
  DriveBackupMeta? _selectedBackup;
  String? _driveAccessToken;
  String? _deviceCode;
  String? _deviceUserCode;
  String? _deviceUrl;
  Timer? _devicePoll;

  @override
  void dispose() {
    _devicePoll?.cancel();
    _pairCtrl.dispose();
    super.dispose();
  }

  String get _workerOrigin =>
      widget.settingsStore.settings.syncApiUrl.trim().replaceAll(RegExp(r'/+$'), '');

  Future<void> _autoFetchMissing() async {
    final token = widget.settingsStore.notesAuthToken.trim();
    if (token.isEmpty || _workerOrigin.isEmpty) return;
    final res = await MigrationService.fetchMissingPrintoutBlobs(
      workspace: widget.workspace,
      workerOrigin: _workerOrigin,
      authToken: token,
    );
    if (!mounted) return;
    setState(() {
      _notice = res.stillMissing.isEmpty
          ? 'Fetched ${res.fetched} missing file(s).'
          : 'Fetched ${res.fetched}; ${res.stillMissing.length} still missing (retry available).';
    });
  }

  Future<void> _connectPairing() async {
    setState(() {
      _busy = true;
      _notice = null;
    });
    final res = await widget.syncEngine.connectWithPairingCode(
      code: _pairCtrl.text,
    );
    if (!mounted) return;
    setState(() {
      _busy = false;
      _notice = res.success
          ? 'Connected. Fetching files and syncing…'
          : (res.error ?? 'Connect failed');
    });
    if (res.success) {
      await _autoFetchMissing();
      await widget.syncEngine.syncNow(forcePull: true);
    }
  }

  Future<void> _startDeviceAuth() async {
    setState(() {
      _busy = true;
      _notice = null;
    });
    final res = await widget.syncEngine.startDeviceAuth();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res.success) {
        _deviceCode = res.deviceCode;
        _deviceUserCode = res.userCode;
        _deviceUrl = res.verificationUrl;
        _notice = 'Approve code ${res.userCode ?? ''} on the website.';
        _devicePoll?.cancel();
        _devicePoll = Timer.periodic(
          Duration(seconds: res.intervalSeconds.clamp(3, 10)),
          (_) => _pollDevice(),
        );
      } else {
        _notice = res.error ?? 'Could not start device sign-in';
      }
    });
  }

  Future<void> _pollDevice() async {
    final code = _deviceCode;
    if (code == null) return;
    final res = await widget.syncEngine.pollDeviceAuth(deviceCode: code);
    if (!mounted) return;
    if (res.success) {
      _devicePoll?.cancel();
      setState(() {
        _notice = 'Connected. Fetching files and syncing…';
      });
      await _autoFetchMissing();
      await widget.syncEngine.syncNow(forcePull: true);
    } else if (!res.pending && res.error != null) {
      _devicePoll?.cancel();
      setState(() => _notice = res.error);
    }
  }

  Future<void> _importFile() async {
    const group = XTypeGroup(
      label: 'SlopNotes backup JSON',
      extensions: <String>['json'],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[group]);
    if (file == null) return;
    setState(() {
      _busy = true;
      _notice = null;
    });
    try {
      final raw = utf8.decode(await file.readAsBytes());
      final report = await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: widget.workspace,
        previewStore: widget.previewStore,
        todoStore: widget.todoStore,
        settingsStore: widget.settingsStore,
        dirtyPageIds: widget.syncEngine.dirtyPageIds,
      );
      if (!mounted) return;
      setState(() {
        _report = report;
        _busy = false;
        _notice = report.verified
            ? 'Import verified.'
            : 'Import completed with issues — see warnings below.';
      });
      widget.onImported?.call(report);
      await _autoFetchMissing();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _notice = 'Import failed: $e';
      });
    }
  }

  Future<void> _listDrive() async {
    setState(() {
      _busy = true;
      _notice = null;
    });
    try {
      final token = await MigrationService.fetchDriveAccessToken(
        workerOrigin: _workerOrigin,
        authToken: widget.settingsStore.notesAuthToken,
      );
      if (token == null) {
        setState(() {
          _busy = false;
          _notice = 'Connect your account first to enable Drive backups.';
        });
        return;
      }
      final backups = await MigrationService.listDriveBackups(
        driveAccessToken: token,
      );
      if (!mounted) return;
      setState(() {
        _driveAccessToken = token;
        _driveBackups = backups;
        _selectedBackup = backups.isNotEmpty ? backups.first : null;
        _busy = false;
        _notice = backups.isEmpty
            ? 'No backups found in "Slopnotes Backups".'
            : '${backups.length} backup(s) found.';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _notice = 'Drive listing failed: $e';
      });
    }
  }

  Future<void> _importDriveBackup() async {
    final selected = _selectedBackup;
    final token = _driveAccessToken;
    if (selected == null || token == null) return;
    setState(() {
      _busy = true;
      _notice = 'Downloading ${selected.name}…';
    });
    try {
      final raw = await MigrationService.downloadDriveBackup(
        driveAccessToken: token,
        fileId: selected.id,
        onProgress: (received, total) {
          if (!mounted) return;
          final pct = total == null || total <= 0
              ? '$received bytes'
              : '${(received * 100 / total).round()}%';
          setState(() => _notice = 'Downloading ${selected.name}: $pct');
        },
      );
      final report = await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: widget.workspace,
        previewStore: widget.previewStore,
        todoStore: widget.todoStore,
        settingsStore: widget.settingsStore,
        dirtyPageIds: widget.syncEngine.dirtyPageIds,
      );
      if (!mounted) return;
      setState(() {
        _report = report;
        _busy = false;
        _notice = report.verified
            ? 'Drive backup imported and verified.'
            : 'Drive backup imported with issues — see warnings below.';
      });
      widget.onImported?.call(report);
      await _autoFetchMissing();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _notice = 'Drive import failed: $e (retry available)';
      });
    }
  }

  void _close() {
    final nav = Navigator.of(context);
    if (widget.firstRun) {
      widget.workspace.storage
          .writeString('migration_setup_done.json', '1')
          .then((_) => nav.pop());
    } else {
      nav.pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    return SlopGlassModal(
      tokens: t,
      maxWidth: 780,
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  widget.firstRun
                      ? 'Welcome to SlopNotes'
                      : 'Migrate your SlopNotes',
                  style: TextStyle(
                    color: t.text,
                    fontSize: 21,
                    fontWeight: FontWeight.w600,
                    fontFamily: t.serifFamily,
                  ),
                ),
              ),
              SlopOrbButton(
                tokens: t,
                icon: Icons.close,
                size: 32,
                onTap: _close,
                tooltip: 'Close migration',
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'Bring your notebooks, ink and printouts across. Nothing on the website is deleted.',
            style: TextStyle(color: t.textMuted, fontSize: 12.5),
          ),
          const SizedBox(height: 14),
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  _section(
                    t,
                    icon: Icons.cloud_sync,
                    title: '1 · Connect account',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Text(
                          'Sign in with Google on the website, then approve a short-lived pairing code or device code here.',
                          style: TextStyle(color: t.textMuted, fontSize: 12),
                        ),
                        const SizedBox(height: 8),
                        SlopGlassTextField(
                          tokens: t,
                          controller: _pairCtrl,
                          hintText: 'Pairing code from website',
                          maxLength: 8,
                          onSubmitted: (_) => _connectPairing(),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: <Widget>[
                            SlopGlassButton(
                              tokens: t,
                              label: 'Connect with code',
                              icon: Icons.link,
                              primary: true,
                              loading: _busy,
                              onPressed: _connectPairing,
                            ),
                            SlopGlassButton(
                              tokens: t,
                              label: 'Start device sign-in',
                              icon: Icons.devices,
                              onPressed: _startDeviceAuth,
                            ),
                          ],
                        ),
                        if (_deviceUserCode != null) ...<Widget>[
                          const SizedBox(height: 8),
                          SelectableText(
                            'Code: $_deviceUserCode\n${_deviceUrl ?? ''}',
                            style: TextStyle(color: t.accent, fontSize: 12),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  _section(
                    t,
                    icon: Icons.file_upload_outlined,
                    title: '2 · Import backup JSON',
                    child: SlopGlassButton(
                      tokens: t,
                      label: 'Choose website backup JSON',
                      icon: Icons.folder_open,
                      onPressed: _importFile,
                      expand: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  _section(
                    t,
                    icon: Icons.drive_folder_upload,
                    title: '3 · Import latest Drive backup',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: <Widget>[
                            SlopGlassButton(
                              tokens: t,
                              label: 'List Drive backups',
                              icon: Icons.refresh,
                              onPressed: _listDrive,
                            ),
                            SlopGlassButton(
                              tokens: t,
                              label: 'Import selected backup',
                              icon: Icons.download,
                              primary: true,
                              loading: _busy,
                              onPressed:
                                  _selectedBackup == null ? null : _importDriveBackup,
                            ),
                          ],
                        ),
                        if (_driveBackups.isNotEmpty) ...<Widget>[
                          const SizedBox(height: 8),
                          SizedBox(
                            height: 132,
                            child: ListView.builder(
                              itemCount: _driveBackups.length,
                              itemBuilder: (context, i) {
                                final b = _driveBackups[i];
                                final selected = b.id == _selectedBackup?.id;
                                return InkWell(
                                  borderRadius: BorderRadius.circular(999),
                                  onTap: () =>
                                      setState(() => _selectedBackup = b),
                                  child: Container(
                                    margin: const EdgeInsets.only(bottom: 6),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 8,
                                    ),
                                    decoration: BoxDecoration(
                                      color: selected
                                          ? t.accentSoft
                                          : t.surfaceSoft,
                                      borderRadius: BorderRadius.circular(999),
                                      border: Border.all(
                                        color: selected
                                            ? t.accent
                                            : t.glassBorder,
                                      ),
                                    ),
                                    child: Text(
                                      '${b.name} · ${b.notebookCount} notebooks · ${b.pageCount} pages · ${b.createdTime}',
                                      style: TextStyle(
                                        color: t.text,
                                        fontSize: 11.5,
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (_notice != null) ...<Widget>[
                    const SizedBox(height: 10),
                    Text(_notice!, style: TextStyle(color: t.accent, fontSize: 12)),
                  ],
                  if (_report != null) ...<Widget>[
                    const SizedBox(height: 10),
                    _reportView(t, _report!),
                  ],
                  const SizedBox(height: 10),
                  SlopGlassButton(
                    tokens: t,
                    label: 'Fetch missing files',
                    icon: Icons.cloud_download,
                    onPressed: _autoFetchMissing,
                    expand: true,
                  ),
                  const SizedBox(height: 12),
                  SlopGlassButton(
                    tokens: t,
                    label: widget.firstRun ? 'Start with SlopNotes' : 'Done',
                    onPressed: _close,
                    expand: true,
                    primary: true,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _section(
    SlopTokens t, {
    required IconData icon,
    required String title,
    required Widget child,
  }) {
    return SlopGlassSurface(
      tokens: t,
      padding: const EdgeInsets.all(14),
      borderRadius: 24,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 16, color: t.accent),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  color: t.text,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          child,
        ],
      ),
    );
  }

  Widget _reportView(SlopTokens t, MigrationReport report) {
    final rows = <List<String>>[
      const <String>['Entity', 'Source', 'Imported'],
      for (final entry in report.importedCounts.toMap().entries)
        <String>[
          entry.key,
          '${report.sourceCounts.toMap()[entry.key] ?? 0}',
          '${entry.value}',
        ],
    ];
    return SlopGlassSurface(
      tokens: t,
      padding: const EdgeInsets.all(12),
      borderRadius: 20,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Migration report · verified=${report.verified}',
            style: TextStyle(
              color: report.verified ? t.success : t.error,
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          for (final row in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(row[0], style: TextStyle(color: t.textMuted, fontSize: 11)),
                  ),
                  SizedBox(
                    width: 52,
                    child: Text(row[1], style: TextStyle(color: t.text, fontSize: 11)),
                  ),
                  SizedBox(
                    width: 52,
                    child: Text(row[2], style: TextStyle(color: t.text, fontSize: 11)),
                  ),
                ],
              ),
            ),
          for (final warning in report.warnings)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                warning,
                style: TextStyle(color: t.error, fontSize: 11),
              ),
            ),
        ],
      ),
    );
  }
}
