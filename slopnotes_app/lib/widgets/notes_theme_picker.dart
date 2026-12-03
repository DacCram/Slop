import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/settings.dart';
import '../theme/slop_theme.dart';

/// Reusable Theme Mode, Intensity Shade, Theme Colour, and Typography panel
/// matching `ca6c104:src/notes/components/NotesThemePicker.tsx`.
class NotesThemePanel extends StatelessWidget {
  const NotesThemePanel({
    super.key,
    required this.settings,
    required this.onChanged,
    this.tokens,
    this.compact = false,
  });

  final SlopSettings settings;
  final ValueChanged<SlopSettings> onChanged;
  final SlopTokens? tokens;
  final bool compact;

  String? _fontFamilyForMode(SlopFontMode mode) {
    switch (mode) {
      case SlopFontMode.defaultFont:
        return 'Newsreader';
      case SlopFontMode.sans:
        return 'Plus Jakarta Sans';
      case SlopFontMode.mono:
        return 'JetBrains Mono';
      case SlopFontMode.brutalistMono:
        return 'Space Mono';
    }
  }

  SlopSurfaceModeInfo? _activeModeInfo() {
    if (settings.surfaceMode == SlopSurfaceMode.system) return null;
    for (final m in kSurfaceModes) {
      if (m.mode == settings.surfaceMode) return m;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final brightness =
        MediaQuery.maybePlatformBrightnessOf(context) ?? Brightness.light;
    final t = tokens ??
        SlopTokens.resolve(
          surfaceMode: settings.surfaceMode,
          shadeIndex: settings.effectiveShadeFor(settings.surfaceMode),
          themePreset: settings.themePreset,
          fontMode: settings.fontMode,
          platformBrightness: brightness,
        );

    final modeInfo = _activeModeInfo();
    final activeShadeIdx = modeInfo == null
        ? 0
        : settings.effectiveShadeFor(modeInfo.mode).clamp(0, modeInfo.shades.length - 1);
    final modeLabel = modeInfo != null
        ? modeInfo.shades[activeShadeIdx].label
        : 'Auto OS';

    final screenWidth = MediaQuery.maybeSizeOf(context)?.width ?? 1024;
    final surfaceColumns = screenWidth <= 640 ? 3 : 4;

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        // 1. Surface Mode section
        Row(
          children: <Widget>[
            Icon(Icons.palette_outlined, size: 14, color: t.accent),
            const SizedBox(width: 6),
            Text(
              'SURFACE MODE',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: t.ink,
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.6,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                modeLabel,
                textAlign: TextAlign.right,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: t.subtle,
                  fontSize: 10,
                  fontFamily: t.monoFontFamily,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(6),
          decoration: BoxDecoration(
            color: t.surfaceSoft,
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: t.border),
          ),
          child: _buildSurfaceGrid(t, surfaceColumns),
        ),

        // 2. Intensity Shade Stack (custom modes only)
        if (modeInfo != null) ...<Widget>[
          const SizedBox(height: 10),
          KeyedSubtree(
            key: const ValueKey<String>('notes-surface-shade-palette'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  child: Row(
                    children: <Widget>[
                      Text(
                        'INTENSITY SHADE',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          modeInfo.shades[activeShadeIdx].label,
                          textAlign: TextAlign.right,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: t.subtle,
                            fontSize: 10,
                            fontFamily: t.monoFontFamily,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: t.surfaceSoft,
                    borderRadius: BorderRadius.circular(22),
                    border: Border.all(color: t.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      for (var idx = 0;
                          idx < modeInfo.shades.length;
                          idx++) ...<Widget>[
                        if (idx > 0) const SizedBox(height: 4),
                        _buildShadeCapsule(
                          t: t,
                          modeInfo: modeInfo,
                          idx: idx,
                          isSelected: idx == activeShadeIdx,
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],

        const SizedBox(height: 10),
        Divider(height: 1, thickness: 1, color: t.border),
        const SizedBox(height: 10),

        // 3. Theme Colour section
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2),
          child: Text(
            'THEME COLOUR',
            style: TextStyle(
              color: t.muted,
              fontSize: 10,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.6,
            ),
          ),
        ),
        const SizedBox(height: 8),
        _buildPresetGrid(t),

        const SizedBox(height: 10),
        Divider(height: 1, thickness: 1, color: t.border),
        const SizedBox(height: 10),

        // 4. Typography section
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2),
          child: Row(
            children: <Widget>[
              Icon(Icons.text_fields, size: 12, color: t.accent),
              const SizedBox(width: 6),
              Text(
                'TYPOGRAPHY',
                style: TextStyle(
                  color: t.muted,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.6,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        _buildFontGrid(t),
      ],
    );
  }

  Widget _buildSurfaceGrid(SlopTokens t, int columns) {
    final tiles = <Widget>[
      _SurfaceModeTile(
        key: const ValueKey<String>('notes-theme-mode-system'),
        tokens: t,
        label: 'Auto',
        tooltip: 'Follow OS preference',
        active: settings.surfaceMode == SlopSurfaceMode.system,
        leading: Icon(
          Icons.wb_sunny_outlined,
          size: 14,
          color: settings.surfaceMode == SlopSurfaceMode.system ? t.ink : t.muted,
        ),
        onTap: () {
          final nextShades = Map<String, int>.from(settings.surfaceShades);
          if (settings.surfaceMode != SlopSurfaceMode.system) {
            nextShades[settings.surfaceMode.name] =
                settings.effectiveShadeFor(settings.surfaceMode);
          }
          onChanged(
            settings.copyWith(
              surfaceMode: SlopSurfaceMode.system,
              surfaceShades: Map<String, int>.unmodifiable(nextShades),
            ),
          );
        },
      ),
      for (final opt in kSurfaceModes)
        _SurfaceModeTile(
          key: ValueKey<String>('notes-theme-mode-${opt.mode.name}'),
          tokens: t,
          label: opt.label,
          tooltip: '${opt.label} · ${opt.desc}',
          active: settings.surfaceMode == opt.mode,
          leading: _ConicSurfaceSwatch(info: opt),
          onTap: () {
            final nextShade = settings.effectiveShadeFor(opt.mode);
            final nextShades = Map<String, int>.from(settings.surfaceShades)
              ..[opt.mode.name] = nextShade;
            onChanged(
              settings.copyWith(
                surfaceMode: opt.mode,
                shadeIndex: nextShade,
                surfaceShades: Map<String, int>.unmodifiable(nextShades),
              ),
            );
          },
        ),
    ];

    final rows = <Widget>[];
    for (var i = 0; i < tiles.length; i += columns) {
      if (i > 0) rows.add(const SizedBox(height: 6));
      final rowChildren = <Widget>[];
      for (var c = 0; c < columns; c++) {
        if (c > 0) rowChildren.add(const SizedBox(width: 6));
        final idx = i + c;
        rowChildren.add(
          Expanded(
            child: idx < tiles.length ? tiles[idx] : const SizedBox.shrink(),
          ),
        );
      }
      rows.add(Row(children: rowChildren));
    }
    return Column(children: rows);
  }

  Widget _buildShadeCapsule({
    required SlopTokens t,
    required SlopSurfaceModeInfo modeInfo,
    required int idx,
    required bool isSelected,
  }) {
    final stop = modeInfo.shades[idx];
    final stopColor = stop.color;
    final isLightStop =
        contrastRatio(Colors.white, stopColor) <
        contrastRatio(const Color(0xFF080B0E), stopColor);
    final inkColor = isLightStop ? const Color(0xFF080B0E) : Colors.white;
    final borderColor = isSelected
        ? (isLightStop
            ? Colors.black.withValues(alpha: 0.45)
            : Colors.white.withValues(alpha: 0.75))
        : (isLightStop
            ? Colors.black.withValues(alpha: 0.20)
            : Colors.white.withValues(alpha: 0.20));

    return Tooltip(
      message: '${stop.label} (${stop.hex})',
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          key: ValueKey<String>('notes-surface-shade-$idx'),
          borderRadius: BorderRadius.circular(999),
          onTap: () {
            final nextShades = Map<String, int>.from(settings.surfaceShades)
              ..[modeInfo.mode.name] = idx;
            onChanged(
              settings.copyWith(
                surfaceMode: modeInfo.mode,
                shadeIndex: idx,
                surfaceShades: Map<String, int>.unmodifiable(nextShades),
              ),
            );
          },
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            height: compact ? 28 : 34,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            decoration: BoxDecoration(
              color: stopColor,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: borderColor, width: isSelected ? 1.5 : 1),
              boxShadow: isSelected
                  ? <BoxShadow>[
                      BoxShadow(
                        color: isLightStop
                            ? Colors.black.withValues(alpha: 0.22)
                            : Colors.white.withValues(alpha: 0.28),
                        blurRadius: 0,
                        spreadRadius: 2,
                      ),
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.18),
                        blurRadius: 8,
                        offset: const Offset(0, 3),
                      ),
                    ]
                  : null,
            ),
            child: Row(
              children: <Widget>[
                Text(
                  stop.hex.toUpperCase(),
                  style: TextStyle(
                    color: inkColor,
                    fontFamily: t.monoFontFamily,
                    fontSize: 10,
                    fontWeight: FontWeight.w600,
                    letterSpacing: 0.6,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    stop.label,
                    textAlign: TextAlign.right,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: inkColor,
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (isSelected) ...<Widget>[
                  const SizedBox(width: 6),
                  Icon(Icons.check, size: 14, color: inkColor),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildPresetGrid(SlopTokens t) {
    const columns = 3;
    final rows = <Widget>[];
    for (var i = 0; i < kThemePresets.length; i += columns) {
      if (i > 0) rows.add(const SizedBox(height: 6));
      final rowChildren = <Widget>[];
      for (var c = 0; c < columns; c++) {
        if (c > 0) rowChildren.add(const SizedBox(width: 6));
        final idx = i + c;
        if (idx >= kThemePresets.length) {
          rowChildren.add(const Expanded(child: SizedBox.shrink()));
          continue;
        }
        final p = kThemePresets[idx];
        final isSelected = settings.themePreset == p.preset;
        rowChildren.add(
          Expanded(
            child: Tooltip(
              message: '${p.name} · ${p.tagline}',
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  key: ValueKey<String>('notes-theme-preset-${p.preset.name}'),
                  borderRadius: BorderRadius.circular(999),
                  onTap: () => onChanged(settings.copyWith(themePreset: p.preset)),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 34),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: isSelected ? t.accentSoft : t.surfaceSoft,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(
                        color: isSelected ? t.accent : t.border,
                      ),
                    ),
                    child: Row(
                      children: <Widget>[
                        Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            color: p.accentColor,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: t.isDark
                                  ? Colors.white.withValues(alpha: 0.30)
                                  : Colors.black.withValues(alpha: 0.20),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            p.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: isSelected ? t.ink : t.muted,
                              fontSize: 10,
                              fontWeight:
                                  isSelected ? FontWeight.w700 : FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }
      rows.add(Row(children: rowChildren));
    }
    return Column(children: rows);
  }

  Widget _buildFontGrid(SlopTokens t) {
    const columns = 2;
    final rows = <Widget>[];
    for (var i = 0; i < kFontModes.length; i += columns) {
      if (i > 0) rows.add(const SizedBox(height: 6));
      final rowChildren = <Widget>[];
      for (var c = 0; c < columns; c++) {
        if (c > 0) rowChildren.add(const SizedBox(width: 6));
        final idx = i + c;
        if (idx >= kFontModes.length) {
          rowChildren.add(const Expanded(child: SizedBox.shrink()));
          continue;
        }
        final f = kFontModes[idx];
        final isSelected = settings.fontMode == f.mode;
        rowChildren.add(
          Expanded(
            child: Material(
              color: Colors.transparent,
              child: InkWell(
                key: ValueKey<String>('notes-font-mode-${f.mode.name}'),
                borderRadius: BorderRadius.circular(999),
                onTap: () => onChanged(settings.copyWith(fontMode: f.mode)),
                child: Container(
                  constraints: const BoxConstraints(minHeight: 40),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: isSelected ? t.accentSoft : t.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: isSelected ? t.accent : t.border,
                    ),
                  ),
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Text(
                              f.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: isSelected ? t.ink : t.muted,
                                fontFamily: _fontFamilyForMode(f.mode),
                                fontSize: 11,
                                fontWeight: isSelected
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                              ),
                            ),
                            Text(
                              f.subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: t.subtle,
                                fontSize: 9,
                                fontWeight: FontWeight.w400,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (isSelected) ...<Widget>[
                        const SizedBox(width: 4),
                        Icon(Icons.check, size: 14, color: t.accent),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      }
      rows.add(Row(children: rowChildren));
    }
    return Column(children: rows);
  }
}

class _SurfaceModeTile extends StatelessWidget {
  const _SurfaceModeTile({
    super.key,
    required this.tokens,
    required this.label,
    required this.tooltip,
    required this.active,
    required this.leading,
    required this.onTap,
  });

  final SlopTokens tokens;
  final String label;
  final String tooltip;
  final bool active;
  final Widget leading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 40),
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
            decoration: BoxDecoration(
              color: active ? tokens.glassStrong : Colors.transparent,
              borderRadius: BorderRadius.circular(16),
              border: active
                  ? Border.all(color: tokens.accent, width: 1)
                  : null,
              boxShadow: active
                  ? <BoxShadow>[
                      BoxShadow(
                        color: tokens.glassShadowColor,
                        blurRadius: 4,
                        offset: const Offset(0, 1),
                      ),
                    ]
                  : null,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                leading,
                const SizedBox(height: 4),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: active ? tokens.ink : tokens.muted,
                    fontSize: 10,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ConicSurfaceSwatch extends StatelessWidget {
  const _ConicSurfaceSwatch({required this.info});

  final SlopSurfaceModeInfo info;

  @override
  Widget build(BuildContext context) {
    final shades = info.shades;
    final midIdx = info.defaultShadeIndex.clamp(0, shades.length - 1);
    final loIdx = math.max(0, midIdx - 1);
    final hiIdx = math.min(shades.length - 1, midIdx + 1);
    final loColor = shades[loIdx].color;
    final midColor = shades[midIdx].color;
    final hiColor = shades[hiIdx].color;

    final borderColor = relativeLuminance(midColor) > 0.45
        ? Colors.black.withValues(alpha: 0.25)
        : Colors.white.withValues(alpha: 0.35);

    return Container(
      width: 14,
      height: 14,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: SweepGradient(
          transform: const GradientRotation(-math.pi / 2),
          colors: <Color>[
            loColor,
            loColor,
            midColor,
            midColor,
            hiColor,
            hiColor,
          ],
          stops: const <double>[0.0, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 1.0],
        ),
        border: Border.all(color: borderColor, width: 1),
      ),
    );
  }
}

/// Orb trigger + responsive theme picker popover (`> 640px`) or bottom sheet
/// (`<= 640px`) matching `ca6c104:NotesThemePicker.tsx` & `02_theme_picker_popover.png`.
class NotesThemePicker extends StatefulWidget {
  const NotesThemePicker({
    super.key,
    required this.settings,
    required this.onChanged,
    this.tokens,
    this.orbSize = 38,
    this.compact = true,
    this.tooltip = 'Theme modes, shades & colours',
  });

  final SlopSettings settings;
  final ValueChanged<SlopSettings> onChanged;
  final SlopTokens? tokens;
  final double orbSize;
  final bool compact;
  final String tooltip;

  @override
  State<NotesThemePicker> createState() => _NotesThemePickerState();
}

class _NotesThemePickerState extends State<NotesThemePicker>
    with WidgetsBindingObserver {
  final LayerLink _layerLink = LayerLink();
  final FocusNode _popoverFocusNode = FocusNode(
    debugLabel: 'NotesThemePickerPopover',
  );
  OverlayEntry? _overlayEntry;
  bool _isOpen = false;
  late final ValueNotifier<({SlopSettings settings, SlopTokens tokens})> _stateNotifier;

  SlopTokens _resolveTokens(BuildContext context, SlopSettings s) {
    final brightness =
        MediaQuery.maybePlatformBrightnessOf(context) ?? Brightness.light;
    return SlopTokens.resolve(
      surfaceMode: s.surfaceMode,
      shadeIndex: s.effectiveShadeFor(s.surfaceMode),
      themePreset: s.themePreset,
      fontMode: s.fontMode,
      platformBrightness: brightness,
    );
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _stateNotifier = ValueNotifier<({SlopSettings settings, SlopTokens tokens})>(
      (
        settings: widget.settings,
        tokens: widget.tokens ??
            SlopTokens.resolve(
              surfaceMode: widget.settings.surfaceMode,
              shadeIndex: widget.settings.effectiveShadeFor(widget.settings.surfaceMode),
              themePreset: widget.settings.themePreset,
              fontMode: widget.settings.fontMode,
            ),
      ),
    );
  }

  @override
  void didChangeMetrics() {
    super.didChangeMetrics();
    if (_overlayEntry != null) {
      _overlayEntry!.markNeedsBuild();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _overlayEntry != null) {
          _overlayEntry!.markNeedsBuild();
        }
      });
    }
  }

  bool _handleHardwareKey(KeyEvent event) {
    if (!_isOpen || _overlayEntry == null) return false;
    if (event is KeyDownEvent &&
        event.logicalKey == LogicalKeyboardKey.escape) {
      _closeOverlay();
      return true;
    }
    return false;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _scheduleSyncNotifier();
  }

  @override
  void didUpdateWidget(covariant NotesThemePicker oldWidget) {
    super.didUpdateWidget(oldWidget);
    _scheduleSyncNotifier();
  }

  void _scheduleSyncNotifier() {
    if (!_isOpen) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _syncNotifier(widget.settings, widget.tokens);
    });
  }

  void _syncNotifier(SlopSettings s, SlopTokens? explicitTokens) {
    _stateNotifier.value = (
      settings: s,
      tokens: explicitTokens ?? _resolveTokens(context, s),
    );
  }

  void _handlePanelChanged(SlopSettings next) {
    if (!mounted) return;
    final nextTokens = _resolveTokens(context, next);
    _stateNotifier.value = (settings: next, tokens: nextTokens);
    widget.onChanged(next);
  }

  void _closeOverlay() {
    HardwareKeyboard.instance.removeHandler(_handleHardwareKey);
    _overlayEntry?.remove();
    _overlayEntry = null;
    if (mounted && _isOpen) {
      setState(() => _isOpen = false);
    } else {
      _isOpen = false;
    }
  }

  Future<void> _toggle() async {
    if (_isOpen) {
      _closeOverlay();
      return;
    }

    _syncNotifier(widget.settings, widget.tokens);
    final screenSize = MediaQuery.sizeOf(context);
    if (screenSize.width <= 640) {
      setState(() => _isOpen = true);
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        barrierColor: _stateNotifier.value.tokens.backdrop,
        builder: (sheetCtx) {
          return ValueListenableBuilder<
              ({SlopSettings settings, SlopTokens tokens})>(
            valueListenable: _stateNotifier,
            builder: (ctx, data, _) {
              final t = data.tokens;
              return SafeArea(
                top: false,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxHeight: MediaQuery.sizeOf(ctx).height * 0.82,
                  ),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: t.glassStrong,
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(28),
                      ),
                      border: Border.all(color: t.borderStrong),
                    ),
                    child: ClipRRect(
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(28),
                      ),
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Container(
                              width: 36,
                              height: 5,
                              margin: const EdgeInsets.only(bottom: 12),
                              decoration: BoxDecoration(
                                color: t.borderStrong,
                                borderRadius: BorderRadius.circular(999),
                              ),
                            ),
                            NotesThemePanel(
                              settings: data.settings,
                              tokens: t,
                              compact: true,
                              onChanged: (next) {
                                if (!mounted) {
                                  Navigator.of(sheetCtx).maybePop();
                                  return;
                                }
                                _handlePanelChanged(next);
                              },
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              );
            },
          );
        },
      );
      if (mounted) {
        setState(() => _isOpen = false);
      }
      return;
    }

    final overlay = Overlay.of(context, rootOverlay: true);

    _overlayEntry = OverlayEntry(
      builder: (overlayCtx) {
        final liveSize = MediaQuery.sizeOf(overlayCtx);
        final safePadding = MediaQuery.paddingOf(overlayCtx);
        final popoverWidth =
            math.min(384.0, math.max(0.0, liveSize.width - 24.0));

        Rect? triggerRect;
        final renderObj = context.findRenderObject();
        if (renderObj is RenderBox && renderObj.hasSize) {
          final topLeft = renderObj.localToGlobal(Offset.zero);
          triggerRect = topLeft & renderObj.size;
        }

        const edgeMargin = 12.0;
        const gap = 8.0;

        var dx = 0.0;
        if (triggerRect != null) {
          final idealLeft = triggerRect.right - popoverWidth;
          final minLeft = edgeMargin + safePadding.left;
          final maxLeft = math.max(
            minLeft,
            liveSize.width - edgeMargin - safePadding.right - popoverWidth,
          );
          final clampedLeft = idealLeft.clamp(minLeft, maxLeft);
          dx = clampedLeft - idealLeft;
        }

        final minTop = edgeMargin + safePadding.top;
        final bottomLimit = liveSize.height - edgeMargin - safePadding.bottom;
        var targetAnchor = Alignment.bottomRight;
        var followerAnchor = Alignment.topRight;
        var dy = gap;
        var maxHeight = math.max(120.0, liveSize.height * 0.82);

        if (triggerRect != null) {
          final belowTop = triggerRect.bottom + gap;
          final availableBelow = bottomLimit - belowTop;
          final availableAbove = triggerRect.top - gap - minTop;

          if (availableBelow >= 220.0 || availableBelow >= availableAbove) {
            final clampedTop = belowTop.clamp(
              minTop,
              math.max(minTop, bottomLimit - 120.0),
            );
            dy = gap + (clampedTop - belowTop);
            final remaining = math.max(0.0, bottomLimit - clampedTop);
            maxHeight = math.min(liveSize.height * 0.82, remaining);
          } else {
            targetAnchor = Alignment.topRight;
            followerAnchor = Alignment.bottomRight;
            dy = -gap;
            final remaining = math.max(0.0, availableAbove);
            maxHeight = math.min(liveSize.height * 0.82, remaining);
          }
        } else {
          maxHeight = math.min(
            liveSize.height * 0.82,
            math.max(0.0, bottomLimit - minTop),
          );
        }

        return Stack(
          children: <Widget>[
            Positioned.fill(
              child: GestureDetector(
                key: const ValueKey<String>('notes-theme-picker-barrier'),
                behavior: HitTestBehavior.translucent,
                onTap: _closeOverlay,
                child: const SizedBox.expand(),
              ),
            ),
            CompositedTransformFollower(
              link: _layerLink,
              showWhenUnlinked: false,
              targetAnchor: targetAnchor,
              followerAnchor: followerAnchor,
              offset: Offset(dx, dy),
              child: ValueListenableBuilder<
                  ({SlopSettings settings, SlopTokens tokens})>(
                valueListenable: _stateNotifier,
                builder: (ctx, data, _) {
                  final t = data.tokens;
                  return FocusScope(
                    autofocus: true,
                    child: Focus(
                      focusNode: _popoverFocusNode,
                      autofocus: true,
                      onKeyEvent: (node, event) {
                        if (event is KeyDownEvent &&
                            event.logicalKey == LogicalKeyboardKey.escape) {
                          _closeOverlay();
                          return KeyEventResult.handled;
                        }
                        return KeyEventResult.ignored;
                      },
                      child: CallbackShortcuts(
                        bindings: <ShortcutActivator, VoidCallback>{
                          const SingleActivator(LogicalKeyboardKey.escape):
                              _closeOverlay,
                        },
                        child: Material(
                          color: Colors.transparent,
                          child: ConstrainedBox(
                            constraints: BoxConstraints(
                              maxWidth: popoverWidth,
                              minWidth: math.min(320.0, popoverWidth),
                              maxHeight: maxHeight,
                            ),
                            child: SizedBox(
                              key: const ValueKey<String>(
                                'notes-theme-picker-popover',
                              ),
                              width: popoverWidth,
                              child: SlopGlassSurface(
                                tokens: t,
                                strong: true,
                                borderRadius: 28,
                                padding: const EdgeInsets.all(16),
                                child: SingleChildScrollView(
                                  child: NotesThemePanel(
                                    settings: data.settings,
                                    tokens: t,
                                    compact: widget.compact,
                                    onChanged: _handlePanelChanged,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        );
      },
    );

    HardwareKeyboard.instance.addHandler(_handleHardwareKey);
    overlay.insert(_overlayEntry!);
    setState(() => _isOpen = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _isOpen && _popoverFocusNode.canRequestFocus) {
        _popoverFocusNode.requestFocus();
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    HardwareKeyboard.instance.removeHandler(_handleHardwareKey);
    _popoverFocusNode.dispose();
    _overlayEntry?.remove();
    _overlayEntry = null;
    _stateNotifier.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens ?? _resolveTokens(context, widget.settings);
    final iconColor = _isOpen
        ? (contrastRatio(t.accent, t.activeBg) >= 3.0 ? t.accent : t.activeInk)
        : t.accent;

    return CompositedTransformTarget(
      link: _layerLink,
      child: Semantics(
        button: true,
        label: 'Theme & colour settings',
        child: SlopOrbButton(
          key: const ValueKey<String>('btn-toggle-appearance'),
          tokens: t,
          icon: Icons.palette_outlined,
          tooltip: widget.tooltip,
          size: widget.orbSize,
          active: _isOpen,
          iconColor: iconColor,
          onTap: _toggle,
        ),
      ),
    );
  }
}
