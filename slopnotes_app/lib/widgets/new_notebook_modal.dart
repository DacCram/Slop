import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';

class NewNotebookResult {
  const NewNotebookResult({
    required this.title,
    this.courseCode,
    this.folder,
    required this.colorHex,
    this.starterRuling = PaperTemplate.blank,
  });

  final String title;
  final String? courseCode;
  final String? folder;
  final String colorHex;
  final PaperTemplate starterRuling;
}

Future<NewNotebookResult?> showNewNotebookModal({
  required BuildContext context,
  required SlopTokens tokens,
  required String initialColorHex,
  List<String> existingFolders = const <String>[],
}) {
  return showDialog<NewNotebookResult>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _NewNotebookModal(
      tokens: tokens,
      initialColorHex: initialColorHex,
      existingFolders: existingFolders,
    ),
  );
}

class _NewNotebookModal extends StatefulWidget {
  const _NewNotebookModal({
    required this.tokens,
    required this.initialColorHex,
    required this.existingFolders,
  });

  final SlopTokens tokens;
  final String initialColorHex;
  final List<String> existingFolders;

  @override
  State<_NewNotebookModal> createState() => _NewNotebookModalState();
}

class _NewNotebookModalState extends State<_NewNotebookModal> {
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _codeCtrl = TextEditingController();
  final TextEditingController _folderCtrl = TextEditingController();
  late String _selectedColorHex;
  PaperTemplate _starterRuling = PaperTemplate.blank;

  @override
  void initState() {
    super.initState();
    _selectedColorHex = widget.initialColorHex;
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _codeCtrl.dispose();
    _folderCtrl.dispose();
    super.dispose();
  }

  String _computePreviewBadge() {
    final explicit = _codeCtrl.text.trim();
    if (explicit.isNotEmpty) {
      return explicit.substring(0, math.min(6, explicit.length)).toUpperCase();
    }
    final title = _titleCtrl.text.trim();
    if (title.isEmpty) return 'NO';
    final words = title.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return 'NO';
    if (RegExp(r'^[A-Za-z]{2,4}\d{2,4}[A-Za-z]?$').hasMatch(words.first)) {
      return words.first.toUpperCase();
    }
    if (words.length >= 2) {
      return '${words[0][0]}${words[1][0]}'.toUpperCase();
    }
    return words.first.substring(0, math.min(2, words.first.length)).toUpperCase();
  }

