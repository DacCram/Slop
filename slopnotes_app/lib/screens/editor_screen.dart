import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../docs/document_importer.dart';
import '../docs/outline_extractor.dart';
import '../models/ink.dart';
import '../models/settings.dart';
import '../models/workspace.dart';
import '../services/notes_export_service.dart';
import '../services/pdf_exporter.dart';
import '../services/preview_store.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../services/workspace_store.dart';
import '../sync/sync_engine.dart';
import '../theme/slop_theme.dart';
import '../widgets/canvas_ruler.dart';
import '../widgets/command_palette.dart';
import '../widgets/contents_drawer.dart';
import '../widgets/continuous_canvas.dart';
import '../widgets/editor_search_bar.dart';
import '../widgets/settings_studio_dialog.dart';
import '../widgets/share_pdf_popover.dart';
import '../widgets/template_tray.dart';
import '../widgets/todo_overlay.dart';
import '../widgets/zoom_window_overlay.dart';

enum _EditorPopover {
  none,
  notebook,
  section,
  page,
  addMenu,
  viewMenu,
  moreMenu,
  swatches,
  size,
  shapes,
  accounting,
  magic,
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

  InkTool _activeTool = InkTool.pen;
  VectorShapeKind _activeShapeKind = VectorShapeKind.rect;
  RulerState _ruler = const RulerState();
  bool _zoomWindowOpen = false;
  Rect _zoomTargetRect = const Rect.fromLTWH(0.24, 0.20, 0.28, 0.12);
  String? _activeTextBoxId;

  bool _sidebarOpen = false;
  bool _sidebarPinned = false;
  bool _contentsOpen = false;
  bool _contentsPinned = false;
  bool _fullscreen = false;
  bool _readingMode = false;
  bool _dockExpanded = true;
  String? _unlockedSectionKey;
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
      _captureAndSavePreview();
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
    if (_openPopover != _EditorPopover.none) {
      setState(() => _openPopover = _EditorPopover.none);
    }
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

