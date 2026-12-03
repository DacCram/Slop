import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Stand-in for the website's native `<input type="color">` behind the
/// rainbow "Custom colour" swatch. Returns `#RRGGBB` or null when cancelled.
///
/// Drawn as a liquid-glass sheet: a rounded saturation/brightness field,
/// a capsule hue track, circular thumbs, a colour preview circle and a
/// capsule hex field.
Future<String?> showCustomColorPicker({
  required BuildContext context,
  required SlopTokens tokens,
  required String initialHex,
}) {
  return showDialog<String>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _CustomColorDialog(tokens: tokens, initialHex: initialHex),
  );
}

class _CustomColorDialog extends StatefulWidget {
  const _CustomColorDialog({required this.tokens, required this.initialHex});

  final SlopTokens tokens;
  final String initialHex;

  @override
  State<_CustomColorDialog> createState() => _CustomColorDialogState();
}

class _CustomColorDialogState extends State<_CustomColorDialog> {
  late HSVColor _hsv;
  late final TextEditingController _hexCtrl;

  @override
  void initState() {
    super.initState();
    _hsv = HSVColor.fromColor(hexToColor(widget.initialHex));
    _hexCtrl = TextEditingController(text: colorToHex(_hsv.toColor()));
  }

  @override
  void dispose() {
    _hexCtrl.dispose();
    super.dispose();
  }

  void _set(HSVColor next) {
    setState(() => _hsv = next);
    _hexCtrl.text = colorToHex(next.toColor());
  }

  void _onHexChanged(String raw) {
    final v = raw.trim().replaceFirst('#', '');
    if (RegExp(r'^[0-9a-fA-F]{6}$').hasMatch(v)) {
      setState(() => _hsv = HSVColor.fromColor(hexToColor('#$v')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    final color = _hsv.toColor();
    final pureHue = HSVColor.fromAHSV(1, _hsv.hue, 1, 1).toColor();
    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 340),
        child: GlassSheet(
          tokens: t,
          radius: GlassMetrics.sheetRadius,
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      'Custom colour',
                      style: TextStyle(
                        color: t.text,
                        fontSize: 19,
                        fontWeight: FontWeight.w500,
                        fontFamily: t.serifFamily,
                      ),
                    ),
                  ),
                  GlassOrb(
                    tokens: t,
                    icon: Icons.close_rounded,
                    size: GlassMetrics.orbSmall,
                    variant: GlassOrbVariant.plain,
                    tooltip: 'Close',
                    iconColor: t.textMuted,
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              // Saturation (x) / brightness (y) field.
              AspectRatio(
                aspectRatio: 1.45,
                child: LayoutBuilder(
                  builder: (context, box) {
                    void pick(Offset p) {
                      final sat = (p.dx / box.maxWidth).clamp(0.0, 1.0);
                      final val = 1 - (p.dy / box.maxHeight).clamp(0.0, 1.0);
                      _set(_hsv.withSaturation(sat).withValue(val));
                    }

                    return Semantics(
                      label: 'Saturation and brightness',
                      child: GestureDetector(
                        onPanDown: (d) => pick(d.localPosition),
                        onPanUpdate: (d) => pick(d.localPosition),
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: <Widget>[
                            Positioned.fill(
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(
                                  GlassMetrics.thumbRadius,
                                ),
                                child: Stack(
                                  children: <Widget>[
                                    Positioned.fill(
                                      child: DecoratedBox(
                                        decoration: BoxDecoration(
                                          gradient: LinearGradient(
                                            colors: <Color>[
                                              Colors.white,
                                              pureHue,
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                    const Positioned.fill(
                                      child: DecoratedBox(
                                        decoration: BoxDecoration(
                                          gradient: LinearGradient(
                                            begin: Alignment.topCenter,
                                            end: Alignment.bottomCenter,
                                            colors: <Color>[
                                              Colors.transparent,
                                              Colors.black,
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            Positioned.fill(
                              child: IgnorePointer(
                                child: DecoratedBox(
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(
                                      GlassMetrics.thumbRadius,
                                    ),
                                    border: Border.all(color: t.glassBorder),
                                  ),
                                ),
                              ),
                            ),
                            Positioned(
                              left: _hsv.saturation * box.maxWidth - 11,
                              top: (1 - _hsv.value) * box.maxHeight - 11,
                              child: _Thumb(fill: color, size: 22),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 16),
              // Hue capsule.
              SizedBox(
                height: 24,
                child: LayoutBuilder(
                  builder: (context, box) {
                    void pick(Offset p) => _set(
                          _hsv.withHue(
                            (p.dx / box.maxWidth).clamp(0.0, 1.0) * 359.9,
                          ),
                        );
                    return Semantics(
                      label: 'Hue',
                      child: GestureDetector(
                        onPanDown: (d) => pick(d.localPosition),
                        onPanUpdate: (d) => pick(d.localPosition),
                        child: Stack(
                          clipBehavior: Clip.none,
                          alignment: Alignment.centerLeft,
                          children: <Widget>[
                            Positioned(
                              left: 0,
                              right: 0,
                              top: 4,
                              bottom: 4,
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(
                                    GlassMetrics.capsuleRadius,
                                  ),
                                  border: Border.all(color: t.glassBorder),
                                  gradient: LinearGradient(
                                    colors: <Color>[
                                      for (final h in const <double>[
                                        0, 60, 120, 180, 240, 300, 359.9,
                                      ])
                                        HSVColor.fromAHSV(1, h, 1, 1).toColor(),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                            Positioned(
                              left: _hsv.hue / 360 * box.maxWidth - 12,
                              top: 0,
                              child: _Thumb(fill: pureHue, size: 24),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 18),
              Row(
                children: <Widget>[
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: color,
                      shape: BoxShape.circle,
                      border: Border.all(color: t.glassBorderStrong),
                    ),
                    foregroundDecoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.center,
                        colors: <Color>[
                          Colors.white.withValues(alpha: 0.28),
                          Colors.white.withValues(alpha: 0),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: SlopGlassTextField(
                      tokens: t,
                      controller: _hexCtrl,
                      hintText: '#RRGGBB',
                      onChanged: _onHexChanged,
                      maxLength: 7,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[
                  GlassCapsule(
                    tokens: t,
                    label: 'Cancel',
                    onPressed: () => Navigator.pop(context),
                  ),
                  const SizedBox(width: 10),
                  GlassCapsule(
                    tokens: t,
                    label: 'Use colour',
                    variant: GlassCapsuleVariant.primary,
                    onPressed: () => Navigator.pop(context, colorToHex(color)),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Circular picker thumb: white ring around the picked colour with a soft
/// shadow, readable on both light and dark parts of the field.
class _Thumb extends StatelessWidget {
  const _Thumb({required this.fill, required this.size});

  final Color fill;
  final double size;

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: fill,
          border: Border.all(color: Colors.white, width: 3),
          boxShadow: const <BoxShadow>[
            BoxShadow(
              color: Color(0x401B1F27),
              blurRadius: 6,
              offset: Offset(0, 1),
            ),
          ],
        ),
      ),
    );
  }
}
