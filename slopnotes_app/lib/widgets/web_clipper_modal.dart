import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../models/workspace.dart';
import '../services/settings_store.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

Future<void> showWebClipperModal({
  required BuildContext context,
  required SlopTokens tokens,
  required WorkspaceStore workspace,
  required SettingsStore settingsStore,
  required ValueChanged<NotePage> onOpenPage,
  String? initialNotebookId,
  http.Client? httpClient,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => WebClipperModal(
      tokens: tokens,
      workspace: workspace,
      settingsStore: settingsStore,
      onOpenPage: onOpenPage,
      initialNotebookId: initialNotebookId,
      httpClient: httpClient,
    ),
  );
}

class WebClipperModal extends StatefulWidget {
  const WebClipperModal({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.settingsStore,
    required this.onOpenPage,
    this.initialNotebookId,
    this.httpClient,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final SettingsStore settingsStore;
  final ValueChanged<NotePage> onOpenPage;
  final String? initialNotebookId;
  final http.Client? httpClient;

  @override
  State<WebClipperModal> createState() => _WebClipperModalState();
}

class _WebClipperModalState extends State<WebClipperModal> {
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _urlCtrl = TextEditingController();
  final TextEditingController _contentCtrl = TextEditingController();

  String? _selectedNotebookId;
  bool _fetching = false;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final active = widget.workspace.activeNotebooks;
    if (widget.initialNotebookId != null &&
        active.any((n) => n.id == widget.initialNotebookId)) {
      _selectedNotebookId = widget.initialNotebookId;
    } else if (active.isNotEmpty) {
      _selectedNotebookId = active.first.id;
    }
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _urlCtrl.dispose();
    _contentCtrl.dispose();
    super.dispose();
  }

  Uri? _validHttpUri(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty) {
      return null;
    }
    return uri;
  }

