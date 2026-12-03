import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:crypto/crypto.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../docs/document_importer.dart';
import '../docs/outline_extractor.dart';
import '../build_info.dart';
import '../models/ink.dart';
import '../models/settings.dart';
import '../models/workspace.dart';
import '../services/notes_export_service.dart';
import '../services/pdf_exporter.dart';
import '../services/pointer_env.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/sync_engine.dart';
import '../sync/web_schema_mapper.dart';
import '../theme/slop_theme.dart';
import '../utils/os_shortcuts.dart';
import '../widgets/canvas_ruler.dart';
import '../widgets/contents_drawer.dart';
import '../widgets/continuous_canvas.dart';
import '../widgets/editor_creative_dock.dart';
import '../widgets/editor_search_bar.dart';
import '../widgets/immersive_reader_view.dart';
import '../widgets/notes_theme_picker.dart';
import '../widgets/rich_inserts_layer.dart';
import '../widgets/web_clipper_modal.dart';
import '../widgets/settings_studio_dialog.dart';
import '../widgets/share_pdf_popover.dart';
import '../widgets/template_tray.dart';
import '../widgets/todo_overlay.dart';

enum _EditorPopover {
  none,
  notebook,
  section,
  page,
  addMenu,
  viewMenu,
  moreMenu,
}

class EditorScreen extends StatefulWidget {
  const EditorScreen({
    super.key,
    required this.tokens,
    required this.pageId,
    required this.workspace,
    required this.settingsStore,
    required this.previewStore,
    required this.todoStore,
    required this.onSelectPage,
    required this.onBackDashboard,
    this.onRequestMissingBlob,
    this.syncEngine,
  });

  final SlopTokens tokens;
  final String pageId;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final PreviewStore previewStore;
  final TodoStore todoStore;
  final ValueChanged<NotePage> onSelectPage;
  final VoidCallback onBackDashboard;
  final Future<Uint8List?> Function(PagePrintout printout)? onRequestMissingBlob;
  final SyncEngine? syncEngine;

  @override
  State<EditorScreen> createState() => _EditorScreenState();
}

class _EditorScreenState extends State<EditorScreen> {
  final ContinuousCanvasController _canvasCtrl = ContinuousCanvasController();
  final FocusNode _shortcutFocus = FocusNode();
  PagePayload? _payload;
  bool _loading = true;
  String? _loadError;
  int _loadGeneration = 0;

  // Website `defaultTool()`: pen on touch tablets/phones, pan (Hand) on
  // desktop pointers.
  InkTool _activeTool = isCoarsePointerDevice() ? InkTool.pen : InkTool.pan;
  final VectorShapeKind _activeShapeKind = VectorShapeKind.rect;
  RulerState _ruler = const RulerState();
  String? _activeTextBoxId;

  bool _sidebarOpen = false;
  bool _sidebarPinned = false;
  bool _contentsOpen = false;
  bool _contentsPinned = false;
  bool _fullscreen = false;
  bool _readingMode = false;
  ({double y, String label})? _jumpBack;
  Timer? _jumpBackTimer;
  bool _goToOpen = false;
  int _dockCloseSignal = 0;
  _EditorPopover _openPopover = _EditorPopover.none;

  List<SearchHighlightRect> _searchHighlights = const <SearchHighlightRect>[];
  int _activeSearchHighlightIndex = -1;
  bool _narrowSearchOpen = false;
  bool _scrolledDown = false;
  SharePdfState _sharePdfState = SharePdfState.idle;
  Uint8List? _preparedPdfBytes;

  Timer? _previewCaptureTimer;

  @override
  void initState() {
    super.initState();
    // Website: the overview drawer starts open only when pinned (persisted).
    _sidebarPinned = widget.settingsStore.settings.overviewPinned;
    _sidebarOpen = _sidebarPinned;
    _payload = widget.workspace.peekCachedPayload(widget.pageId);
    _loading = _payload == null;
    if (_loading) {
      unawaited(_loadCurrentPage(setLoadingState: false));
    }
  }

