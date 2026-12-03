import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/settings.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Reusable Theme Mode, Intensity Shade, Theme Colour, and Typography panel
/// with the features of `ca6c104:src/notes/components/NotesThemePicker.tsx`,
/// drawn in the "ink on glass" language: circular surface swatches, capsule
/// shade stops and capsule preset/font chips raised on a glass bead.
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

  Widget _sectionHeader(
    SlopTokens t,
    String title, {
    IconData? icon,
    String? trailing,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: Row(
        children: <Widget>[
          if (icon != null) ...<Widget>[
            Container(
              width: 24,
              height: 24,
              decoration: BoxDecoration(
                color: t.accentSoft,
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 13, color: t.accent),
            ),
            const SizedBox(width: 8),
          ],
          Text(
            title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: t.ink,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: trailing == null
                ? const SizedBox.shrink()
                : Text(
                    trailing,
                    textAlign: TextAlign.right,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: t.subtle, fontSize: 11.5),
                  ),
          ),
        ],
      ),
    );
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
        // 1. Surface mode
        _sectionHeader(
          t,
          'Surface mode',
          icon: Icons.palette_outlined,
          trailing: modeLabel,
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(6),
          decoration: BoxDecoration(
            color: t.surfaceSoft,
            borderRadius: BorderRadius.circular(24),
          ),
          child: _buildSurfaceGrid(t, surfaceColumns),
        ),

        // 2. Intensity shade stack (custom modes only)
        if (modeInfo != null) ...<Widget>[
          const SizedBox(height: 14),
          KeyedSubtree(
            key: const ValueKey<String>('notes-surface-shade-palette'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _sectionHeader(
                  t,
                  'Intensity shade',
                  trailing: modeInfo.shades[activeShadeIdx].label,
                ),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(
                    color: t.surfaceSoft,
                    borderRadius: BorderRadius.circular(24),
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

        const SizedBox(height: 18),

        // 3. Theme colour
        _sectionHeader(t, 'Theme colour', icon: Icons.circle_outlined),
        const SizedBox(height: 10),
        _buildPresetGrid(t),

        const SizedBox(height: 18),

        // 4. Typography
        _sectionHeader(t, 'Typography', icon: Icons.text_fields_rounded),
        const SizedBox(height: 10),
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
        swatch: const _AutoSurfaceSwatch(),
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
          tooltip: '${opt.label}: ${opt.desc}',
          active: settings.surfaceMode == opt.mode,
          swatch: _ConicSurfaceSwatch(info: opt),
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
      if (i > 0) rows.add(const SizedBox(height: 4));
      final rowChildren = <Widget>[];
      for (var c = 0; c < columns; c++) {
        if (c > 0) rowChildren.add(const SizedBox(width: 4));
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
    final hairline = isLightStop
        ? Colors.black.withValues(alpha: 0.14)
        : Colors.white.withValues(alpha: 0.18);

    return GlassPressable(
      key: ValueKey<String>('notes-surface-shade-$idx'),
      tooltip: '${stop.label} (${stop.hex})',
      selected: isSelected,
      onPressed: () {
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
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.press),
        height: compact ? 32 : 38,
        padding: const EdgeInsets.fromLTRB(14, 0, 6, 0),
        decoration: BoxDecoration(
          color: stopColor,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: isSelected || state.focused ? t.accent : hairline,
            width: isSelected || state.focused ? 2 : 1,
          ),
          boxShadow: isSelected
              ? <BoxShadow>[
                  BoxShadow(
                    color: t.beadShadow,
                    blurRadius: 10,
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
                fontSize: 10.5,
                fontWeight: FontWeight.w600,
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
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(width: 6),
            Container(
              width: compact ? 20 : 24,
              height: compact ? 20 : 24,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: isSelected ? t.accent : Colors.transparent,
                border: isSelected
                    ? Border.all(color: t.paper, width: 1.5)
                    : Border.all(color: hairline),
              ),
              child: isSelected
                  ? Icon(Icons.check_rounded, size: 13, color: t.accentFg)
                  : null,
            ),
          ],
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
            child: _BeadChip(
              key: ValueKey<String>('notes-theme-preset-${p.preset.name}'),
              tokens: t,
              tooltip: '${p.name}: ${p.tagline}',
              selected: isSelected,
              minHeight: 38,
              onPressed: () =>
                  onChanged(settings.copyWith(themePreset: p.preset)),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 18,
                    height: 18,
                    padding: EdgeInsets.all(isSelected ? 2 : 0),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: isSelected
                          ? Border.all(color: p.accentColor, width: 1.5)
                          : null,
                    ),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: p.accentColor,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: t.isDark
                              ? Colors.white.withValues(alpha: 0.30)
                              : Colors.black.withValues(alpha: 0.14),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      p.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: isSelected ? t.ink : t.muted,
                        fontSize: 12,
                        fontWeight:
                            isSelected ? FontWeight.w700 : FontWeight.w500,
                      ),
                    ),
                  ),
                ],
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
            child: _BeadChip(
              key: ValueKey<String>('notes-font-mode-${f.mode.name}'),
              tokens: t,
              selected: isSelected,
              minHeight: 46,
              onPressed: () => onChanged(settings.copyWith(fontMode: f.mode)),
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
                            fontSize: 12.5,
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
                            fontSize: 10,
                            fontWeight: FontWeight.w400,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (isSelected) ...<Widget>[
                    const SizedBox(width: 4),
                    Container(
                      width: 18,
                      height: 18,
                      decoration: BoxDecoration(
                        color: t.accent,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.check_rounded,
                        size: 12,
                        color: t.accentFg,
                      ),
                    ),
                  ],
                ],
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

/// Capsule chip that sits on a raised glass bead when [selected].
class _BeadChip extends StatelessWidget {
  const _BeadChip({
    super.key,
    required this.tokens,
    required this.selected,
    required this.onPressed,
    required this.child,
    this.tooltip,
    this.minHeight = 38,
  });

  final SlopTokens tokens;
  final bool selected;
  final VoidCallback onPressed;
  final Widget child;
  final String? tooltip;
  final double minHeight;

  @override
  Widget build(BuildContext context) {
    final t = tokens;
    return GlassPressable(
      tooltip: tooltip,
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.bead),
        curve: GlassMetrics.beadCurve,
        constraints: BoxConstraints(minHeight: minHeight),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: selected
              ? t.beadFill
              : (state.hovered ? t.surfaceSoftHover : t.surfaceSoft),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: state.focused
                ? t.accent
                : (selected ? t.beadBorder : Colors.transparent),
          ),
          boxShadow: selected
              ? <BoxShadow>[
                  BoxShadow(
                    color: t.beadShadow,
                    blurRadius: 10,
                    offset: const Offset(0, 3),
                  ),
                ]
              : null,
        ),
        child: child,
      ),
    );
  }
}

