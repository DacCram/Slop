import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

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
    final words = title
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty)
        .toList();
    if (words.isEmpty) return 'NO';
    if (RegExp(r'^[A-Za-z]{2,4}\d{2,4}[A-Za-z]?$').hasMatch(words.first)) {
      return words.first.toUpperCase();
    }
    if (words.length >= 2) {
      return '${words[0][0]}${words[1][0]}'.toUpperCase();
    }
    return words.first
        .substring(0, math.min(2, words.first.length))
        .toUpperCase();
  }

  void _submit() {
    final title = _titleCtrl.text.trim();
    if (title.isEmpty) return;
    Navigator.of(context).pop(
      NewNotebookResult(
        title: title,
        courseCode: _codeCtrl.text.trim().isEmpty
            ? null
            : _codeCtrl.text.trim(),
        folder: _folderCtrl.text.trim().isEmpty
            ? null
            : _folderCtrl.text.trim(),
        colorHex: _selectedColorHex,
        starterRuling: _starterRuling,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final coverColor = hexToColor(_selectedColorHex);
    final previewTitle = _titleCtrl.text.trim().isEmpty
        ? 'Untitled Notebook'
        : _titleCtrl.text.trim();
    final previewFolder = _folderCtrl.text.trim();
    final canCreate = _titleCtrl.text.trim().isNotEmpty;

    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 480,
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 24),
      // Header and actions stay put; only the form scrolls, so the
      // primary action is always reachable on short phone screens.
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  'New notebook',
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 26,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              GlassOrb(
                tokens: tokens,
                icon: Icons.close_rounded,
                size: GlassMetrics.orbMedium,
                tooltip: 'Close',
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          const SizedBox(height: 18),
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  // Live cover preview: paper cover with a colour spine and a
                  // circular course badge, as it will sit on the desk.
                  _CoverPreview(
                    tokens: tokens,
                    color: coverColor,
                    badge: _computePreviewBadge(),
                    title: previewTitle,
                    folder: previewFolder,
                  ),
                  const SizedBox(height: 20),

                  _fieldLabel(tokens, 'Title'),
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

                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            _fieldLabel(tokens, 'Code (optional)'),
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
                            _fieldLabel(tokens, 'Folder (optional)'),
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
                          GlassCapsule(
                            tokens: tokens,
                            label: f,
                            icon: Icons.folder_outlined,
                            height: 32,
                            fontSize: 12,
                            variant: GlassCapsuleVariant.ghost,
                            selected: previewFolder == f,
                            onPressed: () =>
                                setState(() => _folderCtrl.text = f),
                          ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 18),

                  _fieldLabel(tokens, 'Cover colour'),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final sw in kNotebookColors)
                        _CoverSwatch(
                          tokens: tokens,
                          label: sw.label,
                          color: hexToColor(sw.hex),
                          selected:
                              _selectedColorHex.toLowerCase() ==
                              sw.hex.toLowerCase(),
                          onPressed: () =>
                              setState(() => _selectedColorHex = sw.hex),
                        ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  _fieldLabel(tokens, 'Starter paper'),
                  const SizedBox(height: 8),
                  BeadSelector<PaperTemplate>(
                    tokens: tokens,
                    trackStyle: BeadTrackStyle.inset,
                    expand: true,
                    thickness: 40,
                    fontSize: 12.5,
                    selected: _starterRuling,
                    onSelected: (tpl) => setState(() => _starterRuling = tpl),
                    options: <BeadOption<PaperTemplate>>[
                      for (final tpl in PaperTemplate.values)
                        BeadOption<PaperTemplate>(
                          value: tpl,
                          label:
                              tpl.name[0].toUpperCase() + tpl.name.substring(1),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 10,
            runSpacing: 8,
            children: <Widget>[
              GlassCapsule(
                tokens: tokens,
                label: 'Cancel',
                onPressed: () => Navigator.of(context).pop(),
              ),
              Semantics(
                identifier: 'btn-create-notebook-submit',
                button: true,
                child: GlassCapsule(
                  tokens: tokens,
                  label: 'Create notebook',
                  icon: Icons.add_rounded,
                  variant: GlassCapsuleVariant.primary,
                  onPressed: canCreate ? _submit : null,
                ),
              ),
            ],
          ),
        ],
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

/// Paper cover preview with colour spine and circular course badge.
class _CoverPreview extends StatelessWidget {
  const _CoverPreview({
    required this.tokens,
    required this.color,
    required this.badge,
    required this.title,
    required this.folder,
  });

  final SlopTokens tokens;
  final Color color;
  final String badge;
  final String title;
  final String folder;

  @override
  Widget build(BuildContext context) {
    final badgeInk = contrastRatio(Colors.white, color) >= 3.0
        ? Colors.white
        : tokens.markerInk;
    return Container(
      height: 96,
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(GlassMetrics.thumbRadius + 4),
        border: Border.all(color: tokens.glassBorderStrong),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadow,
            blurRadius: 18,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: Row(
        children: <Widget>[
          AnimatedContainer(
            duration: GlassMetrics.motion(context, GlassMetrics.bead),
            width: 12,
            color: color,
          ),
          const SizedBox(width: 16),
          AnimatedContainer(
            duration: GlassMetrics.motion(context, GlassMetrics.bead),
            width: 52,
            height: 52,
            alignment: Alignment.center,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
              border: Border.all(color: tokens.paper, width: 2),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: color.withValues(alpha: 0.35),
                  blurRadius: 10,
                  offset: const Offset(0, 3),
                ),
              ],
            ),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                badge,
                style: TextStyle(
                  color: badgeInk,
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 20,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
                const SizedBox(height: 4),
                Row(
                  children: <Widget>[
                    if (folder.isNotEmpty) ...<Widget>[
                      Icon(
                        Icons.folder_outlined,
                        size: 13,
                        color: tokens.textSubtle,
                      ),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          folder,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                    ],
                    Flexible(
                      child: Text(
                        '1 section, 1 page',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 16),
        ],
      ),
    );
  }
}

/// Circular cover colour swatch with a 44px touch target.
class _CoverSwatch extends StatelessWidget {
  const _CoverSwatch({
    required this.tokens,
    required this.label,
    required this.color,
    required this.selected,
    required this.onPressed,
  });

  final SlopTokens tokens;
  final String label;
  final Color color;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      tooltip: label,
      semanticLabel: '$label cover',
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) => SizedBox(
        width: 44,
        height: 44,
        child: Center(
          child: ColorSwatchCircle(
            tokens: tokens,
            color: color,
            size: 36,
            selected: selected,
            focused: state.focused,
          ),
        ),
      ),
    );
  }
}
