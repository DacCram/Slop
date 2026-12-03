import 'package:material_ui/material_ui.dart';

/// Shared sizes, radii and motion values for the "ink on glass" design
/// language (see docs/superpowers/specs/2026-12-03-slopnotes-glass-redesign-design.md).
abstract final class GlassMetrics {
  /// Large glass sheets and drawers.
  static const double sheetRadius = 30;

  /// Anchored popovers and menus.
  static const double popoverRadius = 24;

  /// Page thumbnails and content cards.
  static const double thumbRadius = 18;

  /// Capsules (text buttons, selectors, search).
  static const double capsuleRadius = 999;

  static const double orbSmall = 32;
  static const double orbMedium = 40;
  static const double orbLarge = 48;

  /// Minimum hit target on touch platforms (iPad / phone).
  static const double minTouchTarget = 44;

  static const Duration press = Duration(milliseconds: 120);
  static const Duration bead = Duration(milliseconds: 220);
  static const Duration popover = Duration(milliseconds: 160);
  static const Curve beadCurve = Curves.easeOutCubic;
  static const double pressScale = 0.96;
  static const double disabledOpacity = 0.35;
  static const double blurMin = 18;
  static const double blurMax = 24;

  /// True when the platform asks for reduced motion.
  static bool reduceMotion(BuildContext context) =>
      MediaQuery.maybeDisableAnimationsOf(context) ?? false;

  /// [d], or zero when reduced motion is requested.
  static Duration motion(BuildContext context, Duration d) =>
      reduceMotion(context) ? Duration.zero : d;

  static bool isTouchPlatform(BuildContext context) {
    switch (Theme.of(context).platform) {
      case TargetPlatform.iOS:
      case TargetPlatform.android:
      case TargetPlatform.fuchsia:
        return true;
      case TargetPlatform.macOS:
      case TargetPlatform.windows:
      case TargetPlatform.linux:
        return false;
    }
  }

  /// 44 on touch platforms, 0 on desktop (controls keep their visual size).
  static double minTapTargetFor(BuildContext context) =>
      isTouchPlatform(context) ? minTouchTarget : 0;

  /// Blur sigma clamped to the spec range.
  static double clampBlur(double sigma) => sigma.clamp(blurMin, blurMax);
}
