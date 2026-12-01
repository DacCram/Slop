import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:material_ui/material_ui.dart';

import '../build_info.dart';
import '../models/settings.dart';
import '../models/workspace.dart';
import '../services/office_conversion_service.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/migration_service.dart';
import '../sync/sync_engine.dart';
import 'migration_wizard.dart';
import '../theme/slop_theme.dart';
import '../utils/os_shortcuts.dart';

Future<void> showSettingsStudioDialog({
  required BuildContext context,
  required SlopTokens tokens,
  required SettingsStore settingsStore,
  WorkspaceStore? workspace,
  PreviewStore? previewStore,
  TodoStore? todoStore,
  SyncEngine? syncEngine,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _SettingsStudioDialog(
      settingsStore: settingsStore,
      workspace: workspace,
      previewStore: previewStore,
      todoStore: todoStore,
      syncEngine: syncEngine,
    ),
  );
}

class _SettingsStudioDialog extends StatefulWidget {
  const _SettingsStudioDialog({
    required this.settingsStore,
    this.workspace,
    this.previewStore,
    this.todoStore,
    this.syncEngine,
  });

  final SettingsStore settingsStore;
  final WorkspaceStore? workspace;
  final PreviewStore? previewStore;
  final TodoStore? todoStore;
  final SyncEngine? syncEngine;

  @override
  State<_SettingsStudioDialog> createState() => _SettingsStudioDialogState();
}

class _SettingsStudioDialogState extends State<_SettingsStudioDialog> {
  late TextEditingController _geminiKeyCtrl;
  late TextEditingController _slopcardsTokenCtrl;
  late TextEditingController _slopcardsUrlCtrl;
  late String _geminiModel;
  bool _savedToast = false;
  String? _migrationSummary;
  String? _syncNotice;
  String? _conversionNotice;
  List<ConversionJob> _conversionJobs = const <ConversionJob>[];

  @override
  void initState() {
    super.initState();
    _geminiKeyCtrl =
        TextEditingController(text: widget.settingsStore.geminiApiKey);
    _slopcardsTokenCtrl =
        TextEditingController(text: widget.settingsStore.slopcardsToken);
    _slopcardsUrlCtrl = TextEditingController(
      text: widget.settingsStore.settings.slopcardsApiUrl,
    );
    _geminiModel = widget.settingsStore.settings.geminiModel;
    _loadConversionQueue();
  }

  OfficeConversionService? get _converter {
    final ws = widget.workspace;
    if (ws == null) return null;
    return OfficeConversionService(
      storage: ws.storage,
      workerOrigin: widget.settingsStore.settings.syncApiUrl,
      authToken: widget.settingsStore.notesAuthToken,
    );
  }

  Future<void> _loadConversionQueue() async {
    final converter = _converter;
    if (converter == null) return;
    final jobs = await converter.loadQueue();
    if (!mounted) return;
    setState(() {
      _conversionJobs = jobs;
      _conversionNotice = jobs.isEmpty
          ? null
          : '${jobs.length} Office conversion(s) queued. Local render is a fallback preview only.';
    });
  }

  Future<void> _retryConversions() async {
    final converter = _converter;
    if (converter == null || _conversionJobs.isEmpty) return;
    var ok = 0;
    var failed = 0;
    final remaining = <ConversionJob>[];
    for (final job in _conversionJobs) {
      final res = await converter.retry(job);
      if (res.isServerPdf) {
        ok++;
        final page = widget.workspace?.pageById(job.pageId);
        if (page != null && res.canonicalPath != null) {
          final printouts = <PagePrintout>[
            for (final pr in page.printouts)
              pr.id == job.printoutId
                  ? pr.copyWith(
                      storedPath: res.canonicalPath,
                      storageKey: res.canonicalPath,
                      canonicalPdfBlobId: res.canonicalBlobId,
                      pageCount: res.pageCount,
                      pageSizes: res.pageSizes,
                      webMeta: res.printoutMeta,
                    )
                  : pr,
          ];
          await widget.workspace!.updatePageMeta(
            job.pageId,
            (current) => current.copyWith(printouts: printouts),
          );
        }
        await converter.remove(job.pageId, job.printoutId);
      } else {
        failed++;
        remaining.add(job.copyWith(attempts: job.attempts + 1, lastError: res.error));
      }
    }
    if (!mounted) return;
    setState(() {
      _conversionJobs = remaining;
      _conversionNotice = 'Converted $ok; $failed still queued for retry.';
    });
  }