/// One surface mode: a circular swatch over a short label. The active mode
/// sits on a glass bead with an ink-blue ring around its swatch.
class _SurfaceModeTile extends StatelessWidget {
  const _SurfaceModeTile({
    super.key,
    required this.tokens,
    required this.label,
    required this.tooltip,
    required this.active,
    required this.swatch,
    required this.onTap,
  });

  final SlopTokens tokens;
  final String label;
  final String tooltip;
  final bool active;
  final Widget swatch;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      tooltip: tooltip,
      selected: active,
      onPressed: onTap,
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.bead),
        curve: GlassMetrics.beadCurve,
        constraints: const BoxConstraints(minHeight: 58),
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
        decoration: BoxDecoration(
          color: active
              ? tokens.beadFill
              : (state.hovered ? tokens.surfaceSoftHover : Colors.transparent),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: state.focused
                ? tokens.accent
                : (active ? tokens.beadBorder : Colors.transparent),
          ),
          boxShadow: active
              ? <BoxShadow>[
                  BoxShadow(
                    color: tokens.beadShadow,
                    blurRadius: 10,
                    offset: const Offset(0, 3),
                  ),
                ]
              : null,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            Container(
              width: 26,
              height: 26,
              padding: EdgeInsets.all(active ? 2.5 : 0),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: active
                    ? Border.all(color: tokens.accent, width: 2)
                    : null,
              ),
              child: swatch,
            ),
            const SizedBox(height: 4),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: active ? tokens.ink : tokens.muted,
                fontSize: 11,
                fontWeight: active ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Half-light, half-dark circle for the "Auto" (follow OS) surface mode.
class _AutoSurfaceSwatch extends StatelessWidget {
  const _AutoSurfaceSwatch();

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            Color(0xFFF4F6F9),
            Color(0xFFF4F6F9),
            Color(0xFF1B1F27),
            Color(0xFF1B1F27),
          ],
          stops: <double>[0, 0.5, 0.5, 1],
        ),
        border: Border.all(color: Colors.black.withValues(alpha: 0.18)),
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
    this.orbVariant = GlassOrbVariant.glass,
  });

  final SlopSettings settings;
  final ValueChanged<SlopSettings> onChanged;
  final SlopTokens? tokens;
  final double orbSize;
  final bool compact;
  final String tooltip;

  /// [GlassOrbVariant.plain] inside a capsule bar whose sibling orbs are
  /// plain, so the trigger does not read as the only raised control.
  final GlassOrbVariant orbVariant;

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
                  child: GlassSurface(
                    tokens: t,
                    strong: true,
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(GlassMetrics.sheetRadius),
                    ),
                    padding: EdgeInsets.zero,
                    child: Material(
                      type: MaterialType.transparency,
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Container(
                              width: 40,
                              height: 5,
                              margin: const EdgeInsets.only(bottom: 14),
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
                              child: GlassSurface(
                                tokens: t,
                                strong: true,
                                radius: GlassMetrics.sheetRadius,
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
    return CompositedTransformTarget(
      link: _layerLink,
      child: GlassOrb(
        key: const ValueKey<String>('btn-toggle-appearance'),
        tokens: t,
        icon: Icons.palette_outlined,
        tooltip: widget.tooltip,
        semanticLabel: 'Theme & colour settings',
        size: widget.orbSize,
        variant: widget.orbVariant,
        active: _isOpen,
        activeStyle: GlassOrbActiveStyle.ring,
        iconColor: t.accent,
        onPressed: _toggle,
      ),
    );
  }
}
