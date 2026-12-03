import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

/// Stand-in for the website's native `<input type="color">` behind the
/// rainbow "Custom colour" swatch. Returns `#RRGGBB` or null when cancelled.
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

String colorToHex(Color c) {
  String two(double v) =>
      (v * 255).round().clamp(0, 255).toRadixString(16).padLeft(2, '0');
  return '#${two(c.r)}${two(c.g)}${two(c.b)}'.toUpperCase();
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
    return SlopGlassModal(
      tokens: t,
      maxWidth: 320,
      padding: const EdgeInsets.all(18),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Custom colour',
            style: TextStyle(
              color: t.text,
              fontSize: 17,
              fontWeight: FontWeight.w500,
              fontFamily: t.serifFamily,
            ),
          ),
          const SizedBox(height: 12),
          AspectRatio(
            aspectRatio: 1.5,
            child: LayoutBuilder(
              builder: (context, box) {
                void pick(Offset p) {
                  final sat = (p.dx / box.maxWidth).clamp(0.0, 1.0);
                  final val = 1 - (p.dy / box.maxHeight).clamp(0.0, 1.0);
                  _set(_hsv.withSaturation(sat).withValue(val));
                }

                return GestureDetector(
                  onPanDown: (d) => pick(d.localPosition),
                  onPanUpdate: (d) => pick(d.localPosition),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Stack(
                      children: <Widget>[
                        Positioned.fill(
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: <Color>[
                                  Colors.white,
                                  HSVColor.fromAHSV(1, _hsv.hue, 1, 1).toColor(),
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
                        Positioned(
                          left: _hsv.saturation * box.maxWidth - 8,
                          top: (1 - _hsv.value) * box.maxHeight - 8,
                          child: Container(
                            width: 16,
                            height: 16,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border: Border.all(color: Colors.white, width: 2),
                              boxShadow: const <BoxShadow>[
                                BoxShadow(color: Colors.black38, blurRadius: 3),
                              ],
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
          const SizedBox(height: 12),
          SizedBox(
            height: 16,
            child: LayoutBuilder(
              builder: (context, box) {
                void pick(Offset p) => _set(
                      _hsv.withHue(
                        (p.dx / box.maxWidth).clamp(0.0, 1.0) * 359.9,
                      ),
                    );
                return GestureDetector(
                  onPanDown: (d) => pick(d.localPosition),
                  onPanUpdate: (d) => pick(d.localPosition),
                  child: Stack(
                    clipBehavior: Clip.none,
                    children: <Widget>[
                      Positioned.fill(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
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
                        left: _hsv.hue / 360 * box.maxWidth - 8,
                        top: 0,
                        child: Container(
                          width: 16,
                          height: 16,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: HSVColor.fromAHSV(1, _hsv.hue, 1, 1).toColor(),
                            border: Border.all(color: Colors.white, width: 2),
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: color,
                  shape: BoxShape.circle,
                  border: Border.all(color: t.glassBorder),
                ),
              ),
              const SizedBox(width: 10),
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
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: <Widget>[
              SlopGlassButton(
                tokens: t,
                label: 'Cancel',
                onPressed: () => Navigator.pop(context),
              ),
              const SizedBox(width: 10),
              SlopGlassButton(
                tokens: t,
                label: 'Use colour',
                primary: true,
                onPressed: () => Navigator.pop(context, colorToHex(color)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