  @override
  void dispose() {
    _geminiKeyCtrl.dispose();
    _slopcardsTokenCtrl.dispose();
    _slopcardsUrlCtrl.dispose();
    super.dispose();
  }

  Future<void> _importBackupJson() async {
    final ws = widget.workspace;
    if (ws == null) return;
    const jsonGroup = XTypeGroup(
      label: 'SlopNotes Backup JSON',
      extensions: <String>['json'],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[jsonGroup]);
    if (file == null) return;
    try {
      final bytes = await file.readAsBytes();
      final raw = utf8.decode(bytes);
      final report = await MigrationService.importWebBackupJson(
        rawJson: raw,
        workspace: ws,
        previewStore: widget.previewStore,
        todoStore: widget.todoStore,
        settingsStore: widget.settingsStore,
        dirtyPageIds: widget.syncEngine?.dirtyPageIds ?? const <String>{},
      );
      if (!mounted) return;
      final c = report.importedCounts;
      setState(() {
        _migrationSummary =
            'Imported ${c.notebooks} notebooks · ${c.sections} sections · ${c.pages} pages · ${c.strokes} strokes · ${c.printouts} printouts '
            '(verified=${report.verified}, conflicts=${report.conflictsCreated}, missing blobs=${report.missingBlobIds.length})';
      });
      await _fetchMissing();
    } catch (e) {
      if (!mounted) return;
      setState(() => _migrationSummary = 'Import failed: $e');
    }
  }

  Future<void> _openMigration() async {
    final ws = widget.workspace;
    final engine = widget.syncEngine;
    if (ws == null || engine == null) return;
    await showMigrationWizard(
      context: context,
      tokens: SlopTokens.resolve(
        surfaceMode: widget.settingsStore.settings.surfaceMode,
        shadeIndex: widget.settingsStore.settings.shadeIndex,
        themePreset: widget.settingsStore.settings.themePreset,
        fontMode: widget.settingsStore.settings.fontMode,
      ),
      workspace: ws,
      settingsStore: widget.settingsStore,
      syncEngine: engine,
      previewStore: widget.previewStore,
      todoStore: widget.todoStore,
    );
  }