  @override
  void didUpdateWidget(covariant EditorScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.pageId != widget.pageId) {
      // The editor stays mounted across page switches (website EditorView);
      // only page-scoped state resets.
      _searchHighlights = const <SearchHighlightRect>[];
      _activeSearchHighlightIndex = -1;
      _jumpBack = null;
      _jumpBackTimer?.cancel();
      _goToOpen = false;
      _activeTextBoxId = null;
      _openPopover = _EditorPopover.none;
      _captureAndSavePreview(oldWidget.pageId);
      final cached = widget.workspace.peekCachedPayload(widget.pageId);
      if (cached != null) {
        _loadGeneration++;
        _payload = cached;
        _loading = false;
        _loadError = null;
        _activeTextBoxId = null;
        _openPopover = _EditorPopover.none;
      } else {
        unawaited(_loadCurrentPage(setLoadingState: true));
      }
    }
  }

  @override
  void dispose() {
    _previewCaptureTimer?.cancel();
    _jumpBackTimer?.cancel();
    _captureAndSavePreview();
    _canvasCtrl.dispose();
    _shortcutFocus.dispose();
    super.dispose();
  }

  Future<void> _loadCurrentPage({bool setLoadingState = true}) async {
    final gen = ++_loadGeneration;
    if (setLoadingState && mounted) {
      setState(() {
        _loading = true;
        _loadError = null;
      });
    } else {
      _loading = true;
      _loadError = null;
    }

    try {
      final payload = await widget.workspace
          .loadPagePayload(widget.pageId)
          .timeout(const Duration(seconds: 6));
      if (!mounted || gen != _loadGeneration) return;
      setState(() {
        _payload = payload;
        _loading = false;
        _loadError = null;
        _activeTextBoxId = null;
        _openPopover = _EditorPopover.none;
      });
    } catch (err) {
      if (!mounted || gen != _loadGeneration) return;
      setState(() {
        _loading = false;
        _loadError = err.toString();
      });
    }
  }

  void _togglePopover(_EditorPopover target) {
    setState(() {
      _openPopover = _openPopover == target ? _EditorPopover.none : target;
    });
  }

  void _onCanvasPointerDown() {
    if (_openPopover != _EditorPopover.none || _goToOpen) {
      setState(() {
        _openPopover = _EditorPopover.none;
        _goToOpen = false;
      });
    }
    setState(() => _dockCloseSignal++);
    if (_sidebarOpen && !_sidebarPinned) {
      setState(() => _sidebarOpen = false);
    }
    if (_contentsOpen && !_contentsPinned) {
      setState(() => _contentsOpen = false);
    }
  }

  void _schedulePreviewCapture() {
    _previewCaptureTimer?.cancel();
    _previewCaptureTimer = Timer(
      const Duration(milliseconds: 900),
      _captureAndSavePreview,
    );
  }

  /// Captures the canvas thumbnail for [pageId] (defaults to the current
  /// page; pass the previous id when switching pages).
  Future<void> _captureAndSavePreview([String? pageId]) async {
    final id = pageId ?? widget.pageId;
    final bytes = await _canvasCtrl.capturePreviewPng();
    if (bytes != null && bytes.isNotEmpty) {
      await widget.previewStore.savePreview(id, bytes);
    }
  }

  Future<void> _importIntoPage(NotePage page) async {
    const typeGroup = XTypeGroup(
      label: 'Documents & Images',
      extensions: <String>[
        'pdf',
        'pptx',
        'docx',
        'xlsx',
        'png',
        'jpg',
        'jpeg',
        'webp',
      ],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[typeGroup]);
    if (file == null) return;

    final bytes = await file.readAsBytes();
    final result = await DocumentImporter.importBytes(
      bytes: bytes,
      fileName: file.name,
      storage: widget.workspace.storage,
      nativeSourcePath: kIsWeb ? null : file.path,
    );
    final payload = _payload;
    if (payload == null) return;

    final mergedOutline = OutlineExtractor.mergeOutlinePreservingManual(
      existing: payload.outline,
      extracted: result.outline,
    );
    payload.outline = mergedOutline;

    await widget.workspace.updatePageMeta(
      page.id,
      (cur) => cur.copyWith(
        printouts: <PagePrintout>[...cur.printouts, result.printout],
        outline: mergedOutline,
        updatedAtMs: DateTime.now().millisecondsSinceEpoch,
      ),
    );
    await widget.workspace.savePagePayload(page.id);
    if (mounted) setState(() {});
  }

  Future<void> _exportPdf(NotePage page) async {
    final payload = _payload;
    if (payload == null) return;
    final out = await PdfExporter.exportPageToPdf(
      page: page,
      inkDoc: payload.inkDoc,
      textBoxes: payload.textBoxes,
      vectorShapes: payload.vectorShapes,
      accountingShapes: payload.accountingShapes,
      storage: widget.workspace.storage,
      shareAfterExport: true,
    );
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Exported PDF: ${out.split('/').last}')),
    );
  }

  void _insertAccountingTemplate(
    AccountingShapeKind kind, {
    bool handwrittenTitle = false,
    Offset? globalDropPos,
  }) {
    final payload = _payload;
    if (payload == null) return;
    final worldTarget = (globalDropPos != null
            ? _canvasCtrl.globalToWorld(globalDropPos)
            : null) ??
        _canvasCtrl.getViewportWorldCenter();
    final base = AccountingShapeItem.createBlank(
      id: 'acc_${DateTime.now().microsecondsSinceEpoch}',
      kind: kind,
      x: worldTarget.dx - 160,
      y: worldTarget.dy -
          100 +
          (globalDropPos == null ? payload.accountingShapes.length * 16.0 : 0.0),
    );
    final item = handwrittenTitle
        ? base.copyWith(isHandwrittenTitle: true)
        : base;
    payload.accountingShapes = <AccountingShapeItem>[
      ...payload.accountingShapes,
      item,
    ];
    setState(() => _openPopover = _EditorPopover.none);
    widget.workspace.savePagePayload(widget.pageId);
  }

  Future<void> _startSharePdf(NotePage page) async {
    setState(() {
      _openPopover = _EditorPopover.none;
      _preparedPdfBytes = null;
      _sharePdfState = const SharePdfState(phase: SharePdfPhase.preparing);
    });
    try {
      final bytes = await PdfExporter.exportPageToPdfBytes(
        page: page,
        inkDoc: _payload?.inkDoc ?? InkDocument(),
        textBoxes: _payload?.textBoxes ?? const <TextBoxItem>[],
        vectorShapes: _payload?.vectorShapes ?? const <VectorShapeItem>[],
        accountingShapes:
            _payload?.accountingShapes ?? const <AccountingShapeItem>[],
        storage: widget.workspace.storage,
      );
      if (!mounted) return;
      _preparedPdfBytes = bytes;
      setState(() {
        _sharePdfState = SharePdfState(
          phase: SharePdfPhase.ready,
          fileName: '${page.title}.pdf',
          byteCount: bytes.length,
        );
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _sharePdfState = SharePdfState(
          phase: SharePdfPhase.error,
          errorMessage: e.toString(),
        );
      });
    }
  }

  Widget _moreRow(
    SlopTokens tokens,
    IconData icon,
    String label,
    String? hint,
    VoidCallback onTap, {
    bool plainIcon = false,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Row(
          children: <Widget>[
            if (plainIcon)
              Icon(icon, size: 16, color: tokens.textMuted)
            else
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: tokens.surfaceSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 14, color: tokens.accent),
              ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text(
                    label,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  if (hint != null)
                    Text(
                      hint,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: tokens.textMuted, fontSize: 11),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Website `handleMovePageToNotebook` (first section, end of list) with the
  /// `Moved to {notebook} · {section}` status banner.
  Future<void> _movePageToNotebook(NotePage page, NoteNotebook target) async {
    setState(() => _openPopover = _EditorPopover.none);
    final moved = await widget.workspace.movePageToNotebook(page.id, target.id);
    if (!mounted || moved == null) return;
    final sec = widget.workspace.sectionById(moved.sectionId);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Moved to ${target.title} · ${sec?.title ?? 'General'}'),
        duration: const Duration(milliseconds: 2400),
      ),
    );
  }

  Future<void> _exportNotebookPdf(NotePage page) async {
    final nb = widget.workspace.notebookById(page.notebookId);
    final bytes = await NotesExportService.notebookPdf(
      workspace: widget.workspace,
      notebookId: page.notebookId,
      storage: widget.workspace.storage,
    );
    await _exportBytes(bytes, '${nb?.title ?? 'Notebook'}.pdf', 'application/pdf');
  }

  Future<void> _exportPng(NotePage page) async {
    final payload = _payload;
    if (payload == null) return;
    final bytes = await PdfExporter.exportPageToPngBytes(
      page: page,
      inkDoc: payload.inkDoc,
      textBoxes: payload.textBoxes,
      vectorShapes: payload.vectorShapes,
      accountingShapes: payload.accountingShapes,
      storage: widget.workspace.storage,
    );
    if (bytes == null) return;
    await _exportBytes(bytes, '${page.title}.png', 'image/png');
  }

  Future<void> _exportSvg(NotePage page) async {
    final payload = _payload;
    if (payload == null) return;
    await _exportBytes(
      utf8.encode(NotesExportService.pageSvg(page, payload)),
      '${page.title}.svg',
      'image/svg+xml',
    );
  }

  Future<void> _exportSlopcardsCsv(NotePage page) async {
    final payload = _payload;
    if (payload == null) return;
    await _exportBytes(
      utf8.encode(NotesExportService.slopcardsCsv(page, payload)),
      '${page.title}_slopcards.csv',
      'text/csv',
    );
  }

  Map<String, Object?> _extraWith(
    NotePage page,
    String key,
    Object? value,
  ) {
    return <String, Object?>{
      ...?page.webExtra,
      key: value,
    };
  }

  Future<void> _updateExtra(
    NotePage page,
    String key,
    Object? value,
  ) async {
    await widget.workspace.updatePageMeta(
      page.id,
      (cur) => cur.copyWith(webExtra: _extraWith(cur, key, value)),
    );
  }

  /// Website Insert → Text Box / Checklist: centred on the viewport.
  void _insertTextBox(
    NotePage page, {
    bool checklist = false,
    bool isMath = false,
    String initialText = '',
  }) {
    final payload = _payload;
    if (payload == null) return;
    final center = _canvasCtrl.getViewportWorldCenter();
    final dark = page.paperTone == PaperTone.obsidian;
    final now = DateTime.now().microsecondsSinceEpoch;
    final id = checklist ? 'tb_chk_$now' : 'tb_$now';
    final w = checklist ? 300.0 : (isMath ? 180.0 : 320.0);
    final h = checklist ? 44.0 : (isMath ? 54.0 : 60.0);
    final item = TextBoxItem(
      id: id,
      x: math.max(32.0, (center.dx - w / 2).roundToDouble()),
      y: math.max(32.0, (center.dy - (checklist ? 22 : 30)).roundToDouble()),
      width: w,
      height: h,
      text: initialText.isNotEmpty
          ? initialText
          : (checklist ? 'To Do item' : (isMath ? '\\( \\)' : '')),
      fontSize: isMath ? 18 : 15,
      colorHex: dark ? '#F5F3EE' : '#141413',
      isChecklist: checklist,
      checked: false,
      tag: checklist ? 'todo' : null,
    );
    payload.textBoxes = <TextBoxItem>[...payload.textBoxes, item];
    _activeTool = InkTool.text;
    _canvasCtrl.setActiveToolImmediate(InkTool.text);
    _activeTextBoxId = id;
    setState(() => _openPopover = _EditorPopover.none);
    widget.workspace.savePagePayload(page.id);
  }

  String _newBlobId() =>
      'blob_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}_'
      '${math.Random().nextInt(1 << 20).toRadixString(36)}';

  Future<Uint8List?> _loadAssetBlob(String blobId) async {
    final local =
        await widget.workspace.storage.readBytes(SyncEngine.assetBlobPath(blobId));
    if (local != null && local.isNotEmpty) return local;
    return widget.syncEngine?.ensureAssetBlob(blobId);
  }

  /// Website `handleInsertImage`: 360x260 picture centred on the viewport.
  Future<void> _insertPicture(NotePage page) async {
    const group = XTypeGroup(
      label: 'Images',
      extensions: <String>['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[group]);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    final blobId = _newBlobId();
    await widget.workspace.storage
        .writeBytes(SyncEngine.assetBlobPath(blobId), bytes);
    final center = _canvasCtrl.getViewportWorldCenter();
    final current = widget.workspace.pageById(page.id) ?? page;
    final images = <Object?>[
      ...pageExtraList(current.webExtra, 'images'),
      <String, Object?>{
        'id': 'img_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
        'blobId': blobId,
        'fileName': file.name,
        'x': math.max(32, (center.dx - 180).round()),
        'y': math.max(32, (center.dy - 130).round()),
        'width': 360,
        'height': 260,
      },
    ];
    await _updateExtra(current, 'images', images);
    if (mounted) setState(() {});
  }

  /// Website `AudioClipMeta` schema (`blobId`, `mimeType`, `durationMs`).
  Future<void> _insertAudioClip(NotePage page) async {
    const group = XTypeGroup(
      label: 'Audio',
      extensions: <String>['m4a', 'mp3', 'wav', 'aac', 'webm', 'ogg'],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[group]);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    final blobId = _newBlobId();
    await widget.workspace.storage
        .writeBytes(SyncEngine.assetBlobPath(blobId), bytes);
    final ext = file.name.split('.').last.toLowerCase();
    final mime = switch (ext) {
      'mp3' => 'audio/mpeg',
      'wav' => 'audio/wav',
      'aac' => 'audio/aac',
      'webm' => 'audio/webm',
      'ogg' => 'audio/ogg',
      _ => 'audio/mp4',
    };
    final current = widget.workspace.pageById(page.id) ?? page;
    final clips = <Object?>[
      ...pageExtraList(current.webExtra, 'audioClips'),
      <String, Object?>{
        'id': 'aud_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
        'blobId': blobId,
        'mimeType': mime,
        'durationMs': 0,
        'createdAt': DateTime.now().millisecondsSinceEpoch,
        'fileName': file.name,
      },
    ];
    await _updateExtra(current, 'audioClips', clips);
    if (mounted) setState(() {});
  }

  /// Website Insert → Table: 440px, 3 columns, header + one empty row.
  Future<void> _insertTable(NotePage page) async {
    final center = _canvasCtrl.getViewportWorldCenter();
    final current = widget.workspace.pageById(page.id) ?? page;
    final tables = <Object?>[
      ...pageExtraList(current.webExtra, 'tables'),
      <String, Object?>{
        'id': 'tbl_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
        'x': math.max(32, (center.dx - 220).round()),
        'y': math.max(32, (center.dy - 45).round()),
        'width': 440,
        'colWidths': const <int>[145, 145, 145],
        'rows': const <List<String>>[
          <String>['Concept', 'Rule', 'Example'],
          <String>['', '', ''],
        ],
      },
    ];
    await _updateExtra(current, 'tables', tables);
    if (mounted) setState(() {});
  }

  /// Website Insert → Pin Tag (`todo` labelled "Action item").
  Future<void> _pinTag(NotePage page, String kind) async {
    final center = _canvasCtrl.getViewportWorldCenter();
    final current = widget.workspace.pageById(page.id) ?? page;
    final existing = pageExtraList(current.webExtra, 'tags');
    final tags = <Object?>[
      ...existing,
      <String, Object?>{
        'id': 'tag_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}',
        'kind': kind,
        'label': kind == 'todo' ? 'Action item' : kind,
        'x': math.max(32, (center.dx - 60).round()),
        'y': math.max(32, (center.dy - 16 + (existing.length % 5) * 36).round()),
      },
    ];
    await _updateExtra(current, 'tags', tags);
    if (mounted) setState(() {});
  }

  Future<void> _showTagDialog(NotePage page) async {
    final tokens = widget.tokens;
    var filter = 'all';
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setStateDialog) {
          final items = <({NotePage page, String kind, String label, String key})>[];
          for (final p in widget.workspace.activePages) {
            for (final t in pageExtraList(p.webExtra, 'tags')) {
              items.add((
                page: p,
                kind: '${t['kind'] ?? 'custom'}',
                label: '${t['label'] ?? ''}',
                key: '${p.id}_${t['id']}',
              ));
            }
            final cached = widget.workspace.peekCachedPayload(p.id);
            for (final tb in cached?.textBoxes ?? const <TextBoxItem>[]) {
              if (tb.tag == null && !tb.isChecklist) continue;
              items.add((
                page: p,
                kind: tb.tag ?? 'todo',
                label: tb.text.length > 80 ? tb.text.substring(0, 80) : tb.text,
                key: '${p.id}_${tb.id}',
              ));
            }
          }
          final visible =
              items.where((it) => filter == 'all' || it.kind == filter).toList();
          return SlopGlassModal(
            tokens: tokens,
            maxWidth: 560,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        'Note Tags',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 24,
                          fontWeight: FontWeight.w500,
                          fontFamily: tokens.serifFamily,
                        ),
                      ),
                    ),
                    SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.close,
                      tooltip: 'Close',
                      size: 36,
                      iconColor: tokens.textMuted,
                      onTap: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Container(height: 1, color: tokens.glassBorder),
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerLeft,
                  child: SlopGlassPill(
                    tokens: tokens,
                    padding: const EdgeInsets.all(4),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        GestureDetector(
                          onTap: () {
                            Navigator.pop(ctx);
                            showSlopcardsTodoOverlay(
                              context: context,
                              tokens: tokens,
                              todoStore: widget.todoStore,
                            );
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 4,
                            ),
                            child: Text(
                              'SlopCards To-dos',
                              style: TextStyle(
                                color: tokens.textMuted,
                                fontSize: 12,
                              ),
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.activeBg,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            'Note Tags',
                            style: TextStyle(
                              color: tokens.activeInk,
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: <Widget>[
                    for (final k in const <String>[
                      'all',
                      'todo',
                      'important',
                      'question',
                      'definition',
                    ])
                      GestureDetector(
                        onTap: () => setStateDialog(() => filter = k),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: filter == k
                                ? tokens.activeBg
                                : tokens.surfaceSoft,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            k[0].toUpperCase() + k.substring(1),
                            style: TextStyle(
                              color: filter == k
                                  ? tokens.activeInk
                                  : tokens.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 360),
                  child: visible.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.symmetric(vertical: 32),
                          child: Text(
                            'No matching tags found.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        )
                      : ListView.separated(
                          shrinkWrap: true,
                          itemCount: visible.length,
                          separatorBuilder: (_, _) => const SizedBox(height: 6),
                          itemBuilder: (ctx, i) {
                            final it = visible[i];
                            final nbTitle = widget.workspace
                                    .notebookById(it.page.notebookId)
                                    ?.title ??
                                '';
                            return InkWell(
                              borderRadius: BorderRadius.circular(20),
                              onTap: () {
                                Navigator.pop(ctx);
                                widget.onSelectPage(it.page);
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                  vertical: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.surfaceSoft,
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Row(
                                  children: <Widget>[
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: <Widget>[
                                          Text(
                                            it.label,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              color: tokens.text,
                                              fontSize: 12,
                                              fontWeight: FontWeight.w500,
                                            ),
                                          ),
                                          Text(
                                            '$nbTitle / ${it.page.title}',
                                            style: TextStyle(
                                              color: tokens.textMuted,
                                              fontSize: 12,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 10,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: tokens.accentSoft,
                                        borderRadius:
                                            BorderRadius.circular(999),
                                      ),
                                      child: Text(
                                        it.kind.toUpperCase(),
                                        style: TextStyle(
                                          color: tokens.accent,
                                          fontSize: 10,
                                          fontFamily: tokens.monoFontFamily,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _relinkPdf(NotePage page) async {
    const group = XTypeGroup(label: 'PDF', extensions: <String>['pdf']);
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[group]);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    final result = await DocumentImporter.importBytes(
      bytes: bytes,
      fileName: file.name,
      storage: widget.workspace.storage,
      nativeSourcePath: kIsWeb ? null : file.path,
    );
    final newPr = result.printout;
    if (page.printouts.isEmpty) {
      await widget.workspace.updatePageMeta(
        page.id,
        (cur) => cur.copyWith(
          printouts: <PagePrintout>[newPr],
          outline: OutlineExtractor.mergeOutlinePreservingManual(
            existing: cur.outline,
            extracted: result.outline,
          ),
        ),
      );
    } else {
      final existing = page.printouts.first;
      final replacement = PagePrintout(
        id: existing.id,
        kind: PrintoutKind.pdf,
        fileName: file.name,
        storedPath: newPr.storedPath,
        sha256: newPr.sha256,
        pageCount: newPr.pageCount,
        pageSizes: newPr.pageSizes,
        extractedText: newPr.extractedText,
        blobId: newPr.blobId,
        canonicalPdfBlobId: newPr.canonicalPdfBlobId,
        storageKey: newPr.storageKey,
        pageRange: newPr.pageRange,
        webMeta: newPr.webMeta,
      );
      await widget.workspace.updatePageMeta(
        page.id,
        (cur) => cur.copyWith(
          printouts: <PagePrintout>[
            replacement,
            ...cur.printouts.skip(1),
          ],
          outline: OutlineExtractor.mergeOutlinePreservingManual(
            existing: cur.outline,
            extracted: result.outline,
          ),
        ),
      );
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Relinked ${file.name}')),
      );
    }
  }

  Future<void> _exportBytes(
    Uint8List bytes,
    String fileName,
    String mimeType,
  ) async {
    final label = await widget.workspace.storage.exportBytes(
      bytes: bytes,
      fileName: fileName,
      mimeType: mimeType,
      subject: fileName,
    );
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Exported ${label ?? fileName}')),
    );
  }

  Future<void> _showExportSheet(NotePage page) async {
    final tokens = widget.tokens;
    setState(() => _openPopover = _EditorPopover.none);
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Export & Slopcards',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              '${page.title} · ${page.printouts.length} printout(s)',
              style: TextStyle(color: tokens.textMuted, fontSize: 12),
            ),
            const SizedBox(height: 14),
            for (final option in <MapEntry<String, VoidCallback>>[
              MapEntry<String, VoidCallback>(
                'Current page PDF (with ink)',
                () => unawaited(_exportPdf(page)),
              ),
              MapEntry<String, VoidCallback>(
                'Whole notebook PDFs (.zip)',
                () => unawaited(() async {
                  final nb = widget.workspace.notebookById(page.notebookId);
                  final bytes = await NotesExportService.notebookPdfZip(
                    workspace: widget.workspace,
                    notebookId: page.notebookId,
                    notebookTitle: nb?.title ?? 'Notebook',
                    storage: widget.workspace.storage,
                  );
                  await _exportBytes(
                    bytes,
                    '${nb?.title ?? 'Notebook'}_pages.zip',
                    'application/zip',
                  );
                }()),
              ),
              MapEntry<String, VoidCallback>(
                '300 DPI PNG (first page)',
                () => unawaited(() async {
                  final payload = _payload;
                  if (payload == null) return;
                  final bytes = await PdfExporter.exportPageToPngBytes(
                    page: page,
                    inkDoc: payload.inkDoc,
                    textBoxes: payload.textBoxes,
                    vectorShapes: payload.vectorShapes,
                    accountingShapes: payload.accountingShapes,
                    storage: widget.workspace.storage,
                  );
                  if (bytes == null) return;
                  await _exportBytes(bytes, '${page.title}.png', 'image/png');
                }()),
              ),
              MapEntry<String, VoidCallback>(
                'SVG (ink + text)',
                () => unawaited(() async {
                  final payload = _payload;
                  if (payload == null) return;
                  await _exportBytes(
                    utf8.encode(NotesExportService.pageSvg(page, payload)),
                    '${page.title}.svg',
                    'image/svg+xml',
                  );
                }()),
              ),
              MapEntry<String, VoidCallback>(
                'Slopcards CSV / flashcards',
                () => unawaited(() async {
                  final payload = _payload;
                  if (payload == null) return;
                  await _exportBytes(
                    utf8.encode(NotesExportService.slopcardsCsv(page, payload)),
                    '${page.title}_slopcards.csv',
                    'text/csv',
                  );
                }()),
              ),
              MapEntry<String, VoidCallback>(
                'Push checklist to tasks',
                () => unawaited(() async {
                  final payload = _payload;
                  if (payload == null) return;
                  var pushed = 0;
                  for (final box in payload.textBoxes) {
                    final text = box.text.trim();
                    if (!text.startsWith('[ ]')) continue;
                    await widget.todoStore.addTodo(
                      text.replaceFirst(RegExp(r'^\[\]\s*'), ''),
                      notes: 'From ${page.title}',
                    );
                    pushed++;
                  }
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('Pushed $pushed task(s)')),
                    );
                  }
                }()),
              ),
            ])
              ListTile(
                dense: true,
                leading: Icon(Icons.ios_share_outlined, color: tokens.accent),
                title: Text(
                  option.key,
                  style: TextStyle(color: tokens.text, fontSize: 13),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  option.value();
                },
              ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Close',
                  onPressed: () => Navigator.pop(ctx),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  String _lockHash(String input) =>
      sha256.convert(utf8.encode('slopnotes-lock:$input')).toString();

  /// Website `hashSectionPassword`: plain SHA-256 hex of the password.
  String _websitePasswordHash(String input) =>
      sha256.convert(utf8.encode(input)).toString();

  String? _sectionPasswordHash(NotePage page) {
    final raw =
        widget.workspace.sectionById(page.sectionId)?.webExtra?['passwordHash'];
    return raw is String && raw.isNotEmpty ? raw : null;
  }

  String? _legacyPageLockHash(NotePage page) {
    final raw = page.webExtra?['sectionLockHash'];
    return raw is String && raw.isNotEmpty ? raw : null;
  }

  bool _hasSectionPassword(NotePage page) =>
      _sectionPasswordHash(page) != null || _legacyPageLockHash(page) != null;

  bool _isSectionLocked(NotePage page) {
    if (widget.workspace.unlockedSectionIds.contains(page.sectionId)) {
      return false;
    }
    return _hasSectionPassword(page);
  }

  bool _passwordMatches(NotePage page, String pw) {
    final secHash = _sectionPasswordHash(page);
    if (secHash != null && _websitePasswordHash(pw) == secHash) return true;
    final legacy = _legacyPageLockHash(page);
    return legacy != null && _lockHash(pw) == legacy;
  }

  Future<void> _clearLegacyPageLocks(NotePage page) async {
    for (final p in widget.workspace.pagesForSection(page.sectionId)) {
      if (_legacyPageLockHash(p) != null) {
        await _updateExtra(p, 'sectionLockHash', null);
      }
    }
  }

  /// Port of the website `PasswordLockModal`.
  Future<void> _showSectionLockDialog(NotePage page) async {
    final tokens = widget.tokens;
    final locked = _isSectionLocked(page);
    final sec = widget.workspace.sectionById(page.sectionId);
    final title = sec?.title ?? 'Section';
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => _PasswordLockDialog(
        tokens: tokens,
        title: locked ? 'Unlock "$title"' : 'Protect "$title"',
        isLocked: locked,
        onSubmit: (pw) async {
          if (locked) {
            if (!_hasSectionPassword(page) || _passwordMatches(page, pw)) {
              widget.workspace.unlockedSectionIds.add(page.sectionId);
              if (mounted) setState(() {});
              return true;
            }
            return false;
          }
          final clean = pw.trim();
          await widget.workspace.setSectionPasswordHash(
            page.sectionId,
            clean.isEmpty ? null : _websitePasswordHash(clean),
          );
          await _clearLegacyPageLocks(page);
          if (clean.isNotEmpty) {
            widget.workspace.unlockedSectionIds.add(page.sectionId);
          }
          if (mounted) setState(() {});
          return true;
        },
      ),
    );
  }

  Widget _buildSectionLockCard(SlopTokens tokens) {
    final current = widget.workspace.pageById(widget.pageId);
    final title = current == null
        ? 'Section'
        : (widget.workspace.sectionById(current.sectionId)?.title ?? 'Section');
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.lock_outline,
              size: 56,
              iconColor: tokens.accent,
              onTap: null,
            ),
            const SizedBox(height: 16),
            Text(
              'Section “$title” is locked',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.text,
                fontSize: 20,
                fontWeight: FontWeight.w500,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 16),
            SlopGlassButton(
              tokens: tokens,
              label: 'Unlock Section',
              primary: true,
              onPressed: () {
                if (current != null) unawaited(_showSectionLockDialog(current));
              },
            ),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Version history (website `VersionHistoryModal` + `restorePageVersion`).
  // Snapshots use the website schema so they sync both ways.
  // ---------------------------------------------------------------------------

  List<Map<String, Object?>> _pageVersions(NotePage page) => <Map<String, Object?>>[
        for (final v in page.webExtra?['versions'] as List? ?? const <Object?>[])
          if (v is Map) Map<String, Object?>.from(v),
      ];

  Map<String, Object?> _buildVersionSnapshot(NotePage page, String label) {
    final web = WebSchemaMapper.pageToWebJson(page, _payload!, '');
    final now = DateTime.now().millisecondsSinceEpoch;
    return <String, Object?>{
      'id': 'ver_${now.toRadixString(36)}',
      'createdAt': now,
      'label': label,
      'strokes': web['strokes'] ?? const <Object?>[],
      'textBoxes': web['textBoxes'] ?? const <Object?>[],
      'tables': web['tables'] ?? const <Object?>[],
      'tags': web['tags'] ?? const <Object?>[],
    };
  }

  Future<void> _addVersion(NotePage page, String label) async {
    final current = widget.workspace.pageById(page.id) ?? page;
    final versions = <Map<String, Object?>>[
      _buildVersionSnapshot(current, label),
      ..._pageVersions(current),
    ];
    await _updateExtra(
      current,
      'versions',
      versions.take(15).toList(),
    );
  }

  static String _hhmm(DateTime d) =>
      '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  Future<void> _restoreVersion(NotePage page, Map<String, Object?> v) async {
    final payload = _payload;
    if (payload == null) return;
    await _addVersion(page, 'Before restoring ${v['label'] ?? 'snapshot'}');
    final current = widget.workspace.pageById(page.id) ?? page;
    final legacyInk = v['ink'];
    if (legacyInk is Map) {
      // Snapshots saved by older Flutter builds.
      final restored = InkDocument.fromJson(Map<String, dynamic>.from(legacyInk));
      payload.inkDoc.replaceAllPages(restored.snapshotPages());
      payload.textBoxes = (v['textBoxes'] as List? ?? const <Object?>[])
          .map(TextBoxItem.fromJson)
          .whereType<TextBoxItem>()
          .toList();
    } else {
      final web = WebSchemaMapper.pageToWebJson(current, payload, '');
      web['strokes'] = v['strokes'] ?? const <Object?>[];
      web['textBoxes'] = v['textBoxes'] ?? const <Object?>[];
      final parsed = WebSchemaMapper.pageFromWebJson(web);
      if (parsed == null) return;
      payload.inkDoc.replaceAllPages(parsed.payload.inkDoc.snapshotPages());
      payload.textBoxes = parsed.payload.textBoxes;
      if (v['tables'] is List) {
        await _updateExtra(current, 'tables', v['tables']);
      }
      if (v['tags'] is List) {
        final latest = widget.workspace.pageById(page.id) ?? current;
        await _updateExtra(latest, 'tags', v['tags']);
      }
    }
    await widget.workspace.savePagePayload(page.id);
    if (mounted) setState(() {});
  }

  Future<void> _showVersionsDialog(NotePage page) async {
    final tokens = widget.tokens;
    if (_payload == null) return;
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => AnimatedBuilder(
        animation: widget.workspace,
        builder: (ctx, _) {
          final current = widget.workspace.pageById(page.id) ?? page;
          final versions = _pageVersions(current);
          return SlopGlassModal(
            tokens: tokens,
            maxWidth: 448,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        'Version History',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 24,
                          fontWeight: FontWeight.w500,
                          fontFamily: tokens.serifFamily,
                        ),
                      ),
                    ),
                    SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.close,
                      tooltip: 'Close',
                      size: 36,
                      iconColor: tokens.textMuted,
                      onTap: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Container(height: 1, color: tokens.glassBorder),
                const SizedBox(height: 16),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Save Snapshot Now',
                  primary: true,
                  expand: true,
                  onPressed: () => unawaited(
                    _addVersion(
                      current,
                      'Snapshot ${_hhmm(DateTime.now())}',
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 240),
                  child: versions.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.symmetric(vertical: 24),
                          child: Text(
                            'No snapshots yet.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        )
                      : ListView.separated(
                          shrinkWrap: true,
                          itemCount: versions.length,
                          separatorBuilder: (_, _) => const SizedBox(height: 8),
                          itemBuilder: (ctx, i) {
                            final v = versions[i];
                            final createdRaw = v['createdAt'] ?? v['createdAtMs'];
                            final created = createdRaw is num
                                ? DateTime.fromMillisecondsSinceEpoch(
                                    createdRaw.toInt(),
                                  ).toLocal()
                                : null;
                            final strokeCount = v['strokes'] is List
                                ? (v['strokes'] as List).length
                                : (v['ink'] is Map
                                    ? InkDocument.fromJson(
                                        Map<String, dynamic>.from(
                                          v['ink']! as Map,
                                        ),
                                      ).totalStrokeCount
                                    : 0);
                            return Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: tokens.surfaceSoft,
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: Row(
                                children: <Widget>[
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: <Widget>[
                                        Text(
                                          v['label']?.toString() ?? 'Snapshot',
                                          style: TextStyle(
                                            color: tokens.text,
                                            fontSize: 12,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                        Text(
                                          '${created == null ? '' : '${created.day}/${created.month}/${created.year}, ${_hhmm(created)}'}'
                                          ' · $strokeCount strokes',
                                          style: TextStyle(
                                            color: tokens.textMuted,
                                            fontSize: 11,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  SlopGlassButton(
                                    tokens: tokens,
                                    label: 'Restore',
                                    onPressed: () {
                                      Navigator.pop(ctx);
                                      unawaited(_restoreVersion(current, v));
                                    },
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Page Studio (port of the website's `studioOpen` popover).
  // ---------------------------------------------------------------------------

  TextStyle _monoLabel(SlopTokens tokens) => TextStyle(
        color: tokens.textSubtle,
        fontSize: 10,
        letterSpacing: 0.8,
        fontFamily: tokens.monoFontFamily,
      );

  Widget _studioSegmented<T>(
    SlopTokens tokens, {
    required List<({T value, String label})> options,
    required bool Function(T value) isActive,
    required ValueChanged<T>? onSelect,
    double radius = 999,
  }) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(radius),
      ),
      child: Row(
        children: <Widget>[
          for (var i = 0; i < options.length; i++) ...<Widget>[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Opacity(
                opacity: onSelect == null ? 0.4 : 1.0,
                child: GestureDetector(
                  onTap: onSelect == null
                      ? null
                      : () => onSelect(options[i].value),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 160),
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: isActive(options[i].value)
                          ? tokens.activeBg
                          : Colors.transparent,
                      borderRadius: BorderRadius.circular(
                        radius == 999 ? 999 : radius - 2,
                      ),
                    ),
                    child: Text(
                      options[i].label,
                      style: TextStyle(
                        color: isActive(options[i].value)
                            ? tokens.activeInk
                            : tokens.textMuted,
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _studioToggle(
    SlopTokens tokens,
    String label,
    bool on,
    VoidCallback onTap, {
    bool accentWhenOn = false,
  }) {
    final bg = on
        ? (accentWhenOn ? tokens.accent : tokens.activeBg)
        : tokens.surfaceSoft;
    final fg = on
        ? (accentWhenOn ? Colors.white : tokens.activeInk)
        : tokens.textMuted;
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: fg,
            fontSize: 11,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
    );
  }

  Widget _studioAction(
    SlopTokens tokens,
    IconData icon,
    String label,
    VoidCallback? onTap, {
    bool accent = false,
    bool iconAccent = false,
    bool centered = false,
  }) {
    final fg = accent ? tokens.accent : tokens.text;
    return Opacity(
      opacity: onTap == null ? 0.4 : 1.0,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: accent ? tokens.accentSoft : tokens.surfaceSoft,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisSize: centered ? MainAxisSize.max : MainAxisSize.min,
            mainAxisAlignment:
                centered ? MainAxisAlignment.center : MainAxisAlignment.start,
            children: <Widget>[
              Icon(
                icon,
                size: 14,
                color: iconAccent ? tokens.accent : fg,
              ),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: fg,
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _grid2(List<Widget> children) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i += 2) {
      if (rows.isNotEmpty) rows.add(const SizedBox(height: 6));
      rows.add(
        Row(
          children: <Widget>[
            Expanded(child: children[i]),
            const SizedBox(width: 6),
            Expanded(
              child: i + 1 < children.length
                  ? children[i + 1]
                  : const SizedBox.shrink(),
            ),
          ],
        ),
      );
    }
    return Column(mainAxisSize: MainAxisSize.min, children: rows);
  }

  /// Website `paperSize` values: `continuous | a4 | a5 | a6`. Older Flutter
  /// builds stored `Inf/A4/A5/A6`; both are read.
  String _paperSizeOf(NotePage page) {
    final raw = (page.webExtra?['paperSize']?.toString() ?? 'continuous')
        .toLowerCase();
    return raw == 'inf' ? 'continuous' : raw;
  }

  Future<void> _setAnnotationExtension(NotePage page, double value) async {
    await widget.workspace.updatePageMeta(
      page.id,
      (cur) => cur.copyWith(
        printouts: <PagePrintout>[
          for (final pr in cur.printouts)
            pr.copyWith(annotationExtensionPt: value),
        ],
      ),
    );
    if (mounted) setState(() {});
  }

  Widget _buildPageStudio(SlopTokens tokens, NotePage page, SlopSettings s) {
    final hasPrintouts = page.printouts.isNotEmpty;
    final paperSize = _paperSizeOf(page);
    final maxH = MediaQuery.sizeOf(context).height * 0.8 - 32;
    void update(SlopSettings next) => widget.settingsStore.update(next);
    void close() => setState(() => _openPopover = _EditorPopover.none);

    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: math.max(200.0, maxH)),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    'Page Studio',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 16,
                      fontWeight: FontWeight.w500,
                      fontFamily: tokens.serifFamily,
                    ),
                  ),
                ),
                NotesThemePicker(
                  tokens: tokens,
                  settings: s,
                  onChanged: widget.settingsStore.update,
                  orbSize: 32,
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text('PAPER RULING', style: _monoLabel(tokens)),
            const SizedBox(height: 6),
            _studioSegmented<PaperTemplate>(
              tokens,
              options: <({PaperTemplate value, String label})>[
                for (final tpl in const <PaperTemplate>[
                  PaperTemplate.blank,
                  PaperTemplate.lined,
                  PaperTemplate.grid,
                  PaperTemplate.dotted,
                ])
                  (
                    value: tpl,
                    label: tpl.name[0].toUpperCase() + tpl.name.substring(1),
                  ),
              ],
              isActive: (v) => page.paperTemplate == v,
              onSelect: (v) => widget.workspace.updatePageMeta(
                page.id,
                (cur) => cur.copyWith(paperTemplate: v),
              ),
            ),
            const SizedBox(height: 12),
            Text('PAPER TONE', style: _monoLabel(tokens)),
            const SizedBox(height: 6),
            Row(
              children: <Widget>[
                for (final info in kPaperTones) ...<Widget>[
                  Tooltip(
                    message: info.label,
                    child: GestureDetector(
                      onTap: () => widget.workspace.updatePageMeta(
                        page.id,
                        (cur) => cur.copyWith(paperTone: info.tone),
                      ),
                      child: AnimatedScale(
                        scale: page.paperTone == info.tone ? 1.1 : 1.0,
                        duration: const Duration(milliseconds: 140),
                        child: Container(
                          width: 32,
                          height: 32,
                          decoration: BoxDecoration(
                            color: hexToColor(info.hex),
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: page.paperTone == info.tone
                                  ? tokens.accent
                                  : tokens.glassBorderStrong,
                              width: 2,
                            ),
                            boxShadow: page.paperTone == info.tone
                                ? <BoxShadow>[
                                    BoxShadow(
                                      color: tokens.accent.withValues(
                                        alpha: 0.3,
                                      ),
                                      spreadRadius: 2,
                                    ),
                                  ]
                                : null,
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
              ],
            ),
            const SizedBox(height: 12),
            Text('PAGE FORMAT', style: _monoLabel(tokens)),
            const SizedBox(height: 6),
            _studioSegmented<String>(
              tokens,
              options: const <({String value, String label})>[
                (value: 'continuous', label: 'INF'),
                (value: 'a4', label: 'A4'),
                (value: 'a5', label: 'A5'),
                (value: 'a6', label: 'A6'),
              ],
              isActive: (v) => paperSize == v,
              onSelect: (v) {
                unawaited(_updateExtra(page, 'paperSize', v));
                setState(() {});
              },
            ),
            const SizedBox(height: 12),
            Text('ANNOTATION SPACE', style: _monoLabel(tokens)),
            const SizedBox(height: 6),
            Tooltip(
              message:
                  'Extend the printout with matching notebook paper and ruling',
              child: _studioSegmented<double>(
                tokens,
                radius: 6,
                options: const <({double value, String label})>[
                  (value: 0, label: 'None'),
                  (value: 120, label: 'S'),
                  (value: 240, label: 'M'),
                  (value: 360, label: 'L'),
                ],
                isActive: (v) =>
                    hasPrintouts &&
                    page.printouts
                        .every((pr) => (pr.annotationExtensionPt ?? 0) == v),
                onSelect: hasPrintouts
                    ? (v) => unawaited(_setAnnotationExtension(page, v))
                    : null,
              ),
            ),
            const SizedBox(height: 12),
            _grid2(<Widget>[
              _studioToggle(
                tokens,
                'Shape Snap: ${s.shapeSnapEnabled ? 'On' : 'Off'}',
                s.shapeSnapEnabled,
                () => update(s.copyWith(shapeSnapEnabled: !s.shapeSnapEnabled)),
              ),
              Tooltip(
                message: 'Hold the highlighter still to straighten it into a line',
                child: _studioToggle(
                  tokens,
                  'Straight Highlight: '
                  '${s.highlighterStraightenEnabled ? 'On' : 'Off'}',
                  s.highlighterStraightenEnabled,
                  () => update(
                    s.copyWith(
                      highlighterStraightenEnabled:
                          !s.highlighterStraightenEnabled,
                    ),
                  ),
                ),
              ),
              Tooltip(
                message: 'Fade the toolbars while you write',
                child: _studioToggle(
                  tokens,
                  'Fade Toolbars: ${s.autoFadeChromeEnabled ? 'On' : 'Off'}',
                  s.autoFadeChromeEnabled,
                  () => update(
                    s.copyWith(autoFadeChromeEnabled: !s.autoFadeChromeEnabled),
                  ),
                ),
              ),
              _studioToggle(
                tokens,
                'Scribble Erase: ${s.scribbleEraseEnabled ? 'On' : 'Off'}',
                s.scribbleEraseEnabled,
                () => update(
                  s.copyWith(scribbleEraseEnabled: !s.scribbleEraseEnabled),
                ),
              ),
              _studioToggle(
                tokens,
                'Cleanup: ${s.handwritingCleanupEnabled ? 'On' : 'Off'}',
                s.handwritingCleanupEnabled,
                () => update(
                  s.copyWith(
                    handwritingCleanupEnabled: !s.handwritingCleanupEnabled,
                  ),
                ),
              ),
              _studioToggle(
                tokens,
                s.fingerDrawingEnabled ? 'Finger Draw' : 'Palm Reject',
                s.fingerDrawingEnabled,
                () => update(
                  s.copyWith(fingerDrawingEnabled: !s.fingerDrawingEnabled),
                ),
                accentWhenOn: true,
              ),
              _studioToggle(
                tokens,
                'Ruler',
                _ruler.visible,
                () => setState(
                  () => _ruler = _ruler.copyWith(visible: !_ruler.visible),
                ),
                accentWhenOn: true,
              ),
              _studioToggle(tokens, 'To-Do List', false, () {
                close();
                showSlopcardsTodoOverlay(
                  context: context,
                  tokens: tokens,
                  todoStore: widget.todoStore,
                );
              }),
            ]),
            const SizedBox(height: 10),
            Container(height: 1, color: tokens.glassBorder),
            const SizedBox(height: 10),
            _studioAction(
              tokens,
              Icons.link,
              'Relink / Replace Original PDF',
              hasPrintouts
                  ? () {
                      close();
                      unawaited(_relinkPdf(page));
                    }
                  : null,
              iconAccent: true,
              centered: true,
            ),
            const SizedBox(height: 6),
            _grid2(<Widget>[
              _studioAction(
                tokens,
                Icons.menu_book_outlined,
                'Reading Mode',
                () => setState(() {
                  _openPopover = _EditorPopover.none;
                  _readingMode = true;
                }),
                iconAccent: true,
              ),
              _studioAction(
                tokens,
                Icons.auto_awesome,
                'To SlopCards',
                () => unawaited(_showExportSheet(page)),
                accent: true,
              ),
              _studioAction(
                tokens,
                Icons.check_box_outlined,
                'To Tasks',
                () => unawaited(_showExportSheet(page)),
              ),
              _studioAction(tokens, Icons.history, 'Versions', () {
                close();
                unawaited(_showVersionsDialog(page));
              }),
              _studioAction(tokens, Icons.lock_outline, 'Lock Section', () {
                close();
                unawaited(_showSectionLockDialog(page));
              }),
              _studioAction(tokens, Icons.add, 'Save Template', () {
                close();
                unawaited(_saveTemplateNow(page));
              }),
            ]),
            const SizedBox(height: 12),
            Text(
              'SlopNotes v$kAppVersion',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 10,
                fontFamily: tokens.monoFontFamily,
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Website `savePageAsTemplate(page, '<title> Template')` + status banner.
  Future<void> _saveTemplateNow(NotePage page) async {
    final template = await widget.workspace.saveTemplate(
      page.id,
      name: '${page.title} Template',
    );
    if (!mounted || template == null) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Saved page as custom template.'),
        duration: Duration(seconds: 2),
      ),
    );
  }


  Color _paperToneColor(NotePage? page, SlopSettings s) {
    if (s.darkPaper || page?.paperTone == PaperTone.obsidian) {
      return const Color(0xFF161518);
    }
    return switch (page?.paperTone ?? PaperTone.warmCream) {
      PaperTone.ivory => const Color(0xFFFAF9F5),
      PaperTone.warmCream => const Color(0xFFFBF6EA),
      PaperTone.sage => const Color(0xFFF1F4EE),
      PaperTone.obsidian => const Color(0xFF161518),
    };
  }

  bool _isTextFieldFocused() {
    final primary = FocusManager.instance.primaryFocus;
    final ctx = primary?.context;
    if (ctx == null) return false;
    return ctx.widget is EditableText ||
        ctx.findAncestorWidgetOfExactType<EditableText>() != null;
  }

  Map<ShortcutActivator, VoidCallback> _buildShortcuts(SlopTokens tokens) {
    final isApple = defaultTargetPlatform == TargetPlatform.iOS ||
        defaultTargetPlatform == TargetPlatform.macOS;
    SingleActivator mod(LogicalKeyboardKey key, {bool shift = false}) =>
        SingleActivator(key, meta: isApple, control: !isApple, shift: shift);

    return <ShortcutActivator, VoidCallback>{
      // Mod+K / Mod+F are bound globally in main.dart so the palette works
      // from Dashboard, Library and Editor alike.

      mod(LogicalKeyboardKey.keyZ): () {
        if (_isTextFieldFocused()) return;
        if (_payload?.inkDoc.undo() ?? false) {
          widget.workspace.savePagePayload(widget.pageId);
          setState(() {});
        }
      },
      mod(LogicalKeyboardKey.keyZ, shift: true): () {
        if (_isTextFieldFocused()) return;
        if (_payload?.inkDoc.redo() ?? false) {
          widget.workspace.savePagePayload(widget.pageId);
          setState(() {});
        }
      },
      if (!isApple)
        mod(LogicalKeyboardKey.keyY): () {
          if (_isTextFieldFocused()) return;
          if (_payload?.inkDoc.redo() ?? false) {
            widget.workspace.savePagePayload(widget.pageId);
            setState(() {});
          }
        },
      // Website Mod+0 = zoom to 100% keeping your place.
      mod(LogicalKeyboardKey.digit0): _canvasCtrl.resetZoom100,
      mod(LogicalKeyboardKey.keyG): () => setState(() {
            _openPopover = _EditorPopover.none;
            _dockCloseSignal++;
            _goToOpen = true;
          }),
      const SingleActivator(LogicalKeyboardKey.pageDown): () =>
          _stepPage(1),
      const SingleActivator(LogicalKeyboardKey.pageUp): () => _stepPage(-1),
      const SingleActivator(LogicalKeyboardKey.home): () => _stepPage(-100000),
      const SingleActivator(LogicalKeyboardKey.end): () => _stepPage(100000),
      mod(LogicalKeyboardKey.equal): _canvasCtrl.zoomIn,
      mod(LogicalKeyboardKey.minus): _canvasCtrl.zoomOut,
      mod(LogicalKeyboardKey.backslash): () =>
          setState(() => _sidebarOpen = !_sidebarOpen),
      const SingleActivator(LogicalKeyboardKey.escape): () {
        if (_openPopover != _EditorPopover.none || _goToOpen) {
          setState(() {
            _openPopover = _EditorPopover.none;
            _goToOpen = false;
            _dockCloseSignal++;
          });
        } else if (_readingMode) {
          setState(() => _readingMode = false);
        } else if (_fullscreen) {
          setState(() => _fullscreen = false);
        }
      },
      // Website single-key tools: V pan, B pen, H, E, L, T.
      const SingleActivator(LogicalKeyboardKey.keyV): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.pan);
          setState(() => _activeTool = InkTool.pan);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyB): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.pen);
          setState(() => _activeTool = InkTool.pen);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyH): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.highlighter);
          setState(() => _activeTool = InkTool.highlighter);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyE): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.eraser);
          setState(() => _activeTool = InkTool.eraser);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyL): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.lasso);
          setState(() => _activeTool = InkTool.lasso);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyT): () {
        if (!_isTextFieldFocused()) {
          _canvasCtrl.setActiveToolImmediate(InkTool.text);
          setState(() => _activeTool = InkTool.text);
        }
      },
    };
  }

  /// Website PageUp/PageDown/Home/End: jump between printout pages.
  void _stepPage(int delta) {
    if (_isTextFieldFocused()) return;
    final total = _canvasCtrl.slices.length;
    if (total == 0) return;
    final cur = _canvasCtrl.currentVisiblePage;
    _jumpToPage((cur + delta).clamp(1, total));
  }

  Widget _buildErrorRecoveryCard(SlopTokens tokens, String message) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SlopGlassCard(
          tokens: tokens,
          strong: true,
          borderRadius: 24,
          padding: const EdgeInsets.all(22),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(Icons.error_outline, size: 34, color: tokens.accent),
              const SizedBox(height: 12),
              Text(
                'Could not load page',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                message,
                textAlign: TextAlign.center,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12.5,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  ElevatedButton.icon(
                    onPressed: () => _loadCurrentPage(setLoadingState: true),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: tokens.accent,
                      foregroundColor: tokens.accentFg,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    icon: const Icon(Icons.refresh, size: 16),
                    label: const Text('Retry'),
                  ),
                  const SizedBox(width: 10),
                  OutlinedButton.icon(
                    onPressed: widget.onBackDashboard,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: tokens.text,
                      side: BorderSide(color: tokens.glassBorder),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    icon: const Icon(Icons.home_outlined, size: 16),
                    label: const Text('Return Home'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final s = widget.settingsStore.settings;

    return AnimatedBuilder(
      animation: Listenable.merge(<Listenable>[
        widget.workspace,
        widget.todoStore,
      ]),
      builder: (context, _) {
        final page = widget.workspace.pageById(widget.pageId);
        if (page == null || page.isDeleted) {
          // Website: desk background with a single "Back to Notebooks" pill.
          return Scaffold(
            backgroundColor: tokens.matBg,
            body: Center(
              child: Material(
                color: tokens.activeBg,
                shape: const StadiumBorder(),
                child: InkWell(
                  customBorder: const StadiumBorder(),
                  onTap: widget.onBackDashboard,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 10,
                    ),
                    child: Text(
                      'Back to Notebooks',
                      style: TextStyle(
                        color: tokens.activeInk,
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        }
        final nb = widget.workspace.notebookById(page.notebookId);
        final sec = widget.workspace.sectionById(page.sectionId);
        final openTodoCount = widget.todoStore.openItems.length;
        final paperBg = _paperToneColor(page, s);

        if (_readingMode) {
          return Scaffold(
            backgroundColor: tokens.bg,
            body: ImmersiveReaderView(
              tokens: tokens,
              page: page,
              textBoxes: _payload?.textBoxes ?? const <TextBoxItem>[],
              onClose: () => setState(() => _readingMode = false),
            ),
          );
        }

        return CallbackShortcuts(
          bindings: _buildShortcuts(tokens),
          child: Focus(
            focusNode: _shortcutFocus,
            autofocus: true,
            child: Scaffold(
              backgroundColor: paperBg,
              body: Stack(
                children: <Widget>[
                  // Always render paper surface immediately so editor is never blank
                  Positioned.fill(child: ColoredBox(color: paperBg)),

                  // Continuous Page Canvas (or immediate paper + non-blocking loading/error state)
                  if (_loadError != null)
                    Positioned.fill(
                      child: _buildErrorRecoveryCard(tokens, _loadError!),
                    )
                  else if (_isSectionLocked(page))
                    Positioned.fill(child: _buildSectionLockCard(tokens))
                  else if (_payload != null)
                    Positioned.fill(
                      child: ContinuousCanvas(
                        page: page,
                        inkDoc: _payload!.inkDoc,
                        textBoxes: _payload!.textBoxes,
                        vectorShapes: _payload!.vectorShapes,
                        accountingShapes: _payload!.accountingShapes,
                        activeTool: _activeTool,
                        settings: s,
                        activeVectorShapeKind: _activeShapeKind,
                        ruler: _ruler,
                        tokens: tokens,
                        controller: _canvasCtrl,
                        activeTextBoxId: _activeTextBoxId,
                        storage: widget.workspace.storage,
                        searchHighlights: _searchHighlights,
                        activeSearchHighlightIndex: _activeSearchHighlightIndex,
                        onScrolledDownChanged: (v) {
                          if (mounted && _scrolledDown != v) {
                            setState(() => _scrolledDown = v);
                          }
                        },
                        onRequestMissingBlob: widget.onRequestMissingBlob,
                        onLoadAssetBlob: _loadAssetBlob,
                        onPageExtraChanged: (key, value) {
                          final cur = widget.workspace.pageById(page.id);
                          if (cur != null) unawaited(_updateExtra(cur, key, value));
                        },
                        onCanvasPointerDown: _onCanvasPointerDown,
                        onRulerChange: (next) => setState(() => _ruler = next),
                        onViewportChanged: (vp) {
                          widget.workspace.saveViewport(page.id, vp);
                          _schedulePreviewCapture();
                        },
                        onInkCommitted: () {
                          widget.workspace.savePagePayload(page.id);
                          _schedulePreviewCapture();
                          if (mounted) setState(() {});
                        },
                        onTextBoxesChanged: (next) {
                          _payload!.textBoxes = next;
                          widget.workspace.savePagePayload(page.id);
                          setState(() {});
                        },
                        onVectorShapesChanged: (next) {
                          _payload!.vectorShapes = next;
                          widget.workspace.savePagePayload(page.id);
                          setState(() {});
                        },
                        onAccountingShapesChanged: (next) {
                          _payload!.accountingShapes = next;
                          widget.workspace.savePagePayload(page.id);
                          setState(() {});
                        },
                        onActiveTextBoxChanged: (id) {
                          setState(() => _activeTextBoxId = id);
                        },
                      ),
                    )
                  else if (_loading)
                    Positioned(
                      top: MediaQuery.of(context).padding.top + 68,
                      left: 0,
                      right: 0,
                      child: Center(
                        child: SlopGlassCard(
                          tokens: tokens,
                          strong: true,
                          borderRadius: 999,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 8,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: tokens.accent,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                'Loading ink & printouts...',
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
                    ),

                  // Straightedge Ruler Overlay
                  if (_ruler.visible)
                    Positioned(
                      left: _ruler.center.dx - _ruler.length / 2,
                      top: _ruler.center.dy - 26,
                      child: CanvasRulerOverlay(
                        ruler: _ruler,
                        tokens: tokens,
                        onChange: (next) => setState(() => _ruler = next),
                      ),
                    ),

              // Top-left Breadcrumb Pill + Inline Search + Top-right Circular Controls
              if (!_fullscreen && !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 10,
                  left: 14,
                  right: 14,
                  child: ValueListenableBuilder<bool>(
                    valueListenable: _canvasCtrl.inkingFadeNotifier,
                    builder: (context, faded, child) => AnimatedOpacity(
                      opacity: faded ? 0.16 : 1.0,
                      duration: const Duration(milliseconds: 180),
                      child: child,
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        // Website header: capsule (max 68/62/38/34vw) |
                        // centred flex-1 search (lg+) | utility cluster.
                        Flexible(
                          // Website capsule is `min-w-0 shrink`.
                          child: ConstrainedBox(
                          constraints: BoxConstraints(
                            maxWidth: MediaQuery.sizeOf(context).width *
                                (MediaQuery.sizeOf(context).width >= 1280
                                    ? 0.34
                                    : MediaQuery.sizeOf(context).width >= 1024
                                        ? 0.38
                                        : MediaQuery.sizeOf(context).width >= 640
                                            ? 0.62
                                            : 0.68),
                          ),
                          child: _buildBreadcrumbPill(tokens, page, nb, sec),
                        ),
                        ),
                        if (MediaQuery.sizeOf(context).width < 1024)
                          const Spacer(),
                        if (MediaQuery.sizeOf(context).width >= 1024) ...<Widget>[
                          Expanded(
                            child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: EditorSearchBar(
                              tokens: tokens,
                              page: page,
                              textBoxes:
                                  _payload?.textBoxes ?? const <TextBoxItem>[],
                              outline:
                                  _payload?.outline ?? const <OutlineEntry>[],
                              workspace: widget.workspace,
                              onHitsChanged: (rects, activeIdx) {
                                setState(() {
                                  _searchHighlights = rects;
                                  _activeSearchHighlightIndex = activeIdx;
                                });
                              },
                              onJumpToWorldY: _jumpToWorldY,
                              onOpenPage: widget.onSelectPage,
                            ),
                            ),
                          ),
                        ],
                        _buildTopRightControls(tokens, page),
                      ],
                    ),
                  ),
                )
              else
                Positioned(
                  top: MediaQuery.of(context).padding.top + 10,
                  right: 14,
                  child: SlopOrbButton(
                    tokens: tokens,
                    icon: Icons.fullscreen_exit,
                    tooltip: 'Exit Fullscreen',
                    onTap: () => setState(() => _fullscreen = false),
                  ),
                ),

              // Website `sidebar-edge-tab`: subtle middle-left pull tab
              // (click only, so Pencil hover never pops the drawer).
              if (!_sidebarOpen && !_fullscreen && !_readingMode)
                Positioned(
                  left: 6,
                  top: 0,
                  bottom: 0,
                  child: Center(
                    child: Tooltip(
                      message: 'Page overview',
                      child: GestureDetector(
                        onTap: () => setState(() => _sidebarOpen = true),
                        child: Opacity(
                          opacity: 0.6,
                          child: SlopGlassPill(
                            tokens: tokens,
                            padding: EdgeInsets.zero,
                            child: SizedBox(
                              width: 18,
                              height: 56,
                              child: Icon(
                                Icons.chevron_right,
                                size: 14,
                                color: tokens.textMuted,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),

              // Left Auto-hiding & Pinnable Sidebar
              if (_sidebarOpen && !_fullscreen && !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 64,
                  left: 14,
                  bottom: 86,
                  child: _buildLeftSidebar(tokens, page, nb, sec),
                ),

              // Right Auto-hiding & Pinnable Contents Drawer
              if (_contentsOpen &&
                  !_fullscreen &&
                  !_readingMode &&
                  _payload != null)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 64,
                  right: 14,
                  bottom: 86,
                  child: ContentsDrawer(
                    tokens: tokens,
                    outline: _payload!.outline,
                    currentPage: _canvasCtrl.currentVisiblePage,
                    pageCount: _canvasCtrl.slices.isEmpty
                        ? 1
                        : _canvasCtrl.slices.length,
                    onJumpToPage: _canvasCtrl.scrollToPage,
                    pinned: _contentsPinned,
                    onTogglePin: () =>
                        setState(() => _contentsPinned = !_contentsPinned),
                    onClose: () => setState(() => _contentsOpen = false),
                    onSelectEntry: (entry) {
                      _jumpToPage(entry.pageNumber);
                      if (!_contentsPinned) {
                        setState(() => _contentsOpen = false);
                      }
                    },
                    onAddChapter: () {
                      final pgNum = _canvasCtrl.currentVisiblePage;
                      final entry = OutlineEntry(
                        id: 'man_${DateTime.now().microsecondsSinceEpoch}',
                        title: 'Chapter (p.$pgNum)',
                        pageNumber: pgNum,
                        level: 1,
                        source: OutlineSource.manual,
                      );
                      _payload!.outline = <OutlineEntry>[
                        ..._payload!.outline,
                        entry,
                      ];
                      widget.workspace.savePagePayload(page.id);
                      setState(() {});
                    },
                    onRenameEntry: (entry, nextTitle) {
                      _payload!.outline = <OutlineEntry>[
                        for (final e in _payload!.outline)
                          if (e.id == entry.id)
                            e.copyWith(title: nextTitle)
                          else
                            e,
                      ];
                      widget.workspace.savePagePayload(page.id);
                      setState(() {});
                    },
                    onDeleteEntry: (id) {
                      _payload!.outline = _payload!.outline
                          .where((e) => e.id != id)
                          .toList();
                      widget.workspace.savePagePayload(page.id);
                      setState(() {});
                    },
                    onSetStartHere: (entry) {
                      final pgNum = _canvasCtrl.currentVisiblePage;
                      _payload!.outline = <OutlineEntry>[
                        for (final e in _payload!.outline)
                          if (e.id == entry.id)
                            e.copyWith(pageNumber: pgNum)
                          else
                            e,
                      ];
                      widget.workspace.savePagePayload(page.id);
                      setState(() {});
                    },
                  ),
                ),

              // Text Formatting Bar (ONLY visible in text mode!)
              if (_activeTool == InkTool.text &&
                  _activeTextBoxId != null &&
                  _payload != null &&
                  !_readingMode)
                Positioned(
                  bottom: 84,
                  left: 0,
                  right: 0,
                  child: Center(child: _buildTextFormatBar(tokens)),
                ),

              // Narrow-screen Search Overlay Sheet
              if (_narrowSearchOpen && !_fullscreen && !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 60,
                  left: 14,
                  right: 14,
                  child: EditorSearchBar(
                    tokens: tokens,
                    page: page,
                    textBoxes: _payload?.textBoxes ?? const <TextBoxItem>[],
                    outline: _payload?.outline ?? const <OutlineEntry>[],
                    workspace: widget.workspace,
                    autofocus: true,
                    onHitsChanged: (rects, activeIdx) {
                      setState(() {
                        _searchHighlights = rects;
                        _activeSearchHighlightIndex = activeIdx;
                      });
                    },
                    onJumpToWorldY: _jumpToWorldY,
                    onOpenPage: widget.onSelectPage,
                    onClose: () => setState(() => _narrowSearchOpen = false),
                  ),
                ),

              // Share PDF Popover
              if (_sharePdfState.phase != SharePdfPhase.idle &&
                  !_fullscreen &&
                  !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 60,
                  right: 18,
                  child: SharePdfPopover(
                    tokens: tokens,
                    state: _sharePdfState,
                    onShareNow: () {
                      final bytes = _preparedPdfBytes;
                      if (bytes != null) {
                        unawaited(_exportBytes(
                          bytes,
                          _sharePdfState.fileName ?? '${page.title}.pdf',
                          'application/pdf',
                        ));
                        setState(() => _sharePdfState = SharePdfState.idle);
                      } else {
                        unawaited(_startSharePdf(page));
                      }
                    },
                    onSavePdf: () {
                      final bytes = _preparedPdfBytes;
                      if (bytes != null) {
                        unawaited(_exportBytes(
                          bytes,
                          _sharePdfState.fileName ?? '${page.title}.pdf',
                          'application/pdf',
                        ));
                      }
                      setState(() => _sharePdfState = SharePdfState.idle);
                    },
                    onCancel: () =>
                        setState(() => _sharePdfState = SharePdfState.idle),
                    onMoreOptions: () {
                      setState(() => _sharePdfState = SharePdfState.idle);
                      unawaited(_showExportSheet(page));
                    },
                  ),
                ),

              // Active Popover (strictly ONE open at a time!)
              if (_openPopover != _EditorPopover.none &&
                  !_fullscreen &&
                  !_readingMode)
                _buildActivePopover(tokens, page, nb, sec, s),

              // Bottom-centre creative dock (website `editor-creative-dock`)
              if (!_fullscreen && !_readingMode)
                Positioned(
                  bottom: MediaQuery.of(context).padding.bottom + 12,
                  left: 12,
                  right: 12,
                  child: ValueListenableBuilder<bool>(
                    valueListenable: _canvasCtrl.inkingFadeNotifier,
                    builder: (context, faded, child) => AnimatedOpacity(
                      opacity: faded ? 0.16 : 1.0,
                      duration: const Duration(milliseconds: 180),
                      child: child,
                    ),
                    child: Align(
                      alignment: Alignment.bottomCenter,
                      child: _buildBottomDock(tokens, s, openTodoCount),
                    ),
                  ),
                ),

              // Bottom-right stack (website `sn-editor-br-stack`): jump-back
              // chip, clickable page pill, scroll-to-top orb and zoom pill.
              if (!_fullscreen && !_readingMode)
                Positioned(
                  bottom: MediaQuery.of(context).padding.bottom +
                      (MediaQuery.sizeOf(context).width >= 1280 ? 20 : 80),
                  right: 22 + (_contentsOpen ? 316 : 0),
                  child: _buildBottomRightStack(tokens),
                ),
            ],
          ),
        ),
      ),
    );
      },
    );
  }

  /// Live sync state replaces the old static green dot. Tap to force a sync
  /// when reconnect is needed or the last attempt failed.
  Widget _syncStatusDot(SlopTokens tokens) {
    final engine = widget.syncEngine;
    if (engine == null) {
      return const SizedBox(
        width: 7,
        height: 7,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Color(0xFF10B981),
            shape: BoxShape.circle,
          ),
        ),
      );
    }
    return AnimatedBuilder(
      animation: engine,
      builder: (context, _) {
        final status = engine.status;
        final color = switch (status.state) {
          SyncConnectionState.synced => const Color(0xFF10B981),
          SyncConnectionState.syncing => const Color(0xFFF59E0B),
          SyncConnectionState.error ||
          SyncConnectionState.reconnectNeeded =>
            const Color(0xFFF43F5E),
          SyncConnectionState.offline => tokens.textSubtle,
        };
        final time = status.lastSyncedAtMs == null
            ? ''
            : DateTime.fromMillisecondsSinceEpoch(status.lastSyncedAtMs!)
                .toLocal()
                .toString()
                .substring(11, 16);
        final label = switch (status.state) {
          SyncConnectionState.synced =>
            'Synced${time.isEmpty ? '' : ' $time'}',
          SyncConnectionState.syncing =>
            'Syncing ${status.pendingCount} change(s)',
          SyncConnectionState.reconnectNeeded =>
            'Reconnect needed · tap to retry',
          SyncConnectionState.error => 'Sync failed · tap to retry',
          SyncConnectionState.offline => 'Offline · ${status.pendingCount} queued',
        };
        return Tooltip(
          message: label,
          child: GestureDetector(
            onTap: status.state == SyncConnectionState.reconnectNeeded ||
                    status.state == SyncConnectionState.error
                ? () => unawaited(engine.syncNow(forcePull: true))
                : null,
            child: Container(
              width: 9,
              height: 9,
              decoration: BoxDecoration(
                color: color,
                shape: BoxShape.circle,
                boxShadow: [
                  BoxShadow(
                    color: color.withValues(alpha: 0.5),
                    blurRadius: 6,
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildBreadcrumbPill(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    NoteSection? sec,
  ) {
    final nbColor = hexToColor(nb?.colorHex ?? '#D97757');
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
      // Website capsule truncates each switcher instead of scrolling.
      child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.arrow_back,
              tooltip: 'Back to Dashboard',
              size: 30,
              onTap: widget.onBackDashboard,
            ),
            const SizedBox(width: 4),
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.view_sidebar_outlined,
              tooltip: 'Toggle Sidebar',
              size: 30,
              active: _sidebarOpen,
              onTap: () => setState(() => _sidebarOpen = !_sidebarOpen),
            ),
            const SizedBox(width: 6),
            Flexible(
              child: _breadcrumbDropdownChip(
              tokens,
              dotColor: nbColor,
              label: nb?.title ?? 'Notebook',
              tooltip: 'Switch notebook',
              onTap: () => _togglePopover(_EditorPopover.notebook),
            ),
            ),
            Text(' / ', style: TextStyle(color: tokens.textSubtle)),
            Flexible(
              child: _breadcrumbDropdownChip(
              tokens,
              label: sec?.title ?? 'Section',
              tooltip: 'Switch section',
              onTap: () => _togglePopover(_EditorPopover.section),
            ),
            ),
            Text(' / ', style: TextStyle(color: tokens.textSubtle)),
            Flexible(
              child: _breadcrumbDropdownChip(
              tokens,
              label: page.title,
              tooltip: 'Switch page (double-click to rename)',
              onTap: () => _togglePopover(_EditorPopover.page),
            ),
            ),
            const SizedBox(width: 6),
            _syncStatusDot(tokens),
            const SizedBox(width: 4),
          ],
      ),
    );
  }

  Widget _breadcrumbDropdownChip(
    SlopTokens tokens, {
    Color? dotColor,
    required String label,
    required VoidCallback onTap,
    String? tooltip,
  }) {
    final chip = InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        // Squeezed chips keep only the (ellipsised) label so the capsule
        // never overflows.
        child: LayoutBuilder(
          builder: (context, box) {
            final roomy = box.maxWidth >= 72;
            return Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (dotColor != null && roomy) ...<Widget>[
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: dotColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
            ],
            Flexible(
              child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 130),
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            ),
            if (roomy) ...<Widget>[
              const SizedBox(width: 2),
              Icon(
                Icons.keyboard_arrow_down,
                size: 15,
                color: tokens.textMuted,
              ),
            ],
          ],
        );
          },
        ),
      ),
    );
    return tooltip == null ? chip : Tooltip(message: tooltip, child: chip);
  }

  Widget _buildTopRightControls(SlopTokens tokens, NotePage page) {
    final width = MediaQuery.sizeOf(context).width;
    final isWide = width >= 1024; // website `lg`
    final isXl = width >= 1280; // website `xl`
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (!isWide) ...<Widget>[
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.search,
            tooltip: 'Find on page',
            size: 36,
            active: _narrowSearchOpen,
            onTap: () => setState(() => _narrowSearchOpen = !_narrowSearchOpen),
          ),
          const SizedBox(width: 6),
        ],
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.toc,
          tooltip: 'Contents',
          size: 36,
          active: _contentsOpen,
          onTap: () => setState(() => _contentsOpen = !_contentsOpen),
        ),
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.add,
          tooltip: 'Import / Insert',
          size: 36,
          active: _openPopover == _EditorPopover.addMenu,
          onTap: () => _togglePopover(_EditorPopover.addMenu),
        ),
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.tune,
          tooltip: 'Paper & Tools',
          size: 36,
          active: _openPopover == _EditorPopover.viewMenu,
          onTap: () => _togglePopover(_EditorPopover.viewMenu),
        ),
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.ios_share,
          tooltip: 'Share PDF',
          size: 36,
          active: _sharePdfState.phase != SharePdfPhase.idle,
          onTap: () => unawaited(_startSharePdf(page)),
        ),
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.more_horiz,
          tooltip: 'More actions',
          size: 36,
          active: _openPopover == _EditorPopover.moreMenu,
          onTap: () => _togglePopover(_EditorPopover.moreMenu),
        ),
        if (isXl) ...<Widget>[
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.settings_outlined,
          tooltip: 'Settings & Shortcuts',
          iconColor: tokens.textMuted,
          size: 36,
          onTap: () => showSettingsStudioDialog(
            context: context,
            tokens: tokens,
            settingsStore: widget.settingsStore,
            workspace: widget.workspace,
            previewStore: widget.previewStore,
            todoStore: widget.todoStore,
            syncEngine: widget.syncEngine,
          ),
        ),
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.open_in_full,
          tooltip: 'Fullscreen',
          size: 36,
          iconColor: tokens.textMuted,
          onTap: () => setState(() {
            _openPopover = _EditorPopover.none;
            _fullscreen = true;
          }),
        ),
        ],
      ],
    );
  }

  Widget _buildLeftSidebar(
    SlopTokens tokens,
    NotePage currentPage,
    NoteNotebook? nb,
    NoteSection? sec,
  ) {
    final pages = sec != null
        ? widget.workspace.pagesForSection(sec.id)
        : <NotePage>[];
    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 20,
      padding: const EdgeInsets.all(12),
      child: SizedBox(
        width: 240,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    sec?.title ?? 'Section',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                SlopOrbButton(
                  tokens: tokens,
                  tooltip: _sidebarPinned ? 'Unpin Sidebar' : 'Pin Sidebar',
                  icon: _sidebarPinned ? Icons.push_pin : Icons.push_pin_outlined,
                  size: 28,
                  active: _sidebarPinned,
                  onTap: () =>
                      setState(() {
                        _sidebarPinned = !_sidebarPinned;
                        widget.settingsStore.update(
                          widget.settingsStore.settings
                              .copyWith(overviewPinned: _sidebarPinned),
                        );
                      }),
                ),
              ],
            ),
            Text(
              'Pages (${pages.length})',
              style: TextStyle(color: tokens.textSubtle, fontSize: 11),
            ),
            const SizedBox(height: 8),
            Expanded(
              child: ListView.builder(
                itemCount: pages.length,
                itemBuilder: (context, idx) {
                  final pg = pages[idx];
                  final isCurrent = pg.id == currentPage.id;
                  final isSubpage = pg.parentPageId != null;
                  return Container(
                    margin: EdgeInsets.only(
                      bottom: 5,
                      left: isSubpage ? 16 : 0,
                    ),
                    decoration: BoxDecoration(
                      color: isCurrent ? tokens.accentSoft : tokens.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: isCurrent ? tokens.accent : tokens.glassBorder,
                      ),
                    ),
                    child: Material(
                      type: MaterialType.transparency,
                      child: ListTile(
                      dense: true,
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 2,
                      ),
                      onTap: () => widget.onSelectPage(pg),
                      title: Text(
                        pg.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: isCurrent ? tokens.accent : tokens.text,
                          fontSize: 12.5,
                          fontWeight:
                              isCurrent ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                      subtitle: Text(
                        '${pg.strokeCount} strokes · ${pg.printouts.length} docs',
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 10.5,
                        ),
                      ),
                      trailing: PopupMenuButton<String>(
                        icon: Icon(
                          Icons.more_horiz,
                          size: 15,
                          color: tokens.textSubtle,
                        ),
                        color: tokens.glassStrong,
                        onSelected: (action) async {
                          if (action == 'rename') {
                            _promptRenamePage(pg);
                          } else if (action == 'subpage' && nb != null && sec != null) {
                            final sub = await widget.workspace.createPage(
                              nb.id,
                              sec.id,
                              'Subpage',
                              parentPageId: pg.id,
                            );
                            widget.onSelectPage(sub);
                          } else if (action == 'delete') {
                            await widget.workspace.deletePage(pg.id);
                          }
                        },
                        itemBuilder: (_) => <PopupMenuEntry<String>>[
                          PopupMenuItem<String>(
                            value: 'rename',
                            child: Text(
                              'Rename',
                              style: TextStyle(color: tokens.text),
                            ),
                          ),
                          PopupMenuItem<String>(
                            value: 'subpage',
                            child: Text(
                              'Add Subpage',
                              style: TextStyle(color: tokens.text),
                            ),
                          ),
                          PopupMenuItem<String>(
                            value: 'delete',
                            child: Text(
                              'Move to Recycle Bin',
                              style: TextStyle(color: tokens.error),
                            ),
                          ),
                        ],
                      ),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 8),
            ElevatedButton.icon(
              onPressed: nb != null && sec != null
                  ? () async {
                      final pg = await widget.workspace.createPage(
                        nb.id,
                        sec.id,
                        'Page ${pages.length + 1}',
                      );
                      widget.onSelectPage(pg);
                    }
                  : null,
              style: ElevatedButton.styleFrom(
                backgroundColor: tokens.accent,
                foregroundColor: tokens.accentFg,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              icon: const Icon(Icons.add, size: 16),
              label: const Text('New Page', style: TextStyle(fontSize: 12.5)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBottomDock(
    SlopTokens tokens,
    SlopSettings s,
    int openTodoCount,
  ) {
    final inkDoc = _payload?.inkDoc;
    return EditorCreativeDock(
      tokens: tokens,
      settings: s,
      activeTool: _activeTool,
      canUndo: inkDoc?.canUndo ?? false,
      canRedo: inkDoc?.canRedo ?? false,
      onUndo: () {
        inkDoc?.undo();
        widget.workspace.savePagePayload(widget.pageId);
        setState(() {});
      },
      onRedo: () {
        inkDoc?.redo();
        widget.workspace.savePagePayload(widget.pageId);
        setState(() {});
      },
      onSelectTool: (tool) {
        _canvasCtrl.setActiveToolImmediate(tool);
        setState(() {
          _activeTool = tool;
          _openPopover = _EditorPopover.none;
        });
      },
      onSettingsChanged: widget.settingsStore.update,
      onColorPicked: (hex) {
        final cur = widget.settingsStore.settings;
        widget.settingsStore.update(
          _activeTool == InkTool.highlighter
              ? cur.copyWith(highlighterColorHex: hex)
              : cur.copyWith(penColorHex: hex),
        );
        if (_canvasCtrl.hasLassoSelection) {
          _canvasCtrl.recolorLassoSelection(hexToColor(hex).toARGB32());
        }
      },
      onInsertShape: _insertVectorShape,
      onPlaceAccounting: (tile, dropPos) {
        final spec = TemplateTray.resolveSpec(tile);
        _insertAccountingTemplate(
          spec.kind,
          handwrittenTitle: spec.handwritten,
          globalDropPos: dropPos,
        );
      },
      onPromoteSelection: ({required bool isMath}) =>
          _canvasCtrl.promoteLassoSelection(isMath: isMath),
      rulerVisible: _ruler.visible,
      onToggleRuler: () =>
          setState(() => _ruler = _ruler.copyWith(visible: !_ruler.visible)),
      openTodoCount: openTodoCount,
      closeSignal: _dockCloseSignal,
      onOpenTodos: () => showSlopcardsTodoOverlay(
        context: context,
        tokens: tokens,
        todoStore: widget.todoStore,
      ),
    );
  }

  /// Website `handleInsertVectorShape`: drops a default-sized shape near the
  /// viewport centre (cascading by 20px) and selects it.
  void _insertVectorShape(VectorShapeKind kind) {
    final payload = _payload;
    if (payload == null) return;
    final center = _canvasCtrl.getViewportWorldCenter();
    final offset = (payload.vectorShapes.length % 5) * 20.0;
    final linear = kind == VectorShapeKind.line || kind == VectorShapeKind.arrow;
    final square =
        kind == VectorShapeKind.ellipse || kind == VectorShapeKind.diamond;
    final item = VectorShapeItem(
      id: 'vshape_${DateTime.now().microsecondsSinceEpoch}_'
          '${math.Random().nextInt(99999)}',
      kind: kind,
      x: math.max(40.0, (center.dx - 80 + offset).roundToDouble()),
      y: math.max(40.0, (center.dy - 60 + offset).roundToDouble()),
      width: linear ? 180 : (square ? 140 : 160),
      height: linear ? 40 : (square ? 140 : 110),
      strokeColorHex: widget.settingsStore.settings.penColorHex,
      strokeWidth: 2.2,
    );
    payload.vectorShapes = <VectorShapeItem>[...payload.vectorShapes, item];
    widget.workspace.savePagePayload(widget.pageId);
    setState(() => _openPopover = _EditorPopover.none);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _canvasCtrl.selectVectorShape(item.id);
    });
  }

  /// Website `jumpToWorldY`: long jumps remember where you were for 12s so a
  /// Contents/search/go-to jump can be undone from the "Back to …" chip.
  void _jumpToWorldY(double y) {
    final from = _canvasCtrl.anchorWorldY;
    if ((y - from).abs() > _canvasCtrl.viewportWorldHeight * 1.2) {
      var label = 'previous spot';
      final slices = _canvasCtrl.slices;
      for (var i = 0; i < slices.length; i++) {
        if (slices[i].rowRect.top <= from + 40) label = 'p. ${i + 1}';
      }
      _jumpBackTimer?.cancel();
      setState(() => _jumpBack = (y: from, label: label));
      _jumpBackTimer = Timer(const Duration(seconds: 12), () {
        if (mounted) setState(() => _jumpBack = null);
      });
    }
    _canvasCtrl.scrollToWorldY(y);
  }

  void _jumpToPage(int oneBasedPage) {
    final slices = _canvasCtrl.slices;
    if (slices.isEmpty) {
      _canvasCtrl.scrollToPage(oneBasedPage);
      return;
    }
    final idx = (oneBasedPage - 1).clamp(0, slices.length - 1);
    _jumpToWorldY(slices[idx].rowRect.top - 12);
  }

  Widget _buildBottomRightStack(SlopTokens tokens) {
    final showZoom = MediaQuery.sizeOf(context).width >= 1024;
    return ValueListenableBuilder<StageVisiblePage?>(
      valueListenable: _canvasCtrl.visiblePageInfoNotifier,
      builder: (context, info, _) {
        final total = info?.pageCount ?? _canvasCtrl.slices.length;
        final cur = info?.pageNumber ?? _canvasCtrl.currentVisiblePage;
        final jump = _jumpBack;
        final items = <Widget>[
          if (jump != null)
            Tooltip(
              message: 'Go back to where you were',
              child: GestureDetector(
                onTap: () => _jumpToWorldY(jump.y),
                child: SlopGlassPill(
                  tokens: tokens,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 11,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(Icons.reply, size: 14, color: tokens.accent),
                      const SizedBox(width: 6),
                      Text(
                        'Back to ${jump.label}',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (total > 1 && _goToOpen)
            _GoToPageForm(
              tokens: tokens,
              total: total,
              onSubmit: (n) {
                setState(() => _goToOpen = false);
                _jumpToPage(n.clamp(1, total));
              },
            ),
          if (total > 1)
            Tooltip(
              message: 'Go to page',
              child: GestureDetector(
                onTap: () => setState(() {
                  final next = !_goToOpen;
                  _openPopover = _EditorPopover.none;
                  _goToOpen = next;
                }),
                child: SlopGlassPill(
                  tokens: tokens,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 11,
                  ),
                  child: Text.rich(
                    TextSpan(
                      style: TextStyle(
                        color: tokens.textMuted,
                        fontSize: 11,
                        fontFamily: tokens.monoFontFamily,
                      ),
                      children: <InlineSpan>[
                        TextSpan(
                          text: 'p. $cur',
                          style: TextStyle(
                            color: tokens.text,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        TextSpan(text: ' / $total'),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          if (_scrolledDown)
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.arrow_upward,
              tooltip: 'Scroll to top',
              size: 40,
              onTap: _canvasCtrl.scrollToTop,
            ),
          if (showZoom) _buildZoomPill(tokens),
        ];
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: <Widget>[
            for (var i = 0; i < items.length; i++) ...<Widget>[
              if (i > 0) const SizedBox(height: 8),
              items[i],
            ],
          ],
        );
      },
    );
  }

  Widget _buildZoomPill(SlopTokens tokens) {
    final mono = TextStyle(
      color: tokens.text,
      fontSize: 11,
      fontWeight: FontWeight.w500,
      fontFamily: tokens.monoFontFamily,
    );
    Widget roundBtn(IconData icon, String tip, VoidCallback onTap) => Tooltip(
          message: tip,
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(
              width: 28,
              height: 28,
              child: Icon(icon, size: 14, color: tokens.textMuted),
            ),
          ),
        );
    return SlopGlassPill(
      tokens: tokens,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      child: Material(
        type: MaterialType.transparency,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            roundBtn(Icons.remove, 'Zoom out', _canvasCtrl.zoomOut),
            ValueListenableBuilder<double>(
              valueListenable: _canvasCtrl.scaleNotifier,
              builder: (context, scale, _) => Tooltip(
                message: 'Zoom to 100% (keeps your place)',
                child: InkWell(
                  borderRadius: BorderRadius.circular(999),
                  onTap: _canvasCtrl.resetZoom100,
                  child: Container(
                    constraints: const BoxConstraints(minWidth: 52),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    alignment: Alignment.center,
                    child: Text('${(scale * 100).round()}%', style: mono),
                  ),
                ),
              ),
            ),
            roundBtn(Icons.add, 'Zoom in', _canvasCtrl.zoomIn),
            Tooltip(
              message: 'Fit content width',
              child: InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: _canvasCtrl.fitWidthPreservingContext,
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  child: Text(
                    'Fit',
                    style: mono.copyWith(color: tokens.accent),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTextFormatBar(SlopTokens tokens) {
    final idx =
        _payload!.textBoxes.indexWhere((tb) => tb.id == _activeTextBoxId);
    if (idx < 0) return const SizedBox.shrink();
    final tb = _payload!.textBoxes[idx];

    void updateTb(TextBoxItem next) {
      final list = List<TextBoxItem>.of(_payload!.textBoxes);
      list[idx] = next;
      _payload!.textBoxes = list;
      widget.workspace.savePagePayload(widget.pageId);
      setState(() {});
    }

    return SlopGlassPill(
      tokens: tokens,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.format_bold,
            tooltip: 'Bold',
            size: 28,
            active: tb.bold,
            onTap: () => updateTb(tb.copyWith(bold: !tb.bold)),
          ),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.format_italic,
            tooltip: 'Italic',
            size: 28,
            active: tb.italic,
            onTap: () => updateTb(tb.copyWith(italic: !tb.italic)),
          ),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.format_underline,
            tooltip: 'Underline',
            size: 28,
            active: tb.underline,
            onTap: () => updateTb(tb.copyWith(underline: !tb.underline)),
          ),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.text_decrease,
            tooltip: 'Smaller text',
            size: 28,
            onTap: () => updateTb(
              tb.copyWith(fontSize: (tb.fontSize - 2).clamp(10.0, 36.0)),
            ),
          ),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.text_increase,
            tooltip: 'Larger text',
            size: 28,
            onTap: () => updateTb(
              tb.copyWith(fontSize: (tb.fontSize + 2).clamp(10.0, 36.0)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildActivePopover(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    NoteSection? sec,
    SlopSettings s,
  ) {
    final isTop = _openPopover == _EditorPopover.notebook ||
        _openPopover == _EditorPopover.section ||
        _openPopover == _EditorPopover.page ||
        _openPopover == _EditorPopover.addMenu ||
        _openPopover == _EditorPopover.viewMenu ||
        _openPopover == _EditorPopover.moreMenu;

    return Positioned(
      top: isTop ? MediaQuery.of(context).padding.top + 64 : null,
      bottom: isTop ? null : MediaQuery.of(context).padding.bottom + 76,
      left: (_openPopover == _EditorPopover.notebook ||
              _openPopover == _EditorPopover.section ||
              _openPopover == _EditorPopover.page)
          ? 18
          : null,
      right: (_openPopover == _EditorPopover.addMenu ||
              _openPopover == _EditorPopover.viewMenu ||
              _openPopover == _EditorPopover.moreMenu)
          ? 18
          : ((!isTop) ? 140 : null),
      child: SlopGlassCard(
        tokens: tokens,
        strong: true,
        borderRadius: switch (_openPopover) {
          _EditorPopover.viewMenu || _EditorPopover.addMenu => 28,
          _EditorPopover.moreMenu => 26,
          _ => 18,
        },
        padding: EdgeInsets.all(
          _openPopover == _EditorPopover.viewMenu
              ? 16
              : (_openPopover == _EditorPopover.moreMenu ? 8 : 12),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: SizedBox(
            width: switch (_openPopover) {
              _EditorPopover.viewMenu => 288,
              _EditorPopover.addMenu => 264,
              _EditorPopover.moreMenu =>
                MediaQuery.sizeOf(context).width >= 1280 ? 528 : 288,
              _ => 260,
            },
            child: _popoverContent(tokens, page, nb, sec, s),
          ),
        ),
      ),
    );
  }

  Widget _popoverContent(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    NoteSection? sec,
    SlopSettings s,
  ) {
    switch (_openPopover) {
      case _EditorPopover.notebook:
        final nbs = widget.workspace.activeNotebooks;
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Text('NOTEBOOKS', style: _monoLabel(tokens)),
            ),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 256),
              child: ListView(
                shrinkWrap: true,
                children: <Widget>[
                  for (final item in nbs)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 2),
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: InkWell(
                              borderRadius: BorderRadius.circular(14),
                              onTap: () {
                                setState(
                                  () => _openPopover = _EditorPopover.none,
                                );
                                final pages =
                                    widget.workspace.pagesForNotebook(item.id);
                                final target =
                                    widget.workspace.pageById(item.lastPageId) ??
                                        (pages.isNotEmpty ? pages.first : null);
                                if (target != null) widget.onSelectPage(target);
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: item.id == page.notebookId
                                      ? tokens.activeBg
                                      : Colors.transparent,
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: Row(
                                  children: <Widget>[
                                    Container(
                                      width: 10,
                                      height: 10,
                                      decoration: BoxDecoration(
                                        color: hexToColor(item.colorHex),
                                        shape: BoxShape.circle,
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        item.title,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: item.id == page.notebookId
                                              ? tokens.activeInk
                                              : tokens.text,
                                          fontSize: 13,
                                          fontWeight: item.id == page.notebookId
                                              ? FontWeight.w600
                                              : FontWeight.w400,
                                        ),
                                      ),
                                    ),
                                    if ((item.folder ?? '').isNotEmpty)
                                      Padding(
                                        padding: const EdgeInsets.only(left: 8),
                                        child: Text(
                                          item.folder!,
                                          style: TextStyle(
                                            color: (item.id == page.notebookId
                                                    ? tokens.activeInk
                                                    : tokens.text)
                                                .withValues(alpha: 0.7),
                                            fontSize: 10,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          if (item.id != page.notebookId)
                            Tooltip(
                              message: 'Move this page to ${item.title}',
                              child: InkWell(
                                customBorder: const CircleBorder(),
                                onTap: () =>
                                    unawaited(_movePageToNotebook(page, item)),
                                child: SizedBox(
                                  width: 32,
                                  height: 32,
                                  child: Icon(
                                    Icons.drive_file_move_outlined,
                                    size: 15,
                                    color: tokens.textMuted,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
              child: Text.rich(
                TextSpan(
                  style: TextStyle(color: tokens.textSubtle, fontSize: 10),
                  children: <InlineSpan>[
                    const TextSpan(text: 'Tap a notebook to open it, or '),
                    WidgetSpan(
                      alignment: PlaceholderAlignment.middle,
                      child: Icon(
                        Icons.drive_file_move_outlined,
                        size: 12,
                        color: tokens.textSubtle,
                      ),
                    ),
                    const TextSpan(text: ' to move this page there.'),
                  ],
                ),
              ),
            ),
          ],
        );

      case _EditorPopover.section:
        final secs = nb != null
            ? widget.workspace.sectionsForNotebook(nb.id)
            : <NoteSection>[];
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (final item in secs)
              ListTile(
                dense: true,
                title: Text(
                  item.title,
                  style: TextStyle(color: tokens.text, fontSize: 13),
                ),
                onTap: () async {
                  setState(() => _openPopover = _EditorPopover.none);
                  final pages = widget.workspace.pagesForSection(item.id);
                  if (pages.isNotEmpty) {
                    widget.onSelectPage(pages.first);
                  } else if (nb != null) {
                    final created = await widget.workspace.createPage(
                      nb.id,
                      item.id,
                      'Page 1',
                    );
                    widget.onSelectPage(created);
                  }
                },
              ),
            if (nb != null)
              TextButton.icon(
                onPressed: () async {
                  final newSec = await widget.workspace.createSection(
                    nb.id,
                    'Section ${secs.length + 1}',
                  );
                  final newPg = await widget.workspace.createPage(
                    nb.id,
                    newSec.id,
                    'Page 1',
                  );
                  if (mounted) {
                    setState(() => _openPopover = _EditorPopover.none);
                    widget.onSelectPage(newPg);
                  }
                },
                icon: Icon(Icons.add, size: 16, color: tokens.accent),
                label: Text(
                  'New Section',
                  style: TextStyle(color: tokens.accent),
                ),
              ),
          ],
        );

      case _EditorPopover.page:
        final pages = sec != null
            ? widget.workspace.pagesForSection(sec.id)
            : <NotePage>[];
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (final item in pages)
              ListTile(
                dense: true,
                title: Text(
                  item.title,
                  style: TextStyle(color: tokens.text, fontSize: 13),
                ),
                onTap: () {
                  setState(() => _openPopover = _EditorPopover.none);
                  widget.onSelectPage(item);
                },
              ),
            TextButton.icon(
              onPressed: () {
                setState(() => _openPopover = _EditorPopover.none);
                _promptRenamePage(page);
              },
              icon: Icon(Icons.edit_outlined, size: 16, color: tokens.accent),
              label: Text(
                'Rename Current Page',
                style: TextStyle(color: tokens.accent),
              ),
            ),
          ],
        );

      case _EditorPopover.addMenu:
        Widget plain(IconData icon, String label, VoidCallback onTap) =>
            InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: () {
                setState(() => _openPopover = _EditorPopover.none);
                onTap();
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                child: Row(
                  children: <Widget>[
                    Icon(icon, size: 14, color: tokens.textMuted),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        label,
                        style: TextStyle(color: tokens.text, fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
              child: Text('INSERT ONTO PAGE', style: _monoLabel(tokens)),
            ),
            InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: () {
                setState(() => _openPopover = _EditorPopover.none);
                _importIntoPage(page);
              },
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: tokens.accent,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.upload_file,
                        size: 14,
                        color: Colors.white,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Flexible(
                      child: Text(
                        'PDF / Office Printout',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.accent,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 6),
            _grid2(<Widget>[
              plain(Icons.image_outlined, 'Picture',
                  () => unawaited(_insertPicture(page))),
              plain(Icons.mic_none, 'Audio',
                  () => unawaited(_insertAudioClip(page))),
              plain(Icons.title, 'Text Box', () => _insertTextBox(page)),
              plain(Icons.check_box_outlined, 'Checklist',
                  () => _insertTextBox(page, checklist: true)),
              plain(Icons.table_chart_outlined, 'Table',
                  () => unawaited(_insertTable(page))),
              plain(Icons.public, 'Web Clip', () {
                showWebClipperModal(
                  context: context,
                  tokens: tokens,
                  workspace: widget.workspace,
                  settingsStore: widget.settingsStore,
                  onOpenPage: widget.onSelectPage,
                  initialNotebookId: page.notebookId,
                );
              }),
            ]),
            const SizedBox(height: 10),
            Container(height: 1, color: tokens.glassBorder),
            const SizedBox(height: 10),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Row(
                children: <Widget>[
                  Text('PIN TAG', style: _monoLabel(tokens)),
                  const Spacer(),
                  GestureDetector(
                    onTap: () {
                      setState(() => _openPopover = _EditorPopover.none);
                      unawaited(_showTagDialog(page));
                    },
                    child: Text(
                      'Find Tags',
                      style: TextStyle(
                        color: tokens.accent,
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: Wrap(
                spacing: 4,
                runSpacing: 4,
                children: <Widget>[
                  for (final kind in const <String>[
                    'todo',
                    'important',
                    'question',
                    'definition',
                  ])
                    GestureDetector(
                      onTap: () {
                        setState(() => _openPopover = _EditorPopover.none);
                        unawaited(_pinTag(page, kind));
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.surfaceSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              Icons.sell_outlined,
                              size: 12,
                              color: tokens.accent,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              kind[0].toUpperCase() + kind.substring(1),
                              style: TextStyle(color: tokens.text, fontSize: 11),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        );

      case _EditorPopover.viewMenu:
        return _buildPageStudio(tokens, page, s);

      case _EditorPopover.moreMenu:
        final nbTitle =
            widget.workspace.notebookById(page.notebookId)?.title ??
                'All pages in this notebook';
        final isXl = MediaQuery.sizeOf(context).width >= 1280;
        void run(Future<void> Function() action) {
          setState(() => _openPopover = _EditorPopover.none);
          unawaited(action());
        }
        final exportRows = <Widget>[
          _moreRow(tokens, Icons.download_outlined, 'Download PDF',
              'This page · vector, with bookmarks', () => run(() => _exportPdf(page))),
          _moreRow(tokens, Icons.library_books_outlined, 'Whole notebook PDF',
              nbTitle, () => run(() => _exportNotebookPdf(page))),
          _moreRow(tokens, Icons.image_outlined, 'PNG image',
              '300 DPI, for printing', () => run(() => _exportPng(page))),
          _moreRow(tokens, Icons.code, 'SVG vector', 'Ink, shapes and text',
              () => run(() => _exportSvg(page))),
        ];
        final studyRows = <Widget>[
          _moreRow(tokens, Icons.auto_awesome, 'Make flashcards…',
              'SlopCards · Gemini or CSV', () => run(() => _showExportSheet(page))),
          _moreRow(tokens, Icons.table_chart_outlined, 'SlopCards CSV',
              'Download a deck file', () => run(() => _exportSlopcardsCsv(page))),
          _moreRow(tokens, Icons.check_box_outlined, 'Send to-dos to Tasks…',
              'SlopCards Tasks', () => run(() => _showExportSheet(page))),
          _moreRow(tokens, Icons.tag, 'Go to page…',
              OsShortcuts.detect().format('Mod+G'), () {
            setState(() {
              _openPopover = _EditorPopover.none;
              _goToOpen = true;
            });
          }),
        ];
        Widget section(String label, List<Widget> rows) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
                  child: Text(label, style: _monoLabel(tokens)),
                ),
                ...rows,
              ],
            );
        final narrowExtras = <Widget>[
          Container(
            height: 1,
            margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            color: tokens.glassBorder,
          ),
          _moreRow(tokens, Icons.settings_outlined, 'Settings', null, () {
            setState(() => _openPopover = _EditorPopover.none);
            showSettingsStudioDialog(
              context: context,
              tokens: tokens,
              settingsStore: widget.settingsStore,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              todoStore: widget.todoStore,
              syncEngine: widget.syncEngine,
            );
          }, plainIcon: true),
          _moreRow(tokens, Icons.open_in_full, 'Zen fullscreen', null, () {
            setState(() {
              _openPopover = _EditorPopover.none;
              _fullscreen = true;
            });
          }, plainIcon: true),
        ];
        return ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.78 - 16,
          ),
          child: SingleChildScrollView(
            child: isXl
                ? Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Expanded(child: section('EXPORT', exportRows)),
                      const SizedBox(width: 8),
                      Expanded(child: section('STUDY', studyRows)),
                    ],
                  )
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      section('EXPORT', exportRows),
                      section('STUDY', studyRows),
                      ...narrowExtras,
                    ],
                  ),
          ),
        );

      case _EditorPopover.none:
        return const SizedBox.shrink();
    }
  }

  Future<void> _promptRenamePage(NotePage page) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController(text: page.title);
    final next = await showDialog<String>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Rename Page',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 12),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              onSubmitted: (v) => Navigator.pop(ctx, v),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: Text(
                    'Cancel',
                    style: TextStyle(color: tokens.textMuted),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: () => Navigator.pop(ctx, ctrl.text),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: tokens.accent,
                    foregroundColor: tokens.accentFg,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  child: const Text('Save'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    if (next != null && next.trim().isNotEmpty) {
      await widget.workspace.renamePage(page.id, next.trim());
    }
  }
}

/// Website go-to-page form (`Page 1–N` + Go) shown above the page pill.
class _GoToPageForm extends StatefulWidget {
  const _GoToPageForm({
    required this.tokens,
    required this.total,
    required this.onSubmit,
  });

  final SlopTokens tokens;
  final int total;
  final ValueChanged<int> onSubmit;

  @override
  State<_GoToPageForm> createState() => _GoToPageFormState();
}

class _GoToPageFormState extends State<_GoToPageForm> {
  final TextEditingController _ctrl = TextEditingController();

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    final n = int.tryParse(_ctrl.text.trim());
    if (n == null || n < 1) return;
    widget.onSubmit(n);
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    return SizedBox(
      width: 224,
      child: SlopGlassCard(
        tokens: t,
        strong: true,
        borderRadius: 22,
        padding: const EdgeInsets.all(8),
        child: Row(
          children: <Widget>[
            Expanded(
              child: SlopGlassTextField(
                tokens: t,
                controller: _ctrl,
                autofocus: true,
                hintText: 'Page 1–${widget.total}',
                onSubmitted: (_) => _submit(),
              ),
            ),
            const SizedBox(width: 8),
            SlopGlassButton(
              tokens: t,
              label: 'Go',
              primary: true,
              onPressed: _submit,
            ),
          ],
        ),
      ),
    );
  }
}

/// Port of the website `PasswordLockModal`.
class _PasswordLockDialog extends StatefulWidget {
  const _PasswordLockDialog({
    required this.tokens,
    required this.title,
    required this.isLocked,
    required this.onSubmit,
  });

  final SlopTokens tokens;
  final String title;
  final bool isLocked;

  /// Returns false when the password is wrong (keeps the dialog open).
  final Future<bool> Function(String password) onSubmit;

  @override
  State<_PasswordLockDialog> createState() => _PasswordLockDialogState();
}

class _PasswordLockDialogState extends State<_PasswordLockDialog> {
  final TextEditingController _ctrl = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final ok = await widget.onSubmit(_ctrl.text);
    if (!mounted) return;
    if (ok) {
      Navigator.pop(context);
    } else {
      setState(() {
        _busy = false;
        _error = 'Incorrect password.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    return SlopGlassModal(
      tokens: t,
      maxWidth: 384,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              SlopOrbButton(
                tokens: t,
                icon: Icons.lock_outline,
                size: 32,
                iconColor: t.accent,
                onTap: null,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: t.text,
                    fontSize: 20,
                    fontWeight: FontWeight.w500,
                    fontFamily: t.serifFamily,
                  ),
                ),
              ),
              SlopOrbButton(
                tokens: t,
                icon: Icons.close,
                tooltip: 'Close',
                size: 32,
                iconColor: t.textMuted,
                onTap: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Container(height: 1, color: t.glassBorder),
          const SizedBox(height: 16),
          SlopGlassTextField(
            tokens: t,
            controller: _ctrl,
            obscureText: true,
            autofocus: true,
            hintText: widget.isLocked
                ? 'Enter section password'
                : 'New password (blank removes lock)',
            onSubmitted: (_) => unawaited(_submit()),
          ),
          if (_error != null) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: const TextStyle(color: Color(0xFFF43F5E), fontSize: 12),
            ),
          ],
          const SizedBox(height: 12),
          SlopGlassButton(
            tokens: t,
            label: widget.isLocked ? 'Unlock' : 'Save Password',
            primary: true,
            expand: true,
            loading: _busy,
            onPressed: () => unawaited(_submit()),
          ),
        ],
      ),
    );
  }
}
