import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';

void main() {
  test('zoom limits match the website (50%..300%)', () {
    expect(kMinZoom, 0.5);
    expect(kMaxZoom, 3.0);
  });

  test('rubberBandZoomScale follows the fingers inside the limits', () {
    for (final s in <double>[0.5, 0.78, 1.0, 2.2, 3.0]) {
      expect(rubberBandZoomScale(s), s);
    }
  });

  test('rubberBandZoomScale resists past the limits and never exceeds e^0.2', () {
    final over = rubberBandZoomScale(4.0);
    expect(over, greaterThan(3.0));
    expect(over, lessThan(4.0));
    expect(rubberBandZoomScale(400.0), lessThan(3.0 * math.exp(0.2)));
    expect(rubberBandZoomScale(8.0), greaterThan(rubberBandZoomScale(4.0)));

    final under = rubberBandZoomScale(0.3);
    expect(under, lessThan(0.5));
    expect(under, greaterThan(0.3));
    expect(rubberBandZoomScale(0.0001), greaterThan(0.5 * math.exp(-0.2)));
    expect(rubberBandZoomScale(double.nan), kMinZoom);
  });

  test('rubberBandZoomScale matches the website formula', () {
    // limit * (1 - 1 / (1 + 0.55 * over / limit)), over = ln(raw / max)
    const raw = 4.5;
    final over = math.log(raw / 3.0);
    final stretch = 0.2 * (1 - 1 / (1 + 0.55 * over / 0.2));
    expect(rubberBandZoomScale(raw), closeTo(3.0 * math.exp(stretch), 1e-12));
  });
}