  Future<void> _fetchMissing() async {
    final ws = widget.workspace;
    if (ws == null) return;
    final token = widget.settingsStore.notesAuthToken.trim();
    if (token.isEmpty) {
      if (mounted) setState(() => _syncNotice = 'Connect an account first.');
      return;
    }
    final res = await MigrationService.fetchMissingPrintoutBlobs(
      workspace: ws,
      workerOrigin: widget.settingsStore.settings.syncApiUrl,
      authToken: token,
    );
    if (!mounted) return;
    setState(() {
      _syncNotice = res.stillMissing.isEmpty
          ? 'Fetched ${res.fetched} missing file(s).'
          : 'Fetched ${res.fetched}; ${res.stillMissing.length} still missing.';
    });
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.settingsStore,
      builder: (context, _) {
        final s = widget.settingsStore.settings;
        final tokens = SlopTokens.resolve(
          surfaceMode: s.surfaceMode,
          shadeIndex: s.shadeIndex,
          themePreset: s.themePreset,
          fontMode: s.fontMode,
        );
        final shortcuts = OsShortcuts.detect();
        final media = MediaQuery.of(context).size;
        final isWide = media.width >= 760;

        final activeModeInfo = kSurfaceModes.firstWhere(
          (m) => m.mode ==
              (s.surfaceMode == SlopSurfaceMode.system
                  ? SlopSurfaceMode.fuchsia
                  : s.surfaceMode),
          orElse: () => kSurfaceModes.first,
        );

        return Dialog(
          backgroundColor: Colors.transparent,
          insetPadding: EdgeInsets.symmetric(
            horizontal: isWide ? 36 : 14,
            vertical: 24,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 960, maxHeight: 720),
            child: SlopGlassCard(
              tokens: tokens,
              strong: true,
              borderRadius: 24,
              padding: const EdgeInsets.all(22),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Text(
                        'Settings & Studio',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          fontFamily: tokens.serifFamily,
                        ),
                      ),
                      const Spacer(),
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.close,
                        size: 34,
                        onTap: () => Navigator.of(context).pop(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Expanded(
                    child: SingleChildScrollView(
                      child: isWide
                          ? Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Expanded(
                                  flex: 11,
                                  child: _buildLeftColumn(tokens, s, shortcuts),
                                ),
                                const SizedBox(width: 20),
                                Expanded(
                                  flex: 10,
                                  child: _buildRightColumn(
                                    tokens,
                                    s,
                                    activeModeInfo,
                                  ),
                                ),
                              ],
                            )
                          : Column(
                              children: <Widget>[
                                _buildRightColumn(tokens, s, activeModeInfo),
                                const SizedBox(height: 18),
                                _buildLeftColumn(tokens, s, shortcuts),
                              ],
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildLeftColumn(
    SlopTokens tokens,
    SlopSettings s,
    OsShortcuts shortcuts,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _sectionCard(
          tokens,
          title: 'CLOUD SYNC & GOOGLE DRIVE BACKUPS',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: tokens.success,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    'Local-First Core Active · Auto-saved',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Notebooks, printouts and vector ink are stored atomically on device. Cloud sync, Google sign-in, Drive backups and missing-file recovery are available in the migration wizard.',
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: <Widget>[
                  _infoBadge(tokens, 'Storage Mode', 'Local Atomic'),
                  _infoBadge(tokens, 'App Version', kAppVersion),
                  _infoBadge(
                    tokens,
                    'Build',
                    kBuildSha.isEmpty
                        ? kBuildNumber
                        : kBuildSha.substring(0, kBuildSha.length > 7 ? 7 : kBuildSha.length),
                  ),
                ],
              ),
              if (widget.syncEngine != null) ...<Widget>[
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: <Widget>[
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Migrate / Connect',
                      icon: Icons.cloud_sync,
                      primary: true,
                      onPressed: _openMigration,
                    ),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Sync Now',
                      icon: Icons.sync,
                      onPressed: () async {
                        final ok =
                            await widget.syncEngine!.syncNow(forcePull: true);
                        if (mounted) {
                          setState(() {
                            _syncNotice = ok
                                ? 'Synced'
                                : (widget.syncEngine!.status.lastError ??
                                    'Sync failed');
                          });
                        }
                      },
                    ),
                    if (widget.workspace != null)
                      SlopGlassButton(
                        tokens: tokens,
                        label: 'Import Web Backup',
                        icon: Icons.file_upload_outlined,
                        onPressed: _importBackupJson,
                      ),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Fetch missing files',
                      icon: Icons.cloud_download,
                      onPressed: _fetchMissing,
                    ),
                    SlopGlassButton(
                      tokens: tokens,
                      label: _conversionJobs.isEmpty
                          ? 'Conversion queue (0)'
                          : 'Retry conversions (${_conversionJobs.length})',
                      icon: Icons.transform,
                      onPressed: _retryConversions,
                    ),
                  ],
                ),
                if (_conversionNotice != null) ...<Widget>[
                  const SizedBox(height: 6),
                  Text(
                    _conversionNotice!,
                    style: TextStyle(color: tokens.accent, fontSize: 11.5),
                  ),
                ],
                if (_syncNotice != null) ...<Widget>[
                  const SizedBox(height: 6),
                  Text(
                    _syncNotice!,
                    style: TextStyle(color: tokens.textMuted, fontSize: 11.5),
                  ),
                ],
                if (_migrationSummary != null) ...<Widget>[
                  const SizedBox(height: 6),
                  Text(
                    _migrationSummary!,
                    style: TextStyle(color: tokens.accent, fontSize: 11.5),
                  ),
                ],
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'AI & SLOPCARDS INTEGRATIONS',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              DropdownButtonFormField<String>(
                initialValue: _geminiModel,
                dropdownColor: tokens.glassStrong,
                style: TextStyle(color: tokens.text, fontSize: 13),
                decoration: _inputDecoration(tokens, 'Gemini Model'),
                items: const <DropdownMenuItem<String>>[
                  DropdownMenuItem(
                    value: 'gemini-2.5-flash',
                    child: Text('Gemini 2.5 Flash'),
                  ),
                  DropdownMenuItem(
                    value: 'gemini-2.5-pro',
                    child: Text('Gemini 2.5 Pro'),
                  ),
                ],
                onChanged: (val) {
                  if (val != null) setState(() => _geminiModel = val);
                },
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _geminiKeyCtrl,
                obscureText: true,
                style: TextStyle(color: tokens.text, fontSize: 13),
                decoration: _inputDecoration(tokens, 'Gemini API Key'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _slopcardsTokenCtrl,
                obscureText: true,
                style: TextStyle(color: tokens.text, fontSize: 13),
                decoration: _inputDecoration(tokens, 'Slopcards Tasks Token'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _slopcardsUrlCtrl,
                style: TextStyle(color: tokens.text, fontSize: 13),
                decoration: _inputDecoration(
                  tokens,
                  'Slopcards Tasks Endpoint (optional)',
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: <Widget>[
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: tokens.accent,
                      foregroundColor: tokens.accentFg,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    onPressed: () async {
                      await widget.settingsStore.update(
                        s.copyWith(
                          geminiModel: _geminiModel,
                          slopcardsApiUrl: _slopcardsUrlCtrl.text.trim(),
                        ),
                      );
                      await widget.settingsStore.updateSecrets(
                        geminiApiKey: _geminiKeyCtrl.text,
                        slopcardsToken: _slopcardsTokenCtrl.text,
                      );
                      if (mounted) {
                        setState(() => _savedToast = true);
                      }
                    },
                    child: const Text('Save Settings'),
                  ),
                  if (_savedToast) ...<Widget>[
                    const SizedBox(width: 10),
                    Text(
                      'Saved locally',
                      style: TextStyle(
                        color: tokens.success,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'KEYBOARD SHORTCUTS',
          child: Column(
            children: <Widget>[
              for (final entry in shortcuts.entries)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          entry.label,
                          style: TextStyle(color: tokens.textMuted, fontSize: 12),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.surfaceRaised,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: tokens.glassBorder),
                        ),
                        child: Text(
                          entry.keys,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildRightColumn(
    SlopTokens tokens,
    SlopSettings s,
    SlopSurfaceModeInfo activeModeInfo,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _sectionCard(
          tokens,
          title: 'SURFACE MODE',
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              _surfaceChip(
                tokens,
                label: 'Auto',
                swatch: null,
                selected: s.surfaceMode == SlopSurfaceMode.system,
                onTap: () => widget.settingsStore.update(
                  s.copyWith(surfaceMode: SlopSurfaceMode.system),
                ),
              ),
              for (final m in kSurfaceModes)
                _surfaceChip(
                  tokens,
                  label: m.label,
                  swatch: m.shades[m.defaultShadeIndex].color,
                  selected: s.surfaceMode == m.mode,
                  onTap: () => widget.settingsStore.update(
                    s.copyWith(
                      surfaceMode: m.mode,
                      shadeIndex: m.defaultShadeIndex,
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'INTENSITY SHADE',
          child: Column(
            children: <Widget>[
              for (var i = 0; i < activeModeInfo.shades.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => widget.settingsStore.update(
                      s.copyWith(shadeIndex: i),
                    ),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: s.shadeIndex == i
                            ? tokens.accentSoft
                            : tokens.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: s.shadeIndex == i
                              ? tokens.accent
                              : tokens.glassBorder,
                        ),
                      ),
                      child: Row(
                        children: <Widget>[
                          Container(
                            width: 18,
                            height: 18,
                            decoration: BoxDecoration(
                              color: activeModeInfo.shades[i].color,
                              shape: BoxShape.circle,
                              border: Border.all(color: tokens.glassBorderStrong),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              activeModeInfo.shades[i].label,
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                          Text(
                            activeModeInfo.shades[i].hex,
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'THEME COLOUR',
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final p in kThemePresets)
                InkWell(
                  borderRadius: BorderRadius.circular(999),
                  onTap: () => widget.settingsStore.update(
                    s.copyWith(themePreset: p.preset),
                  ),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: s.themePreset == p.preset
                          ? tokens.accentSoft
                          : tokens.surface,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(
                        color: s.themePreset == p.preset
                            ? tokens.accent
                            : tokens.glassBorder,
                      ),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            color: p.accentColor,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          p.name,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'TYPOGRAPHY',
          child: GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio: 2.4,
            children: <Widget>[
              for (final f in kFontModes)
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => widget.settingsStore.update(
                    s.copyWith(fontMode: f.mode),
                  ),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: s.fontMode == f.mode
                          ? tokens.accentSoft
                          : tokens.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: s.fontMode == f.mode
                            ? tokens.accent
                            : tokens.glassBorder,
                      ),
                    ),
                    child: Row(
                      children: <Widget>[
                        Text(
                          f.sample,
                          style: TextStyle(
                            color: tokens.accent,
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                f.label,
                                style: TextStyle(
                                  color: tokens.text,
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                f.subtitle,
                                style: TextStyle(
                                  color: tokens.textSubtle,
                                  fontSize: 10,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          title: 'INK & STUDIO',
          child: Column(
            children: <Widget>[
              _studioSwitch(
                tokens,
                label: 'Auto-fade toolbar while writing',
                value: s.autoFadeChromeEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(autoFadeChromeEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Pencil hover preview',
                value: s.pencilHoverPreviewEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(pencilHoverPreviewEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Straighten held highlights',
                value: s.highlighterStraightenEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(highlighterStraightenEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Handwriting cleanup',
                value: s.handwritingCleanupEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(handwritingCleanupEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Snap held shapes',
                value: s.shapeSnapEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(shapeSnapEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Scribble to erase',
                value: s.scribbleEraseEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(scribbleEraseEnabled: v),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Allow finger drawing',
                value: s.fingerDrawingEnabled,
                onChanged: (v) => widget.settingsStore.update(
                  s.copyWith(fingerDrawingEnabled: v),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _studioSwitch(
    SlopTokens tokens, {
    required String label,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              label,
              style: TextStyle(color: tokens.text, fontSize: 12.5),
            ),
          ),
          Switch.adaptive(
            value: value,
            activeTrackColor: tokens.accent,
            onChanged: onChanged,
          ),
        ],
      ),
    );
  }

  Widget _sectionCard(
    SlopTokens tokens, {
    required String title,
    required Widget child,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: tokens.surface.withValues(alpha: 0.72),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: tokens.glassBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            title,
            style: TextStyle(
              color: tokens.textSubtle,
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              letterSpacing: 1.1,
            ),
          ),
          const SizedBox(height: 10),
          child,
        ],
      ),
    );
  }

  Widget _surfaceChip(
    SlopTokens tokens, {
    required String label,
    required Color? swatch,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        width: 82,
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? tokens.accentSoft : tokens.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? tokens.accent : tokens.glassBorder,
          ),
        ),
        child: Column(
          children: <Widget>[
            Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                color: swatch ?? tokens.bg,
                shape: BoxShape.circle,
                border: Border.all(color: tokens.glassBorder),
              ),
              child: swatch == null
                  ? Icon(Icons.brightness_auto, size: 13, color: tokens.text)
                  : null,
            ),
            const SizedBox(height: 4),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: tokens.text,
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _infoBadge(SlopTokens tokens, String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: tokens.surfaceRaised,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: tokens.glassBorder),
      ),
      child: Text(
        '$label: $value',
        style: TextStyle(color: tokens.textMuted, fontSize: 11),
      ),
    );
  }

  InputDecoration _inputDecoration(SlopTokens tokens, String label) {
    return InputDecoration(
      labelText: label,
      labelStyle: TextStyle(color: tokens.textSubtle, fontSize: 12),
      filled: true,
      fillColor: tokens.surfaceRaised,
      isDense: true,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(color: tokens.glassBorder),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: BorderSide(color: tokens.glassBorder),
      ),
    );
  }
}
