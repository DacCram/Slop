import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart' show PaperTone;

export '../widgets/liquid_glass.dart';

enum SlopSurfaceMode {
  system,
  sepia,
  brown,
  dusk,
  plum,
  twilight,
  lagoon,
  aubergine,
  fuchsia,
  nord,
  dark,
  oled,
}

enum SlopThemePreset {
  terracotta,
  editorial,
  emerald,
  indigo,
  cyan,
  apricot,
  rose,
  monochrome,

  /// "Ink on glass" redesign default: desk mist, paper, graphite, ink blue.
  ink,
}

enum SlopFontMode {
  defaultFont,
  sans,
  mono,
  brutalistMono,
}

class SlopSurfaceShadeStop {
  const SlopSurfaceShadeStop({required this.hex, required this.label});
  final String hex;
  final String label;

  Color get color => hexToColor(hex);
}

class SlopSurfaceModeInfo {
  const SlopSurfaceModeInfo({
    required this.mode,
    required this.label,
    required this.desc,
    required this.defaultShadeIndex,
    required this.shades,
  });

  final SlopSurfaceMode mode;
  final String label;
  final String desc;
  final int defaultShadeIndex;
  final List<SlopSurfaceShadeStop> shades;
}

class SlopThemePresetInfo {
  const SlopThemePresetInfo({
    required this.preset,
    required this.name,
    required this.tagline,
    required this.accentHex,
  });

  final SlopThemePreset preset;
  final String name;
  final String tagline;
  final String accentHex;

  Color get accentColor => hexToColor(accentHex);
}

class SlopFontModeInfo {
  const SlopFontModeInfo({
    required this.mode,
    required this.label,
    required this.sample,
    required this.subtitle,
  });

  final SlopFontMode mode;
  final String label;
  final String sample;
  final String subtitle;
}

