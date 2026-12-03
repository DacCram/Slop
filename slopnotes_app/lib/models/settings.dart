import 'package:flutter/foundation.dart';
import '../theme/slop_theme.dart';
import 'ink.dart';

enum EraserMode { stroke, pixel }

enum LassoMode { freeform, rect }

/// Which screen edge the editor's vertical tool rail sits on (redesign).
/// Serialised by name: 'left' (default) or 'right'.
enum ToolRailSide { left, right }

@immutable
class SlopSettings {
  const SlopSettings({
    this.surfaceMode = SlopSurfaceMode.system,
    this.shadeIndex = 0,
    this.surfaceShades = const <String, int>{},
    this.themePreset = SlopThemePreset.ink,
    this.fontMode = SlopFontMode.sans,
    this.penThickness = 3.0,
    this.penColorHex = '#000000',
    this.penStyle = PenStyle.pen,
    this.highlighterThickness = 20.0,
    this.highlighterColorHex = '#FFF200',
    this.eraserThickness = 14.0,
    this.eraserMode = EraserMode.stroke,
    this.lassoMode = LassoMode.freeform,
    this.shapeSnapEnabled = true,
    this.highlighterStraightenEnabled = true,
    this.autoFadeChromeEnabled = false,
    this.pencilHoverPreviewEnabled = true,
    this.handwritingCleanupEnabled = true,
    this.scribbleEraseEnabled = false,
    this.fingerDrawingEnabled = false,
    this.rulerVisible = false,
    this.darkPaper = false,
    this.overviewPinned = false,
    this.quickNotesNotebookId,
    this.geminiModel = 'gemini-2.5-flash',
    this.slopcardsApiUrl = '',
    this.syncApiUrl = 'https://slopnotes.recall-flashcards.workers.dev',
    this.syncUserEmail = '',
    this.lastOpenPageId,
    this.lastOpenNotebookId,
    this.toolRailSide = ToolRailSide.left,
  });

  final SlopSurfaceMode surfaceMode;
  final int shadeIndex;
  final Map<String, int> surfaceShades;
  final SlopThemePreset themePreset;
  final SlopFontMode fontMode;

  final double penThickness;
  final String penColorHex;
  final PenStyle penStyle;
  final double highlighterThickness;
  final String highlighterColorHex;
  final double eraserThickness;
  final EraserMode eraserMode;
  final LassoMode lassoMode;

  final bool shapeSnapEnabled;
  final bool highlighterStraightenEnabled;
  final bool autoFadeChromeEnabled;
  final bool pencilHoverPreviewEnabled;
  final bool handwritingCleanupEnabled;
  final bool scribbleEraseEnabled;
  final bool fingerDrawingEnabled;
  final bool rulerVisible;
  final bool darkPaper;
  final bool overviewPinned;
  final String? quickNotesNotebookId;

  final String geminiModel;
  final String slopcardsApiUrl;
  final String syncApiUrl;
  final String syncUserEmail;
  final String? lastOpenPageId;
  final String? lastOpenNotebookId;

  /// Editor tool rail edge (left default, right for left-handed writers).
  final ToolRailSide toolRailSide;

  /// Convenience for layout code.
  bool get toolRailOnRight => toolRailSide == ToolRailSide.right;

  /// Website alias for [shapeSnapEnabled].
  bool get holdToSnap => shapeSnapEnabled;

  /// Returns the effective shade index for [mode], preferring per-mode saved
  /// shades, then legacy [shadeIndex] if [mode] is active, else mode default.
  int effectiveShadeFor(SlopSurfaceMode mode) {
    if (mode == SlopSurfaceMode.system) return 0;
    final saved = surfaceShades[mode.name];
    if (saved != null) return saved.clamp(0, 5);
    if (mode == surfaceMode) return shadeIndex.clamp(0, 5);
    for (final info in kSurfaceModes) {
      if (info.mode == mode) return info.defaultShadeIndex;
    }
    return 0;
  }

