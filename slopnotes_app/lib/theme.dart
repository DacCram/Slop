import 'package:material_ui/material_ui.dart';

/// Warm, editorial palette for the Phase 1 spike.
///
/// The app is deliberately light-only: this is a paper-and-ink surface, and a
/// dark theme would make the PDF printout harder to judge on a real iPad.
abstract final class SlopColors {
  static const canvas = Color(0xFFFAF9F5);
  static const chrome = Color(0xFFF4F3EE);
  static const paper = Color(0xFFFFFFFF);
  static const ink = Color(0xFF141413);
  static const inkSoft = Color(0xFF3B3833);
  static const muted = Color(0xFF6F6A61);
  static const faint = Color(0xFF9A9489);
  static const border = Color(0xFFE2DED4);
  static const borderStrong = Color(0xFFD0CBC0);
  static const accent = Color(0xFFD97757);
  static const accentDeep = Color(0xFFC2603F);
  static const forest = Color(0xFF4F6F52);
  static const danger = Color(0xFF9B3B2E);
  static const pageShadow = Color(0x14000000);
}

abstract final class SlopType {
  static const serif = TextStyle(
    fontFamily: 'Georgia',
    fontSize: 27,
    height: 1.05,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.7,
    color: SlopColors.ink,
  );

  static const serifDisplay = TextStyle(
    fontFamily: 'Georgia',
    fontSize: 44,
    height: 1.06,
    fontWeight: FontWeight.w600,
    letterSpacing: -1.4,
    color: SlopColors.ink,
  );

  static const body = TextStyle(
    fontSize: 15,
    height: 1.5,
    color: SlopColors.inkSoft,
  );

  static const bodySmall = TextStyle(
    fontSize: 13,
    height: 1.45,
    color: SlopColors.muted,
  );

  static const micro = TextStyle(
    fontSize: 10.5,
    height: 1.2,
    fontWeight: FontWeight.w600,
    letterSpacing: 1.1,
    color: SlopColors.muted,
  );

  static const microInk = TextStyle(
    fontSize: 10.5,
    height: 1.2,
    fontWeight: FontWeight.w600,
    letterSpacing: 1.1,
    color: SlopColors.ink,
  );

  static const label = TextStyle(
    fontSize: 12,
    height: 1.2,
    fontWeight: FontWeight.w600,
    letterSpacing: 0.1,
    color: SlopColors.ink,
  );

  static const mono = TextStyle(
    fontFamily: 'Menlo',
    fontSize: 11,
    height: 1.3,
    color: SlopColors.muted,
    fontFeatures: <FontFeature>[FontFeature.tabularFigures()],
  );
}

ThemeData buildSlopTheme() {
  final base = ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    colorScheme: ColorScheme.fromSeed(
      seedColor: SlopColors.accent,
      brightness: Brightness.light,
      surface: SlopColors.paper,
    ),
    scaffoldBackgroundColor: SlopColors.canvas,
  );

  final rounded = RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(7),
  );

  return base.copyWith(
    textTheme: base.textTheme.apply(
      bodyColor: SlopColors.ink,
      displayColor: SlopColors.ink,
    ),
    dividerTheme: const DividerThemeData(
      color: SlopColors.border,
      thickness: 1,
      space: 1,
    ),
    iconTheme: const IconThemeData(color: SlopColors.ink, size: 19),
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: SlopColors.accent,
      linearTrackColor: SlopColors.border,
      linearMinHeight: 2,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: SlopColors.ink,
        foregroundColor: SlopColors.canvas,
        disabledBackgroundColor: SlopColors.border,
        disabledForegroundColor: SlopColors.faint,
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
        minimumSize: const Size(44, 44),
        shape: rounded,
        textStyle: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.1,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: SlopColors.ink,
        side: const BorderSide(color: SlopColors.borderStrong),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
        minimumSize: const Size(44, 44),
        shape: rounded,
        textStyle: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.1,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: SlopColors.ink,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        minimumSize: const Size(44, 44),
        shape: rounded,
        textStyle: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.1,
        ),
      ),
    ),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(
        color: SlopColors.ink,
        borderRadius: BorderRadius.circular(5),
      ),
      textStyle: const TextStyle(
        color: SlopColors.canvas,
        fontSize: 12,
        height: 1.3,
      ),
      waitDuration: const Duration(milliseconds: 450),
    ),
  );
}