  void _submit() {
    final title = _titleCtrl.text.trim();
    if (title.isEmpty) return;
    Navigator.of(context).pop(
      NewNotebookResult(
        title: title,
        courseCode:
            _codeCtrl.text.trim().isEmpty ? null : _codeCtrl.text.trim(),
        folder:
            _folderCtrl.text.trim().isEmpty ? null : _folderCtrl.text.trim(),
        colorHex: _selectedColorHex,
        starterRuling: _starterRuling,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final jewelColor = hexToColor(_selectedColorHex);
    final previewTitle = _titleCtrl.text.trim().isEmpty
        ? 'Untitled Notebook'
        : _titleCtrl.text.trim();
    final previewFolder = _folderCtrl.text.trim();
    final canCreate = _titleCtrl.text.trim().isNotEmpty;

    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 460,
      padding: const EdgeInsets.all(24),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            // Header
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    'New Notebook',
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 24,
                      fontWeight: FontWeight.w500,
                      fontFamily: tokens.serifFamily,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SlopOrbButton(
                  tokens: tokens,
                  icon: Icons.close,
                  size: 36,
                  tooltip: 'Close',
                  onTap: () => Navigator.of(context).pop(),
                ),
              ],
            ),
            const SizedBox(height: 18),

            // Live Liquid Glass Bound Folio Preview Card
            SlopGlassSurface(
              tokens: tokens,
              borderRadius: 24,
              padding: const EdgeInsets.all(6),
              child: IntrinsicHeight(
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 8,
                      margin: const EdgeInsets.symmetric(
                        vertical: 8,
                        horizontal: 6,
                      ),
                      decoration: BoxDecoration(
                        color: jewelColor,
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 10,
                        ),
                        child: Row(
                          children: <Widget>[
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: <Widget>[
                                  Wrap(
                                    spacing: 6,
                                    runSpacing: 4,
                                    children: <Widget>[
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: jewelColor,
                                          borderRadius:
                                              BorderRadius.circular(999),
                                        ),
                                        child: Text(
                                          _computePreviewBadge(),
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                            letterSpacing: 0.5,
                                          ),
                                        ),
                                      ),
                                      if (previewFolder.isNotEmpty)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 10,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: tokens.surfaceSoft,
                                            borderRadius:
                                                BorderRadius.circular(999),
                                          ),
                                          child: Text(
                                            previewFolder,
                                            style: TextStyle(
                                              color: tokens.textMuted,
                                              fontSize: 10,
                                            ),
                                          ),
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    previewTitle,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      color: tokens.text,
                                      fontSize: 18,
                                      fontWeight: FontWeight.w500,
                                      fontFamily: tokens.serifFamily,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(
                              '1 sec · 1 page',
                              style: TextStyle(
                                color: tokens.textSubtle,
                                fontSize: 10.5,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 18),

            // Title input (input index 0)
            _fieldLabel(tokens, 'TITLE'),
            const SizedBox(height: 6),
            SlopGlassTextField(
              tokens: tokens,
              controller: _titleCtrl,
              autofocus: true,
              hintText: 'e.g. Architecture Studio, Thermodynamics...',
              onChanged: (_) => setState(() {}),
              onSubmitted: (_) => _submit(),
            ),
            const SizedBox(height: 14),

            // Code (input index 1) & Folder (input index 2)
            Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      _fieldLabel(tokens, 'CODE (OPTIONAL)'),
                      const SizedBox(height: 6),
                      SlopGlassTextField(
                        tokens: tokens,
                        controller: _codeCtrl,
                        maxLength: 8,
                        hintText: 'e.g. AC113',
                        onChanged: (_) => setState(() {}),
                        onSubmitted: (_) => _submit(),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      _fieldLabel(tokens, 'FOLDER (OPTIONAL)'),
                      const SizedBox(height: 6),
                      SlopGlassTextField(
                        tokens: tokens,
                        controller: _folderCtrl,
                        hintText: 'e.g. University',
                        onChanged: (_) => setState(() {}),
                        onSubmitted: (_) => _submit(),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (widget.existingFolders.isNotEmpty) ...<Widget>[
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final f in widget.existingFolders)
                    GestureDetector(
                      onTap: () => setState(() => _folderCtrl.text = f),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: previewFolder == f
                              ? tokens.accentSoft
                              : tokens.surfaceSoft,
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(
                            color: previewFolder == f
                                ? tokens.accent
                                : tokens.glassBorder,
                          ),
                        ),
                        child: Text(
                          f,
                          style: TextStyle(
                            color: previewFolder == f
                                ? tokens.accent
                                : tokens.textMuted,
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 16),

            // Cover Jewel Swatches
            _fieldLabel(tokens, 'COVER JEWEL'),
            const SizedBox(height: 8),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: <Widget>[
                for (final sw in kNotebookColors)
                  GestureDetector(
                    onTap: () => setState(() => _selectedColorHex = sw.hex),
                    child: Tooltip(
                      message: sw.label,
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 160),
                        width: 32,
                        height: 32,
                        decoration: BoxDecoration(
                          color: hexToColor(sw.hex),
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: _selectedColorHex.toLowerCase() ==
                                    sw.hex.toLowerCase()
                                ? tokens.text
                                : Colors.white.withValues(alpha: 0.45),
                            width: _selectedColorHex.toLowerCase() ==
                                    sw.hex.toLowerCase()
                                ? 2.4
                                : 1.5,
                          ),
                          boxShadow: _selectedColorHex.toLowerCase() ==
                                  sw.hex.toLowerCase()
                              ? <BoxShadow>[
                                  BoxShadow(
                                    color: tokens.accent.withValues(alpha: 0.45),
                                    blurRadius: 10,
                                    spreadRadius: 1,
                                  ),
                                ]
                              : null,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 14),

            // Optional Starter Ruling
            _fieldLabel(tokens, 'STARTER PAPER'),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: <Widget>[
                for (final tpl in PaperTemplate.values)
                  GestureDetector(
                    onTap: () => setState(() => _starterRuling = tpl),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 11,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: _starterRuling == tpl
                            ? tokens.activeBg
                            : tokens.surfaceSoft,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(
                          color: _starterRuling == tpl
                              ? Colors.transparent
                              : tokens.glassBorder,
                        ),
                      ),
                      child: Text(
                        tpl.name[0].toUpperCase() + tpl.name.substring(1),
                        style: TextStyle(
                          color: _starterRuling == tpl
                              ? tokens.activeInk
                              : tokens.textMuted,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 22),

            // Cancel / Create Notebook actions
            Wrap(
              alignment: WrapAlignment.end,
              spacing: 10,
              runSpacing: 8,
              children: <Widget>[
                OutlinedButton(
                  onPressed: () => Navigator.of(context).pop(),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: tokens.textMuted,
                    backgroundColor: tokens.glass,
                    side: BorderSide(color: tokens.glassBorder),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 18,
                      vertical: 11,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  child: const Text(
                    'Cancel',
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                ),
                Semantics(
                  identifier: 'btn-create-notebook-submit',
                  button: true,
                  child: ElevatedButton(
                    onPressed: canCreate ? _submit : null,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: tokens.activeBg,
                      foregroundColor: tokens.activeInk,
                      disabledBackgroundColor:
                          tokens.activeBg.withValues(alpha: 0.38),
                      disabledForegroundColor:
                          tokens.activeInk.withValues(alpha: 0.65),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 11,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                    child: const Text(
                      'Create Notebook',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _fieldLabel(SlopTokens tokens, String text) {
    return Text(
      text,
      style: TextStyle(
        color: tokens.textSubtle,
        fontSize: 10,
        fontWeight: FontWeight.w700,
        letterSpacing: 1.2,
      ),
    );
  }
}
