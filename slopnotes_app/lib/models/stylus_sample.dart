import 'package:flutter/foundation.dart';

/// A tiny readout of the last Pencil sample, shown in the bottom chrome.
///
/// The values are already normalized for display; `pressureSupported` is false
/// when Flutter reports a fixed pressure range (common on non-Pencil input).
@immutable
class StylusSample {
  const StylusSample({
    required this.pressure,
    required this.tiltRadians,
    required this.pressureSupported,
  });

  final double pressure;
  final double tiltRadians;
  final bool pressureSupported;

  String get pressureLabel =>
      pressureSupported ? '${(pressure * 100).round()}%' : '—';

  String get tiltLabel => '${(tiltRadians * 180 / 3.141592653589793).round()}°';
}