  SlopSettings copyWith({
    SlopSurfaceMode? surfaceMode,
    int? shadeIndex,
    Map<String, int>? surfaceShades,
    SlopThemePreset? themePreset,
    SlopFontMode? fontMode,
    double? penThickness,
    String? penColorHex,
    PenStyle? penStyle,
    double? highlighterThickness,
    String? highlighterColorHex,
    double? eraserThickness,
    EraserMode? eraserMode,
    LassoMode? lassoMode,
    bool? shapeSnapEnabled,
    bool? holdToSnap,
    bool? highlighterStraightenEnabled,
    bool? autoFadeChromeEnabled,
    bool? pencilHoverPreviewEnabled,
    bool? handwritingCleanupEnabled,
    bool? scribbleEraseEnabled,
    bool? fingerDrawingEnabled,
    bool? rulerVisible,
    bool? darkPaper,
    bool? overviewPinned,
    String? quickNotesNotebookId,
    String? geminiModel,
    String? slopcardsApiUrl,
    String? syncApiUrl,
    String? syncUserEmail,
    String? lastOpenPageId,
    bool clearLastOpenPageId = false,
    String? lastOpenNotebookId,
    bool clearLastOpenNotebookId = false,
    ToolRailSide? toolRailSide,
  }) {
    return SlopSettings(
      surfaceMode: surfaceMode ?? this.surfaceMode,
      shadeIndex: shadeIndex ?? this.shadeIndex,
      surfaceShades: surfaceShades ?? this.surfaceShades,
      themePreset: themePreset ?? this.themePreset,
      fontMode: fontMode ?? this.fontMode,
      penThickness: penThickness ?? this.penThickness,
      penColorHex: penColorHex ?? this.penColorHex,
      penStyle: penStyle ?? this.penStyle,
      highlighterThickness: highlighterThickness ?? this.highlighterThickness,
      highlighterColorHex: highlighterColorHex ?? this.highlighterColorHex,
      eraserThickness: eraserThickness ?? this.eraserThickness,
      eraserMode: eraserMode ?? this.eraserMode,
      lassoMode: lassoMode ?? this.lassoMode,
      shapeSnapEnabled:
          shapeSnapEnabled ?? holdToSnap ?? this.shapeSnapEnabled,
      highlighterStraightenEnabled:
          highlighterStraightenEnabled ?? this.highlighterStraightenEnabled,
      autoFadeChromeEnabled:
          autoFadeChromeEnabled ?? this.autoFadeChromeEnabled,
      pencilHoverPreviewEnabled:
          pencilHoverPreviewEnabled ?? this.pencilHoverPreviewEnabled,
      handwritingCleanupEnabled:
          handwritingCleanupEnabled ?? this.handwritingCleanupEnabled,
      scribbleEraseEnabled: scribbleEraseEnabled ?? this.scribbleEraseEnabled,
      fingerDrawingEnabled: fingerDrawingEnabled ?? this.fingerDrawingEnabled,
      rulerVisible: rulerVisible ?? this.rulerVisible,
      darkPaper: darkPaper ?? this.darkPaper,
      overviewPinned: overviewPinned ?? this.overviewPinned,
      quickNotesNotebookId: quickNotesNotebookId ?? this.quickNotesNotebookId,
      geminiModel: geminiModel ?? this.geminiModel,
      slopcardsApiUrl: slopcardsApiUrl ?? this.slopcardsApiUrl,
      syncApiUrl: syncApiUrl ?? this.syncApiUrl,
      syncUserEmail: syncUserEmail ?? this.syncUserEmail,
      lastOpenPageId:
          clearLastOpenPageId ? null : (lastOpenPageId ?? this.lastOpenPageId),
      lastOpenNotebookId: clearLastOpenNotebookId
          ? null
          : (lastOpenNotebookId ?? this.lastOpenNotebookId),
      toolRailSide: toolRailSide ?? this.toolRailSide,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'surfaceMode': surfaceMode.name,
    'shadeIndex': shadeIndex,
    'surfaceShades': surfaceShades,
    'themePreset': themePreset.name,
    'fontMode': fontMode.name,
    'penThickness': penThickness,
    'penColorHex': penColorHex,
    if (penStyle != PenStyle.pen) 'penStyle': penStyle.name,
    'highlighterThickness': highlighterThickness,
    'highlighterColorHex': highlighterColorHex,
    'eraserThickness': eraserThickness,
    'eraserMode': eraserMode.name,
    'lassoMode': lassoMode.name,
    'shapeSnapEnabled': shapeSnapEnabled,
    'highlighterStraightenEnabled': highlighterStraightenEnabled,
    'autoFadeChromeEnabled': autoFadeChromeEnabled,
    'pencilHoverPreviewEnabled': pencilHoverPreviewEnabled,
    'handwritingCleanupEnabled': handwritingCleanupEnabled,
    'scribbleEraseEnabled': scribbleEraseEnabled,
    'fingerDrawingEnabled': fingerDrawingEnabled,
    'rulerVisible': rulerVisible,
    'darkPaper': darkPaper,
    'overviewPinned': overviewPinned,
    if (quickNotesNotebookId != null)
      'quickNotesNotebookId': quickNotesNotebookId,
    'geminiModel': geminiModel,
    'slopcardsApiUrl': slopcardsApiUrl,
    'syncApiUrl': syncApiUrl,
    'syncUserEmail': syncUserEmail,
    'lastOpenPageId': lastOpenPageId,
    'lastOpenNotebookId': lastOpenNotebookId,
    'toolRailSide': toolRailSide.name,
  };

  static SlopSettings fromJson(Map<String, Object?> map) {
    final parsedMode = _parseSurfaceMode(
      (map['surfaceMode'] ?? map['mode'])?.toString(),
    );
    final parsedShades = _parseSurfaceShades(map['surfaceShades']);
    final fallbackShade =
        parsedShades[parsedMode.name] ?? _defaultShadeForMode(parsedMode);

    return SlopSettings(
      surfaceMode: parsedMode,
      shadeIndex:
          (_parseInt(map['shadeIndex']) ?? fallbackShade).clamp(0, 5),
      surfaceShades: parsedShades,
      themePreset: _enumByName(
        SlopThemePreset.values,
        (map['themePreset'] ?? map['preset'])?.toString(),
        SlopThemePreset.ink,
      ),
      fontMode: _parseFontMode(map['fontMode']?.toString()),
      penThickness:
          (_parseDouble(map['penThickness']) ?? 3.0).clamp(1.0, 20.0),
      penColorHex: map['penColorHex']?.toString() ?? '#000000',
      penStyle: _enumByName(
        PenStyle.values,
        map['penStyle']?.toString(),
        PenStyle.pen,
      ),
      highlighterThickness:
          (_parseDouble(map['highlighterThickness']) ?? 20.0)
              .clamp(8.0, 48.0),
      highlighterColorHex:
          map['highlighterColorHex']?.toString() ?? '#FFF200',
      eraserThickness:
          (_parseDouble(map['eraserThickness']) ?? 14.0).clamp(6.0, 60.0),
      eraserMode: _enumByName(
        EraserMode.values,
        map['eraserMode']?.toString(),
        EraserMode.stroke,
      ),
      lassoMode: _enumByName(
        LassoMode.values,
        map['lassoMode']?.toString(),
        LassoMode.freeform,
      ),
      shapeSnapEnabled: _parseBool(
        map['shapeSnapEnabled'] ?? map['holdToSnap'],
        fallback: true,
      ),
      highlighterStraightenEnabled: _parseBool(
        map['highlighterStraightenEnabled'],
        fallback: true,
      ),
      autoFadeChromeEnabled: _parseBool(
        map['autoFadeChromeEnabled'],
        fallback: false,
      ),
      pencilHoverPreviewEnabled: _parseBool(
        map['pencilHoverPreviewEnabled'],
        fallback: true,
      ),
      handwritingCleanupEnabled: _parseBool(
        map['handwritingCleanupEnabled'],
        fallback: true,
      ),
      scribbleEraseEnabled: _parseBool(
        map['scribbleEraseEnabled'],
        fallback: false,
      ),
      fingerDrawingEnabled: _parseBool(
        map['fingerDrawingEnabled'],
        fallback: false,
      ),
      rulerVisible: _parseBool(map['rulerVisible'], fallback: false),
      darkPaper: _parseBool(map['darkPaper'], fallback: false),
      overviewPinned: _parseBool(map['overviewPinned'], fallback: false),
      quickNotesNotebookId: map['quickNotesNotebookId']?.toString(),
      geminiModel: map['geminiModel']?.toString() ?? 'gemini-2.5-flash',
      slopcardsApiUrl: map['slopcardsApiUrl']?.toString() ?? '',
      syncApiUrl: map['syncApiUrl']?.toString() ??
          'https://slopnotes.recall-flashcards.workers.dev',
      syncUserEmail: map['syncUserEmail']?.toString() ?? '',
      lastOpenPageId: map['lastOpenPageId']?.toString(),
      lastOpenNotebookId: map['lastOpenNotebookId']?.toString(),
      toolRailSide: _enumByName(
        ToolRailSide.values,
        map['toolRailSide']?.toString().trim().toLowerCase(),
        ToolRailSide.left,
      ),
    );
  }
}

int _defaultShadeForMode(SlopSurfaceMode mode) {
  if (mode == SlopSurfaceMode.system) return 0;
  for (final info in kSurfaceModes) {
    if (info.mode == mode) return info.defaultShadeIndex;
  }
  return 0;
}

int? _parseInt(Object? raw) {
  if (raw is int) return raw;
  if (raw is num) {
    final d = raw.toDouble();
    return d.isFinite ? d.toInt() : null;
  }
  if (raw is String) {
    final s = raw.trim();
    final parsedInt = int.tryParse(s);
    if (parsedInt != null) return parsedInt;
    final parsedDouble = double.tryParse(s);
    if (parsedDouble != null && parsedDouble.isFinite) {
      return parsedDouble.toInt();
    }
    return null;
  }
  return null;
}

double? _parseDouble(Object? raw) {
  if (raw is num) {
    final d = raw.toDouble();
    return d.isFinite ? d : null;
  }
  if (raw is String) {
    final d = double.tryParse(raw.trim());
    return (d != null && d.isFinite) ? d : null;
  }
  return null;
}

bool _parseBool(Object? raw, {required bool fallback}) {
  if (raw is bool) return raw;
  if (raw is num) return raw != 0;
  if (raw is String) {
    final lower = raw.trim().toLowerCase();
    if (lower == 'true' || lower == '1') return true;
    if (lower == 'false' || lower == '0') return false;
  }
  return fallback;
}

SlopSurfaceMode _parseSurfaceMode(String? raw) {
  if (raw == null) return SlopSurfaceMode.system;
  switch (raw) {
    case 'light':
      return SlopSurfaceMode.sepia;
    case 'apricot':
      return SlopSurfaceMode.brown;
    case 'auto':
    case 'system':
      return SlopSurfaceMode.system;
    default:
      return _enumByName(SlopSurfaceMode.values, raw, SlopSurfaceMode.system);
  }
}

SlopFontMode _parseFontMode(String? raw) {
  if (raw == null) return SlopFontMode.sans;
  switch (raw) {
    case 'default':
    case 'defaultFont':
      return SlopFontMode.defaultFont;
    case 'brutalist-mono':
    case 'brutalistMono':
      return SlopFontMode.brutalistMono;
    case 'sans':
      return SlopFontMode.sans;
    case 'mono':
      return SlopFontMode.mono;
    default:
      return _enumByName(SlopFontMode.values, raw, SlopFontMode.sans);
  }
}

Map<String, int> _parseSurfaceShades(Object? raw) {
  if (raw is! Map) return const <String, int>{};
  final out = <String, int>{};
  for (final entry in raw.entries) {
    final keyRaw = entry.key?.toString();
    final parsedVal = _parseInt(entry.value);
    if (keyRaw == null || parsedVal == null) continue;
    final canonical = _parseSurfaceMode(keyRaw);
    if (canonical == SlopSurfaceMode.system) continue;
    out[canonical.name] = parsedVal.clamp(0, 5);
  }
  if (out.isEmpty) return const <String, int>{};
  return Map<String, int>.unmodifiable(out);
}

T _enumByName<T extends Enum>(List<T> values, String? name, T fallback) {
  if (name == null) return fallback;
  for (final v in values) {
    if (v.name == name) return v;
  }
  return fallback;
}