  Future<({String title, String text, String url})?> _fetchFromApi(
    Uri uri,
  ) async {
    final workerOrigin = widget.settingsStore.settings.syncApiUrl
        .trim()
        .replaceAll(RegExp(r'/+$'), '');
    if (workerOrigin.isEmpty) {
      throw StateError('No clipper service endpoint configured.');
    }

    final ownedClient = widget.httpClient == null;
    final client = widget.httpClient ?? http.Client();
    try {
      final res = await client
          .post(
            Uri.parse('$workerOrigin/api/clip'),
            headers: const <String, String>{
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: jsonEncode(<String, Object?>{'url': uri.toString()}),
          )
          .timeout(const Duration(seconds: 12));

      Map<String, Object?>? decoded;
      try {
        final raw = jsonDecode(res.body);
        if (raw is Map) {
          decoded = raw.map((k, v) => MapEntry(k.toString(), v));
        }
      } catch (_) {
        decoded = null;
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        final msg = decoded?['error']?.toString().trim();
        throw StateError(
          (msg != null && msg.isNotEmpty)
              ? msg
              : 'Target site returned HTTP ${res.statusCode}. You can still paste the article text manually.',
        );
      }

      final ok = decoded?['ok'];
      if (ok == false) {
        final msg = decoded?['error']?.toString().trim();
        throw StateError(
          (msg != null && msg.isNotEmpty)
              ? msg
              : 'Could not extract article text from URL.',
        );
      }

      final title = decoded?['title']?.toString().trim() ?? '';
      final text = decoded?['text']?.toString().trim() ??
          ((decoded?['paragraphs'] is List)
              ? (decoded!['paragraphs'] as List)
                  .map((e) => e.toString().trim())
                  .where((e) => e.isNotEmpty)
                  .join('\n\n')
              : '');
      final finalUrl = decoded?['url']?.toString().trim() ?? uri.toString();
      return (title: title, text: text, url: finalUrl);
    } finally {
      if (ownedClient) client.close();
    }
  }

  Future<void> _onFetchPressed() async {
    final uri = _validHttpUri(_urlCtrl.text);
    if (uri == null) {
      setState(() => _error = 'Enter a full http:// or https:// URL.');
      return;
    }
    setState(() {
      _fetching = true;
      _error = null;
    });
    try {
      final fetched = await _fetchFromApi(uri);
      if (!mounted || fetched == null) return;
      setState(() {
        if (_titleCtrl.text.trim().isEmpty && fetched.title.isNotEmpty) {
          _titleCtrl.text = fetched.title;
        }
        if (fetched.text.isNotEmpty) {
          _contentCtrl.text = fetched.text;
        }
        if (fetched.url.isNotEmpty) {
          _urlCtrl.text = fetched.url;
        }
      });
    } on TimeoutException {
      if (!mounted) return;
      setState(() {
        _error =
            'Clipper request timed out. You can paste article text manually below.';
      });
    } catch (e) {
      if (!mounted) return;
      final clean = e.toString().replaceFirst('Bad state: ', '');
      setState(() {
        _error = clean.contains('SocketException') ||
                clean.contains('ClientException')
            ? 'Could not reach clipper service offline. You can paste article text manually below.'
            : clean;
      });
    } finally {
      if (mounted) setState(() => _fetching = false);
    }
  }

  Future<({Uint8List bytes, int pageCount})> _buildWebClipPdfBytes({
    required String title,
    required String url,
    required String content,
  }) async {
    final doc = pw.Document();
    final paragraphs = content
        .split(RegExp(r'\n{2,}'))
        .map((p) => p.trim())
        .where((p) => p.isNotEmpty)
        .toList();

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(44, 48, 44, 48),
        footer: (ctx) => pw.Container(
          margin: const pw.EdgeInsets.only(top: 12),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: <pw.Widget>[
              pw.Expanded(
                child: pw.Text(
                  title,
                  maxLines: 1,
                  style: const pw.TextStyle(
                    fontSize: 9,
                    color: PdfColors.grey600,
                  ),
                ),
              ),
              pw.Text(
                'Page ${ctx.pageNumber} of ${ctx.pagesCount}',
                style: const pw.TextStyle(
                  fontSize: 9,
                  color: PdfColors.grey600,
                ),
              ),
            ],
          ),
        ),
        build: (ctx) => <pw.Widget>[
          pw.Container(
            height: 4,
            width: 56,
            color: PdfColor.fromHex('#D97757'),
            margin: const pw.EdgeInsets.only(bottom: 14),
          ),
          pw.Text(
            title,
            style: pw.TextStyle(
              fontSize: 20,
              fontWeight: pw.FontWeight.bold,
              color: PdfColor.fromHex('#141413'),
            ),
          ),
          if (url.isNotEmpty) ...<pw.Widget>[
            pw.SizedBox(height: 6),
            pw.Text(
              url,
              style: pw.TextStyle(
                fontSize: 9.5,
                color: PdfColor.fromHex('#CC5A36'),
              ),
            ),
          ],
          pw.Divider(
            height: 22,
            thickness: 0.75,
            color: PdfColors.grey300,
          ),
          if (paragraphs.isEmpty)
            pw.Text(
              url.isNotEmpty ? url : title,
              style: const pw.TextStyle(fontSize: 11.5, lineSpacing: 4),
            )
          else
            for (final para in paragraphs)
              pw.Padding(
                padding: const pw.EdgeInsets.only(bottom: 10),
                child: pw.Text(
                  para,
                  style: const pw.TextStyle(
                    fontSize: 11.5,
                    lineSpacing: 4.5,
                  ),
                ),
              ),
        ],
      ),
    );

    final bytes = await doc.save();
    final pageCount = math.max(1, doc.document.pdfPageList.pages.length);
    return (bytes: bytes, pageCount: pageCount);
  }

  Future<void> _onSave() async {
    final rawUrl = _urlCtrl.text.trim();
    var title = _titleCtrl.text.trim();
    var content = _contentCtrl.text.trim();

    if (rawUrl.isEmpty && content.isEmpty) {
      setState(() => _error = 'Enter a full http:// or https:// URL.');
      return;
    }

    final uri = rawUrl.isNotEmpty ? _validHttpUri(rawUrl) : null;
    if (rawUrl.isNotEmpty && uri == null) {
      setState(() => _error = 'Enter a full http:// or https:// URL.');
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });

    try {
      if (uri != null && content.isEmpty) {
        try {
          final fetched = await _fetchFromApi(uri);
          if (fetched != null) {
            if (title.isEmpty && fetched.title.isNotEmpty) {
              title = fetched.title;
            }
            if (fetched.text.isNotEmpty) {
              content = fetched.text;
            }
          }
        } catch (_) {
          // Allow offline clipping with the URL when fetch fails.
        }
      }

      final host = uri?.host.replaceFirst(RegExp(r'^www\.'), '') ?? '';
      final finalTitle = title.isNotEmpty
          ? title
          : (host.isNotEmpty ? 'Clip · $host' : 'Web Clip');
      final safeSlug = finalTitle
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
          .replaceAll(RegExp(r'^-+|-+$'), '');
      final fileName = '${safeSlug.isEmpty ? 'web-clip' : safeSlug}.pdf';

      final built = await _buildWebClipPdfBytes(
        title: finalTitle,
        url: uri?.toString() ?? rawUrl,
        content: content,
      );

      final digest = sha256.convert(built.bytes).toString();
      final relPath = 'documents/$digest.pdf';
      await widget.workspace.storage.writeBytes(relPath, built.bytes);
      final printout = PagePrintout(
        id: 'pr_${DateTime.now().microsecondsSinceEpoch}',
        kind: PrintoutKind.pdf,
        fileName: fileName,
        storedPath: relPath,
        storageKey: relPath,
        blobId: digest,
        sha256: digest,
        pageCount: built.pageCount,
        pageSizes: List<PageSizeEntry>.generate(
          built.pageCount,
          (_) => PageSizeEntry(
            widthPt: PdfPageFormat.a4.width,
            heightPt: PdfPageFormat.a4.height,
          ),
        ),
        extractedText: content.isNotEmpty ? content : (uri?.toString() ?? ''),
      );

      var targetNb = widget.workspace.notebookById(_selectedNotebookId);
      if (targetNb == null || targetNb.isDeleted) {
        final active = widget.workspace.activeNotebooks;
        targetNb = active.isNotEmpty
            ? active.first
            : await widget.workspace.createNotebook('Web Clips');
      }
      final secs = widget.workspace.sectionsForNotebook(targetNb.id);
      final sec = secs.isNotEmpty
          ? secs.first
          : await widget.workspace.createSection(targetNb.id, 'General');

      final pg = await widget.workspace.createPage(
        targetNb.id,
        sec.id,
        finalTitle,
        paperTemplate: PaperTemplate.blank,
        printouts: <PagePrintout>[printout],
      );

      final extraBoxes = <TextBoxItem>[
        if (uri != null)
          TextBoxItem(
            id: 'clip_${pg.id}',
            x: 40,
            y: 28,
            width: 480,
            height: 44,
            text: uri.toString(),
          ),
      ];
      await widget.workspace.updatePageMeta(
        pg.id,
        (current) => current.copyWith(
          textBoxes: extraBoxes,
          webExtra: <String, Object?>{
            ...?current.webExtra,
            if (uri != null || rawUrl.isNotEmpty)
              'clippedUrl': uri?.toString() ?? rawUrl,
            'source': 'web-clipper',
          },
        ),
        recordEdit: false,
      );

      final updated = widget.workspace.pageById(pg.id) ?? pg;
      if (!mounted) return;
      Navigator.of(context).pop();
      widget.onOpenPage(updated);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = 'Could not create clipped page: $e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickNotebook(BuildContext anchorContext) async {
    final tokens = widget.tokens;
    final activeNbs = widget.workspace.activeNotebooks;
    final picked = await GlassPopover.show<String>(
      context: anchorContext,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorContext),
      width: math.min(360, GlassPopover.rectOf(anchorContext).width),
      maxHeight: 320,
      padding: const EdgeInsets.all(8),
      scrollable: true,
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (final nb in activeNbs)
            _NotebookOptionRow(
              tokens: tokens,
              title: nb.title,
              color: hexToColor(nb.colorHex),
              selected: nb.id == _selectedNotebookId,
              onPressed: () => Navigator.of(ctx).pop(nb.id),
            ),
        ],
      ),
    );
    if (!mounted || picked == null) return;
    setState(() => _selectedNotebookId = picked);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final activeNbs = widget.workspace.activeNotebooks;
    final effectiveNbId = activeNbs.any((n) => n.id == _selectedNotebookId)
        ? _selectedNotebookId
        : activeNbs.firstOrNull?.id;
    final effectiveNb =
        activeNbs.where((n) => n.id == effectiveNbId).firstOrNull;

    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 540,
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 24),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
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
                    Icons.travel_explore_rounded,
                    size: 20,
                    color: tokens.accent,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    'Web clipper',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 24,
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
            const SizedBox(height: 8),
            Text(
              'Fetch a readable article or paste text below to save an annotatable A4 PDF page.',
              style: TextStyle(
                color: tokens.textMuted,
                fontSize: 13,
                height: 1.4,
              ),
            ),
            const SizedBox(height: 18),
            if (activeNbs.isNotEmpty) ...<Widget>[
              _fieldLabel(tokens, 'Save to notebook'),
              const SizedBox(height: 6),
              Builder(
                builder: (anchorCtx) => GlassCapsule(
                  tokens: tokens,
                  label: effectiveNb?.title ?? 'Choose notebook',
                  leading: Container(
                    width: 14,
                    height: 14,
                    decoration: BoxDecoration(
                      color: effectiveNb == null
                          ? tokens.textSubtle
                          : hexToColor(effectiveNb.colorHex),
                      shape: BoxShape.circle,
                    ),
                  ),
                  trailingIcon: Icons.expand_more_rounded,
                  expand: true,
                  height: 44,
                  tooltip: 'Choose notebook',
                  onPressed: _saving ? null : () => _pickNotebook(anchorCtx),
                ),
              ),
              const SizedBox(height: 14),
            ],
            _fieldLabel(tokens, 'Clip title'),
            const SizedBox(height: 6),
            SlopGlassTextField(
              tokens: tokens,
              controller: _titleCtrl,
              hintText: 'Clip title',
            ),
            const SizedBox(height: 14),
            _fieldLabel(tokens, 'Page link'),
            const SizedBox(height: 6),
            Row(
              children: <Widget>[
                Expanded(
                  child: SlopGlassTextField(
                    tokens: tokens,
                    controller: _urlCtrl,
                    autofocus: true,
                    hintText: 'https://example.com/article',
                    onChanged: (_) {
                      if (_error != null) setState(() => _error = null);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                GlassCapsule(
                  tokens: tokens,
                  label: _fetching ? 'Fetching…' : 'Fetch page',
                  icon: Icons.download_rounded,
                  loading: _fetching,
                  height: 44,
                  onPressed: _fetching || _saving ? null : _onFetchPressed,
                ),
              ],
            ),
            const SizedBox(height: 14),
            _fieldLabel(tokens, 'Article text'),
            const SizedBox(height: 6),
            TextField(
              controller: _contentCtrl,
              minLines: 4,
              maxLines: 7,
              cursorColor: tokens.accent,
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
              style: TextStyle(color: tokens.text, fontSize: 14, height: 1.45),
              decoration: InputDecoration(
                hintText:
                    'Paste article text, or fetch the page above to extract readable text...',
                hintStyle: TextStyle(color: tokens.textSubtle, fontSize: 13),
                filled: true,
                fillColor: tokens.surfaceSoft,
                contentPadding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide(color: tokens.glassBorder),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide(color: tokens.glassBorder),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24),
                  borderSide: BorderSide(color: tokens.accent, width: 1.5),
                ),
              ),
            ),
            if (_error != null) ...<Widget>[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.fromLTRB(8, 8, 16, 8),
                decoration: BoxDecoration(
                  color: tokens.error.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(
                    color: tokens.error.withValues(alpha: 0.28),
                  ),
                ),
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: tokens.error.withValues(alpha: 0.16),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.priority_high_rounded,
                        size: 16,
                        color: tokens.error,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _error!,
                        style: TextStyle(color: tokens.error, fontSize: 12.5),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 20),
            GlassCapsule(
              tokens: tokens,
              label: _saving
                  ? 'Printing annotatable page…'
                  : 'Save as annotatable page',
              icon: Icons.picture_as_pdf_outlined,
              variant: GlassCapsuleVariant.primary,
              loading: _saving,
              expand: true,
              height: 46,
              onPressed: _saving ? null : _onSave,
            ),
          ],
        ),
      ),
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
}

/// One notebook row in the "Save to notebook" popover.
class _NotebookOptionRow extends StatelessWidget {
  const _NotebookOptionRow({
    required this.tokens,
    required this.title,
    required this.color,
    required this.selected,
    required this.onPressed,
  });

  final SlopTokens tokens;
  final String title;
  final Color color;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) => Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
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
            Container(
              width: 14,
              height: 14,
              decoration: BoxDecoration(color: color, shape: BoxShape.circle),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 13.5,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
            ),
            if (selected)
              Icon(Icons.check_rounded, size: 18, color: tokens.accent),
          ],
        ),
      ),
    );
  }
}