  Future<void> _captureAndSavePreview() async {
    final bytes = await _canvasCtrl.capturePreviewPng();
    if (bytes != null && bytes.isNotEmpty) {
      await widget.previewStore.savePreview(widget.pageId, bytes);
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

  Future<void> _promptMovePageToNotebook(NotePage page) async {
    final tokens = widget.tokens;
    setState(() => _openPopover = _EditorPopover.none);
    final targets = widget.workspace.activeNotebooks
        .where((n) => n.id != page.notebookId)
        .toList();
    if (targets.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No other notebooks to move to')),
        );
      }
      return;
    }
    final chosen = await showDialog<NoteNotebook>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        maxWidth: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Move Page to Notebook',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w600,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 10),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 280),
              child: ListView(
                shrinkWrap: true,
                children: <Widget>[
                  for (final nb in targets)
                    ListTile(
                      dense: true,
                      leading: CircleAvatar(
                        radius: 6,
                        backgroundColor: hexToColor(nb.colorHex),
                      ),
                      title: Text(
                        nb.title,
                        style: TextStyle(color: tokens.text, fontSize: 13.5),
                      ),
                      onTap: () => Navigator.pop(ctx, nb),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    if (chosen != null) {
      await widget.workspace.movePageToNotebook(page.id, chosen.id);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Moved to ${chosen.title}')),
        );
      }
    }
  }

  Widget _menuTile(
    SlopTokens tokens,
    IconData icon,
    String label,
    VoidCallback onTap, {
    String? subtitle,
    Color? iconColor,
  }) {
    return ListTile(
      dense: true,
      leading: Icon(icon, color: iconColor ?? tokens.accent, size: 20),
      title: Text(
        label,
        style: TextStyle(color: tokens.text, fontSize: 13),
      ),
      subtitle: subtitle == null
          ? null
          : Text(
              subtitle,
              style: TextStyle(color: tokens.textSubtle, fontSize: 11),
            ),
      onTap: onTap,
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

  void _insertTextBox(
    NotePage page, {
    bool checklist = false,
    bool math = false,
    String initialText = '',
  }) {
    final payload = _payload;
    if (payload == null) return;
    final id = 'tb_${DateTime.now().microsecondsSinceEpoch}';
    final text = initialText.isNotEmpty
        ? initialText
        : (checklist ? '[ ] ' : (math ? '\\( \\)' : ''));
    final item = TextBoxItem(
      id: id,
      x: 180,
      y: 150 + payload.textBoxes.length * 42.0,
      width: math ? 180 : 300,
      height: math ? 54 : 48,
      text: text,
      fontSize: math ? 18 : 15,
      colorHex: '#${(widget.tokens.text.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}',
    );
    payload.textBoxes = <TextBoxItem>[...payload.textBoxes, item];
    _activeTool = InkTool.text;
    _activeTextBoxId = id;
    setState(() => _openPopover = _EditorPopover.none);
    widget.workspace.savePagePayload(page.id);
  }

  void _insertTableGrid(NotePage page) {
    _insertTextBox(
      page,
      initialText: '│ Column A │ Column B │ Column C │\n'
          '│          │          │          │\n'
          '│          │          │          │',
    );
  }

  Future<void> _insertAudioClip(NotePage page) async {
    const group = XTypeGroup(label: 'Audio', extensions: <String>[
      'm4a',
      'mp3',
      'wav',
      'aac',
    ]);
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[group]);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    final id = 'audio_${DateTime.now().microsecondsSinceEpoch}';
    final ext = file.name.split('.').last.toLowerCase();
    final path = 'audio/$id.$ext';
    await widget.workspace.storage.writeBytes(path, bytes);
    final clips = List<Object?>.from(page.webExtra?['audioClips'] as List? ??
        <Object?>[]);
    clips.add(<String, Object?>{
      'id': id,
      'name': file.name,
      'path': path,
      'createdAtMs': DateTime.now().millisecondsSinceEpoch,
    });
    await _updateExtra(page, 'audioClips', clips);
    _insertTextBox(page, initialText: '🎧 ${file.name}');
  }

  Future<void> _showWebClipDialog(NotePage page) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController();
    final result = await showDialog<bool>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Web Clipper',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Save a link on this page. Offline mode stores the URL; page '
              'text is fetched only when a clipper service is configured.',
              style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
            ),
            const SizedBox(height: 14),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              hintText: 'https://example.com/article',
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx, false),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Clip to page',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, true),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    final url = ctrl.text.trim();
    ctrl.dispose();
    if (result != true || url.isEmpty) return;
    final uri = Uri.tryParse(url);
    if (uri == null || (uri.scheme != 'http' && uri.scheme != 'https')) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Enter a valid http(s) URL')),
        );
      }
      return;
    }
    final clips = List<Object?>.from(page.webExtra?['webClips'] as List? ??
        <Object?>[]);
    clips.add(<String, Object?>{
      'url': url,
      'title': uri.host,
      'createdAtMs': DateTime.now().millisecondsSinceEpoch,
    });
    await _updateExtra(page, 'webClips', clips);
    _insertTextBox(page, initialText: '🔗 ${uri.host}\n$url');
  }

  Future<void> _showTagDialog(NotePage page) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController();
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setStateDialog) {
          final query = ctrl.text.trim().toLowerCase();
          final tagged = <MapEntry<NotePage, List<String>>>[];
          for (final candidate in widget.workspace.activePages) {
            final raw = candidate.webExtra?['tags'] as List? ?? const <Object?>[];
            final tags = raw
                .map((t) => t.toString())
                .where((t) => query.isEmpty || t.toLowerCase().contains(query))
                .toList();
            if (tags.isNotEmpty) {
              tagged.add(MapEntry<NotePage, List<String>>(candidate, tags));
            }
          }
          return SlopGlassModal(
            tokens: tokens,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  'Note Tags',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 12),
                SlopGlassTextField(
                  tokens: tokens,
                  controller: ctrl,
                  hintText: 'Find or add a tag',
                  onChanged: (_) => setStateDialog(() {}),
                ),
                const SizedBox(height: 12),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 260),
                  child: ListView(
                    shrinkWrap: true,
                    children: <Widget>[
                      for (final entry in tagged)
                        ListTile(
                          dense: true,
                          title: Text(
                            entry.key.title,
                            style: TextStyle(color: tokens.text, fontSize: 13),
                          ),
                          subtitle: Text(
                            entry.value.join(' · '),
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 11.5,
                            ),
                          ),
                          onTap: () {
                            Navigator.pop(ctx);
                            widget.onSelectPage(entry.key);
                          },
                        ),
                      if (tagged.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Text(
                            'No tags match this search.',
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: <Widget>[
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Cancel',
                      onPressed: () => Navigator.pop(ctx),
                    ),
                    const SizedBox(width: 10),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Pin tag to page',
                      primary: true,
                      onPressed: () {
                        final tag = ctrl.text.trim();
                        if (tag.isEmpty) {
                          Navigator.pop(ctx);
                          return;
                        }
                        Navigator.pop(ctx);
                        unawaited(() async {
                          final tags = List<Object?>.from(
                            page.webExtra?['tags'] as List? ?? <Object?>[],
                          );
                          if (!tags.contains(tag)) tags.add(tag);
                          await _updateExtra(page, 'tags', tags);
                          if (mounted) setState(() {});
                        }());
                      },
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
    ctrl.dispose();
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

  String _sectionKey(NotePage page) => '${page.notebookId}/${page.sectionId}';

  bool _isSectionLocked(NotePage page) {
    final key = _sectionKey(page);
    if (_unlockedSectionKey == key) return false;
    final extra = page.webExtra;
    return extra?['sectionLockHash'] is String &&
        (extra!['sectionLockHash'] as String).isNotEmpty;
  }

  Future<void> _showSectionLockDialog(NotePage page) async {
    final tokens = widget.tokens;
    final locked = _isSectionLocked(page);
    final ctrl = TextEditingController();
    final result = await showDialog<bool>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              locked ? 'Unlock Section' : 'Protect Section',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Local screen lock for ${page.title}. It protects this device '
              'only; website passwords are preserved unchanged.',
              style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
            ),
            const SizedBox(height: 14),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              obscureText: true,
              autofocus: true,
              hintText: locked ? 'Section code' : 'New code',
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx, false),
                ),
                const SizedBox(width: 10),
                if (!locked && page.webExtra?['sectionLockHash'] != null)
                  SlopGlassButton(
                    tokens: tokens,
                    label: 'Remove lock',
                    foreground: tokens.error,
                    onPressed: () => Navigator.pop(ctx, false),
                  ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: locked ? 'Unlock' : 'Protect',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, true),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    final code = ctrl.text.trim();
    ctrl.dispose();
    if (result != true || code.isEmpty) {
      if (result == true && code.isEmpty && !locked) {
        // Treat an empty code as "remove lock" when one already exists.
        for (final p in widget.workspace.pagesForSection(page.sectionId)) {
          await _updateExtra(p, 'sectionLockHash', null);
        }
        _unlockedSectionKey = null;
        if (mounted) setState(() {});
      }
      return;
    }
    if (locked) {
      if (_lockHash(code) == page.webExtra?['sectionLockHash']) {
        _unlockedSectionKey = _sectionKey(page);
      } else if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Incorrect section code')),
        );
      }
    } else {
      final hash = _lockHash(code);
      for (final p in widget.workspace.pagesForSection(page.sectionId)) {
        await _updateExtra(p, 'sectionLockHash', hash);
      }
      _unlockedSectionKey = _sectionKey(page);
    }
    if (mounted) setState(() => _openPopover = _EditorPopover.none);
  }

  Widget _buildSectionLockCard(SlopTokens tokens) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 380),
        child: SlopGlassCard(
          tokens: tokens,
          strong: true,
          borderRadius: 24,
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(Icons.lock_outline, size: 32, color: tokens.accent),
              const SizedBox(height: 10),
              Text(
                'Section protected',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Enter the local section code to resume writing.',
                textAlign: TextAlign.center,
                style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
              ),
              const SizedBox(height: 16),
              SlopGlassButton(
                tokens: tokens,
                label: 'Unlock section',
                primary: true,
                onPressed: () {
                  final current = widget.workspace.pageById(widget.pageId);
                  if (current != null) unawaited(_showSectionLockDialog(current));
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _showVersionsDialog(NotePage page) async {
    final tokens = widget.tokens;
    final payload = _payload;
    if (payload == null) return;
    await showDialog<void>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setStateDialog) {
          final versions = List<Object?>.from(
            page.webExtra?['versions'] as List? ?? <Object?>[],
          );
          return SlopGlassModal(
            tokens: tokens,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  'Version History',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 12),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 260),
                  child: ListView(
                    shrinkWrap: true,
                    children: <Widget>[
                      for (final raw in versions)
                        if (raw is Map)
                          ListTile(
                            dense: true,
                            title: Text(
                              raw['label']?.toString() ?? 'Snapshot',
                              style:
                                  TextStyle(color: tokens.text, fontSize: 13),
                            ),
                            subtitle: Text(
                              raw['createdAtMs'] == null
                                  ? ''
                                  : DateTime.fromMillisecondsSinceEpoch(
                                          (raw['createdAtMs'] as num).toInt())
                                      .toLocal()
                                      .toString()
                                      .substring(0, 16),
                              style: TextStyle(
                                color: tokens.textMuted,
                                fontSize: 11.5,
                              ),
                            ),
                            trailing: TextButton(
                              onPressed: () {
                                final inkRaw = raw['ink'];
                                if (inkRaw is! Map) return;
                                final restored = InkDocument.fromJson(
                                  Map<String, dynamic>.from(inkRaw),
                                );
                                _payload = PagePayload(
                                  inkDoc: restored,
                                  textBoxes: (raw['textBoxes'] as List? ??
                                          const <Object?>[])
                                      .map(TextBoxItem.fromJson)
                                      .whereType<TextBoxItem>()
                                      .toList(),
                                  vectorShapes: (raw['vectorShapes'] as List? ??
                                          const <Object?>[])
                                      .map(VectorShapeItem.fromJson)
                                      .whereType<VectorShapeItem>()
                                      .toList(),
                                  accountingShapes:
                                      (raw['accountingShapes'] as List? ??
                                              const <Object?>[])
                                          .map(AccountingShapeItem.fromJson)
                                          .whereType<AccountingShapeItem>()
                                          .toList(),
                                  outline: (raw['outline'] as List? ??
                                          const <Object?>[])
                                      .map(OutlineEntry.fromJson)
                                      .whereType<OutlineEntry>()
                                      .toList(),
                                );
                                widget.workspace.savePagePayload(page.id);
                                Navigator.pop(ctx);
                                setState(() {});
                              },
                              child: Text(
                                'Restore',
                                style: TextStyle(color: tokens.accent),
                              ),
                            ),
                          ),
                      if (versions.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Text(
                            'No snapshots yet. Website versions are shown when '
                            'they were included in your import.',
                            style: TextStyle(
                              color: tokens.textMuted,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: <Widget>[
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Close',
                      onPressed: () => Navigator.pop(ctx),
                    ),
                    const SizedBox(width: 10),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Save snapshot',
                      primary: true,
                      onPressed: () {
                        final now = DateTime.now().millisecondsSinceEpoch;
                        versions.add(<String, Object?>{
                          'id': 'ver_$now',
                          'label': 'Local snapshot',
                          'createdAtMs': now,
                          'ink': payload.inkDoc.toJson(),
                          'textBoxes': <Object?>[
                            for (final t in payload.textBoxes) t.toJson(),
                          ],
                          'vectorShapes': <Object?>[
                            for (final v in payload.vectorShapes) v.toJson(),
                          ],
                          'accountingShapes': <Object?>[
                            for (final a in payload.accountingShapes) a.toJson(),
                          ],
                          'outline': <Object?>[
                            for (final o in payload.outline) o.toJson(),
                          ],
                        });
                        setStateDialog(() {});
                        unawaited(_updateExtra(page, 'versions', versions));
                      },
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _showSaveTemplateDialog(NotePage page) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController(text: '${page.title} Template');
    final saved = await showDialog<bool>(
      context: context,
      barrierColor: tokens.backdrop,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Save Template',
              style: TextStyle(
                color: tokens.text,
                fontSize: 18,
                fontWeight: FontWeight.w700,
                fontFamily: tokens.serifFamily,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Stores this page’s paper setup, ink and text boxes. '
              'Source printouts are not copied.',
              style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
            ),
            const SizedBox(height: 14),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              hintText: 'Template name',
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx, false),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Save',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, true),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    final name = ctrl.text.trim();
    ctrl.dispose();
    if (saved != true) return;
    final template = await widget.workspace.saveTemplate(page.id, name: name);
    if (!mounted || template == null) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Saved ${template['name']} template')),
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
      mod(LogicalKeyboardKey.digit0): _canvasCtrl.fitWidthPreservingContext,
      mod(LogicalKeyboardKey.equal): _canvasCtrl.zoomIn,
      mod(LogicalKeyboardKey.minus): _canvasCtrl.zoomOut,
      mod(LogicalKeyboardKey.backslash): () =>
          setState(() => _sidebarOpen = !_sidebarOpen),
      const SingleActivator(LogicalKeyboardKey.escape): () {
        if (_openPopover != _EditorPopover.none) {
          setState(() => _openPopover = _EditorPopover.none);
        } else if (_readingMode) {
          setState(() => _readingMode = false);
        } else if (_fullscreen) {
          setState(() => _fullscreen = false);
        }
      },
      const SingleActivator(LogicalKeyboardKey.keyP): () {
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
        if (page == null) {
          return Scaffold(
            backgroundColor: _paperToneColor(null, s),
            body: _buildErrorRecoveryCard(
              tokens,
              'This page is missing or was moved to Recycle Bin.',
            ),
          );
        }
        final nb = widget.workspace.notebookById(page.notebookId);
        final sec = widget.workspace.sectionById(page.sectionId);
        final openTodoCount = widget.todoStore.openItems.length;
        final paperBg = _paperToneColor(page, s);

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
                        Flexible(
                          child: _buildBreadcrumbPill(tokens, page, nb, sec),
                        ),
                        if (MediaQuery.sizeOf(context).width >= 960) ...<Widget>[
                          const SizedBox(width: 10),
                          SizedBox(
                            width: 240,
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
                              onJumpToWorldY: _canvasCtrl.scrollToWorldY,
                              onOpenPage: widget.onSelectPage,
                            ),
                          ),
                        ],
                        const SizedBox(width: 12),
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
                    icon: _readingMode
                        ? Icons.auto_stories_outlined
                        : Icons.fullscreen_exit,
                    tooltip: _readingMode
                        ? 'Exit Reading Mode'
                        : 'Exit Fullscreen',
                    onTap: () => setState(() {
                      if (_readingMode) {
                        _readingMode = false;
                      } else {
                        _fullscreen = false;
                      }
                    }),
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
                      _canvasCtrl.scrollToPage(entry.pageNumber);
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

              // Zoom Window Loupe
              if (_zoomWindowOpen && _payload != null && !_readingMode)
                Positioned(
                  bottom: 86,
                  left: 24,
                  child: ZoomWindowOverlay(
                    tokens: tokens,
                    inkDoc: _payload!.inkDoc,
                    pageIndex: _canvasCtrl.currentVisiblePage - 1,
                    targetRect: _zoomTargetRect,
                    penColorArgb:
                        hexToColor(s.penColorHex).toARGB32(),
                    penWidthNorm: s.penThickness / 1200.0,
                    onAdvanceTarget: () {
                      setState(() {
                        var nextLeft = _zoomTargetRect.left + 0.24;
                        var nextTop = _zoomTargetRect.top;
                        if (nextLeft + _zoomTargetRect.width > 0.92) {
                          nextLeft = 0.24;
                          nextTop = (nextTop + 0.14).clamp(0.05, 0.85);
                        }
                        _zoomTargetRect = Rect.fromLTWH(
                          nextLeft,
                          nextTop,
                          _zoomTargetRect.width,
                          _zoomTargetRect.height,
                        );
                      });
                    },
                    onClose: () => setState(() => _zoomWindowOpen = false),
                    onStrokeCommitted: () =>
                        widget.workspace.savePagePayload(page.id),
                  ),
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
                    onJumpToWorldY: _canvasCtrl.scrollToWorldY,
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

              // Page Indicator Pill (stays clear of open Contents drawer)
              if (!_fullscreen && !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 62,
                  right: _contentsOpen ? 312 : 14,
                  child: ValueListenableBuilder<StageVisiblePage?>(
                    valueListenable: _canvasCtrl.visiblePageInfoNotifier,
                    builder: (context, info, _) {
                      final total = info?.pageCount ?? _canvasCtrl.slices.length;
                      if (total <= 1) return const SizedBox.shrink();
                      final cur = info?.pageNumber ?? _canvasCtrl.currentVisiblePage;
                      return SlopGlassPill(
                        tokens: tokens,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        child: Text(
                          'Page $cur / $total',
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      );
                    },
                  ),
                ),

              // Centered Back-to-Top Arrow when scrolled down (clear of drawers)
              if (_scrolledDown && !_fullscreen && !_readingMode)
                Positioned(
                  top: MediaQuery.of(context).padding.top + 60,
                  left: _sidebarOpen ? 264 : 0,
                  right: _contentsOpen ? 312 : 0,
                  child: Center(
                    child: SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.arrow_upward,
                      tooltip: 'Back to top',
                      size: 32,
                      onTap: _canvasCtrl.scrollToTop,
                    ),
                  ),
                ),

              // Active Popover (strictly ONE open at a time!)
              if (_openPopover != _EditorPopover.none &&
                  !_fullscreen &&
                  !_readingMode)
                _buildActivePopover(tokens, page, nb, sec, s),

              // Bottom-Centre Circular Dock
              if (!_fullscreen && !_readingMode)
                Positioned(
                  bottom: MediaQuery.of(context).padding.bottom + 14,
                  left: 14,
                  right: 170,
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

              // Bottom-Right Scroll-Up & Zoom Pill
              if (!_fullscreen && !_readingMode)
                Positioned(
                  bottom: MediaQuery.of(context).padding.bottom + 14,
                  right: 14,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.arrow_upward,
                        tooltip: 'Scroll to top',
                        size: 36,
                        onTap: _canvasCtrl.scrollToTop,
                      ),
                      const SizedBox(width: 8),
                      _buildZoomPill(tokens),
                    ],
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
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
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
            _breadcrumbDropdownChip(
              tokens,
              dotColor: nbColor,
              label: nb?.title ?? 'Notebook',
              onTap: () => _togglePopover(_EditorPopover.notebook),
            ),
            Text(' / ', style: TextStyle(color: tokens.textSubtle)),
            _breadcrumbDropdownChip(
              tokens,
              label: sec?.title ?? 'Section',
              onTap: () => _togglePopover(_EditorPopover.section),
            ),
            Text(' / ', style: TextStyle(color: tokens.textSubtle)),
            _breadcrumbDropdownChip(
              tokens,
              label: page.title,
              onTap: () => _togglePopover(_EditorPopover.page),
            ),
            const SizedBox(width: 6),
            _syncStatusDot(tokens),
            const SizedBox(width: 6),
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.search,
              tooltip: 'Search',
              size: 30,
              onTap: () => showCommandPalette(
                context: context,
                tokens: tokens,
                workspace: widget.workspace,
                onOpenPage: widget.onSelectPage,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _breadcrumbDropdownChip(
    SlopTokens tokens, {
    Color? dotColor,
    required String label,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (dotColor != null) ...<Widget>[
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
            ConstrainedBox(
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
            const SizedBox(width: 2),
            Icon(Icons.keyboard_arrow_down, size: 15, color: tokens.textMuted),
          ],
        ),
      ),
    );
  }

  Widget _buildTopRightControls(SlopTokens tokens, NotePage page) {
    final isWide = MediaQuery.sizeOf(context).width >= 960;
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
          icon: Icons.list_alt_outlined,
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
          icon: Icons.layers_outlined,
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
        const SizedBox(width: 6),
        SlopOrbButton(
          tokens: tokens,
          icon: Icons.settings_outlined,
          tooltip: 'Settings & Studio',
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
          icon: Icons.fullscreen,
          tooltip: 'Fullscreen',
          size: 36,
          onTap: () => setState(() => _fullscreen = true),
        ),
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
                      setState(() => _sidebarPinned = !_sidebarPinned),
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
    final activeHex = _activeTool == InkTool.highlighter
        ? s.highlighterColorHex
        : s.penColorHex;

    return SlopGlassCard(
      tokens: tokens,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            // Undo & Redo belong in the bottom toolbar (NOT top bar).
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.undo,
              tooltip: 'Undo',
              size: 34,
              onTap: (inkDoc?.canUndo ?? false)
                  ? () {
                      inkDoc!.undo();
                      widget.workspace.savePagePayload(widget.pageId);
                      setState(() {});
                    }
                  : null,
            ),
            const SizedBox(width: 4),
            SlopOrbButton(
              tokens: tokens,
              icon: Icons.redo,
              tooltip: 'Redo',
              size: 34,
              onTap: (inkDoc?.canRedo ?? false)
                  ? () {
                      inkDoc!.redo();
                      widget.workspace.savePagePayload(widget.pageId);
                      setState(() {});
                    }
                  : null,
            ),
            const SizedBox(width: 8),
            SlopLiquidSegmentedRow<InkTool>(
              tokens: tokens,
              compact: true,
              selectedValue: _activeTool,
              options: <SlopLiquidOption<InkTool>>[
                const SlopLiquidOption<InkTool>(
                  value: InkTool.pan,
                  label: '',
                  tooltip: 'Hand',
                  icon: Icons.pan_tool_outlined,
                  accent: true,
                ),
                const SlopLiquidOption<InkTool>(
                  value: InkTool.lasso,
                  label: '',
                  tooltip: 'Lasso',
                  icon: Icons.gesture,
                  accent: true,
                ),
                const SlopLiquidOption<InkTool>(
                  value: InkTool.pen,
                  label: '',
                  tooltip: 'Pen',
                  icon: Icons.edit,
                  accent: true,
                ),
                const SlopLiquidOption<InkTool>(
                  value: InkTool.highlighter,
                  label: '',
                  tooltip: 'Highlighter',
                  icon: Icons.highlight,
                  accent: true,
                ),
                const SlopLiquidOption<InkTool>(
                  value: InkTool.eraser,
                  label: '',
                  tooltip: 'Eraser',
                  icon: Icons.auto_fix_normal,
                  accent: true,
                ),
                if (_dockExpanded) ...<SlopLiquidOption<InkTool>>[
                  const SlopLiquidOption<InkTool>(
                    value: InkTool.shapes,
                    label: '',
                    tooltip: 'Shapes',
                    icon: Icons.category_outlined,
                    accent: true,
                  ),
                  const SlopLiquidOption<InkTool>(
                    value: InkTool.text,
                    label: '',
                    tooltip: 'Text',
                    icon: Icons.title,
                    accent: true,
                  ),
                ],
              ],
              onSelected: (tool) {
                _canvasCtrl.setActiveToolImmediate(tool);
                setState(() => _activeTool = tool);
                if (tool == InkTool.shapes) {
                  _togglePopover(_EditorPopover.shapes);
                }
              },
            ),
            if (_dockExpanded) ...<Widget>[
              const SizedBox(width: 6),
              // Active Color Swatch button
              GestureDetector(
                onTap: () => _togglePopover(_EditorPopover.swatches),
                child: Container(
                  width: 28,
                  height: 28,
                  decoration: BoxDecoration(
                    color: hexToColor(activeHex),
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.line_weight,
                tooltip: 'Stroke Size',
                size: 34,
                active: _openPopover == _EditorPopover.size,
                onTap: () => _togglePopover(_EditorPopover.size),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.table_chart_outlined,
                tooltip: 'Accounting Templates',
                size: 34,
                active: _openPopover == _EditorPopover.accounting,
                onTap: () => _togglePopover(_EditorPopover.accounting),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.auto_awesome,
                tooltip: 'Smart Ink & Cleanup',
                size: 34,
                active: _openPopover == _EditorPopover.magic,
                onTap: () => _togglePopover(_EditorPopover.magic),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.straighten,
                tooltip: 'Ruler',
                size: 34,
                active: _ruler.visible,
                onTap: () =>
                    setState(() => _ruler = _ruler.copyWith(visible: !_ruler.visible)),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.zoom_in,
                tooltip: 'Zoom Window',
                size: 34,
                active: _zoomWindowOpen,
                onTap: () => setState(() => _zoomWindowOpen = !_zoomWindowOpen),
              ),
              const SizedBox(width: 4),
              SlopOrbButton(
                tokens: tokens,
                icon: Icons.check_circle_outline,
                tooltip: 'To-dos',
                size: 34,
                badgeCount: openTodoCount,
                onTap: () => showSlopcardsTodoOverlay(
                  context: context,
                  tokens: tokens,
                  todoStore: widget.todoStore,
                ),
              ),
            ],
            const SizedBox(width: 4),
            SlopOrbButton(
              tokens: tokens,
              icon: _dockExpanded ? Icons.chevron_left : Icons.chevron_right,
              tooltip: _dockExpanded ? 'Compact dock' : 'Expand dock',
              size: 30,
              onTap: () => setState(() => _dockExpanded = !_dockExpanded),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildZoomPill(SlopTokens tokens) {
    return SlopGlassPill(
      tokens: tokens,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.remove,
            tooltip: 'Zoom out',
            size: 28,
            onTap: _canvasCtrl.zoomOut,
          ),
          ValueListenableBuilder<double>(
            valueListenable: _canvasCtrl.scaleNotifier,
            builder: (context, scale, _) {
              final pct = (scale * 100).round();
              return Text(
                '$pct%',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              );
            },
          ),
          SlopOrbButton(
            tokens: tokens,
            icon: Icons.add,
            tooltip: 'Zoom in',
            size: 28,
            onTap: _canvasCtrl.zoomIn,
          ),
          SlopGlassButton(
            tokens: tokens,
            label: 'Fit',
            onPressed: _canvasCtrl.fitWidthPreservingContext,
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
        borderRadius: 18,
        padding: const EdgeInsets.all(12),
        child: Material(
          type: MaterialType.transparency,
          child: SizedBox(
            width: 260,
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
          children: <Widget>[
            for (final item in nbs)
              ListTile(
                dense: true,
                leading: CircleAvatar(
                  radius: 6,
                  backgroundColor: hexToColor(item.colorHex),
                ),
                title: Text(
                  item.title,
                  style: TextStyle(color: tokens.text, fontSize: 13),
                ),
                onTap: () {
                  setState(() => _openPopover = _EditorPopover.none);
                  final pages = widget.workspace.pagesForNotebook(item.id);
                  final target = widget.workspace.pageById(item.lastPageId) ??
                      (pages.isNotEmpty ? pages.first : null);
                  if (target != null) widget.onSelectPage(target);
                },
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
        return ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 420),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _menuTile(
                  tokens,
                  Icons.picture_as_pdf_outlined,
                  'Import PDF / PPTX / DOCX / XLSX',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    _importIntoPage(page);
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.image_outlined,
                  'Picture',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    _importIntoPage(page);
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.audiotrack_outlined,
                  'Audio clip',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_insertAudioClip(page));
                  },
                  subtitle: 'Saved locally on this device',
                ),
                _menuTile(
                  tokens,
                  Icons.text_fields,
                  'Text Box',
                  () => _insertTextBox(page),
                ),
                _menuTile(
                  tokens,
                  Icons.check_box_outlined,
                  'Checklist',
                  () => _insertTextBox(page, checklist: true),
                ),
                _menuTile(
                  tokens,
                  Icons.table_chart_outlined,
                  'Table (text grid)',
                  () => _insertTableGrid(page),
                ),
                _menuTile(
                  tokens,
                  Icons.link,
                  'Web Clip',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_showWebClipDialog(page));
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.push_pin_outlined,
                  'Pin / Find Tags',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_showTagDialog(page));
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.account_balance_outlined,
                  'Insert T-Account (Blank)',
                  () => _insertAccountingTemplate(AccountingShapeKind.tAccount),
                ),
              ],
            ),
          ),
        );

      case _EditorPopover.viewMenu:
        final paperSize = page.webExtra?['paperSize']?.toString() ?? 'Inf';
        return ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 460),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'PAGE STUDIO',
                  style: TextStyle(
                    color: tokens.textSubtle,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.2,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Paper Tone',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: <Widget>[
                    for (final tone in PaperTone.values)
                      ChoiceChip(
                        label: Text(
                          tone.name,
                          style: TextStyle(color: tokens.text, fontSize: 11),
                        ),
                        selected: page.paperTone == tone,
                        onSelected: (_) => widget.workspace.updatePageMeta(
                          page.id,
                          (cur) => cur.copyWith(paperTone: tone),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Page Size',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: <Widget>[
                    for (final size in const <String>['Inf', 'A4', 'A5', 'A6'])
                      ChoiceChip(
                        label: Text(
                          size,
                          style: TextStyle(color: tokens.text, fontSize: 11),
                        ),
                        selected: paperSize == size,
                        onSelected: (_) {
                          unawaited(_updateExtra(page, 'paperSize', size));
                          setState(() {});
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Ruling',
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: <Widget>[
                    for (final tpl in PaperTemplate.values)
                      ChoiceChip(
                        label: Text(
                          tpl.name,
                          style: TextStyle(color: tokens.text, fontSize: 11),
                        ),
                        selected: page.paperTemplate == tpl,
                        onSelected: (_) => widget.workspace.updatePageMeta(
                          page.id,
                          (cur) => cur.copyWith(paperTemplate: tpl),
                        ),
                      ),
                  ],
                ),
                SwitchListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    'Finger Drawing',
                    style: TextStyle(color: tokens.text, fontSize: 12.5),
                  ),
                  value: s.fingerDrawingEnabled,
                  onChanged: (v) => widget.settingsStore.update(
                    s.copyWith(fingerDrawingEnabled: v),
                  ),
                ),
                const Divider(height: 1),
                _menuTile(
                  tokens,
                  Icons.auto_stories_outlined,
                  _readingMode ? 'Exit Reading Mode' : 'Reading Mode',
                  () {
                    setState(() {
                      _readingMode = !_readingMode;
                      _openPopover = _EditorPopover.none;
                    });
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.link_outlined,
                  'Relink Original PDF',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_relinkPdf(page));
                  },
                  subtitle: 'Keeps ink and outline attached',
                ),
                _menuTile(
                  tokens,
                  Icons.ios_share_outlined,
                  'Export & Slopcards',
                  () => unawaited(_showExportSheet(page)),
                ),
                _menuTile(
                  tokens,
                  Icons.history,
                  'Version History',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_showVersionsDialog(page));
                  },
                ),
                _menuTile(
                  tokens,
                  Icons.bookmark_add_outlined,
                  'Save Template',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_showSaveTemplateDialog(page));
                  },
                  subtitle: 'Reuse paper, ink and text in Library',
                ),
                _menuTile(
                  tokens,
                  Icons.lock_outline,
                  _isSectionLocked(page)
                      ? 'Unlock Section'
                      : 'Protect Section',
                  () {
                    setState(() => _openPopover = _EditorPopover.none);
                    unawaited(_showSectionLockDialog(page));
                  },
                  subtitle: 'Local on-device screen lock',
                ),
              ],
            ),
          ),
        );

      case _EditorPopover.swatches:
        final isHl = _activeTool == InkTool.highlighter;
        final list = isHl ? kHighlighterSwatches : kInkSwatches;
        return Wrap(
          spacing: 10,
          runSpacing: 10,
          children: <Widget>[
            for (final hex in list)
              GestureDetector(
                onTap: () {
                  widget.settingsStore.update(
                    isHl
                        ? s.copyWith(highlighterColorHex: hex)
                        : s.copyWith(penColorHex: hex),
                  );
                  setState(() => _openPopover = _EditorPopover.none);
                },
                child: Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: hexToColor(hex),
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2),
                  ),
                ),
              ),
          ],
        );

      case _EditorPopover.size:
        final isHl = _activeTool == InkTool.highlighter;
        final isEr = _activeTool == InkTool.eraser;
        final val = isEr
            ? s.eraserThickness
            : (isHl ? s.highlighterThickness : s.penThickness);
        final min = isEr ? 6.0 : (isHl ? 8.0 : 1.0);
        final max = isEr ? 60.0 : (isHl ? 48.0 : 20.0);
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              isEr
                  ? 'Eraser Size (${val.round()}px)'
                  : (isHl
                      ? 'Highlighter Size (${val.round()}px)'
                      : 'Pen Thickness (${val.toStringAsFixed(1)}px)'),
              style: TextStyle(
                color: tokens.text,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            Slider(
              value: val.clamp(min, max),
              min: min,
              max: max,
              activeColor: tokens.accent,
              onChanged: (next) {
                if (isEr) {
                  widget.settingsStore.update(s.copyWith(eraserThickness: next));
                } else if (isHl) {
                  widget.settingsStore.update(
                    s.copyWith(highlighterThickness: next),
                  );
                } else {
                  widget.settingsStore.update(s.copyWith(penThickness: next));
                }
              },
            ),
            if (isEr)
              Row(
                children: <Widget>[
                  ChoiceChip(
                    label: Text(
                      'Stroke',
                      style: TextStyle(color: tokens.text, fontSize: 11),
                    ),
                    selected: s.eraserMode == EraserMode.stroke,
                    onSelected: (_) => widget.settingsStore.update(
                      s.copyWith(eraserMode: EraserMode.stroke),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: Text(
                      'Pixel',
                      style: TextStyle(color: tokens.text, fontSize: 11),
                    ),
                    selected: s.eraserMode == EraserMode.pixel,
                    onSelected: (_) => widget.settingsStore.update(
                      s.copyWith(eraserMode: EraserMode.pixel),
                    ),
                  ),
                ],
              ),
          ],
        );

      case _EditorPopover.shapes:
        return Wrap(
          spacing: 8,
          runSpacing: 8,
          children: <Widget>[
            for (final kind in VectorShapeKind.values)
              ChoiceChip(
                label: Text(
                  kind.name,
                  style: TextStyle(color: tokens.text, fontSize: 11.5),
                ),
                selected: _activeShapeKind == kind,
                onSelected: (_) {
                  setState(() {
                    _activeShapeKind = kind;
                    _activeTool = InkTool.shapes;
                    _openPopover = _EditorPopover.none;
                  });
                },
              ),
          ],
        );

      case _EditorPopover.moreMenu:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            _menuTile(
              tokens,
              Icons.drive_file_move_outlined,
              'Move to notebook…',
              () => unawaited(_promptMovePageToNotebook(page)),
            ),
            _menuTile(
              tokens,
              Icons.ios_share,
              'Export & Slopcards…',
              () => unawaited(_showExportSheet(page)),
            ),
            _menuTile(
              tokens,
              Icons.picture_as_pdf_outlined,
              'Relink PDF…',
              () {
                setState(() => _openPopover = _EditorPopover.none);
                unawaited(_relinkPdf(page));
              },
            ),
            _menuTile(
              tokens,
              Icons.history,
              'Version history',
              () {
                setState(() => _openPopover = _EditorPopover.none);
                unawaited(_showVersionsDialog(page));
              },
            ),
            _menuTile(
              tokens,
              Icons.lock_outline,
              'Section lock',
              () {
                setState(() => _openPopover = _EditorPopover.none);
                unawaited(_showSectionLockDialog(page));
              },
            ),
          ],
        );

      case _EditorPopover.accounting:
        return TemplateTray(
          tokens: tokens,
          onPlace: (tile, dropPos) {
            final spec = TemplateTray.resolveSpec(tile);
            _insertAccountingTemplate(
              spec.kind,
              handwrittenTitle: spec.handwritten,
              globalDropPos: dropPos,
            );
          },
        );

      case _EditorPopover.magic:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            SwitchListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(
                'Hold-to-Snap Shapes',
                style: TextStyle(color: tokens.text, fontSize: 12.5),
              ),
              value: s.shapeSnapEnabled,
              onChanged: (v) =>
                  widget.settingsStore.update(s.copyWith(shapeSnapEnabled: v)),
            ),
            SwitchListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(
                'Handwriting Cleanup',
                style: TextStyle(color: tokens.text, fontSize: 12.5),
              ),
              value: s.handwritingCleanupEnabled,
              onChanged: (v) => widget.settingsStore.update(
                s.copyWith(handwritingCleanupEnabled: v),
              ),
            ),
            SwitchListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(
                'Scribble-to-Erase',
                style: TextStyle(color: tokens.text, fontSize: 12.5),
              ),
              value: s.scribbleEraseEnabled,
              onChanged: (v) => widget.settingsStore.update(
                s.copyWith(scribbleEraseEnabled: v),
              ),
            ),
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
    ctrl.dispose();
    if (next != null && next.trim().isNotEmpty) {
      await widget.workspace.renamePage(page.id, next.trim());
    }
  }
}
