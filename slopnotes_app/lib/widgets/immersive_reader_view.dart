import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/speech.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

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
      // Reading is content, so the page is opaque paper; only the floating
      // capsule at the top is glass.
      child: ColoredBox(
        color: t.paper,
        child: Stack(
          children: <Widget>[
            Positioned.fill(
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(24, top + 96, 24, 64),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 720),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          widget.page.title,
                          style: TextStyle(
                            color: t.text,
                            fontSize: 38,
                            height: 1.15,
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
            Positioned(
              top: top + 14,
              left: 16,
              right: 16,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 880),
                  child: GlassSurface(
                    tokens: t,
                    radius: 999,
                    padding: const EdgeInsets.all(5),
                    child: Row(
                      children: <Widget>[
                        GlassCapsule(
                          tokens: t,
                          label: 'Back to Page',
                          icon: Icons.arrow_back_rounded,
                          variant: GlassCapsuleVariant.ghost,
                          onPressed: widget.onClose,
                        ),
                        const Spacer(),
                        GlassCapsule(
                          tokens: t,
                          label: _speaking ? 'Stop Reading' : 'Read Aloud',
                          icon: _speaking
                              ? Icons.stop_rounded
                              : Icons.volume_up_outlined,
                          variant: _speaking
                              ? GlassCapsuleVariant.primary
                              : GlassCapsuleVariant.ghost,
                          background: _speaking ? null : t.accentSoft,
                          foreground: _speaking ? null : t.accent,
                          onPressed: () => _toggleSpeak(body),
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
}