const List<SlopSurfaceModeInfo> kSurfaceModes = <SlopSurfaceModeInfo>[
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.sepia,
    label: 'Sepia',
    desc: 'Wheat & Parchment',
    defaultShadeIndex: 4,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#2B1810', label: 'Roasted Umber'),
      SlopSurfaceShadeStop(hex: '#5A3720', label: 'Toasted Walnut'),
      SlopSurfaceShadeStop(hex: '#966037', label: 'Warm Wheat'),
      SlopSurfaceShadeStop(hex: '#C98E5B', label: 'Golden Harvest'),
      SlopSurfaceShadeStop(hex: '#EFE8D8', label: 'Classic Parchment'),
      SlopSurfaceShadeStop(hex: '#FBF5EA', label: 'Plain Latte'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.brown,
    label: 'Brown',
    desc: 'Chai & Espresso',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#140E0B', label: 'Deep Roast'),
      SlopSurfaceShadeStop(hex: '#271E18', label: 'Espresso Brown'),
      SlopSurfaceShadeStop(hex: '#5A4740', label: 'Jute Thread'),
      SlopSurfaceShadeStop(hex: '#8E5B3D', label: 'Caramel Biscuit'),
      SlopSurfaceShadeStop(hex: '#D7A888', label: 'Warm Chai'),
      SlopSurfaceShadeStop(hex: '#F1E9E6', label: 'Cream Parchment'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.dusk,
    label: 'Dusk',
    desc: 'Forest Canopy',
    defaultShadeIndex: 3,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#051F20', label: 'Abyssal Pine'),
      SlopSurfaceShadeStop(hex: '#0B2B26', label: 'Midnight Moss'),
      SlopSurfaceShadeStop(hex: '#163832', label: 'Deep Canopy'),
      SlopSurfaceShadeStop(hex: '#235347', label: 'Dusk Sage'),
      SlopSurfaceShadeStop(hex: '#8EB69B', label: 'Fern Meadow'),
      SlopSurfaceShadeStop(hex: '#DAF1DE', label: 'Mint Frost'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.plum,
    label: 'Plum',
    desc: 'Velvet Sunset',
    defaultShadeIndex: 2,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#1B1931', label: 'Velvet Night'),
      SlopSurfaceShadeStop(hex: '#44174E', label: 'Royal Aubergine'),
      SlopSurfaceShadeStop(hex: '#662249', label: 'Mulberry Dusk'),
      SlopSurfaceShadeStop(hex: '#A34054', label: 'Crimson Rose'),
      SlopSurfaceShadeStop(hex: '#ED9E59', label: 'Sunset Amber'),
      SlopSurfaceShadeStop(hex: '#E9BCB9', label: 'Blush Silk'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.twilight,
    label: 'Twilight',
    desc: 'Midnight & Rose',
    defaultShadeIndex: 2,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#0B1B32', label: 'Deep Trench'),
      SlopSurfaceShadeStop(hex: '#0D1E4C', label: 'Indigo Ink'),
      SlopSurfaceShadeStop(hex: '#26415E', label: 'Harbor Slate'),
      SlopSurfaceShadeStop(hex: '#83A6CE', label: 'Horizon Blue'),
      SlopSurfaceShadeStop(hex: '#C48CB3', label: 'Orchid Mist'),
      SlopSurfaceShadeStop(hex: '#E5C9D7', label: 'Dawn Petal'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.lagoon,
    label: 'Lagoon',
    desc: 'Coastal Aqua',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#013330', label: 'Deep Lagoon'),
      SlopSurfaceShadeStop(hex: '#0B4743', label: 'Tidal Teal'),
      SlopSurfaceShadeStop(hex: '#156E6B', label: 'Reef Current'),
      SlopSurfaceShadeStop(hex: '#1CB5B0', label: 'Aquatic Sea'),
      SlopSurfaceShadeStop(hex: '#79D7D4', label: 'Shallow Foam'),
      SlopSurfaceShadeStop(hex: '#F8FCFF', label: 'Sea Froth'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.aubergine,
    label: 'Grape',
    desc: 'Moody Ceramic',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#2C1D3B', label: 'Moody Aubergine'),
      SlopSurfaceShadeStop(hex: '#482B61', label: 'Blackcurrant'),
      SlopSurfaceShadeStop(hex: '#63356C', label: 'Pressed Grape'),
      SlopSurfaceShadeStop(hex: '#A88D9C', label: 'Berry Dust'),
      SlopSurfaceShadeStop(hex: '#C4AFBA', label: 'Warm Clay'),
      SlopSurfaceShadeStop(hex: '#FBF7CC', label: 'Blossom Cream'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.fuchsia,
    label: 'Fuchsia',
    desc: 'Rich orchid-magenta & berry velvet',
    defaultShadeIndex: 2,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#1B0A18', label: 'Velvet Obsidian'),
      SlopSurfaceShadeStop(hex: '#34112E', label: 'Midnight Orchid'),
      SlopSurfaceShadeStop(hex: '#57194B', label: 'Royal Fuchsia'),
      SlopSurfaceShadeStop(hex: '#86256D', label: 'Electric Berry'),
      SlopSurfaceShadeStop(hex: '#E8B4DA', label: 'Orchid Blush'),
      SlopSurfaceShadeStop(hex: '#FDF2FA', label: 'Petal Rose'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.nord,
    label: 'Nord',
    desc: 'Arctic Fjord',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#0F172A', label: 'Polar Night'),
      SlopSurfaceShadeStop(hex: '#1C2331', label: 'Nord Slate'),
      SlopSurfaceShadeStop(hex: '#2E3B52', label: 'Fjord Steel'),
      SlopSurfaceShadeStop(hex: '#4C5F7A', label: 'Glacier Mist'),
      SlopSurfaceShadeStop(hex: '#A3B8CC', label: 'Frost Ice'),
      SlopSurfaceShadeStop(hex: '#ECEFF4', label: 'Snow Drift'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.dark,
    label: 'Dark',
    desc: 'Obsidian',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#090C12', label: 'Deep Onyx'),
      SlopSurfaceShadeStop(hex: '#11151E', label: 'Obsidian'),
      SlopSurfaceShadeStop(hex: '#1E2433', label: 'Graphite Glass'),
      SlopSurfaceShadeStop(hex: '#333C4D', label: 'Charcoal Stone'),
      SlopSurfaceShadeStop(hex: '#D8DFE9', label: 'Cool Silver'),
      SlopSurfaceShadeStop(hex: '#F4F6FA', label: 'Studio White'),
    ],
  ),
  SlopSurfaceModeInfo(
    mode: SlopSurfaceMode.oled,
    label: 'OLED',
    desc: 'Pitch Ink',
    defaultShadeIndex: 1,
    shades: <SlopSurfaceShadeStop>[
      SlopSurfaceShadeStop(hex: '#000000', label: 'True Void'),
      SlopSurfaceShadeStop(hex: '#050608', label: 'AMOLED Ink'),
      SlopSurfaceShadeStop(hex: '#101218', label: 'Carbon Matte'),
      SlopSurfaceShadeStop(hex: '#1D212B', label: 'Soft Charcoal'),
      SlopSurfaceShadeStop(hex: '#C9D0DB', label: 'Pewter Tint'),
      SlopSurfaceShadeStop(hex: '#F1F4F8', label: 'Crisp Paper'),
    ],
  ),
];

const List<SlopThemePresetInfo> kThemePresets = <SlopThemePresetInfo>[
  SlopThemePresetInfo(
    preset: SlopThemePreset.ink,
    name: 'Ink',
    tagline: 'Ink blue on desk mist glass',
    accentHex: '#2747C9',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.terracotta,
    name: 'Coral',
    tagline: 'Studio terracotta & warm ink',
    accentHex: '#D97757',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.editorial,
    name: 'Glass',
    tagline: 'Pure refractive white & obsidian',
    accentHex: '#F3F4F2',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.emerald,
    name: 'Sage',
    tagline: 'Emerald focus & forest mint',
    accentHex: '#10B981',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.indigo,
    name: 'Indigo',
    tagline: 'Precision electric slate',
    accentHex: '#6366F1',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.cyan,
    name: 'Cyber',
    tagline: 'Vivid electric sky & noir',
    accentHex: '#0EA5E9',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.apricot,
    name: 'Apricot',
    tagline: 'Warm terracotta & apricot',
    accentHex: '#DEC1B1',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.rose,
    name: 'Ruby',
    tagline: 'Bold rose & velvet',
    accentHex: '#F43F5E',
  ),
  SlopThemePresetInfo(
    preset: SlopThemePreset.monochrome,
    name: 'Mono',
    tagline: 'High-contrast stark noir',
    accentHex: '#FFFFFF',
  ),
];

const List<SlopFontModeInfo> kFontModes = <SlopFontModeInfo>[
  SlopFontModeInfo(
    mode: SlopFontMode.defaultFont,
    label: 'Newsreader',
    sample: 'Aa',
    subtitle: 'Editorial Serif',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.sans,
    label: 'Plus Jakarta',
    sample: 'Aa',
    subtitle: 'Clean Sans',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.mono,
    label: 'JetBrains',
    sample: '01',
    subtitle: 'Tabular Mono',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.brutalistMono,
    label: 'Space Mono',
    sample: '01',
    subtitle: 'Brutalist Tech',
  ),
];

const List<({String label, String hex})> kNotebookColors = <({String label, String hex})>[
  (label: 'Terracotta', hex: '#D97757'),
  (label: 'Cobalt', hex: '#3B6FD8'),
  (label: 'Forest', hex: '#2E8B57'),
  (label: 'Ochre', hex: '#C98A2B'),
  (label: 'Plum', hex: '#8E5279'),
  (label: 'Crimson', hex: '#C84B4B'),
  (label: 'Slate', hex: '#52606D'),
  (label: 'Teal', hex: '#2A7B88'),
];

/// Website-aligned alias for [kNotebookColors].
const List<({String label, String hex})> kNotebookCoverSwatches = kNotebookColors;

/// Canonical paper tone metadata matching `ca6c104:EditorView.tsx`.
class SlopPaperToneInfo {
  const SlopPaperToneInfo({
    required this.tone,
    required this.label,
    required this.hex,
    required this.isDark,
  });

  final PaperTone tone;
  final String label;
  final String hex;
  final bool isDark;

  Color get color => hexToColor(hex);
}

const List<SlopPaperToneInfo> kPaperTones = <SlopPaperToneInfo>[
  SlopPaperToneInfo(
    tone: PaperTone.ivory,
    label: 'Ivory',
    hex: '#FDFCF9',
    isDark: false,
  ),
  SlopPaperToneInfo(
    tone: PaperTone.warmCream,
    label: 'Warm Cream',
    hex: '#FBF6EA',
    isDark: false,
  ),
  SlopPaperToneInfo(
    tone: PaperTone.sage,
    label: 'Sage Tint',
    hex: '#F1F4EE',
    isDark: false,
  ),
  SlopPaperToneInfo(
    tone: PaperTone.obsidian,
    label: 'Obsidian',
    hex: '#1A1A19',
    isDark: true,
  ),
];

SlopPaperToneInfo paperToneInfo(PaperTone tone) {
  for (final info in kPaperTones) {
    if (info.tone == tone) return info;
  }
  return kPaperTones.first;
}

/// Curated 4-swatch ink & neon highlighter palettes from `ca6c104:ink/types.ts`.
const List<String> kCuratedInkSwatches = <String>[
  '#000000',
  '#1D4ED8',
  '#DC2626',
  '#15803D',
];

const List<String> kCuratedHighlighterSwatches = <String>[
  '#FFF200',
  '#2EFF66',
  '#FF4DA6',
  '#00E5FF',
];

const List<String> kInkSwatches = <String>[
  '#1A1A1A',
  '#1E40AF',
  '#B91C1C',
  '#15803D',
  '#7E22CE',
  '#C2410C',
  '#FFFFFF',
];

const List<String> kHighlighterSwatches = <String>[
  '#FDE047',
  '#86EFAC',
  '#93C5FD',
  '#F9A8D4',
  '#FDBA74',
];

/// Port of `ca6c104:src/notes/ink/geometry.ts:resolveStrokeRenderColor`.
/// Flips near-black strokes to pure white and lifts dark inks by 56% when
/// rendering on Obsidian dark paper, while keeping highlighters and light inks
/// unchanged.
Color resolveStrokeRenderColor(
  Color color, {
  required bool isHighlighter,
  required bool darkPaper,
}) {
  if (!darkPaper || isHighlighter) return color;
  final lum = relativeLuminance(color);
  if (lum < 0.06) {
    return Color.fromARGB((color.a * 255).round().clamp(0, 255), 255, 255, 255);
  }
  if (lum < 0.24) {
    const lift = 0.56;
    final r0 = (color.r * 255).round().clamp(0, 255);
    final g0 = (color.g * 255).round().clamp(0, 255);
    final b0 = (color.b * 255).round().clamp(0, 255);
    final r = (r0 + (255 - r0) * lift).round().clamp(0, 255);
    final g = (g0 + (255 - g0) * lift).round().clamp(0, 255);
    final b = (b0 + (255 - b0) * lift).round().clamp(0, 255);
    return Color.fromARGB((color.a * 255).round().clamp(0, 255), r, g, b);
  }
  return color;
}

Color hexToColor(String hex) {
  var clean = hex.trim().replaceAll('#', '');
  if (clean.length == 3) {
    clean = clean.split('').map((c) => '$c$c').join();
  }
  if (clean.length == 6) {
    clean = 'FF$clean';
  }
  final parsed = int.tryParse(clean, radix: 16);
  return Color(parsed ?? 0xFF1B0A18);
}

String colorToHex(Color c) {
  final r = (c.r * 255).round().clamp(0, 255).toRadixString(16).padLeft(2, '0');
  final g = (c.g * 255).round().clamp(0, 255).toRadixString(16).padLeft(2, '0');
  final b = (c.b * 255).round().clamp(0, 255).toRadixString(16).padLeft(2, '0');
  return '#$r$g$b'.toUpperCase();
}

double _channelLuminance(double v) {
  return v <= 0.03928 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble();
}

double relativeLuminance(Color c) {
  return 0.2126 * _channelLuminance(c.r) +
      0.7152 * _channelLuminance(c.g) +
      0.0722 * _channelLuminance(c.b);
}

double contrastRatio(Color a, Color b) {
  final la = relativeLuminance(a);
  final lb = relativeLuminance(b);
  final hi = math.max(la, lb);
  final lo = math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

Color _mixColor(Color a, Color b, double t) {
  final k = t.clamp(0.0, 1.0);
  final ar = (a.r * 255).round();
  final ag = (a.g * 255).round();
  final ab = (a.b * 255).round();
  final br = (b.r * 255).round();
  final bg = (b.g * 255).round();
  final bb = (b.b * 255).round();
  return Color.fromARGB(
    255,
    (ar + (br - ar) * k).round().clamp(0, 255),
    (ag + (bg - ag) * k).round().clamp(0, 255),
    (ab + (bb - ab) * k).round().clamp(0, 255),
  );
}

Color ensureMinimumContrast(
  Color preferredInk,
  Color targetInk,
  List<Color> bgColors,
  double minRatio,
) {
  double worstRatio(Color ink) {
    var minVal = double.infinity;
    for (final bg in bgColors) {
      final r = contrastRatio(ink, bg);
      if (r < minVal) minVal = r;
    }
    return minVal;
  }

  if (worstRatio(preferredInk) >= minRatio) return preferredInk;
  for (var step = 1; step <= 40; step++) {
    final candidate = _mixColor(preferredInk, targetInk, step / 40.0);
    if (worstRatio(candidate) >= minRatio) return candidate;
  }
  return targetInk;
}

class SlopTokens {
  const SlopTokens({
    required this.isDark,
    required this.bg,
    required this.bgElevated,
    required this.surface,
    required this.surfaceRaised,
    required this.surfaceSoft,
    required this.sidebar,
    required this.glass,
    required this.glassStrong,
    required this.glassBorder,
    required this.glassBorderStrong,
    required this.glassTopHighlight,
    required this.glassSheenTop,
    required this.glassSheenMid,
    required this.glassShadowColor,
    required this.glowPrimary,
    required this.glowAccent,
    required this.backdrop,
    required this.blurSigma,
    required this.blurSigmaStrong,
    required this.text,
    required this.textMuted,
    required this.textSubtle,
    required this.accent,
    required this.accentSoft,
    required this.accentFg,
    required this.fontFamily,
    required this.serifFamily,
    this.fontFamilyFallback = const <String>[
      'Plus Jakarta Sans',
      '.SF UI Text',
      'Inter',
      'sans-serif',
    ],
    Color? bgCanvas,
    Color? bgBloom,
    Color? bgEdge,
    Color? matBg,
    Color? glassBgHover,
    Color? glassOrb,
    Color? surfaceSoftHover,
    Color? activeBg,
    Color? activeInk,
    Color? accentDeep,
    Color? paperDefault,
    this.monoFontFamily = 'JetBrains Mono',
    Color? marker,
    Color? markerInk,
    Color? deskTop,
    Color? deskBottom,
    Color? beadFill,
    Color? beadBorder,
    Color? beadShadow,
  })  : marker = marker ??
            (isDark ? const Color(0xFFF2D04A) : const Color(0xFFF6D84A)),
        markerInk = markerInk ?? const Color(0xFF1B1F27),
        deskTop = deskTop ?? bg,
        deskBottom = deskBottom ?? bg,
        beadFill = beadFill ??
            (isDark ? const Color(0x29FFFFFF) : const Color(0xF2FFFFFF)),
        beadBorder = beadBorder ?? glassBorderStrong,
        beadShadow = beadShadow ?? glassShadowColor,
        bgCanvas = bgCanvas ?? bg,
        bgBloom = bgBloom ?? glowPrimary,
        bgEdge = bgEdge ?? bg,
        matBg = matBg ?? bgElevated,
        glassBgHover = glassBgHover ?? glassStrong,
        glassOrb = glassOrb ?? glassStrong,
        surfaceSoftHover = surfaceSoftHover ?? surfaceSoft,
        activeBg = activeBg ?? text,
        activeInk = activeInk ?? bg,
        accentDeep = accentDeep ?? accent,
        paperDefault = paperDefault ?? surface;

  final bool isDark;
  final Color bg;
  final Color bgElevated;
  final Color surface;
  final Color surfaceRaised;
  final Color surfaceSoft;
  final Color sidebar;
  final Color glass;
  final Color glassStrong;
  final Color glassBorder;
  final Color glassBorderStrong;
  final Color glassTopHighlight;
  final Color glassSheenTop;
  final Color glassSheenMid;
  final Color glassShadowColor;
  final Color glowPrimary;
  final Color glowAccent;
  final Color backdrop;
  final double blurSigma;
  final double blurSigmaStrong;
  final Color text;
  final Color textMuted;
  final Color textSubtle;
  final Color accent;
  final Color accentSoft;
  final Color accentFg;
  final String? fontFamily;
  final String? serifFamily;
  final List<String> fontFamilyFallback;

  // Parity tokens from ca6c104 (`notes.css` / `notesTheme.ts`)
  final Color bgCanvas;
  final Color bgBloom;
  final Color bgEdge;
  final Color matBg;
  final Color glassBgHover;
  final Color glassOrb;
  final Color surfaceSoftHover;
  final Color activeBg;
  final Color activeInk;
  final Color accentDeep;
  final Color paperDefault;
  final String monoFontFamily;

  // "Ink on glass" redesign tokens (2026-12-03 spec). Every mode has values:
  // modes without explicit ones derive them from the tokens above.

  /// Marker yellow: only for the current-page marker, search hits and
  /// highlight cues. Never a general accent.
  final Color marker;

  /// Text/glyph colour drawn on top of [marker].
  final Color markerInk;

  /// Top stop of the desk gradient behind glass chrome (equals [bg] for the
  /// legacy surface modes, so their look is unchanged).
  final Color deskTop;

  /// Bottom stop of the desk gradient behind glass chrome.
  final Color deskBottom;

  /// Fill of the sliding glass bead that marks the active option.
  final Color beadFill;

  /// Hairline border of the glass bead.
  final Color beadBorder;

  /// Soft shadow under the glass bead.
  final Color beadShadow;

  /// Opaque page / content surface (alias of [paperDefault]).
  Color get paper => paperDefault;

  /// Graphite: active fill of non-accent controls (alias of [activeBg]).
  Color get graphite => activeBg;

  /// Glyph colour on [graphite] (alias of [activeInk]).
  Color get onGraphite => activeInk;

  /// Translucent glass fill for chrome (alias of [glass]).
  Color get glassFill => glass;

  /// 1px inner highlight on the top edge of glass (alias of [glassTopHighlight]).
  Color get glassHighlight => glassTopHighlight;

  /// Hairline outer border of glass (alias of [glassBorder]).
  Color get glassHairline => glassBorder;

  /// Single soft ambient shadow under glass (alias of [glassShadowColor]).
  Color get glassShadow => glassShadowColor;

  /// Desk background gradient (top to bottom).
  LinearGradient get deskGradient => LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: <Color>[deskTop, deskBottom],
      );

  // Spec aliases matching `PROJECT.md` & `SCOPE.md`
  Color get surfaceElevated => surfaceRaised;
  Color get border => glassBorder;
  Color get borderStrong => glassBorderStrong;
  Color get glassBg => glass;
  Color get ink => text;
  Color get muted => textMuted;
  Color get subtle => textSubtle;
  String? get uiFontFamily => fontFamily;
  String? get cardFontFamily => serifFamily;

  /// Semantic colours derive from the active shade so danger/success text
  /// stays readable on light parchment and dark velvet alike.
  Color get error => isDark ? const Color(0xFFFDA4AF) : const Color(0xFFB91C1C);
  Color get onError => isDark ? const Color(0xFF2A0B0F) : Colors.white;
  Color get success => isDark ? const Color(0xFF6EE7B7) : const Color(0xFF047857);

  static ({Color accent, Color deep, Color soft, Color fg})
      resolveNotesAccentVariables({
    required SlopThemePreset preset,
    required bool isDark,
    required SlopSurfaceMode mode,
    Color? baseColor,
    Color? cardColor,
  }) {
    const darkAnchor = Color(0xFF0B0E14);
    const editorialDarkAnchor = Color(0xFF080B0E);
    const preferredDarkFg = Color(0xFF0D1117);
    final bgs = <Color>[
      ?baseColor,
      ?cardColor,
    ];

    Color adaptAccent(Color preferred, Color target, [double minRatio = 4.5]) {
      return bgs.isNotEmpty
          ? ensureMinimumContrast(preferred, target, bgs, minRatio)
          : preferred;
    }

    Color pickFg(Color accentColor, [Color darkFg = preferredDarkFg]) {
      return contrastRatio(Colors.white, accentColor) >=
              contrastRatio(darkFg, accentColor)
          ? Colors.white
          : darkFg;
    }

    ({Color accent, Color deep, Color soft, Color fg}) buildAdaptive(
      Color preferred, [
      Color darkFg = preferredDarkFg,
    ]) {
      final resolved = adaptAccent(
        preferred,
        isDark ? Colors.white : darkAnchor,
        4.5,
      );
      final deep = isDark
          ? _mixColor(resolved, Colors.white, 0.14)
          : _mixColor(resolved, Colors.black, 0.16);
      return (
        accent: resolved,
        deep: deep,
        soft: resolved.withValues(alpha: isDark ? 0.16 : 0.13),
        fg: pickFg(resolved, darkFg),
      );
    }

    switch (preset) {
      case SlopThemePreset.emerald:
        return buildAdaptive(
          isDark ? const Color(0xFF34D399) : const Color(0xFF047857),
        );
      case SlopThemePreset.indigo:
        return buildAdaptive(
          isDark ? const Color(0xFF818CF8) : const Color(0xFF4338CA),
        );
      case SlopThemePreset.cyan:
        return buildAdaptive(
          isDark ? const Color(0xFF38BDF8) : const Color(0xFF0369A1),
        );
      case SlopThemePreset.apricot:
        if (isDark && mode == SlopSurfaceMode.brown) {
          return (
            accent: const Color(0xFFDEC1B1),
            deep: const Color(0xFFEBD2C4),
            soft: const Color(0xFFDEC1B1).withValues(alpha: 0.18),
            fg: const Color(0xFF271E18),
          );
        }
        return buildAdaptive(
          isDark ? const Color(0xFFF59E0B) : const Color(0xFF9A431F),
        );
      case SlopThemePreset.rose:
        return buildAdaptive(
          isDark ? const Color(0xFFFB7185) : const Color(0xFFBE123C),
        );
      case SlopThemePreset.monochrome:
        return buildAdaptive(
          isDark ? const Color(0xFFE4E4E7) : const Color(0xFF18181B),
          const Color(0xFF0A0C10),
        );
      case SlopThemePreset.editorial:
        if (isDark) {
          return (
            accent: mode == SlopSurfaceMode.dusk
                ? const Color(0xFFF3F4F2)
                : Colors.white,
            deep: mode == SlopSurfaceMode.dusk
                ? Colors.white
                : const Color(0xFFF5ECE5),
            soft: Colors.white.withValues(alpha: 0.14),
            fg: mode == SlopSurfaceMode.dusk
                ? const Color(0xFF1B201E)
                : mode == SlopSurfaceMode.brown
                    ? const Color(0xFF271E18)
                    : const Color(0xFF0A0C10),
          );
        }
        final deepAccent = baseColor != null && mode != SlopSurfaceMode.sepia
            ? adaptAccent(
                _mixColor(baseColor, editorialDarkAnchor, 0.86),
                editorialDarkAnchor,
                6.0,
              )
            : adaptAccent(const Color(0xFF2C2218), editorialDarkAnchor, 6.0);
        return (
          accent: deepAccent,
          deep: _mixColor(deepAccent, Colors.black, 0.25),
          soft: deepAccent.withValues(alpha: 0.11),
          fg: pickFg(deepAccent),
        );
      case SlopThemePreset.terracotta:
        return buildAdaptive(
          isDark ? const Color(0xFFE08262) : const Color(0xFFCC5A36),
        );
      case SlopThemePreset.ink:
        return buildAdaptive(
          isDark ? const Color(0xFF7C93FF) : const Color(0xFF2747C9),
        );
    }
  }

  static SlopTokens resolve({
    required SlopSurfaceMode surfaceMode,
    required int shadeIndex,
    required SlopThemePreset themePreset,
    required SlopFontMode fontMode,
    Brightness platformBrightness = Brightness.light,
  }) {
    String? fontFamily;
    String? serifFamily;
    List<String> fontFamilyFallback;
    switch (fontMode) {
      case SlopFontMode.defaultFont:
        fontFamily = 'Newsreader';
        serifFamily = 'Newsreader';
        fontFamilyFallback = const <String>['Georgia', 'serif'];
      case SlopFontMode.sans:
        fontFamily = 'Plus Jakarta Sans';
        serifFamily = 'Newsreader';
        fontFamilyFallback = const <String>[
          '.SF Pro Text',
          'Inter',
          'sans-serif',
        ];
      case SlopFontMode.mono:
        fontFamily = 'JetBrains Mono';
        serifFamily = 'JetBrains Mono';
        fontFamilyFallback = const <String>['ui-monospace', 'monospace'];
      case SlopFontMode.brutalistMono:
        fontFamily = 'Space Mono';
        serifFamily = 'Space Mono';
        fontFamilyFallback = const <String>['ui-monospace', 'monospace'];
    }

    // 0. System (`Auto`) mode with the Ink preset: the redesign's own palette
    // (desk mist / paper / graphite / ink blue / marker).
    if (surfaceMode == SlopSurfaceMode.system &&
        themePreset == SlopThemePreset.ink) {
      return _resolveInkSystem(
        isDark: platformBrightness == Brightness.dark,
        fontFamily: fontFamily,
        serifFamily: serifFamily,
        fontFamilyFallback: fontFamilyFallback,
      );
    }

    // 1. System (`Auto`) mode: exact static `:root` light / dark tokens from `notes.css`.
    if (surfaceMode == SlopSurfaceMode.system) {
      final isDark = platformBrightness == Brightness.dark;
      final bg = isDark ? const Color(0xFF141413) : const Color(0xFFFAF9F5);
      final bgCanvas =
          isDark ? const Color(0xFF0E0E0D) : const Color(0xFFF1EFE8);
      final bgBloom =
          isDark ? const Color(0xFF1D1C1A) : const Color(0xFFFFFFFF);
      final bgEdge =
          isDark ? const Color(0xFF10100F) : const Color(0xFFEAE6DC);
      final surface =
          isDark ? const Color(0xFF1C1B19) : const Color(0xFFFFFFFF);
      final surfaceRaised =
          isDark ? const Color(0xFF23221F) : const Color(0xFFF4F3EE);
      final matBg =
          isDark ? const Color(0xFF11100F) : const Color(0xFFECE9E0);
      final glassBorder = isDark
          ? const Color.fromRGBO(245, 243, 238, 0.09)
          : const Color.fromRGBO(20, 20, 19, 0.09);
      final glassBorderStrong = isDark
          ? const Color.fromRGBO(245, 243, 238, 0.17)
          : const Color.fromRGBO(20, 20, 19, 0.16);
      final glass = isDark
          ? const Color.fromRGBO(28, 27, 25, 0.90)
          : const Color.fromRGBO(255, 255, 255, 0.88);
      final glassBgHover = isDark
          ? const Color.fromRGBO(35, 34, 31, 0.96)
          : const Color.fromRGBO(255, 255, 255, 0.96);
      final glassStrong = isDark
          ? const Color.fromRGBO(24, 23, 21, 0.97)
          : const Color.fromRGBO(252, 251, 248, 0.98);
      final glassOrb = isDark
          ? const Color.fromRGBO(35, 34, 31, 0.92)
          : const Color.fromRGBO(255, 255, 255, 0.90);
      final glassTopHighlight = isDark
          ? const Color.fromRGBO(255, 255, 255, 0.14)
          : const Color.fromRGBO(255, 255, 255, 0.90);
      final glassSheenTop = isDark
          ? const Color.fromRGBO(255, 255, 255, 0.09)
          : const Color.fromRGBO(255, 255, 255, 0.78);
      final glassSheenMid = isDark
          ? const Color.fromRGBO(255, 255, 255, 0.015)
          : const Color.fromRGBO(255, 255, 255, 0.18);
      final glassShadowColor = isDark
          ? const Color.fromRGBO(0, 0, 0, 0.52)
          : const Color.fromRGBO(20, 20, 19, 0.10);
      final text = isDark ? const Color(0xFFF5F3EE) : const Color(0xFF141413);
      final textMuted =
          isDark ? const Color(0xFFA6A39B) : const Color(0xFF5C5A55);
      final textSubtle =
          isDark ? const Color(0xFF737068) : const Color(0xFF8C8982);
      final surfaceSoft = isDark
          ? const Color.fromRGBO(245, 243, 238, 0.055)
          : const Color.fromRGBO(20, 20, 19, 0.045);
      final surfaceSoftHover = isDark
          ? const Color.fromRGBO(245, 243, 238, 0.105)
          : const Color.fromRGBO(20, 20, 19, 0.085);
      final activeBg =
          isDark ? const Color(0xFFF5F3EE) : const Color(0xFF141413);
      final activeInk =
          isDark ? const Color(0xFF141413) : const Color(0xFFFAF9F5);
      final backdrop = isDark
          ? const Color.fromRGBO(0, 0, 0, 0.58)
          : const Color.fromRGBO(20, 20, 19, 0.28);
      final paperDefault =
          isDark ? const Color(0xFF21201E) : const Color(0xFFFDFCF9);

      final accentVars = resolveNotesAccentVariables(
        preset: themePreset,
        isDark: isDark,
        mode: SlopSurfaceMode.system,
        baseColor: bg,
        cardColor: surface,
      );

      final glowPrimary = isDark
          ? Color.lerp(bg, accentVars.accent, 0.22)!.withValues(alpha: 0.34)
          : Colors.white.withValues(alpha: 0.72);
      final glowAccent = accentVars.soft;

      return SlopTokens(
        isDark: isDark,
        bg: bg,
        bgElevated: surfaceRaised,
        surface: surface,
        surfaceRaised: surfaceRaised,
        surfaceSoft: surfaceSoft,
        sidebar: matBg.withValues(alpha: 0.92),
        glass: glass,
        glassStrong: glassStrong,
        glassBorder: glassBorder,
        glassBorderStrong: glassBorderStrong,
        glassTopHighlight: glassTopHighlight,
        glassSheenTop: glassSheenTop,
        glassSheenMid: glassSheenMid,
        glassShadowColor: glassShadowColor,
        glowPrimary: glowPrimary,
        glowAccent: glowAccent,
        backdrop: backdrop,
        blurSigma: 16.0,
        blurSigmaStrong: 20.0,
        text: text,
        textMuted: textMuted,
        textSubtle: textSubtle,
        accent: accentVars.accent,
        accentDeep: accentVars.deep,
        accentSoft: accentVars.soft,
        accentFg: accentVars.fg,
        fontFamily: fontFamily,
        serifFamily: serifFamily,
        fontFamilyFallback: fontFamilyFallback,
        bgCanvas: bgCanvas,
        bgBloom: bgBloom,
        bgEdge: bgEdge,
        matBg: matBg,
        glassBgHover: glassBgHover,
        glassOrb: glassOrb,
        surfaceSoftHover: surfaceSoftHover,
        activeBg: activeBg,
        activeInk: activeInk,
        paperDefault: paperDefault,
      );
    }

    // 2. Custom Surface Modes (11 modes x 6 shades) via `computeNotesSurfaceTokens`.
    final info = kSurfaceModes.firstWhere(
      (m) => m.mode == surfaceMode,
      orElse: () =>
          kSurfaceModes.firstWhere((m) => m.mode == SlopSurfaceMode.dark),
    );
    final idx = shadeIndex.clamp(0, info.shades.length - 1);
    final baseBg = info.shades[idx].color;

    const darkAnchor = Color(0xFF080B0E);
    final whiteContrast = contrastRatio(Colors.white, baseBg);
    final blackContrast = contrastRatio(darkAnchor, baseBg);
    final isDark = whiteContrast >= blackContrast;
    final baseLum = relativeLuminance(baseBg);

    late final Color cardHex;
    late final Color elevatedHex;
    late final Color textPrimary;
    late final Color textSecondary;
    late final Color textTertiary;
    late final Color borderSubtle;
    late final Color borderStrong;
    late final Color glassBg;
    late final Color glassBgHover;
    late final Color glassStrong;
    late final Color glassOrb;
    late final Color glassTopHighlight;
    late final Color glassSheenTop;
    late final Color glassSheenMid;
    late final Color glassShadowColor;
    late final Color surfaceSoft;
    late final Color surfaceSoftHover;
    late final Color matBg;
    late final Color bgCanvas;
    late final Color bgBloom;
    late final Color bgEdge;
    late final Color backdrop;
    late final Color paperDefault;

    if (isDark) {
      final isTrueBlack = baseBg.toARGB32() == 0xFF000000;
      final stepCard = isTrueBlack
          ? 0.065
          : baseLum > 0.14
              ? 0.014
              : baseLum > 0.1
                  ? 0.026
                  : baseLum > 0.05
                      ? 0.048
                      : 0.075;
      final stepElev = baseLum > 0.14
          ? 0.014
          : baseLum > 0.1
              ? 0.024
              : baseLum > 0.05
                  ? 0.04
                  : 0.055;
      final stepSubtle = baseLum > 0.14
          ? 0.014
          : baseLum > 0.1
              ? 0.024
              : baseLum > 0.05
                  ? 0.036
                  : 0.048;

      cardHex = _mixColor(baseBg, Colors.white, stepCard);
      elevatedHex = _mixColor(cardHex, Colors.white, stepElev);
      final subtleHex = _mixColor(elevatedHex, Colors.white, stepSubtle);
      final effectivePanelTop =
          _mixColor(_mixColor(baseBg, cardHex, 0.94), Colors.white, 0.035);

      final textBgs = <Color>[
        baseBg,
        cardHex,
        elevatedHex,
        subtleHex,
        effectivePanelTop,
      ];
      textPrimary = ensureMinimumContrast(
        _mixColor(baseBg, Colors.white, 0.96),
        Colors.white,
        textBgs,
        5.2,
      );
      textSecondary = ensureMinimumContrast(
        _mixColor(baseBg, Colors.white, 0.80),
        Colors.white,
        textBgs,
        4.5,
      );
      textTertiary = ensureMinimumContrast(
        _mixColor(baseBg, Colors.white, 0.64),
        Colors.white,
        <Color>[baseBg, cardHex, elevatedHex, subtleHex],
        4.2,
      );

      borderSubtle = Colors.white.withValues(alpha: 0.13);
      borderStrong = Colors.white.withValues(alpha: 0.24);
      glassBg = cardHex.withValues(alpha: 0.88);
      glassBgHover = elevatedHex.withValues(alpha: 0.95);
      glassStrong = _mixColor(baseBg, cardHex, 0.70).withValues(alpha: 0.96);
      glassOrb = elevatedHex.withValues(alpha: 0.90);
      glassTopHighlight = Colors.white.withValues(alpha: 0.16);
      glassSheenTop = Colors.white.withValues(alpha: 0.10);
      glassSheenMid = Colors.white.withValues(alpha: 0.02);
      glassShadowColor = Colors.black.withValues(alpha: 0.52);
      surfaceSoft = Colors.white.withValues(alpha: 0.065);
      surfaceSoftHover = Colors.white.withValues(alpha: 0.12);
      matBg = _mixColor(baseBg, Colors.black, 0.22);
      bgCanvas = _mixColor(baseBg, Colors.black, 0.28);
      bgBloom = _mixColor(baseBg, Colors.white, 0.09);
      bgEdge = _mixColor(baseBg, Colors.black, 0.22);
      backdrop = Colors.black.withValues(alpha: 0.58);
      paperDefault = _mixColor(baseBg, Colors.white, 0.08);
    } else {
      cardHex = baseLum >= 0.72
          ? _mixColor(baseBg, Colors.white, 0.58)
          : _mixColor(baseBg, Colors.white, 0.46);
      elevatedHex = _mixColor(baseBg, Colors.white, 0.72);
      final subtleHex = baseLum >= 0.72
          ? _mixColor(baseBg, darkAnchor, 0.08)
          : _mixColor(baseBg, Colors.white, 0.56);

      final textBgs = <Color>[baseBg, cardHex, elevatedHex, subtleHex];
      textPrimary = ensureMinimumContrast(
        _mixColor(baseBg, darkAnchor, 0.91),
        darkAnchor,
        textBgs,
        6.0,
      );
      textSecondary = ensureMinimumContrast(
        _mixColor(baseBg, darkAnchor, 0.76),
        darkAnchor,
        textBgs,
        4.85,
      );
      textTertiary = ensureMinimumContrast(
        _mixColor(baseBg, darkAnchor, 0.62),
        darkAnchor,
        textBgs,
        4.5,
      );

      final borderBase = _mixColor(baseBg, Colors.black, 0.65);
      borderSubtle = borderBase.withValues(alpha: 0.12);
      borderStrong = borderBase.withValues(alpha: 0.20);
      glassBg = cardHex.withValues(alpha: 0.88);
      glassBgHover = elevatedHex.withValues(alpha: 0.96);
      glassStrong = _mixColor(cardHex, Colors.white, 0.65).withValues(alpha: 0.98);
      glassOrb = elevatedHex.withValues(alpha: 0.92);
      glassTopHighlight = Colors.white.withValues(alpha: 0.90);
      glassSheenTop = Colors.white.withValues(alpha: 0.78);
      glassSheenMid = Colors.white.withValues(alpha: 0.18);
      glassShadowColor = const Color(0xFF141413).withValues(alpha: 0.12);
      final softBase = _mixColor(baseBg, Colors.black, 0.80);
      surfaceSoft = softBase.withValues(alpha: 0.05);
      surfaceSoftHover = softBase.withValues(alpha: 0.095);
      matBg = _mixColor(baseBg, Colors.black, 0.065);
      bgCanvas = _mixColor(baseBg, Colors.black, 0.045);
      bgBloom = Colors.white;
      bgEdge = _mixColor(baseBg, Colors.black, 0.08);
      backdrop = const Color(0xFF141413).withValues(alpha: 0.28);
      paperDefault = _mixColor(baseBg, Colors.white, 0.82);
    }

    final activeBg = textPrimary;
    final activeInk = contrastRatio(Colors.white, textPrimary) >=
            contrastRatio(baseBg, textPrimary)
        ? Colors.white
        : baseBg;

    final accentVars = resolveNotesAccentVariables(
      preset: themePreset,
      isDark: isDark,
      mode: info.mode,
      baseColor: baseBg,
      cardColor: cardHex,
    );

    final glowPrimary = isDark
        ? Color.lerp(baseBg, accentVars.accent, 0.22)!.withValues(alpha: 0.34)
        : Colors.white.withValues(alpha: 0.72);
    final glowAccent = accentVars.soft;

    return SlopTokens(
      isDark: isDark,
      bg: baseBg,
      bgElevated: elevatedHex,
      surface: cardHex,
      surfaceRaised: elevatedHex,
      surfaceSoft: surfaceSoft,
      sidebar: matBg.withValues(alpha: 0.92),
      glass: glassBg,
      glassStrong: glassStrong,
      glassBorder: borderSubtle,
      glassBorderStrong: borderStrong,
      glassTopHighlight: glassTopHighlight,
      glassSheenTop: glassSheenTop,
      glassSheenMid: glassSheenMid,
      glassShadowColor: glassShadowColor,
      glowPrimary: glowPrimary,
      glowAccent: glowAccent,
      backdrop: backdrop,
      blurSigma: 16.0,
      blurSigmaStrong: 20.0,
      text: textPrimary,
      textMuted: textSecondary,
      textSubtle: textTertiary,
      accent: accentVars.accent,
      accentDeep: accentVars.deep,
      accentSoft: accentVars.soft,
      accentFg: accentVars.fg,
      fontFamily: fontFamily,
      serifFamily: serifFamily,
      fontFamilyFallback: fontFamilyFallback,
      bgCanvas: bgCanvas,
      bgBloom: bgBloom,
      bgEdge: bgEdge,
      matBg: matBg,
      glassBgHover: glassBgHover,
      glassOrb: glassOrb,
      surfaceSoftHover: surfaceSoftHover,
      activeBg: activeBg,
      activeInk: activeInk,
      paperDefault: paperDefault,
    );
  }

  /// Spec palette for `system` surface + `ink` preset ("ink on glass").
  static SlopTokens _resolveInkSystem({
    required bool isDark,
    required String? fontFamily,
    required String? serifFamily,
    required List<String> fontFamilyFallback,
  }) {
    if (isDark) {
      const deskTop = Color(0xFF151A22);
      const deskBottom = Color(0xFF0F1218);
      const bg = Color(0xFF12161D);
      const paper = Color(0xFF1A1F28);
      const raised = Color(0xFF212733);
      const text = Color(0xFFE9ECF2);
      const accent = Color(0xFF7C93FF);
      return SlopTokens(
        isDark: true,
        bg: bg,
        bgElevated: raised,
        surface: paper,
        surfaceRaised: raised,
        surfaceSoft: const Color.fromRGBO(233, 236, 242, 0.06),
        sidebar: const Color.fromRGBO(15, 18, 24, 0.92),
        glass: const Color.fromRGBO(26, 31, 40, 0.52),
        glassStrong: const Color.fromRGBO(26, 31, 40, 0.86),
        glassBorder: const Color.fromRGBO(233, 236, 242, 0.10),
        glassBorderStrong: const Color.fromRGBO(233, 236, 242, 0.18),
        glassTopHighlight: const Color.fromRGBO(255, 255, 255, 0.16),
        glassSheenTop: const Color.fromRGBO(255, 255, 255, 0.07),
        glassSheenMid: const Color.fromRGBO(255, 255, 255, 0.015),
        glassShadowColor: const Color.fromRGBO(0, 0, 0, 0.45),
        glowPrimary: const Color.fromRGBO(124, 147, 255, 0.10),
        glowAccent: const Color.fromRGBO(124, 147, 255, 0.14),
        backdrop: const Color.fromRGBO(5, 7, 10, 0.55),
        blurSigma: 20.0,
        blurSigmaStrong: 24.0,
        text: text,
        textMuted: const Color(0xFFA3AAB8),
        textSubtle: const Color(0xFF7D8494),
        accent: accent,
        accentDeep: _mixColor(accent, Colors.white, 0.14),
        accentSoft: const Color.fromRGBO(124, 147, 255, 0.16),
        accentFg: const Color(0xFF0D1117),
        fontFamily: fontFamily,
        serifFamily: serifFamily,
        fontFamilyFallback: fontFamilyFallback,
        bgCanvas: deskBottom,
        bgBloom: const Color(0xFF1B212B),
        bgEdge: const Color(0xFF0C0F14),
        matBg: const Color(0xFF0D1015),
        glassBgHover: const Color.fromRGBO(33, 39, 51, 0.70),
        glassOrb: const Color.fromRGBO(33, 39, 51, 0.62),
        surfaceSoftHover: const Color.fromRGBO(233, 236, 242, 0.11),
        activeBg: text,
        activeInk: bg,
        paperDefault: paper,
        marker: const Color(0xFFF2D04A),
        markerInk: const Color(0xFF1B1F27),
        deskTop: deskTop,
        deskBottom: deskBottom,
        beadFill: const Color.fromRGBO(255, 255, 255, 0.14),
        beadBorder: const Color.fromRGBO(255, 255, 255, 0.20),
        beadShadow: const Color.fromRGBO(0, 0, 0, 0.40),
      );
    }

    const deskTop = Color(0xFFF4F6F9);
    const deskBottom = Color(0xFFE9EDF2);
    const bg = Color(0xFFEEF1F5);
    const paper = Color(0xFFFCFCFA);
    const graphite = Color(0xFF1B1F27);
    const accent = Color(0xFF2747C9);
    return SlopTokens(
      isDark: false,
      bg: bg,
      bgElevated: const Color(0xFFF7F8FA),
      surface: paper,
      surfaceRaised: const Color(0xFFF7F8FA),
      surfaceSoft: const Color.fromRGBO(27, 31, 39, 0.045),
      sidebar: const Color.fromRGBO(233, 237, 242, 0.92),
      glass: const Color.fromRGBO(255, 255, 255, 0.64),
      glassStrong: const Color.fromRGBO(255, 255, 255, 0.84),
      glassBorder: const Color.fromRGBO(27, 31, 39, 0.08),
      glassBorderStrong: const Color.fromRGBO(27, 31, 39, 0.14),
      glassTopHighlight: const Color.fromRGBO(255, 255, 255, 0.95),
      glassSheenTop: const Color.fromRGBO(255, 255, 255, 0.45),
      glassSheenMid: const Color.fromRGBO(255, 255, 255, 0.10),
      glassShadowColor: const Color.fromRGBO(27, 31, 39, 0.10),
      glowPrimary: const Color.fromRGBO(255, 255, 255, 0.72),
      glowAccent: const Color.fromRGBO(39, 71, 201, 0.08),
      backdrop: const Color.fromRGBO(15, 18, 24, 0.26),
      blurSigma: 20.0,
      blurSigmaStrong: 24.0,
      text: graphite,
      textMuted: const Color(0xFF5D6472),
      textSubtle: const Color(0xFF8A919E),
      accent: accent,
      accentDeep: _mixColor(accent, Colors.black, 0.16),
      accentSoft: const Color.fromRGBO(39, 71, 201, 0.10),
      accentFg: Colors.white,
      fontFamily: fontFamily,
      serifFamily: serifFamily,
      fontFamilyFallback: fontFamilyFallback,
      bgCanvas: deskBottom,
      bgBloom: const Color(0xFFF9FAFC),
      bgEdge: const Color(0xFFE3E8EE),
      matBg: const Color(0xFFE4E8EE),
      glassBgHover: const Color.fromRGBO(255, 255, 255, 0.82),
      glassOrb: const Color.fromRGBO(255, 255, 255, 0.72),
      surfaceSoftHover: const Color.fromRGBO(27, 31, 39, 0.085),
      activeBg: graphite,
      activeInk: paper,
      paperDefault: paper,
      marker: const Color(0xFFF6D84A),
      markerInk: graphite,
      deskTop: deskTop,
      deskBottom: deskBottom,
      beadFill: const Color.fromRGBO(255, 255, 255, 0.96),
      beadBorder: const Color.fromRGBO(27, 31, 39, 0.10),
      beadShadow: const Color.fromRGBO(27, 31, 39, 0.14),
    );
  }

  ThemeData toThemeData() {
    return ThemeData(
      useMaterial3: true,
      brightness: isDark ? Brightness.dark : Brightness.light,
      scaffoldBackgroundColor: bg,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFamilyFallback,
      tooltipTheme: TooltipThemeData(
        decoration: BoxDecoration(
          color: activeBg.withValues(alpha: 0.94),
          borderRadius: BorderRadius.circular(999),
        ),
        textStyle: TextStyle(
          color: activeInk,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        waitDuration: const Duration(milliseconds: 450),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: glassStrong,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: glassBorder),
        ),
      ),
      dialogTheme: DialogThemeData(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(28),
        ),
        backgroundColor: bgElevated,
        titleTextStyle: TextStyle(
          color: text,
          fontSize: 18,
          fontWeight: FontWeight.w700,
        ),
        contentTextStyle: TextStyle(color: textMuted, fontSize: 14),
      ),
      colorScheme: ColorScheme(
        brightness: isDark ? Brightness.dark : Brightness.light,
        primary: accent,
        onPrimary: accentFg,
        secondary: accent,
        onSecondary: accentFg,
        error: const Color(0xFFEF4444),
        onError: Colors.white,
        surface: surface,
        onSurface: text,
      ),
      dividerColor: glassBorder,
    );
  }
}
