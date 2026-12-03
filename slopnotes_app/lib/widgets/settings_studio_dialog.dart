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
import '../theme/slop_theme.dart';
import 'glass/glass.dart';
import '../utils/os_shortcuts.dart';
import 'migration_wizard.dart';
import 'notes_theme_picker.dart';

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
  static const List<({String id, String label})> _geminiModels =
      <({String id, String label})>[
    (id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite (Latest)'),
    (id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash'),
    (id: 'gemini-flash-latest', label: 'Gemini Flash (Latest)'),
    (id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash'),
    (id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro'),
  ];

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
    final storedModel = widget.settingsStore.settings.geminiModel;
    _geminiModel = _geminiModels.any((m) => m.id == storedModel)
        ? storedModel
        : 'gemini-flash-lite-latest';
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
        remaining.add(
          job.copyWith(attempts: job.attempts + 1, lastError: res.error),
        );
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
    final s = widget.settingsStore.settings;
    final brightness =
        MediaQuery.maybePlatformBrightnessOf(context) ?? Brightness.light;
    await showMigrationWizard(
      context: context,
      tokens: SlopTokens.resolve(
        surfaceMode: s.surfaceMode,
        shadeIndex: s.effectiveShadeFor(s.surfaceMode),
        themePreset: s.themePreset,
        fontMode: s.fontMode,
        platformBrightness: brightness,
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
    final brightness =
        MediaQuery.maybePlatformBrightnessOf(context) ?? Brightness.light;
    return AnimatedBuilder(
      animation: widget.settingsStore,
      builder: (context, _) {
        final s = widget.settingsStore.settings;
        final tokens = SlopTokens.resolve(
          surfaceMode: s.surfaceMode,
          shadeIndex: s.effectiveShadeFor(s.surfaceMode),
          themePreset: s.themePreset,
          fontMode: s.fontMode,
          platformBrightness: brightness,
        );
        final shortcuts = OsShortcuts.detect();
        final media = MediaQuery.of(context).size;
        final isWide = media.width >= 760;

        return Dialog(
          backgroundColor: Colors.transparent,
          elevation: 0,
          insetPadding: EdgeInsets.symmetric(
            horizontal: isWide ? 32 : 12,
            vertical: 22,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 980, maxHeight: 760),
            child: GlassSheet(
              tokens: tokens,
              radius: 32,
              padding: EdgeInsets.fromLTRB(isWide ? 24 : 16, 20, isWide ? 24 : 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Container(
                        width: GlassMetrics.orbMedium,
                        height: GlassMetrics.orbMedium,
                        decoration: BoxDecoration(
                          color: tokens.accentSoft,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.tune_rounded,
                          size: 20,
                          color: tokens.accent,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'Settings & studio',
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 26,
                            fontWeight: FontWeight.w500,
                            fontFamily: tokens.serifFamily,
                          ),
                        ),
                      ),
                      GlassOrb(
                        tokens: tokens,
                        icon: Icons.close_rounded,
                        tooltip: 'Close',
                        size: GlassMetrics.orbMedium,
                        onPressed: () => Navigator.of(context).pop(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Expanded(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.only(bottom: 20),
                      child: isWide
                          ? Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Expanded(
                                  flex: 11,
                                  child: _buildLeftColumn(tokens, s, shortcuts),
                                ),
                                const SizedBox(width: 16),
                                Expanded(
                                  flex: 10,
                                  child: _buildRightColumn(tokens, s),
                                ),
                              ],
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                _buildRightColumn(tokens, s),
                                const SizedBox(height: 14),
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

  Future<void> _pickGeminiModel(BuildContext anchorContext, SlopTokens tokens) async {
    final picked = await GlassPopover.show<String>(
      context: anchorContext,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorContext),
      width: GlassPopover.rectOf(anchorContext).width.clamp(220.0, 360.0),
      padding: const EdgeInsets.all(6),
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (final m in _geminiModels)
            _OptionRow(
              tokens: tokens,
              label: m.label,
              selected: m.id == _geminiModel,
              onPressed: () => Navigator.of(ctx).pop(m.id),
            ),
        ],
      ),
    );
    if (picked != null && mounted) setState(() => _geminiModel = picked);
  }

  Widget _buildLeftColumn(
    SlopTokens tokens,
    SlopSettings s,
    OsShortcuts shortcuts,
  ) {
    final isAuthenticated = widget.settingsStore.notesAuthToken.trim().isNotEmpty;
    final syncStateLabel = widget.syncEngine?.status.state.name ?? 'offline';
    final geminiLabel = _geminiModels
        .firstWhere(
          (m) => m.id == _geminiModel,
          orElse: () => _geminiModels.first,
        )
        .label;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _sectionCard(
          tokens,
          icon: Icons.cloud_sync_outlined,
          title: 'Cloud sync and Google Drive backups',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Container(
                padding: const EdgeInsets.fromLTRB(10, 6, 14, 6),
                decoration: BoxDecoration(
                  color: (isAuthenticated ? tokens.success : tokens.accent)
                      .withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: isAuthenticated ? tokens.success : tokens.accent,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        isAuthenticated
                            ? 'Connected, cloud sync on'
                            : 'Local-first, auto-saved on this device',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Text(
                'Syncs notebooks, strokes, and PDFs across PC, iPad, and phone, and supports daily Google Drive backups plus local JSON restore.',
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12.5,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: tokens.surfaceSoft,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Column(
                  children: <Widget>[
                    _metaRow(
                      tokens,
                      'Storage mode',
                      'Local-first ($syncStateLabel)',
                    ),
                    const SizedBox(height: 4),
                    _metaRow(tokens, 'App version', 'v$kAppVersion'),
                    const SizedBox(height: 4),
                    _metaRow(
                      tokens,
                      'Build',
                      kBuildSha.isEmpty
                          ? kBuildNumber
                          : kBuildSha.substring(
                              0,
                              kBuildSha.length > 7 ? 7 : kBuildSha.length,
                            ),
                    ),
                  ],
                ),
              ),
              if (widget.syncEngine != null) ...<Widget>[
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: <Widget>[
                    GlassCapsule(
                      tokens: tokens,
                      label: isAuthenticated
                          ? 'Account and Drive backups'
                          : 'Migrate or connect',
                      icon: Icons.cloud_sync_outlined,
                      variant: GlassCapsuleVariant.primary,
                      height: 38,
                      fontSize: 12.5,
                      onPressed: _openMigration,
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Sync now',
                      icon: Icons.sync_rounded,
                      height: 38,
                      fontSize: 12.5,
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
                      GlassCapsule(
                        tokens: tokens,
                        label: 'Import web backup',
                        icon: Icons.file_upload_outlined,
                        height: 38,
                        fontSize: 12.5,
                        onPressed: _importBackupJson,
                      ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Fetch missing files',
                      icon: Icons.cloud_download_outlined,
                      height: 38,
                      fontSize: 12.5,
                      onPressed: _fetchMissing,
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: _conversionJobs.isEmpty
                          ? 'Conversion queue (0)'
                          : 'Retry conversions (${_conversionJobs.length})',
                      icon: Icons.transform_rounded,
                      height: 38,
                      fontSize: 12.5,
                      onPressed: _retryConversions,
                    ),
                  ],
                ),
                if (_conversionNotice != null) ...<Widget>[
                  const SizedBox(height: 8),
                  _notice(tokens, _conversionNotice!, tokens.accent),
                ],
                if (_syncNotice != null) ...<Widget>[
                  const SizedBox(height: 8),
                  _notice(tokens, _syncNotice!, tokens.textMuted),
                ],
                if (_migrationSummary != null) ...<Widget>[
                  const SizedBox(height: 8),
                  _notice(tokens, _migrationSummary!, tokens.accent),
                ],
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          icon: Icons.auto_awesome_outlined,
          title: 'AI and SlopCards integrations',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _fieldLabel(tokens, 'Gemini model'),
              const SizedBox(height: 6),
              Builder(
                builder: (anchorCtx) => GlassCapsule(
                  tokens: tokens,
                  label: geminiLabel,
                  icon: Icons.auto_awesome_rounded,
                  iconColor: tokens.accent,
                  trailingIcon: Icons.expand_more_rounded,
                  expand: true,
                  height: 44,
                  tooltip: 'Choose Gemini model',
                  onPressed: () => _pickGeminiModel(anchorCtx, tokens),
                ),
              ),
              const SizedBox(height: 12),
              _fieldLabel(tokens, 'Google Gemini API key (OCR, maths, flashcards)'),
              const SizedBox(height: 6),
              SlopGlassTextField(
                tokens: tokens,
                controller: _geminiKeyCtrl,
                obscureText: true,
                hintText: 'Paste your Gemini API key',
              ),
              const SizedBox(height: 12),
              _fieldLabel(tokens, 'SlopCards tasks import token (optional)'),
              const SizedBox(height: 6),
              SlopGlassTextField(
                tokens: tokens,
                controller: _slopcardsTokenCtrl,
                obscureText: true,
                hintText: 'Token',
              ),
              const SizedBox(height: 12),
              _fieldLabel(tokens, 'SlopCards tasks endpoint (optional)'),
              const SizedBox(height: 6),
              SlopGlassTextField(
                tokens: tokens,
                controller: _slopcardsUrlCtrl,
                hintText: 'https://',
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 10,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  GlassCapsule(
                    tokens: tokens,
                    label: 'Save settings',
                    icon: Icons.check_rounded,
                    variant: GlassCapsuleVariant.primary,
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
                  ),
                  if (_savedToast)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Icon(
                          Icons.check_circle_rounded,
                          size: 16,
                          color: tokens.success,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          'Saved locally',
                          style: TextStyle(
                            color: tokens.success,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          icon: Icons.keyboard_outlined,
          title: 'Keyboard shortcuts',
          subtitle: shortcuts.isApple ? 'Mac and iPad' : 'Windows and Linux',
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
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 12.5,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.paper,
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: tokens.glassBorderStrong),
                        ),
                        child: Text(
                          entry.keys,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 11,
                            fontFamily: tokens.monoFontFamily,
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

  Widget _notice(SlopTokens tokens, String text, Color color) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 4),
      child: Text(text, style: TextStyle(color: color, fontSize: 12)),
    );
  }

  Widget _fieldLabel(SlopTokens tokens, String text) {
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: Text(
        text,
        style: TextStyle(
          color: tokens.textMuted,
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  Widget _metaRow(SlopTokens tokens, String label, String value) {
    return Row(
      children: <Widget>[
        Expanded(
          child: Text(
            label,
            style: TextStyle(color: tokens.textMuted, fontSize: 12),
          ),
        ),
        const SizedBox(width: 8),
        Flexible(
          child: Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.right,
            style: TextStyle(
              color: tokens.text,
              fontSize: 12,
              fontFamily: tokens.monoFontFamily,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildRightColumn(SlopTokens tokens, SlopSettings s) {
    void update(SlopSettings next) => widget.settingsStore.update(next);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _sectionCard(
          tokens,
          child: NotesThemePanel(
            settings: s,
            tokens: tokens,
            compact: true,
            onChanged: update,
          ),
        ),
        const SizedBox(height: 14),
        _sectionCard(
          tokens,
          icon: Icons.draw_outlined,
          title: 'Ink and studio',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      'Tool rail side',
                      style: TextStyle(color: tokens.text, fontSize: 13),
                    ),
                  ),
                  BeadSelector<ToolRailSide>(
                    tokens: tokens,
                    trackStyle: BeadTrackStyle.inset,
                    thickness: 36,
                    fontSize: 12.5,
                    selected: s.toolRailSide,
                    onSelected: (side) =>
                        update(s.copyWith(toolRailSide: side)),
                    options: const <BeadOption<ToolRailSide>>[
                      BeadOption<ToolRailSide>(
                        value: ToolRailSide.left,
                        label: 'Left',
                        tooltip: 'Tool rail on the left',
                        key: ValueKey<String>('settings-tool-rail-left'),
                      ),
                      BeadOption<ToolRailSide>(
                        value: ToolRailSide.right,
                        label: 'Right',
                        tooltip: 'Tool rail on the right',
                        key: ValueKey<String>('settings-tool-rail-right'),
                      ),
                    ],
                  ),
                ],
              ),
              Padding(
                padding: const EdgeInsets.only(top: 2, bottom: 6, right: 4),
                child: Text(
                  'Put the tools under your non-writing hand.',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                ),
              ),
              _studioSwitch(
                tokens,
                label: 'Auto-fade toolbar while writing',
                value: s.autoFadeChromeEnabled,
                onChanged: (v) => update(s.copyWith(autoFadeChromeEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Pencil hover preview',
                value: s.pencilHoverPreviewEnabled,
                onChanged: (v) =>
                    update(s.copyWith(pencilHoverPreviewEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Straighten held highlights',
                value: s.highlighterStraightenEnabled,
                onChanged: (v) =>
                    update(s.copyWith(highlighterStraightenEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Handwriting cleanup',
                value: s.handwritingCleanupEnabled,
                onChanged: (v) =>
                    update(s.copyWith(handwritingCleanupEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Snap held shapes',
                value: s.shapeSnapEnabled,
                onChanged: (v) => update(s.copyWith(shapeSnapEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Scribble to erase',
                value: s.scribbleEraseEnabled,
                onChanged: (v) => update(s.copyWith(scribbleEraseEnabled: v)),
              ),
              _studioSwitch(
                tokens,
                label: 'Allow finger drawing',
                value: s.fingerDrawingEnabled,
                onChanged: (v) => update(s.copyWith(fingerDrawingEnabled: v)),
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
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 1),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Text(
                label,
                style: TextStyle(color: tokens.text, fontSize: 13),
              ),
            ),
            Switch.adaptive(
              value: value,
              activeTrackColor: tokens.accent,
              activeThumbColor: tokens.accentFg,
              inactiveTrackColor: tokens.surfaceSoft,
              inactiveThumbColor: tokens.paper,
              trackOutlineColor: WidgetStatePropertyAll<Color>(
                tokens.glassBorderStrong,
              ),
              onChanged: onChanged,
            ),
          ],
        ),
      ),
    );
  }

  /// Inset glass group inside the settings sheet. Optional header: a small
  /// circular icon, a sentence-case title and a muted subtitle.
  Widget _sectionCard(
    SlopTokens tokens, {
    IconData? icon,
    String? title,
    String? subtitle,
    required Widget child,
  }) {
    return GlassSurface(
      tokens: tokens,
      blur: false,
      shadow: false,
      radius: 26,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (title != null) ...<Widget>[
            Row(
              children: <Widget>[
                if (icon != null) ...<Widget>[
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: tokens.accentSoft,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(icon, size: 16, color: tokens.accent),
                  ),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      children: <InlineSpan>[
                        TextSpan(
                          text: title,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        if (subtitle != null)
                          TextSpan(
                            text: '  $subtitle',
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
          ],
          child,
        ],
      ),
    );
  }
}

/// One option row in a glass popover menu.
class _OptionRow extends StatelessWidget {
  const _OptionRow({
    required this.tokens,
    required this.label,
    required this.selected,
    required this.onPressed,
  });

  final SlopTokens tokens;
  final String label;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) => Container(
        constraints: const BoxConstraints(minHeight: 40),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: selected
              ? tokens.accentSoft
              : (state.hovered || state.focused
                  ? tokens.surfaceSoftHover
                  : Colors.transparent),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  color: selected ? tokens.accent : tokens.text,
                  fontSize: 13,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
            ),
            if (selected)
              Icon(Icons.check_rounded, size: 16, color: tokens.accent),
          ],
        ),
      ),
    );
  }
}
