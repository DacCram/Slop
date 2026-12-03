import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/speech.dart';
import '../theme/slop_theme.dart';

/// Port of `ca6c104:src/notes/components/SecondaryModals.tsx`
/// `ImmersiveReaderModal`: a full-page, backdrop-free reading view of the
/// page's typed text, printout text and OCR, with Read Aloud.
class ImmersiveReaderView extends StatefulWidget {
  const ImmersiveReaderView({
    super.key,
    required this.tokens,
    required this.page,
    required this.textBoxes,
    required this.onClose,
  });

  final SlopTokens tokens;
  final NotePage page;
  final List<TextBoxItem> textBoxes;
  final VoidCallback onClose;

  /// Same ordering/dedup as the website: text boxes, printout text, then OCR
  /// text unless it duplicates an earlier part.
  static String bodyText(NotePage page, List<TextBoxItem> textBoxes) {
    final parts = <String>[
      for (final t in textBoxes) t.text.trim(),
      for (final p in page.printouts) p.extractedText.trim(),
    ];
    final ocr = (page.webExtra?['ocrText']?.toString() ?? '').trim();
    if (ocr.isNotEmpty && !parts.contains(ocr)) parts.add(ocr);
    return parts.where((p) => p.isNotEmpty).join('\n\n');
  }

  @override
  State<ImmersiveReaderView> createState() => _ImmersiveReaderViewState();
}

class _ImmersiveReaderViewState extends State<ImmersiveReaderView> {
  bool _speaking = false;
  final FocusNode _focus = FocusNode();

  @override
  void dispose() {
    if (_speaking) stopSpeaking();
    _focus.dispose();
    super.dispose();
  }

  void _toggleSpeak(String body) {
    if (_speaking) {
      stopSpeaking();
      setState(() => _speaking = false);
      return;
    }
    setState(() => _speaking = true);
    speakText('${widget.page.title}. $body', onEnd: () {
      if (mounted) setState(() => _speaking = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    final body = ImmersiveReaderView.bodyText(widget.page, widget.textBoxes);
    final top = MediaQuery.paddingOf(context).top;
    return KeyboardListener(
      focusNode: _focus,
      autofocus: true,
      onKeyEvent: (e) {
        if (e is KeyDownEvent && e.logicalKey == LogicalKeyboardKey.escape) {
          widget.onClose();
        }
      },
      child: ColoredBox(
        color: t.bg,
        child: Column(
          children: <Widget>[
            Padding(
              padding: EdgeInsets.fromLTRB(16, top + 16, 16, 0),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 896),
                  child: SlopGlassPill(
                    tokens: t,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    child: Row(
                      children: <Widget>[
                        _pillButton(
                          t,
                          icon: Icons.arrow_back,
                          label: 'Back to Page',
                          onTap: widget.onClose,
                        ),
                        const Spacer(),
                        _pillButton(
                          t,
                          label: _speaking ? 'Stop Reading' : 'Read Aloud',
                          accent: true,
                          onTap: () => _toggleSpeak(body),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 40),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 768),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          widget.page.title,
                          style: TextStyle(
                            color: t.text,
                            fontSize: 36,
                            fontWeight: FontWeight.w500,
                            letterSpacing: -0.6,
                            fontFamily: t.serifFamily,
                          ),
                        ),
                        const SizedBox(height: 24),
                        SelectableText(
                          body.isEmpty
                              ? 'No typed, OCR, or printout text on this page yet.'
                              : body,
                          style: TextStyle(
                            color: t.text.withValues(alpha: 0.9),
                            fontSize: 20,
                            height: 1.625,
                            fontFamily: t.serifFamily,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _pillButton(
    SlopTokens t, {
    IconData? icon,
    required String label,
    required VoidCallback onTap,
    bool accent = false,
  }) {
    return Material(
      type: MaterialType.transparency,
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: accent ? t.accentSoft : Colors.transparent,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (icon != null) ...<Widget>[
                Icon(icon, size: 14, color: accent ? t.accent : t.text),
                const SizedBox(width: 6),
              ],
              Text(
                label,
                style: TextStyle(
                  color: accent ? t.accent : t.text,
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
