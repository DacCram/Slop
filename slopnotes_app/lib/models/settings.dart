import 'package:flutter/foundation.dart';
import '../theme/slop_theme.dart';

enum EraserMode { stroke, pixel }

enum LassoMode { freeform, rect }

@immutable
class SlopSettings {
  const SlopSettings({
    this.surfaceMode = SlopSurfaceMode.fuchsia,
    this.shadeIndex = 0,
    this.themePreset = SlopThemePreset.rose,
    this.fontMode = SlopFontMode.defaultFont,
    this.penThickness = 3.0,
    this.penColorHex = '#1A1A1A',
    this.highlighterThickness = 16.0,
    this.highlighterColorHex = '#FDE047',
    this.eraserThickness = 18.0,
    this.eraserMode = EraserMode.stroke,
    this.lassoMode = LassoMode.freeform,
    this.shapeSnapEnabled = true,
    this.highlighterStraightenEnabled = true,
    this.autoFadeChromeEnabled = false,
    this.pencilHoverPreviewEnabled = true,
    this.handwritingCleanupEnabled = true,
    this.scribbleEraseEnabled = false,
    this.fingerDrawingEnabled = false,
    this.darkPaper = false,
    this.overviewPinned = false,
    this.quickNotesNotebookId,
    this.geminiModel = 'gemini-2.5-flash',
    this.slopcardsApiUrl = '',
    this.syncApiUrl = 'https://slopnotes.recall-flashcards.workers.dev',
    this.syncUserEmail = '',
    this.lastOpenPageId,
    this.lastOpenNotebookId,
  });

  final SlopSurfaceMode surfaceMode;
  final int shadeIndex;
  final SlopThemePreset themePreset;
  final SlopFontMode fontMode;

  final double penThickness;
  final String penColorHex;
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
  final bool darkPaper;
  final bool overviewPinned;
  final String? quickNotesNotebookId;

  final String geminiModel;
  final String slopcardsApiUrl;
  final String syncApiUrl;
  final String syncUserEmail;
  final String? lastOpenPageId;
  final String? lastOpenNotebookId;

  SlopSettings copyWith({
    SlopSurfaceMode? surfaceMode,
    int? shadeIndex,
    SlopThemePreset? themePreset,
    SlopFontMode? fontMode,
    double? penThickness,
    String? penColorHex,
    double? highlighterThickness,
    String? highlighterColorHex,
    double? eraserThickness,
    EraserMode? eraserMode,
    LassoMode? lassoMode,
    bool? shapeSnapEnabled,
    bool? highlighterStraightenEnabled,
    bool? autoFadeChromeEnabled,
    bool? pencilHoverPreviewEnabled,
    bool? handwritingCleanupEnabled,
    bool? scribbleEraseEnabled,
    bool? fingerDrawingEnabled,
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
  }) {
    return SlopSettings(
      surfaceMode: surfaceMode ?? this.surfaceMode,
      shadeIndex: shadeIndex ?? this.shadeIndex,
      themePreset: themePreset ?? this.themePreset,
      fontMode: fontMode ?? this.fontMode,
      penThickness: penThickness ?? this.penThickness,
      penColorHex: penColorHex ?? this.penColorHex,
      highlighterThickness: highlighterThickness ?? this.highlighterThickness,
      highlighterColorHex: highlighterColorHex ?? this.highlighterColorHex,
      eraserThickness: eraserThickness ?? this.eraserThickness,
      eraserMode: eraserMode ?? this.eraserMode,
      lassoMode: lassoMode ?? this.lassoMode,
      shapeSnapEnabled: shapeSnapEnabled ?? this.shapeSnapEnabled,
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
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'surfaceMode': surfaceMode.name,
    'shadeIndex': shadeIndex,
    'themePreset': themePreset.name,
    'fontMode': fontMode.name,
    'penThickness': penThickness,
    'penColorHex': penColorHex,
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
  };

  static SlopSettings fromJson(Map<String, Object?> map) {
    return SlopSettings(
      surfaceMode: _enumByName(
        SlopSurfaceMode.values,
        map['surfaceMode']?.toString(),
        SlopSurfaceMode.fuchsia,
      ),
      shadeIndex: ((map['shadeIndex'] as num?)?.toInt() ?? 0).clamp(0, 5),
      themePreset: _enumByName(
        SlopThemePreset.values,
        map['themePreset']?.toString(),
        SlopThemePreset.rose,
      ),
      fontMode: _enumByName(
        SlopFontMode.values,
        map['fontMode']?.toString(),
        SlopFontMode.defaultFont,
      ),
      penThickness:
          ((map['penThickness'] as num?)?.toDouble() ?? 3.0).clamp(1.0, 20.0),
      penColorHex: map['penColorHex']?.toString() ?? '#1A1A1A',
      highlighterThickness:
          ((map['highlighterThickness'] as num?)?.toDouble() ?? 16.0)
              .clamp(8.0, 48.0),
      highlighterColorHex:
          map['highlighterColorHex']?.toString() ?? '#FDE047',
      eraserThickness:
          ((map['eraserThickness'] as num?)?.toDouble() ?? 18.0)
              .clamp(6.0, 60.0),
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
      shapeSnapEnabled: map['shapeSnapEnabled'] as bool? ?? true,
      highlighterStraightenEnabled:
          map['highlighterStraightenEnabled'] as bool? ?? true,
      autoFadeChromeEnabled: map['autoFadeChromeEnabled'] as bool? ?? false,
      pencilHoverPreviewEnabled:
          map['pencilHoverPreviewEnabled'] as bool? ?? true,
      handwritingCleanupEnabled:
          map['handwritingCleanupEnabled'] as bool? ?? true,
      scribbleEraseEnabled: map['scribbleEraseEnabled'] as bool? ?? false,
      fingerDrawingEnabled: map['fingerDrawingEnabled'] as bool? ?? false,
      darkPaper: map['darkPaper'] as bool? ?? false,
      overviewPinned: map['overviewPinned'] as bool? ?? false,
      quickNotesNotebookId: map['quickNotesNotebookId']?.toString(),
      geminiModel: map['geminiModel']?.toString() ?? 'gemini-2.5-flash',
      slopcardsApiUrl: map['slopcardsApiUrl']?.toString() ?? '',
      syncApiUrl: map['syncApiUrl']?.toString() ??
          'https://slopnotes.recall-flashcards.workers.dev',
      syncUserEmail: map['syncUserEmail']?.toString() ?? '',
      lastOpenPageId: map['lastOpenPageId']?.toString(),
      lastOpenNotebookId: map['lastOpenNotebookId']?.toString(),
    );
  }
}

T _enumByName<T extends Enum>(List<T> values, String? name, T fallback) {
  if (name == null) return fallback;
  for (final v in values) {
    if (v.name == name) return v;
  }
  return fallback;
}
