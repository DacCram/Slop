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
import '../widgets/command_palette.dart';
import '../widgets/contents_drawer.dart';
import '../widgets/continuous_canvas.dart';
import '../widgets/editor_creative_dock.dart';
import '../widgets/editor_search_bar.dart';
import '../widgets/glass/glass.dart';
import '../widgets/immersive_reader_view.dart';
import '../widgets/notes_theme_picker.dart';
import '../widgets/pages_drawer.dart';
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

  // Anchors for the glass popovers (each popover hangs off its trigger).
  final GlobalKey _stackKey = GlobalKey();
  final GlobalKey _notebookChipKey = GlobalKey();
  final GlobalKey _sectionChipKey = GlobalKey();
  final GlobalKey _pageChipKey = GlobalKey();
  final GlobalKey _insertOrbKey = GlobalKey();
  final GlobalKey _studioOrbKey = GlobalKey();
  final GlobalKey _shareOrbKey = GlobalKey();
  final GlobalKey _moreOrbKey = GlobalKey();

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
    // The app-wide shortcut Focus (main.dart) autofocuses first, so the
    // editor's own autofocus never wins: claim focus once mounted so Escape,
    // V/B/H/E/L/T and the undo keys reach the editor.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _reclaimShortcutFocus();
    });
  }

  /// Moves keyboard focus back to the editor's shortcut node unless a text
  /// field (or something inside the editor) already holds it.
  void _reclaimShortcutFocus() {
    if (_shortcutFocus.context == null) return;
    if (_shortcutFocus.hasFocus || _isTextFieldFocused()) return;
    _shortcutFocus.requestFocus();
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
    final opening = _openPopover != target;
    setState(() {
      _openPopover = opening ? target : _EditorPopover.none;
      // Strictly one popover at a time: opening a top-bar popover closes
      // the rail's colour ring / shapes sheet and the go-to form.
      if (opening) {
        _goToOpen = false;
        _dockCloseSignal++;
      }
    });
    _reclaimShortcutFocus();
  }

  /// Closes every editor and rail popover (website `closeAllPopovers`),
  /// plus the narrow search sheet, which would cover a drawer's header.
  void _closeAllPopovers() {
    _narrowSearchOpen = false;
    if (_openPopover == _EditorPopover.none && !_goToOpen) {
      _dockCloseSignal++;
      return;
    }
    _openPopover = _EditorPopover.none;
    _goToOpen = false;
    _dockCloseSignal++;
  }

  void _onCanvasPointerDown() {
    _reclaimShortcutFocus();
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
    return GlassPressable(
      onPressed: onTap,
      pressScale: 0.98,
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.press),
        constraints: const BoxConstraints(minHeight: 48),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        decoration: BoxDecoration(
          color: state.hovered || state.pressed || state.focused
              ? tokens.surfaceSoftHover
              : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          children: <Widget>[
            if (plainIcon)
              SizedBox(
                width: 34,
                height: 34,
                child: Icon(icon, size: 17, color: tokens.textMuted),
              )
            else
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 16, color: tokens.accent),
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
                    _closeOrb(tokens, () => Navigator.pop(ctx)),
                  ],
                ),
                const SizedBox(height: 14),
                Align(
                  alignment: Alignment.centerLeft,
                  child: BeadSelector<String>(
                    tokens: tokens,
                    trackStyle: BeadTrackStyle.inset,
                    thickness: 38,
                    fontSize: 12.5,
                    selected: 'tags',
                    options: const <BeadOption<String>>[
                      BeadOption<String>(
                        value: 'todos',
                        label: 'SlopCards To-dos',
                      ),
                      BeadOption<String>(value: 'tags', label: 'Note Tags'),
                    ],
                    onSelected: (v) {
                      if (v != 'todos') return;
                      Navigator.pop(ctx);
                      showSlopcardsTodoOverlay(
                        context: context,
                        tokens: tokens,
                        todoStore: widget.todoStore,
                      );
                    },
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
                      GlassCapsule(
                        tokens: tokens,
                        label: _sentence(k),
                        variant: GlassCapsuleVariant.ghost,
                        background: filter == k ? null : tokens.surfaceSoft,
                        selected: filter == k,
                        height: 32,
                        fontSize: 12,
                        onPressed: () => setStateDialog(() => filter = k),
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
                              borderRadius: BorderRadius.circular(24),
                              onTap: () {
                                Navigator.pop(ctx);
                                widget.onSelectPage(it.page);
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 18,
                                  vertical: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.surfaceSoft,
                                  borderRadius: BorderRadius.circular(24),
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
                                        _sentence(it.kind),
                                        style: TextStyle(
                                          color: tokens.accent,
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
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
              page.printouts.isEmpty
                  ? page.title
                  : '${page.title}, ${page.printouts.length} printout(s)',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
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
              _moreRow(
                tokens,
                Icons.ios_share_outlined,
                option.key,
                null,
                () {
                  Navigator.pop(ctx);
                  option.value();
                },
              ),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                GlassCapsule(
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
    return DecoratedBox(
      decoration: BoxDecoration(gradient: tokens.deskGradient),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: GlassSheet(
            tokens: tokens,
            width: 360,
            padding: const EdgeInsets.fromLTRB(28, 30, 28, 26),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _statusOrb(tokens, Icons.lock_outline_rounded),
                const SizedBox(height: 18),
                Text(
                  'Section “$title” is locked',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 22,
                    height: 1.2,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'Enter the section password to keep writing.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: tokens.textMuted, fontSize: 13),
                ),
                const SizedBox(height: 20),
                GlassCapsule(
                  tokens: tokens,
                  label: 'Unlock Section',
                  icon: Icons.lock_open_rounded,
                  variant: GlassCapsuleVariant.primary,
                  height: 44,
                  onPressed: () {
                    if (current != null) {
                      unawaited(_showSectionLockDialog(current));
                    }
                  },
                ),
              ],
            ),
          ),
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
                    _closeOrb(tokens, () => Navigator.pop(ctx)),
                  ],
                ),
                const SizedBox(height: 16),
                GlassCapsule(
                  tokens: tokens,
                  label: 'Save Snapshot Now',
                  icon: Icons.add_rounded,
                  variant: GlassCapsuleVariant.primary,
                  expand: true,
                  height: 44,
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
                              padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
                              decoration: BoxDecoration(
                                color: tokens.surfaceSoft,
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Row(
                                children: <Widget>[
                                  Container(
                                    width: 34,
                                    height: 34,
                                    decoration: BoxDecoration(
                                      color: tokens.accentSoft,
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      Icons.history_rounded,
                                      size: 16,
                                      color: tokens.accent,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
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
                                          '${created == null ? '' : '${created.day}/${created.month}/${created.year}, ${_hhmm(created)}, '}'
                                          '$strokeCount strokes',
                                          style: TextStyle(
                                            color: tokens.textMuted,
                                            fontSize: 11.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  GlassCapsule(
                                    tokens: tokens,
                                    label: 'Restore',
                                    height: 34,
                                    fontSize: 12.5,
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

  /// Sentence-case group label inside popovers and sheets (replaces the
  /// website's tracked ALL-CAPS eyebrows).
  Widget _groupLabel(SlopTokens tokens, String text, {Widget? trailing}) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              text,
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }

  static String _sentence(String s) =>
      s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

  /// Circular close control shared by every editor dialog.
  Widget _closeOrb(SlopTokens tokens, VoidCallback onPressed) => GlassOrb(
        tokens: tokens,
        icon: Icons.close,
        tooltip: 'Close',
        size: 36,
        variant: GlassOrbVariant.plain,
        iconColor: tokens.textMuted,
        onPressed: onPressed,
      );

  /// Non-interactive circular status glyph (lock, error) for empty states.
  Widget _statusOrb(SlopTokens tokens, IconData icon, {Color? color}) {
    final c = color ?? tokens.accent;
    return Container(
      width: 56,
      height: 56,
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.12),
        shape: BoxShape.circle,
        border: Border.all(color: c.withValues(alpha: 0.18)),
      ),
      child: Icon(icon, size: 26, color: c),
    );
  }

  /// Segmented choice inside a glass sheet: an inset capsule track with a
  /// sliding glass bead on the selected option.
  Widget _studioSegmented<T>(
    SlopTokens tokens, {
    required List<({T value, String label})> options,
    required T? selected,
    required ValueChanged<T>? onSelect,
  }) {
    return BeadSelector<T>(
      tokens: tokens,
      trackStyle: BeadTrackStyle.inset,
      expand: true,
      thickness: 40,
      fontSize: 12.5,
      selected: selected,
      onSelected: onSelect,
      options: <BeadOption<T>>[
        for (final o in options) BeadOption<T>(value: o.value, label: o.label),
      ],
    );
  }

  Widget _studioToggle(
    SlopTokens tokens,
    String label,
    bool on,
    VoidCallback onTap, {
    bool accentWhenOn = false,
    String? tooltip,
  }) {
    return GlassCapsule(
      tokens: tokens,
      label: label,
      tooltip: tooltip,
      height: 36,
      fontSize: 12,
      expand: true,
      variant: on && accentWhenOn
          ? GlassCapsuleVariant.primary
          : GlassCapsuleVariant.ghost,
      selected: on && !accentWhenOn,
      background: on ? null : tokens.surfaceSoft,
      onPressed: onTap,
    );
  }

  Widget _studioAction(
    SlopTokens tokens,
    IconData icon,
    String label,
    VoidCallback? onTap, {
    bool accent = false,
    bool iconAccent = false,
  }) {
    return GlassCapsule(
      tokens: tokens,
      label: label,
      icon: icon,
      iconColor: iconAccent || accent ? tokens.accent : null,
      foreground: accent ? tokens.accent : null,
      background: accent ? tokens.accentSoft : tokens.surfaceSoft,
      variant: GlassCapsuleVariant.ghost,
      expand: true,
      height: 38,
      fontSize: 12.5,
      onPressed: onTap,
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
    final railChoice = MediaQuery.sizeOf(context).width >= 640;
    void update(SlopSettings next) => widget.settingsStore.update(next);
    void close() => setState(() => _openPopover = _EditorPopover.none);
    double? annotationSel;
    if (hasPrintouts) {
      for (final v in const <double>[0, 120, 240, 360]) {
        if (page.printouts
            .every((pr) => (pr.annotationExtensionPt ?? 0) == v)) {
          annotationSel = v;
          break;
        }
      }
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 0, 0, 14),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'Page Studio',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 21,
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
        ),
        _groupLabel(tokens, 'Paper ruling'),
        _studioSegmented<PaperTemplate>(
          tokens,
          options: <({PaperTemplate value, String label})>[
            for (final tpl in const <PaperTemplate>[
              PaperTemplate.blank,
              PaperTemplate.lined,
              PaperTemplate.grid,
              PaperTemplate.dotted,
            ])
              (value: tpl, label: _sentence(tpl.name)),
          ],
          selected: page.paperTemplate,
          onSelect: (v) => widget.workspace.updatePageMeta(
            page.id,
            (cur) => cur.copyWith(paperTemplate: v),
          ),
        ),
        const SizedBox(height: 16),
        _groupLabel(tokens, 'Paper tone'),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2),
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            children: <Widget>[
              for (final info in kPaperTones)
                GlassPressable(
                  tooltip: info.label,
                  selected: page.paperTone == info.tone,
                  onPressed: () => widget.workspace.updatePageMeta(
                    page.id,
                    (cur) => cur.copyWith(paperTone: info.tone),
                  ),
                  builder: (context, state) => ColorSwatchCircle(
                    tokens: tokens,
                    color: hexToColor(info.hex),
                    size: 36,
                    selected: page.paperTone == info.tone,
                    focused: state.focused,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        _groupLabel(tokens, 'Page format'),
        _studioSegmented<String>(
          tokens,
          options: const <({String value, String label})>[
            (value: 'continuous', label: 'Infinite'),
            (value: 'a4', label: 'A4'),
            (value: 'a5', label: 'A5'),
            (value: 'a6', label: 'A6'),
          ],
          selected: paperSize,
          onSelect: (v) {
            unawaited(_updateExtra(page, 'paperSize', v));
            setState(() {});
          },
        ),
        const SizedBox(height: 16),
        _groupLabel(tokens, 'Annotation space'),
        Tooltip(
          message: 'Extend the printout with matching notebook paper and ruling',
          child: _studioSegmented<double>(
            tokens,
            options: const <({double value, String label})>[
              (value: 0, label: 'None'),
              (value: 120, label: 'S'),
              (value: 240, label: 'M'),
              (value: 360, label: 'L'),
            ],
            selected: annotationSel,
            onSelect: hasPrintouts
                ? (v) => unawaited(_setAnnotationExtension(page, v))
                : null,
          ),
        ),
        if (!hasPrintouts)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
            child: Text(
              'Import a printout to add writing space around it.',
              style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
            ),
          ),
        const SizedBox(height: 16),
        _groupLabel(tokens, 'Writing'),
        _grid2(<Widget>[
          _studioToggle(
            tokens,
            'Shape Snap: ${s.shapeSnapEnabled ? 'On' : 'Off'}',
            s.shapeSnapEnabled,
            () => update(s.copyWith(shapeSnapEnabled: !s.shapeSnapEnabled)),
          ),
          _studioToggle(
            tokens,
            'Straight Highlight: '
            '${s.highlighterStraightenEnabled ? 'On' : 'Off'}',
            s.highlighterStraightenEnabled,
            () => update(
              s.copyWith(
                highlighterStraightenEnabled: !s.highlighterStraightenEnabled,
              ),
            ),
            tooltip: 'Hold the highlighter still to straighten it into a line',
          ),
          _studioToggle(
            tokens,
            'Fade Toolbars: ${s.autoFadeChromeEnabled ? 'On' : 'Off'}',
            s.autoFadeChromeEnabled,
            () => update(
              s.copyWith(autoFadeChromeEnabled: !s.autoFadeChromeEnabled),
            ),
            tooltip: 'Fade the toolbars while you write',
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
        if (railChoice) ...<Widget>[
          const SizedBox(height: 16),
          _groupLabel(tokens, 'Tool rail side'),
          BeadSelector<ToolRailSide>(
            tokens: tokens,
            trackStyle: BeadTrackStyle.inset,
            expand: true,
            thickness: 40,
            iconSize: 16,
            fontSize: 12.5,
            selected: s.toolRailSide,
            onSelected: (v) => update(s.copyWith(toolRailSide: v)),
            options: const <BeadOption<ToolRailSide>>[
              BeadOption<ToolRailSide>(
                value: ToolRailSide.left,
                label: 'Left',
                icon: Icons.align_horizontal_left_rounded,
                semanticLabel: 'Tool rail on the left',
              ),
              BeadOption<ToolRailSide>(
                value: ToolRailSide.right,
                label: 'Right',
                icon: Icons.align_horizontal_right_rounded,
                semanticLabel: 'Tool rail on the right',
              ),
            ],
          ),
        ],
        const SizedBox(height: 16),
        Container(height: 1, color: tokens.glassBorder),
        const SizedBox(height: 14),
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
        const SizedBox(height: 14),
        Text(
          'SlopNotes v$kAppVersion',
          textAlign: TextAlign.center,
          style: TextStyle(color: tokens.textSubtle, fontSize: 11),
        ),
      ],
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
        // The rail's colour ring / shapes sheet close too (their state lives
        // in the dock, so always send the close signal).
        setState(() => _dockCloseSignal++);
        if (_openPopover != _EditorPopover.none || _goToOpen) {
          setState(() {
            _openPopover = _EditorPopover.none;
            _goToOpen = false;
            _dockCloseSignal++;
          });
        } else if (_readingMode) {
          setState(() => _readingMode = false);
        } else if (_canvasCtrl.hasLassoSelection) {
          // Website: Esc deselects before it leaves fullscreen.
          _canvasCtrl.clearLassoSelection();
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

  /// Website `searchCommands`: editor actions offered by the search field.
  List<EditorSearchCommand> _searchCommands(SlopTokens tokens, NotePage page) {
    final shortcuts = OsShortcuts.detect();
    void popoversClosed(VoidCallback change) => setState(() {
          _openPopover = _EditorPopover.none;
          _dockCloseSignal++;
          change();
        });
    return <EditorSearchCommand>[
      EditorSearchCommand(
        id: 'export-pdf',
        label: 'Download page as PDF',
        icon: Icons.download_outlined,
        keywords: const <String>['export', 'pdf', 'download', 'save'],
        run: () => unawaited(_exportPdf(page)),
      ),
      EditorSearchCommand(
        id: 'share-pdf',
        label: 'Share page as PDF',
        icon: Icons.ios_share_rounded,
        keywords: const <String>['share', 'send', 'airdrop', 'mail'],
        run: () => unawaited(_startSharePdf(page)),
      ),
      EditorSearchCommand(
        id: 'export-notebook',
        label: 'Download whole notebook as PDF',
        icon: Icons.library_books_outlined,
        keywords: const <String>['export', 'notebook', 'pdf'],
        run: () => unawaited(_exportNotebookPdf(page)),
      ),
      EditorSearchCommand(
        id: 'export-png',
        label: 'Export page as PNG (300 DPI)',
        icon: Icons.image_outlined,
        keywords: const <String>['png', 'image', 'picture'],
        run: () => unawaited(_exportPng(page)),
      ),
      EditorSearchCommand(
        id: 'export-svg',
        label: 'Export page as SVG',
        icon: Icons.code,
        keywords: const <String>['svg', 'vector'],
        run: () => unawaited(_exportSvg(page)),
      ),
      EditorSearchCommand(
        id: 'slopcards-csv',
        label: 'SlopCards CSV',
        icon: Icons.table_chart_outlined,
        keywords: const <String>['csv', 'anki', 'flashcards', 'slopcards'],
        run: () => unawaited(_exportSlopcardsCsv(page)),
      ),
      EditorSearchCommand(
        id: 'flashcards',
        label: 'Make flashcards…',
        icon: Icons.auto_awesome,
        keywords: const <String>['flashcards', 'slopcards', 'gemini', 'study'],
        run: () => unawaited(_showExportSheet(page)),
      ),
      EditorSearchCommand(
        id: 'tasks',
        label: 'Send to-dos to Tasks…',
        icon: Icons.check_box_outlined,
        keywords: const <String>['tasks', 'todo', 'to-do'],
        run: () => unawaited(_showExportSheet(page)),
      ),
      EditorSearchCommand(
        id: 'go-to-page',
        label: 'Go to page…',
        hint: shortcuts.format('Mod+G'),
        icon: Icons.tag,
        keywords: const <String>['page', 'jump', 'goto'],
        run: () => popoversClosed(() => _goToOpen = true),
      ),
      EditorSearchCommand(
        id: 'contents',
        label: 'Show Contents',
        icon: Icons.toc_rounded,
        keywords: const <String>['contents', 'outline', 'chapters', 'toc'],
        run: () => popoversClosed(() => _contentsOpen = true),
      ),
      EditorSearchCommand(
        id: 'fullscreen',
        label: 'Zen fullscreen',
        icon: Icons.open_in_full_rounded,
        keywords: const <String>['fullscreen', 'zen', 'focus'],
        run: () => popoversClosed(() => _fullscreen = true),
      ),
      EditorSearchCommand(
        id: 'shortcuts',
        label: 'Keyboard shortcuts',
        hint: '?',
        icon: Icons.keyboard_outlined,
        keywords: const <String>['keys', 'help', 'shortcuts'],
        run: () => unawaited(
          showCommandPalette(
            context: context,
            tokens: tokens,
            workspace: widget.workspace,
            onOpenPage: widget.onSelectPage,
            initialShowShortcuts: true,
          ),
        ),
      ),
      EditorSearchCommand(
        id: 'settings',
        label: 'Settings',
        icon: Icons.settings_outlined,
        keywords: const <String>['settings', 'preferences', 'theme'],
        run: () => showSettingsStudioDialog(
          context: context,
          tokens: tokens,
          settingsStore: widget.settingsStore,
          workspace: widget.workspace,
          previewStore: widget.previewStore,
          todoStore: widget.todoStore,
          syncEngine: widget.syncEngine,
        ),
      ),
    ];
  }

  /// Website selection keys and the `?` shortcut sheet. Runs before the
  /// [CallbackShortcuts] bindings and lets every key through while a text
  /// field has focus, so typing (Backspace, arrows, Mod+C/V) is untouched.
  KeyEventResult _onSelectionKey(SlopTokens tokens, KeyEvent event) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    if (_isTextFieldFocused()) return KeyEventResult.ignored;
    final kb = HardwareKeyboard.instance;
    final isApple = defaultTargetPlatform == TargetPlatform.iOS ||
        defaultTargetPlatform == TargetPlatform.macOS;
    final mod = isApple ? kb.isMetaPressed : kb.isControlPressed;
    final key = event.logicalKey;
    final hasSelection = _canvasCtrl.hasLassoSelection;

    if (!mod && event is KeyDownEvent && event.character == '?') {
      unawaited(
        showCommandPalette(
          context: context,
          tokens: tokens,
          workspace: widget.workspace,
          onOpenPage: widget.onSelectPage,
          initialShowShortcuts: true,
        ),
      );
      return KeyEventResult.handled;
    }
    if (mod && !kb.isAltPressed && !kb.isShiftPressed) {
      if (key == LogicalKeyboardKey.keyA) {
        _canvasCtrl.selectAllOnVisiblePage();
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.keyD && hasSelection) {
        _canvasCtrl.duplicateLassoSelection();
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.keyC && hasSelection) {
        _canvasCtrl.copyLassoSelection();
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.keyV && _canvasCtrl.hasLassoClipboard) {
        _canvasCtrl.pasteLassoClipboard();
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    if (mod || !hasSelection) return KeyEventResult.ignored;
    if (key == LogicalKeyboardKey.delete ||
        key == LogicalKeyboardKey.backspace) {
      _canvasCtrl.deleteLassoSelection();
      return KeyEventResult.handled;
    }
    final step = kb.isShiftPressed ? 20.0 : 4.0;
    final delta = switch (key) {
      LogicalKeyboardKey.arrowLeft => Offset(-step, 0),
      LogicalKeyboardKey.arrowRight => Offset(step, 0),
      LogicalKeyboardKey.arrowUp => Offset(0, -step),
      LogicalKeyboardKey.arrowDown => Offset(0, step),
      _ => null,
    };
    if (delta == null) return KeyEventResult.ignored;
    _canvasCtrl.nudgeLassoSelection(delta);
    return KeyEventResult.handled;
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
    return DecoratedBox(
      decoration: BoxDecoration(gradient: tokens.deskGradient),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: GlassSheet(
            tokens: tokens,
            width: 420,
            padding: const EdgeInsets.fromLTRB(26, 28, 26, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _statusOrb(tokens, Icons.error_outline_rounded),
                const SizedBox(height: 14),
                Text(
                  'Could not load page',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 22,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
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
                const SizedBox(height: 18),
                Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 10,
                  runSpacing: 8,
                  children: <Widget>[
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Retry',
                      icon: Icons.refresh_rounded,
                      variant: GlassCapsuleVariant.primary,
                      onPressed: () => _loadCurrentPage(setLoadingState: true),
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Return Home',
                      icon: Icons.home_outlined,
                      onPressed: widget.onBackDashboard,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// Height of the floating top bar: 52 on touch (44px targets plus the
  /// capsule's 4px inset), 46 with a mouse.
  double _topBarHeight(BuildContext context) =>
      GlassMetrics.minTapTargetFor(context) > 0 ? 52 : 46;

  /// Fades editor chrome while the Pencil is down ("Fade toolbars").
  Widget _fadeWhileInking(Widget child) {
    return ValueListenableBuilder<bool>(
      valueListenable: _canvasCtrl.inkingFadeNotifier,
      builder: (context, faded, child) => AnimatedOpacity(
        opacity: faded ? 0.16 : 1.0,
        duration: const Duration(milliseconds: 180),
        child: child,
      ),
      child: child,
    );
  }

  /// Website "Back to Notebooks" state for a page that no longer exists.
  Widget _buildMissingPage(SlopTokens tokens) {
    return Scaffold(
      backgroundColor: tokens.matBg,
      body: DecoratedBox(
        decoration: BoxDecoration(gradient: tokens.deskGradient),
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _statusOrb(
                  tokens,
                  Icons.description_outlined,
                  color: tokens.textMuted,
                ),
                const SizedBox(height: 16),
                Text(
                  'This page is no longer here',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 22,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 18),
                GlassCapsule(
                  tokens: tokens,
                  label: 'Back to Notebooks',
                  icon: Icons.arrow_back_rounded,
                  variant: GlassCapsuleVariant.primary,
                  height: 44,
                  onPressed: widget.onBackDashboard,
                ),
              ],
            ),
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
          return _buildMissingPage(tokens);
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

        final mq = MediaQuery.of(context);
        final screen = mq.size;
        final topInset = mq.padding.top;
        final bottomInset = mq.padding.bottom;
        final barH = _topBarHeight(context);
        final barTop = topInset + 10;
        // Everything that hangs below the top bar starts here.
        final chromeTop = barTop + barH + 10;
        // iPad / desktop: vertical tool rail on the side; phone: bottom bar.
        final verticalRail = screen.width >= 640;
        final railOnRight = verticalRail && s.toolRailOnRight;
        final railOnLeft = verticalRail && !s.toolRailOnRight;
        final chrome = !_fullscreen && !_readingMode;
        final drawerBottom = bottomInset + (verticalRail ? 12 : 86);
        // A pinned drawer stays open while writing, so the rail moves beside
        // it instead of being hidden underneath (an unpinned drawer simply
        // slides over the rail and closes on the next canvas touch).
        final pagesPinnedOpen =
            _sidebarOpen && _sidebarPinned && chrome && railOnLeft;
        final contentsPinnedOpen = _contentsOpen &&
            _contentsPinned &&
            chrome &&
            railOnRight &&
            _payload != null;
        final railInset = 12.0 +
            (pagesPinnedOpen ? 312 + 10 : 0) +
            (contentsPinnedOpen ? 300 + 10 : 0);
        final searchLeft = _sidebarOpen && _sidebarPinned ? 312.0 + 10 : 0.0;
        final searchRight =
            _contentsOpen && _contentsPinned ? 300.0 + 10 : 0.0;
        final narrowSearchInsets =
            screen.width - 28 - searchLeft - searchRight >= 300
                ? (searchLeft, searchRight)
                : (0.0, 0.0);

        return CallbackShortcuts(
          bindings: _buildShortcuts(tokens),
          child: Focus(
            focusNode: _shortcutFocus,
            autofocus: true,
            onKeyEvent: (node, event) => _onSelectionKey(tokens, event),
            child: Scaffold(
              backgroundColor: paperBg,
              body: Stack(
                key: _stackKey,
                children: <Widget>[
                  // Paper renders immediately so the editor is never blank.
                  Positioned.fill(child: ColoredBox(color: paperBg)),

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
                      top: chromeTop,
                      left: 0,
                      right: 0,
                      child: Center(
                        child: GlassSurface(
                          tokens: tokens,
                          radius: 999,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 10,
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
                              const SizedBox(width: 10),
                              Text(
                                'Loading ink & printouts...',
                                style: TextStyle(
                                  color: tokens.text,
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  // Straightedge ruler overlay.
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

                  // Tool rail: vertically centred on the non-writing side on
                  // iPad/desktop (setting `toolRailSide`), a bottom bar on
                  // phones. Drawers below are painted over it.
                  if (chrome && verticalRail)
                    Positioned(
                      top: chromeTop,
                      // With the rail on the left, keep the bottom-left
                      // corner free for the pages edge tab (64 px + gaps).
                      bottom: bottomInset + (railOnLeft ? 90 : 12),
                      left: railOnRight ? null : railInset,
                      right: railOnRight ? railInset : null,
                      child: _fadeWhileInking(
                        Align(
                          alignment: railOnRight
                              ? Alignment.centerRight
                              : Alignment.centerLeft,
                          child: _buildBottomDock(
                            tokens,
                            s,
                            openTodoCount,
                            axis: Axis.vertical,
                            railOnRight: railOnRight,
                          ),
                        ),
                      ),
                    )
                  else if (chrome)
                    Positioned(
                      bottom: bottomInset + 12,
                      left: 12,
                      right: 12,
                      child: _fadeWhileInking(
                        Align(
                          alignment: Alignment.bottomCenter,
                          child: _buildBottomDock(
                            tokens,
                            s,
                            openTodoCount,
                            axis: Axis.horizontal,
                            railOnRight: false,
                          ),
                        ),
                      ),
                    ),

                  // Top bar: breadcrumb capsule | centred search | orbs.
                  if (chrome)
                    Positioned(
                      top: barTop,
                      left: 14,
                      right: 14,
                      child: _fadeWhileInking(
                        _buildTopBar(tokens, page, nb, sec, barH),
                      ),
                    )
                  else
                    Positioned(
                      top: barTop,
                      right: 14,
                      child: GlassOrb(
                        tokens: tokens,
                        icon: Icons.fullscreen_exit,
                        tooltip: 'Exit Fullscreen',
                        size: GlassMetrics.orbLarge,
                        blur: true,
                        onPressed: () => setState(() => _fullscreen = false),
                      ),
                    ),

                  // Website `sidebar-edge-tab`: click-only pull tab (Pencil
                  // hover never pops the drawer). With the rail on the left
                  // it moves to the bottom-left corner, clear of the rail.
                  if (!_sidebarOpen && chrome)
                    Positioned(
                      left: 2,
                      top: railOnLeft ? null : chromeTop,
                      bottom: railOnLeft ? bottomInset + 18 : drawerBottom,
                      child: railOnLeft
                          ? _buildEdgeTab(tokens)
                          : Center(child: _buildEdgeTab(tokens)),
                    ),

                  // Left pages drawer (slides over the rail).
                  if (_sidebarOpen && chrome)
                    Positioned(
                      top: chromeTop,
                      left: 12,
                      bottom: drawerBottom,
                      child: _buildLeftSidebar(tokens, page, nb, sec),
                    ),

                  // Right contents drawer.
                  if (_contentsOpen && chrome && _payload != null)
                    Positioned(
                      top: chromeTop,
                      right: 12,
                      bottom: drawerBottom,
                      child: _buildContentsDrawer(tokens, page),
                    ),

                  // Text formatting capsule (text tool with a box selected).
                  if (_activeTool == InkTool.text &&
                      _activeTextBoxId != null &&
                      _payload != null &&
                      !_readingMode)
                    Positioned(
                      bottom: bottomInset + (verticalRail ? 18 : 84),
                      left: 0,
                      right: 0,
                      child: Center(child: _buildTextFormatBar(tokens)),
                    ),

                  // Narrow-screen search sheet.
                  if (_narrowSearchOpen && chrome)
                    Positioned(
                      top: chromeTop,
                      // Beside (not over) a pinned drawer when there is room.
                      left: 14 + (narrowSearchInsets.$1),
                      right: 14 + (narrowSearchInsets.$2),
                      child: EditorSearchBar(
                        tokens: tokens,
                        page: page,
                        textBoxes: _payload?.textBoxes ?? const <TextBoxItem>[],
                        outline: _payload?.outline ?? const <OutlineEntry>[],
                        workspace: widget.workspace,
                        autofocus: true,
                        height: barH,
                        onHitsChanged: (rects, activeIdx) {
                          setState(() {
                            _searchHighlights = rects;
                            _activeSearchHighlightIndex = activeIdx;
                          });
                        },
                        onJumpToWorldY: _jumpToWorldY,
                        onOpenPage: widget.onSelectPage,
                        commands: _searchCommands(tokens, page),
                        onClose: () =>
                            setState(() => _narrowSearchOpen = false),
                      ),
                    ),

                  // Share PDF sheet, hanging off the share orb.
                  if (_sharePdfState.phase != SharePdfPhase.idle && chrome)
                    _anchoredSheet(
                      anchorKey: _shareOrbKey,
                      alignRight: true,
                      chromeTop: chromeTop,
                      child: _buildSharePopover(tokens, page),
                    ),

                  // Bottom-right stack (website `sn-editor-br-stack`):
                  // jump-back chip, page capsule, scroll-to-top, zoom.
                  if (chrome)
                    Positioned(
                      bottom: bottomInset + (verticalRail ? 16 : 80),
                      right: 16 +
                          (railOnRight ? 72 : 0) +
                          (_contentsOpen ? 316 : 0),
                      child: _buildBottomRightStack(tokens),
                    ),

                  // Active popover (strictly one open at a time), above the
                  // bottom-right capsules so a tall Page Studio is never covered.
                  if (_openPopover != _EditorPopover.none && chrome)
                    _buildActivePopover(tokens, page, nb, sec, s, chromeTop),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  /// Positions [child] below the widget owning [anchorKey] (flipping and
  /// clamping on screen). Falls back to the top-left / top-right corner
  /// when the anchor is not on screen (e.g. orbs hidden on phones).
  Widget _anchoredSheet({
    required GlobalKey? anchorKey,
    required bool alignRight,
    required double chromeTop,
    required Widget child,
  }) {
    final screen = MediaQuery.sizeOf(context);
    final anchor = _anchorRect(anchorKey) ??
        Rect.fromLTWH(
          alignRight ? screen.width - 30 : 18,
          chromeTop - 12,
          12,
          2,
        );
    return Positioned.fill(
      child: CustomSingleChildLayout(
        delegate: GlassPopoverLayout(
          anchor: anchor,
          placement: GlassPopoverPlacement.below,
          gap: 10,
          margin: 12,
        ),
        child: child,
      ),
    );
  }

  Rect? _anchorRect(GlobalKey? key) {
    final box = key?.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.attached || !box.hasSize) return null;
    final stack = _stackKey.currentContext?.findRenderObject();
    final origin = stack is RenderBox && stack.attached
        ? box.localToGlobal(Offset.zero, ancestor: stack)
        : box.localToGlobal(Offset.zero);
    return origin & box.size;
  }

  Widget _buildEdgeTab(SlopTokens tokens) {
    return GlassPressable(
      tooltip: 'Page overview',
      onPressed: () => setState(() => _sidebarOpen = true),
      // Quiet at rest (subtle glyph), full contrast on hover/focus. The
      // glyph colour changes rather than the opacity so the tab never
      // reads as faded chrome.
      builder: (context, state) => GlassSurface(
        tokens: tokens,
        radius: 999,
        padding: EdgeInsets.zero,
        width: 22,
        height: 64,
        child: Icon(
          Icons.chevron_right_rounded,
          size: 18,
          color: state.hovered || state.focused
              ? tokens.text
              : tokens.textSubtle,
        ),
      ),
    );
  }

  Widget _buildSharePopover(SlopTokens tokens, NotePage page) {
    return SharePdfPopover(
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
      onCancel: () => setState(() => _sharePdfState = SharePdfState.idle),
      onMoreOptions: () {
        setState(() => _sharePdfState = SharePdfState.idle);
        unawaited(_showExportSheet(page));
      },
    );
  }

  Widget _buildTopBar(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    NoteSection? sec,
    double barH,
  ) {
    final width = MediaQuery.sizeOf(context).width;
    // Capsule max widths (40/50/62/68 vw): it shrinks, never scrolls. Wider
    // than the website's 34/38 vw so a typical notebook / section / page
    // trio is not ellipsised beside the (narrower) centred search capsule.
    final capsuleMax = width *
        (width >= 1280
            ? 0.40
            : width >= 1024
                ? 0.50
                : width >= 640
                    ? 0.62
                    : 0.68);
    final breadcrumb = ConstrainedBox(
      constraints: BoxConstraints(maxWidth: capsuleMax),
      child: _buildBreadcrumbPill(tokens, page, nb, sec, barH),
    );
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        // Without the inline search the breadcrumb may use all the room up
        // to the orb cluster (a Flexible + Spacer pair would halve it and
        // squeeze the page title on iPad portrait). With the search it is a
        // plain child capped by capsuleMax: as a Flexible it would reserve
        // half the free space and leave a gap after the orb cluster.
        if (width >= 1024)
          breadcrumb
        else
          Expanded(
            child: Align(
              alignment: Alignment.centerLeft,
              child: breadcrumb,
            ),
          ),
        if (width >= 1024)
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: EditorSearchBar(
                tokens: tokens,
                page: page,
                textBoxes: _payload?.textBoxes ?? const <TextBoxItem>[],
                outline: _payload?.outline ?? const <OutlineEntry>[],
                workspace: widget.workspace,
                height: barH,
                onHitsChanged: (rects, activeIdx) {
                  setState(() {
                    _searchHighlights = rects;
                    _activeSearchHighlightIndex = activeIdx;
                  });
                },
                onJumpToWorldY: _jumpToWorldY,
                onOpenPage: widget.onSelectPage,
                commands: _searchCommands(tokens, page),
              ),
            ),
          )
        else
          const SizedBox(width: 10),
        _buildTopRightControls(tokens, page),
      ],
    );
  }

  /// Live sync state as a small dot. Tap to force a sync when reconnect is
  /// needed or the last attempt failed.
  Widget _syncStatusDot(SlopTokens tokens) {
    Widget dot(Color color) => Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
            boxShadow: <BoxShadow>[
              BoxShadow(color: color.withValues(alpha: 0.45), blurRadius: 6),
            ],
          ),
        );
    final engine = widget.syncEngine;
    if (engine == null) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        child: dot(const Color(0xFF10B981)),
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
            'Reconnect needed, tap to retry',
          SyncConnectionState.error => 'Sync failed, tap to retry',
          SyncConnectionState.offline =>
            'Offline, ${status.pendingCount} queued',
        };
        final retry = status.state == SyncConnectionState.reconnectNeeded ||
            status.state == SyncConnectionState.error;
        return Tooltip(
          message: label,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: retry
                ? () => unawaited(engine.syncNow(forcePull: true))
                : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
              child: dot(color),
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
    double barH,
  ) {
    final nbColor = hexToColor(nb?.colorHex ?? '#2747C9');
    final phone = MediaQuery.sizeOf(context).width < 640;
    // Each chip's flex is its natural width, so when the capsule has room
    // every name shows in full, and when it is tight they shrink in
    // proportion (equal flex would truncate the notebook while the page
    // chip still had spare room).
    final scaler = MediaQuery.textScalerOf(context);
    final baseStyle = DefaultTextStyle.of(context).style;
    int chipFlex(String label, {bool serif = false, bool dot = false}) {
      final tp = TextPainter(
        text: TextSpan(
          text: label,
          style: baseStyle.merge(
            serif
                ? TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  )
                : const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
        maxLines: 1,
        textDirection: TextDirection.ltr,
        textScaler: scaler,
      )..layout();
      final textW = math.min(tp.width, 170.0);
      tp.dispose();
      // 18 padding + 18 chevron (+ 17 colour dot).
      return math.max(1, (textW + 36 + (dot ? 17 : 0)).round());
    }

    Widget sep() => Padding(
          padding: const EdgeInsets.symmetric(horizontal: 1),
          child: Text(
            '/',
            style: TextStyle(color: tokens.textSubtle, fontSize: 13),
          ),
        );
    return GlassSurface(
      tokens: tokens,
      radius: 999,
      height: barH,
      padding: const EdgeInsets.fromLTRB(4, 0, 6, 0),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          GlassOrb(
            tokens: tokens,
            icon: Icons.arrow_back_rounded,
            tooltip: 'Back to Dashboard',
            size: 38,
            variant: GlassOrbVariant.plain,
            onPressed: widget.onBackDashboard,
          ),
          GlassOrb(
            tokens: tokens,
            icon: Icons.view_sidebar_outlined,
            tooltip: 'Toggle Sidebar',
            size: 38,
            variant: GlassOrbVariant.plain,
            active: _sidebarOpen,
            activeStyle: GlassOrbActiveStyle.graphite,
            onPressed: () => setState(() {
              _closeAllPopovers();
              _sidebarOpen = !_sidebarOpen;
            }),
          ),
          GlassRailDivider(
            tokens: tokens,
            axis: Axis.horizontal,
            length: 18,
            margin: 4,
          ),
          Flexible(
            flex: chipFlex(nb?.title ?? 'Notebook', dot: true),
            child: _breadcrumbDropdownChip(
              tokens,
              key: _notebookChipKey,
              dotColor: nbColor,
              label: nb?.title ?? 'Notebook',
              tooltip: 'Switch notebook',
              open: _openPopover == _EditorPopover.notebook,
              onTap: () => _togglePopover(_EditorPopover.notebook),
            ),
          ),
          if (!phone) ...<Widget>[
            sep(),
            Flexible(
              flex: chipFlex(sec?.title ?? 'Section'),
              child: _breadcrumbDropdownChip(
                tokens,
                key: _sectionChipKey,
                label: sec?.title ?? 'Section',
                tooltip: 'Switch section',
                open: _openPopover == _EditorPopover.section,
                onTap: () => _togglePopover(_EditorPopover.section),
              ),
            ),
          ],
          sep(),
          Flexible(
            flex: chipFlex(page.title, serif: true),
            child: _breadcrumbDropdownChip(
              tokens,
              key: _pageChipKey,
              label: page.title,
              tooltip: 'Switch page (double-click to rename)',
              serif: true,
              open: _openPopover == _EditorPopover.page,
              onTap: () => _togglePopover(_EditorPopover.page),
            ),
          ),
          _syncStatusDot(tokens),
        ],
      ),
    );
  }

  /// Breadcrumb switcher: a ghost capsule that fills on hover and while its
  /// popover is open. Squeezed chips keep only the ellipsised label.
  Widget _breadcrumbDropdownChip(
    SlopTokens tokens, {
    required Key key,
    Color? dotColor,
    required String label,
    required VoidCallback onTap,
    required bool open,
    String? tooltip,
    bool serif = false,
  }) {
    return GlassPressable(
      key: key,
      tooltip: tooltip,
      selected: open,
      onPressed: onTap,
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.press),
        height: 36,
        padding: const EdgeInsets.symmetric(horizontal: 9),
        decoration: BoxDecoration(
          color: open
              ? tokens.accentSoft
              : (state.hovered || state.pressed
                  ? tokens.surfaceSoftHover
                  : Colors.transparent),
          borderRadius: BorderRadius.circular(999),
          border: state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
        ),
        child: LayoutBuilder(
          builder: (context, box) {
            final roomy = box.maxWidth >= 72;
            return Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (dotColor != null && roomy) ...<Widget>[
                  Container(
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(
                      color: dotColor,
                      shape: BoxShape.circle,
                      border: Border.all(color: tokens.glassBorderStrong),
                    ),
                  ),
                  const SizedBox(width: 7),
                ],
                Flexible(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 170),
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: serif
                          ? TextStyle(
                              color: open ? tokens.accent : tokens.text,
                              fontSize: 15.5,
                              fontWeight: FontWeight.w500,
                              fontFamily: tokens.serifFamily,
                            )
                          : TextStyle(
                              color: open ? tokens.accent : tokens.textMuted,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                            ),
                    ),
                  ),
                ),
                if (roomy) ...<Widget>[
                  const SizedBox(width: 2),
                  Icon(
                    Icons.expand_more_rounded,
                    size: 16,
                    color: open ? tokens.accent : tokens.textSubtle,
                  ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _buildTopRightControls(SlopTokens tokens, NotePage page) {
    final width = MediaQuery.sizeOf(context).width;
    final isWide = width >= 1024; // website `lg`
    final isXl = width >= 1280; // website `xl`
    final phone = width < 640; // Page Studio and Share move into More.
    const searchKey = ValueKey<String>('editor-orb-search');
    const contentsKey = ValueKey<String>('editor-orb-contents');
    final Key? activeKey = switch (_openPopover) {
      _EditorPopover.addMenu => _insertOrbKey,
      _EditorPopover.viewMenu => _studioOrbKey,
      _EditorPopover.moreMenu => _moreOrbKey,
      _ => _sharePdfState.phase != SharePdfPhase.idle
          ? _shareOrbKey
          : (_contentsOpen
              ? contentsKey
              : (_narrowSearchOpen ? searchKey : null)),
    };
    GlassOrb orb({
      required Key key,
      required IconData icon,
      required String tooltip,
      required VoidCallback onPressed,
      bool active = false,
      GlassOrbVariant variant = GlassOrbVariant.plain,
      Color? iconColor,
    }) =>
        GlassOrb(
          key: key,
          tokens: tokens,
          icon: icon,
          tooltip: tooltip,
          size: 38,
          variant: variant,
          active: active,
          activeStyle: GlassOrbActiveStyle.tint,
          iconColor: iconColor,
          onPressed: onPressed,
        );
    return GlassRail(
      tokens: tokens,
      axis: Axis.horizontal,
      padding: const EdgeInsets.all(4),
      spacing: 2,
      activeKey: activeKey,
      children: <Widget>[
        if (!isWide)
          orb(
            key: searchKey,
            icon: Icons.search_rounded,
            tooltip: 'Find on page',
            active: _narrowSearchOpen,
            onPressed: () => setState(() {
              final opening = !_narrowSearchOpen;
              if (opening) {
                // The sheet spans the top of the screen: close unpinned
                // drawers and popovers it would otherwise cover.
                _closeAllPopovers();
                if (!_sidebarPinned) _sidebarOpen = false;
                if (!_contentsPinned) _contentsOpen = false;
              }
              _narrowSearchOpen = opening;
            }),
          ),
        orb(
          key: contentsKey,
          icon: Icons.toc_rounded,
          tooltip: 'Contents',
          active: _contentsOpen,
          onPressed: () => setState(() {
            _closeAllPopovers();
            _contentsOpen = !_contentsOpen;
          }),
        ),
        orb(
          key: _insertOrbKey,
          icon: Icons.add_rounded,
          tooltip: 'Import / Insert',
          variant: GlassOrbVariant.accent,
          onPressed: () => _togglePopover(_EditorPopover.addMenu),
        ),
        if (!phone)
          orb(
            key: _studioOrbKey,
            icon: Icons.tune_rounded,
            tooltip: 'Paper & Tools',
            active: _openPopover == _EditorPopover.viewMenu,
            onPressed: () => _togglePopover(_EditorPopover.viewMenu),
          ),
        if (!phone)
          orb(
            key: _shareOrbKey,
            icon: Icons.ios_share_rounded,
            tooltip: 'Share PDF',
            active: _sharePdfState.phase != SharePdfPhase.idle,
            onPressed: () => unawaited(_startSharePdf(page)),
          ),
        orb(
          key: _moreOrbKey,
          icon: Icons.more_horiz_rounded,
          tooltip: 'More actions',
          active: _openPopover == _EditorPopover.moreMenu,
          onPressed: () => _togglePopover(_EditorPopover.moreMenu),
        ),
        if (isXl) ...<Widget>[
          const GlassRailDivider(length: 18, margin: 4),
          orb(
            key: const ValueKey<String>('editor-orb-settings'),
            icon: Icons.settings_outlined,
            tooltip: 'Settings & Shortcuts',
            iconColor: tokens.textMuted,
            onPressed: () => showSettingsStudioDialog(
              context: context,
              tokens: tokens,
              settingsStore: widget.settingsStore,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              todoStore: widget.todoStore,
              syncEngine: widget.syncEngine,
            ),
          ),
          orb(
            key: const ValueKey<String>('editor-orb-fullscreen'),
            icon: Icons.open_in_full_rounded,
            tooltip: 'Fullscreen',
            iconColor: tokens.textMuted,
            onPressed: () => setState(() {
              _openPopover = _EditorPopover.none;
              _fullscreen = true;
            }),
          ),
        ],
      ],
    );
  }

  /// Contents / Overview for the current page: the right-hand drawer, or
  /// [embedded] in the Pages drawer's Contents tab (same actions).
  Widget _buildContentsDrawer(
    SlopTokens tokens,
    NotePage page, {
    bool embedded = false,
  }) {
    return ContentsDrawer(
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
      embedded: embedded,
      onSelectEntry: (entry) {
        _jumpToPage(entry.pageNumber);
        if (embedded) {
          if (!_sidebarPinned) setState(() => _sidebarOpen = false);
        } else if (!_contentsPinned) {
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
    );
  }

  Widget _buildLeftSidebar(
    SlopTokens tokens,
    NotePage currentPage,
    NoteNotebook? nb,
    NoteSection? sec,
  ) {
    return PagesDrawer(
      tokens: tokens,
      workspace: widget.workspace,
      previewStore: widget.previewStore,
      currentPage: currentPage,
      notebook: nb,
      section: sec,
      onSelectPage: widget.onSelectPage,
      pinned: _sidebarPinned,
      onTogglePin: () => setState(() {
        _sidebarPinned = !_sidebarPinned;
        widget.settingsStore.update(
          widget.settingsStore.settings.copyWith(overviewPinned: _sidebarPinned),
        );
      }),
      onClose: () => setState(() => _sidebarOpen = false),
      onRenamePage: _promptRenamePage,
      contentsBuilder: _payload == null
          ? null
          : (_) => _buildContentsDrawer(tokens, currentPage, embedded: true),
      onOpenContents: () => setState(() {
        if (!_sidebarPinned) _sidebarOpen = false;
        _contentsOpen = true;
      }),
    );
  }

  Widget _buildBottomDock(
    SlopTokens tokens,
    SlopSettings s,
    int openTodoCount, {
    required Axis axis,
    required bool railOnRight,
  }) {
    final inkDoc = _payload?.inkDoc;
    return EditorCreativeDock(
      tokens: tokens,
      settings: s,
      axis: axis,
      railOnRight: railOnRight,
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
      onPopoverOpened: () {
        if (_openPopover != _EditorPopover.none || _goToOpen) {
          setState(() {
            _openPopover = _EditorPopover.none;
            _goToOpen = false;
          });
        }
      },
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
            GlassCapsule(
              tokens: tokens,
              label: 'Back to ${jump.label}',
              tooltip: 'Go back to where you were',
              icon: Icons.reply_rounded,
              iconColor: tokens.accent,
              fontSize: 12.5,
              onPressed: () => _jumpToWorldY(jump.y),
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
            GlassPressable(
              tooltip: 'Go to page',
              selected: _goToOpen,
              onPressed: () => setState(() {
                final next = !_goToOpen;
                _openPopover = _EditorPopover.none;
                _goToOpen = next;
              }),
              builder: (context, state) => GlassSurface(
                tokens: tokens,
                radius: 999,
                height: 40,
                strong: true,
                borderColor: state.focused ? tokens.accent : null,
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    // Marker dot: the current-page cue.
                    Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: tokens.marker,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: tokens.markerInk.withValues(alpha: 0.18),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text.rich(
                      TextSpan(
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                        ),
                        children: <InlineSpan>[
                          TextSpan(
                            text: 'p. $cur',
                            style: TextStyle(
                              color: tokens.text,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          TextSpan(text: ' / $total'),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          if (_scrolledDown)
            GlassOrb(
              tokens: tokens,
              icon: Icons.arrow_upward_rounded,
              tooltip: 'Scroll to top',
              size: GlassMetrics.orbMedium,
              blur: true,
              onPressed: _canvasCtrl.scrollToTop,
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
    Widget textButton({
      required String tooltip,
      required VoidCallback onPressed,
      required Widget Function(bool hovered) child,
    }) =>
        GlassPressable(
          tooltip: tooltip,
          onPressed: onPressed,
          builder: (context, state) => AnimatedContainer(
            duration: GlassMetrics.motion(context, GlassMetrics.press),
            height: 32,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: state.hovered || state.pressed
                  ? tokens.surfaceSoftHover
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(999),
              border: state.focused
                  ? Border.all(color: tokens.accent, width: 2)
                  : null,
            ),
            child: child(state.hovered),
          ),
        );
    // Strong glass: the capsule floats over the page itself, and the light
    // glass over white paper left its labels grey-on-grey in dark mode.
    return GlassSurface(
      tokens: tokens,
      radius: 999,
      strong: true,
      padding: const EdgeInsets.all(3),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          GlassOrb(
            tokens: tokens,
            icon: Icons.remove_rounded,
            tooltip: 'Zoom out',
            size: GlassMetrics.orbSmall,
            variant: GlassOrbVariant.plain,
            onPressed: _canvasCtrl.zoomOut,
          ),
          ValueListenableBuilder<double>(
            valueListenable: _canvasCtrl.scaleNotifier,
            builder: (context, scale, _) => textButton(
              tooltip: 'Zoom to 100% (keeps your place)',
              onPressed: _canvasCtrl.resetZoom100,
              child: (_) => ConstrainedBox(
                constraints: const BoxConstraints(minWidth: 40),
                child: Text(
                  '${(scale * 100).round()}%',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ),
          GlassOrb(
            tokens: tokens,
            icon: Icons.add_rounded,
            tooltip: 'Zoom in',
            size: GlassMetrics.orbSmall,
            variant: GlassOrbVariant.plain,
            onPressed: _canvasCtrl.zoomIn,
          ),
          textButton(
            tooltip: 'Fit content width',
            onPressed: _canvasCtrl.fitWidthPreservingContext,
            child: (_) => Text(
              'Fit',
              style: TextStyle(
                color: tokens.accent,
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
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

    Widget orb(
      IconData icon,
      String tooltip,
      VoidCallback onPressed, {
      bool active = false,
    }) =>
        GlassOrb(
          tokens: tokens,
          icon: icon,
          tooltip: tooltip,
          size: 36,
          variant: GlassOrbVariant.plain,
          active: active,
          activeStyle: GlassOrbActiveStyle.graphite,
          onPressed: onPressed,
        );

    return GlassRail(
      tokens: tokens,
      axis: Axis.horizontal,
      padding: const EdgeInsets.all(4),
      spacing: 2,
      children: <Widget>[
        orb(
          Icons.format_bold,
          'Bold',
          () => updateTb(tb.copyWith(bold: !tb.bold)),
          active: tb.bold,
        ),
        orb(
          Icons.format_italic,
          'Italic',
          () => updateTb(tb.copyWith(italic: !tb.italic)),
          active: tb.italic,
        ),
        orb(
          Icons.format_underline,
          'Underline',
          () => updateTb(tb.copyWith(underline: !tb.underline)),
          active: tb.underline,
        ),
        const GlassRailDivider(length: 18, margin: 4),
        orb(
          Icons.text_decrease,
          'Smaller text',
          () => updateTb(
            tb.copyWith(fontSize: (tb.fontSize - 2).clamp(10.0, 36.0)),
          ),
        ),
        orb(
          Icons.text_increase,
          'Larger text',
          () => updateTb(
            tb.copyWith(fontSize: (tb.fontSize + 2).clamp(10.0, 36.0)),
          ),
        ),
      ],
    );
  }

  Widget _buildActivePopover(
    SlopTokens tokens,
    NotePage page,
    NoteNotebook? nb,
    NoteSection? sec,
    SlopSettings s,
    double chromeTop,
  ) {
    final screen = MediaQuery.sizeOf(context);
    final bottomInset = MediaQuery.paddingOf(context).bottom;
    final anchorKey = switch (_openPopover) {
      _EditorPopover.notebook => _notebookChipKey,
      _EditorPopover.section => _sectionChipKey,
      _EditorPopover.page => _pageChipKey,
      _EditorPopover.addMenu => _insertOrbKey,
      _EditorPopover.viewMenu => _studioOrbKey,
      _EditorPopover.moreMenu => _moreOrbKey,
      _EditorPopover.none => null,
    };
    final fromBreadcrumb = _openPopover == _EditorPopover.notebook ||
        _openPopover == _EditorPopover.section ||
        _openPopover == _EditorPopover.page;
    final top = (_anchorRect(anchorKey)?.bottom ?? chromeTop - 10) + 10;
    final maxH = math.max(220.0, screen.height - top - 12 - bottomInset);
    final width = switch (_openPopover) {
      _EditorPopover.notebook => 320.0,
      _EditorPopover.section => 280.0,
      _EditorPopover.page => 300.0,
      _EditorPopover.addMenu => 316.0,
      _EditorPopover.viewMenu => 372.0,
      _EditorPopover.moreMenu => screen.width >= 1280 ? 584.0 : 340.0,
      _EditorPopover.none => 300.0,
    };
    final title = switch (_openPopover) {
      _EditorPopover.notebook => 'Notebooks',
      _EditorPopover.section => 'Sections',
      _EditorPopover.page => 'Pages',
      _EditorPopover.addMenu => 'Insert onto page',
      _ => null,
    };
    return _anchoredSheet(
      anchorKey: anchorKey,
      alignRight: !fromBreadcrumb,
      chromeTop: chromeTop,
      child: GlassPopover(
        tokens: tokens,
        width: math.min(width, screen.width - 24),
        maxHeight: maxH,
        padding: EdgeInsets.all(
          _openPopover == _EditorPopover.viewMenu ? 16 : 10,
        ),
        title: title,
        scrollable: true,
        child: _popoverContent(tokens, page, nb, sec, s),
      ),
    );
  }

  /// Capsule row used by every list inside the editor popovers. The
  /// current item is a graphite capsule; others fill softly on hover.
  Widget _menuRow(
    SlopTokens tokens, {
    required String label,
    required VoidCallback onTap,
    bool selected = false,
    Widget? leading,
    Widget? trailing,
    String? hint,
    bool serif = false,
    String? tooltip,
  }) {
    return GlassPressable(
      onPressed: onTap,
      selected: selected,
      tooltip: tooltip,
      pressScale: 0.98,
      builder: (context, state) {
        final fg = selected ? tokens.onGraphite : tokens.text;
        return AnimatedContainer(
          duration: GlassMetrics.motion(context, GlassMetrics.press),
          constraints: const BoxConstraints(minHeight: 44),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: selected
                ? tokens.graphite
                : (state.hovered || state.pressed
                    ? tokens.surfaceSoftHover
                    : Colors.transparent),
            borderRadius: BorderRadius.circular(999),
            border: state.focused
                ? Border.all(color: tokens.accent, width: 2)
                : null,
          ),
          child: Row(
            children: <Widget>[
              if (leading != null) ...<Widget>[
                leading,
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: serif
                      ? TextStyle(
                          color: fg,
                          fontSize: 15.5,
                          fontWeight: FontWeight.w500,
                          fontFamily: tokens.serifFamily,
                        )
                      : TextStyle(
                          color: fg,
                          fontSize: 13.5,
                          fontWeight:
                              selected ? FontWeight.w600 : FontWeight.w500,
                        ),
                ),
              ),
              if (hint != null)
                Padding(
                  padding: const EdgeInsets.only(left: 8),
                  child: Text(
                    hint,
                    style: TextStyle(
                      color: fg.withValues(alpha: 0.65),
                      fontSize: 11.5,
                    ),
                  ),
                ),
              ?trailing,
            ],
          ),
        );
      },
    );
  }

  Widget _iconDisc(SlopTokens tokens, IconData icon, {bool accent = false}) {
    return Container(
      width: 30,
      height: 30,
      decoration: BoxDecoration(
        color: accent ? tokens.accentSoft : tokens.surfaceSoft,
        shape: BoxShape.circle,
      ),
      child: Icon(
        icon,
        size: 15,
        color: accent ? tokens.accent : tokens.textMuted,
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
    void closePopover() => setState(() => _openPopover = _EditorPopover.none);
    switch (_openPopover) {
      case _EditorPopover.notebook:
        final nbs = widget.workspace.activeNotebooks;
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final item in nbs)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: _menuRow(
                        tokens,
                        label: item.title,
                        selected: item.id == page.notebookId,
                        hint: (item.folder ?? '').isNotEmpty
                            ? item.folder
                            : null,
                        leading: Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            color: hexToColor(item.colorHex),
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: tokens.glassBorderStrong,
                            ),
                          ),
                        ),
                        onTap: () {
                          closePopover();
                          final pages =
                              widget.workspace.pagesForNotebook(item.id);
                          final target =
                              widget.workspace.pageById(item.lastPageId) ??
                                  (pages.isNotEmpty ? pages.first : null);
                          if (target != null) widget.onSelectPage(target);
                        },
                      ),
                    ),
                    if (item.id != page.notebookId)
                      GlassOrb(
                        tokens: tokens,
                        icon: Icons.drive_file_move_outlined,
                        tooltip: 'Move this page to ${item.title}',
                        size: GlassMetrics.orbSmall,
                        variant: GlassOrbVariant.plain,
                        iconColor: tokens.textMuted,
                        onPressed: () =>
                            unawaited(_movePageToNotebook(page, item)),
                      ),
                  ],
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              child: Text.rich(
                TextSpan(
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                  children: <InlineSpan>[
                    const TextSpan(text: 'Tap a notebook to open it, or '),
                    WidgetSpan(
                      alignment: PlaceholderAlignment.middle,
                      child: Icon(
                        Icons.drive_file_move_outlined,
                        size: 13,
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
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final item in secs)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: _menuRow(
                  tokens,
                  label: item.title,
                  selected: item.id == sec?.id,
                  onTap: () async {
                    closePopover();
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
              ),
            if (nb != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: GlassCapsule(
                    tokens: tokens,
                    label: 'New Section',
                    icon: Icons.add_rounded,
                    variant: GlassCapsuleVariant.ghost,
                    foreground: tokens.accent,
                    height: 36,
                    fontSize: 13,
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
                        closePopover();
                        widget.onSelectPage(newPg);
                      }
                    },
                  ),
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
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final item in pages)
              Padding(
                padding: EdgeInsets.only(
                  bottom: 2,
                  left: item.parentPageId != null ? 16 : 0,
                ),
                child: _menuRow(
                  tokens,
                  label: item.title,
                  serif: true,
                  selected: item.id == page.id,
                  onTap: () {
                    closePopover();
                    widget.onSelectPage(item);
                  },
                ),
              ),
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Wrap(
                spacing: 4,
                runSpacing: 4,
                children: <Widget>[
                  // Website page switcher: "New Page" ('Page N+1').
                  if (sec != null)
                    GlassCapsule(
                      key: const ValueKey<String>('page-switcher-new-page'),
                      tokens: tokens,
                      label: 'New Page',
                      icon: Icons.add_rounded,
                      variant: GlassCapsuleVariant.ghost,
                      foreground: tokens.accent,
                      height: 36,
                      fontSize: 13,
                      onPressed: () async {
                        closePopover();
                        final created = await widget.workspace.createPage(
                          page.notebookId,
                          sec.id,
                          'Page ${pages.length + 1}',
                        );
                        if (mounted) widget.onSelectPage(created);
                      },
                    ),
                  GlassCapsule(
                    tokens: tokens,
                    label: 'Rename Current Page',
                    icon: Icons.edit_outlined,
                    variant: GlassCapsuleVariant.ghost,
                    foreground: tokens.accent,
                    height: 36,
                    fontSize: 13,
                    onPressed: () {
                      closePopover();
                      _promptRenamePage(page);
                    },
                  ),
                ],
              ),
            ),
          ],
        );

      case _EditorPopover.addMenu:
        Widget tile(IconData icon, String label, VoidCallback onTap) =>
            _menuRow(
              tokens,
              label: label,
              leading: _iconDisc(tokens, icon),
              onTap: () {
                closePopover();
                onTap();
              },
            );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            GlassCapsule(
              tokens: tokens,
              label: 'PDF / Office Printout',
              icon: Icons.upload_file,
              leadingAccentOrb: true,
              variant: GlassCapsuleVariant.ghost,
              background: tokens.accentSoft,
              foreground: tokens.accent,
              expand: true,
              height: 46,
              onPressed: () {
                closePopover();
                _importIntoPage(page);
              },
            ),
            const SizedBox(height: 8),
            _grid2(<Widget>[
              tile(Icons.image_outlined, 'Picture',
                  () => unawaited(_insertPicture(page))),
              tile(Icons.mic_none, 'Audio',
                  () => unawaited(_insertAudioClip(page))),
              tile(Icons.title, 'Text Box', () => _insertTextBox(page)),
              tile(Icons.check_box_outlined, 'Checklist',
                  () => _insertTextBox(page, checklist: true)),
              tile(Icons.table_chart_outlined, 'Table',
                  () => unawaited(_insertTable(page))),
              tile(Icons.public, 'Web Clip', () {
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
            const SizedBox(height: 14),
            _groupLabel(
              tokens,
              'Pin tag',
              trailing: GlassCapsule(
                tokens: tokens,
                label: 'Find Tags',
                icon: Icons.search_rounded,
                variant: GlassCapsuleVariant.ghost,
                foreground: tokens.accent,
                height: 30,
                fontSize: 12,
                onPressed: () {
                  closePopover();
                  unawaited(_showTagDialog(page));
                },
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final kind in const <String>[
                    'todo',
                    'important',
                    'question',
                    'definition',
                  ])
                    GlassCapsule(
                      tokens: tokens,
                      label: _sentence(kind),
                      icon: Icons.sell_outlined,
                      iconColor: tokens.accent,
                      variant: GlassCapsuleVariant.ghost,
                      background: tokens.surfaceSoft,
                      height: 32,
                      fontSize: 12,
                      onPressed: () {
                        closePopover();
                        unawaited(_pinTag(page, kind));
                      },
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
        final width = MediaQuery.sizeOf(context).width;
        final isXl = width >= 1280;
        final phone = width < 640;
        void run(Future<void> Function() action) {
          closePopover();
          unawaited(action());
        }
        final exportRows = <Widget>[
          _moreRow(tokens, Icons.download_outlined, 'Download PDF',
              'This page, vector, with bookmarks',
              () => run(() => _exportPdf(page))),
          _moreRow(tokens, Icons.library_books_outlined, 'Whole notebook PDF',
              nbTitle, () => run(() => _exportNotebookPdf(page))),
          _moreRow(tokens, Icons.image_outlined, 'PNG image',
              '300 DPI, for printing', () => run(() => _exportPng(page))),
          _moreRow(tokens, Icons.code, 'SVG vector', 'Ink, shapes and text',
              () => run(() => _exportSvg(page))),
        ];
        final studyRows = <Widget>[
          _moreRow(tokens, Icons.auto_awesome, 'Make flashcards…',
              'SlopCards, Gemini or CSV', () => run(() => _showExportSheet(page))),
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
                  padding: const EdgeInsets.only(left: 6, top: 6),
                  child: _groupLabel(tokens, label),
                ),
                ...rows,
              ],
            );
        final narrowExtras = <Widget>[
          Container(
            height: 1,
            margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            color: tokens.glassBorder,
          ),
          if (phone) ...<Widget>[
            _moreRow(tokens, Icons.tune_rounded, 'Page Studio', null, () {
              setState(() => _openPopover = _EditorPopover.viewMenu);
            }, plainIcon: true),
            _moreRow(tokens, Icons.ios_share_rounded, 'Share PDF', null, () {
              unawaited(_startSharePdf(page));
            }, plainIcon: true),
          ],
          _moreRow(tokens, Icons.settings_outlined, 'Settings', null, () {
            closePopover();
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
        return isXl
            ? Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(child: section('Export', exportRows)),
                  const SizedBox(width: 8),
                  Expanded(child: section('Study', studyRows)),
                ],
              )
            : Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  section('Export', exportRows),
                  section('Study', studyRows),
                  ...narrowExtras,
                ],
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
                fontSize: 22,
                fontWeight: FontWeight.w500,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 14),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              onSubmitted: (v) => Navigator.pop(ctx, v),
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                GlassCapsule(
                  tokens: tokens,
                  label: 'Cancel',
                  variant: GlassCapsuleVariant.ghost,
                  onPressed: () => Navigator.pop(ctx),
                ),
                const SizedBox(width: 8),
                GlassCapsule(
                  tokens: tokens,
                  label: 'Save',
                  variant: GlassCapsuleVariant.primary,
                  onPressed: () => Navigator.pop(ctx, ctrl.text),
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

/// Website go-to-page form (`Page 1–N` + Go) shown above the page capsule.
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
    return GlassSurface(
      tokens: t,
      strong: true,
      radius: 999,
      width: 232,
      padding: const EdgeInsets.fromLTRB(16, 4, 4, 4),
      child: Row(
        children: <Widget>[
          Icon(Icons.tag_rounded, size: 16, color: t.textMuted),
          const SizedBox(width: 6),
          Expanded(
            child: TextField(
              controller: _ctrl,
              autofocus: true,
              keyboardType: TextInputType.number,
              textInputAction: TextInputAction.go,
              cursorColor: t.accent,
              style: GlassSearchCapsule.textStyle(t),
              decoration: GlassSearchCapsule.decoration(
                t,
                hintText: 'Page 1–${widget.total}',
              ),
              onSubmitted: (_) => _submit(),
            ),
          ),
          const SizedBox(width: 6),
          GlassCapsule(
            tokens: t,
            label: 'Go',
            variant: GlassCapsuleVariant.primary,
            height: 36,
            onPressed: _submit,
          ),
        ],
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
  void dispose() {
    _ctrl.dispose();
    super.dispose();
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
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: t.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(Icons.lock_outline, size: 17, color: t.accent),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  widget.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: t.text,
                    fontSize: 21,
                    fontWeight: FontWeight.w500,
                    fontFamily: t.serifFamily,
                  ),
                ),
              ),
              GlassOrb(
                tokens: t,
                icon: Icons.close,
                tooltip: 'Close',
                size: 36,
                variant: GlassOrbVariant.plain,
                iconColor: t.textMuted,
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 18),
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
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Text(
                _error!,
                style: TextStyle(color: t.error, fontSize: 12.5),
              ),
            ),
          ],
          const SizedBox(height: 14),
          GlassCapsule(
            tokens: t,
            label: widget.isLocked ? 'Unlock' : 'Save Password',
            variant: GlassCapsuleVariant.primary,
            expand: true,
            height: 44,
            loading: _busy,
            onPressed: () => unawaited(_submit()),
          ),
        ],
      ),
    );
  }
}
