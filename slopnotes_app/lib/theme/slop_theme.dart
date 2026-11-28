import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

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
    defaultShadeIndex: 0,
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
    accentHex: '#52525B',
  ),
];

const List<SlopFontModeInfo> kFontModes = <SlopFontModeInfo>[
  SlopFontModeInfo(
    mode: SlopFontMode.defaultFont,
    label: 'Plus Jakarta',
    sample: 'Aa',
    subtitle: 'Studio Sans',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.sans,
    label: 'Editorial',
    sample: 'Aa',
    subtitle: 'Display Serif',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.mono,
    label: 'Humanist',
    sample: 'Aa',
    subtitle: 'Clean UI',
  ),
  SlopFontModeInfo(
    mode: SlopFontMode.brutalistMono,
    label: 'Mono',
    sample: '01',
    subtitle: 'JetBrains',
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

class SlopTokens {
  const SlopTokens({
    required this.isDark,
    required this.bg,
    required this.bgElevated,
    required this.surface,
    required this.surfaceRaised,
    required this.sidebar,
    required this.glass,
    required this.glassStrong,
    required this.glassBorder,
    required this.text,
    required this.textMuted,
    required this.textSubtle,
    required this.accent,
    required this.accentSoft,
    required this.accentFg,
    required this.fontFamily,
    required this.serifFamily,
  });

  final bool isDark;
  final Color bg;
  final Color bgElevated;
  final Color surface;
  final Color surfaceRaised;
  final Color sidebar;
  final Color glass;
  final Color glassStrong;
  final Color glassBorder;
  final Color text;
  final Color textMuted;
  final Color textSubtle;
  final Color accent;
  final Color accentSoft;
  final Color accentFg;
  final String? fontFamily;
  final String? serifFamily;

  static SlopTokens resolve({
    required SlopSurfaceMode surfaceMode,
    required int shadeIndex,
    required SlopThemePreset themePreset,
    required SlopFontMode fontMode,
    Brightness platformBrightness = Brightness.dark,
  }) {
    final effectiveMode = surfaceMode == SlopSurfaceMode.system
        ? (platformBrightness == Brightness.dark
            ? SlopSurfaceMode.dark
            : SlopSurfaceMode.sepia)
        : surfaceMode;

    final info = kSurfaceModes.firstWhere(
      (m) => m.mode == effectiveMode,
      orElse: () => kSurfaceModes.firstWhere((m) => m.mode == SlopSurfaceMode.fuchsia),
    );
    final idx = shadeIndex.clamp(0, info.shades.length - 1);
    final baseBg = info.shades[idx].color;
    final lum = relativeLuminance(baseBg);
    final isDark = lum < 0.24;

    final surface = isDark
        ? Color.lerp(baseBg, Colors.white, 0.06)!
        : Color.lerp(baseBg, Colors.white, 0.35)!;
    final surfaceRaised = isDark
        ? Color.lerp(baseBg, Colors.white, 0.11)!
        : Color.lerp(baseBg, Colors.white, 0.55)!;
    final bgElevated = isDark
        ? Color.lerp(baseBg, Colors.white, 0.04)!
        : Color.lerp(baseBg, Colors.white, 0.25)!;
    final sidebar = isDark
        ? Color.lerp(baseBg, Colors.black, 0.24)!.withValues(alpha: 0.92)
        : Color.lerp(baseBg, Colors.white, 0.45)!.withValues(alpha: 0.92);

    // Menus/toolbars must stay crisp and legible, never overly transparent.
    final glass = isDark
        ? Color.lerp(baseBg, Colors.white, 0.09)!.withValues(alpha: 0.88)
        : Color.lerp(baseBg, Colors.white, 0.65)!.withValues(alpha: 0.90);
    final glassStrong = isDark
        ? Color.lerp(baseBg, Colors.white, 0.12)!.withValues(alpha: 0.94)
        : Color.lerp(baseBg, Colors.white, 0.78)!.withValues(alpha: 0.95);
    final glassBorder = isDark
        ? Colors.white.withValues(alpha: 0.12)
        : Colors.black.withValues(alpha: 0.10);

    final text = isDark ? const Color(0xFFF6F2F5) : const Color(0xFF1A1618);
    final textMuted = isDark
        ? const Color(0xFFD1C4CE)
        : const Color(0xFF4D4449);
    final textSubtle = isDark
        ? const Color(0xFFA08E9C)
        : const Color(0xFF7A6D74);

    final presetInfo = kThemePresets.firstWhere(
      (p) => p.preset == themePreset,
      orElse: () => kThemePresets.firstWhere((p) => p.preset == SlopThemePreset.rose),
    );
    var accent = presetInfo.accentColor;
    if (themePreset == SlopThemePreset.monochrome) {
      accent = isDark ? const Color(0xFFF4F4F5) : const Color(0xFF18181B);
    } else if (themePreset == SlopThemePreset.editorial && !isDark) {
      accent = const Color(0xFF27272A);
    }

    // Ensure readable foreground on accent pills.
    final accentFg = contrastRatio(accent, Colors.white) >= 3.2
        ? Colors.white
        : const Color(0xFF141113);
    final accentSoft = accent.withValues(alpha: isDark ? 0.20 : 0.14);

    String? fontFamily;
    String? serifFamily;
    switch (fontMode) {
      case SlopFontMode.defaultFont:
        fontFamily = '.SF UI Text';
        serifFamily = 'Georgia';
      case SlopFontMode.sans:
        fontFamily = 'Georgia';
        serifFamily = 'Georgia';
      case SlopFontMode.mono:
        fontFamily = '.SF Pro Rounded';
        serifFamily = 'Georgia';
      case SlopFontMode.brutalistMono:
        fontFamily = 'Menlo';
        serifFamily = 'Menlo';
    }

    return SlopTokens(
      isDark: isDark,
      bg: baseBg,
      bgElevated: bgElevated,
      surface: surface,
      surfaceRaised: surfaceRaised,
      sidebar: sidebar,
      glass: glass,
      glassStrong: glassStrong,
      glassBorder: glassBorder,
      text: text,
      textMuted: textMuted,
      textSubtle: textSubtle,
      accent: accent,
      accentSoft: accentSoft,
      accentFg: accentFg,
      fontFamily: fontFamily,
      serifFamily: serifFamily,
    );
  }

  ThemeData toThemeData() {
    return ThemeData(
      useMaterial3: true,
      brightness: isDark ? Brightness.dark : Brightness.light,
      scaffoldBackgroundColor: bg,
      fontFamily: fontFamily,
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

class SlopGlassCard extends StatelessWidget {
  const SlopGlassCard({
    super.key,
    required this.tokens,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.borderRadius = 20,
    this.strong = false,
    this.borderColor,
    this.color,
  });

  final SlopTokens tokens;
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double borderRadius;
  final bool strong;
  final Color? borderColor;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: color ?? (strong ? tokens.glassStrong : tokens.glass),
        borderRadius: BorderRadius.circular(borderRadius),
        border: Border.all(
          color: borderColor ?? tokens.glassBorder,
          width: 1,
        ),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: Colors.black.withValues(alpha: tokens.isDark ? 0.28 : 0.08),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: child,
    );
  }
}

class SlopOrbButton extends StatelessWidget {
  const SlopOrbButton({
    super.key,
    required this.tokens,
    required this.icon,
    required this.onTap,
    this.tooltip,
    this.size = 38,
    this.active = false,
    this.activeColor,
    this.badgeCount = 0,
  });

  final SlopTokens tokens;
  final IconData icon;
  final VoidCallback? onTap;
  final String? tooltip;
  final double size;
  final bool active;
  final Color? activeColor;
  final int badgeCount;

  @override
  Widget build(BuildContext context) {
    final bgColor = active
        ? (activeColor ?? tokens.accent)
        : tokens.glassStrong;
    final fgColor = active
        ? (activeColor != null
            ? (contrastRatio(activeColor!, Colors.white) >= 3.2
                ? Colors.white
                : const Color(0xFF141113))
            : tokens.accentFg)
        : tokens.text;

    Widget button = Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(size / 2),
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: bgColor,
            shape: BoxShape.circle,
            border: Border.all(
              color: active ? Colors.transparent : tokens.glassBorder,
              width: 1,
            ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: Colors.black.withValues(alpha: tokens.isDark ? 0.25 : 0.08),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          alignment: Alignment.center,
          child: Icon(icon, size: size * 0.46, color: fgColor),
        ),
      ),
    );

    if (badgeCount > 0) {
      button = Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          button,
          Positioned(
            right: -3,
            top: -3,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
              decoration: BoxDecoration(
                color: tokens.accent,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                badgeCount > 99 ? '99+' : '$badgeCount',
                style: TextStyle(
                  color: tokens.accentFg,
                  fontSize: 9,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
        ],
      );
    }

    if (tooltip != null && tooltip!.isNotEmpty) {
      return Tooltip(message: tooltip!, child: button);
    }
    return button;
  }
}
