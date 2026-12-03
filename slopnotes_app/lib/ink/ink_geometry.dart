import 'dart:math' as math;
import 'dart:ui';

import '../models/ink.dart';

double _hypot(double a, double b) => math.sqrt(a * a + b * b);

double _smoothstep(double e0, double e1, double x) {
  final t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

double _easeOutCubic(double x) {
  final u = 1.0 - x.clamp(0.0, 1.0);
  return 1.0 - u * u * u;
}

bool _isFinitePoint(InkPoint pt) => pt.x.isFinite && pt.y.isFinite;

List<double> _arcLengthsPx(List<InkPoint> pts, Size size) {
  final arc = List<double>.filled(pts.length, 0.0);
  for (var i = 1; i < pts.length; i++) {
    final dx = (pts[i].x - pts[i - 1].x) * size.width;
    final dy = (pts[i].y - pts[i - 1].y) * size.height;
    arc[i] = arc[i - 1] + _hypot(dx, dy);
  }
  return arc;
}

Offset _pointAtArcPx(
  List<InkPoint> pts,
  List<double> arc,
  double s,
  Size size,
) {
  final n = pts.length;
  if (s <= 0 || n == 1) {
    return Offset(pts.first.x * size.width, pts.first.y * size.height);
  }
  if (s >= arc[n - 1]) {
    return Offset(pts.last.x * size.width, pts.last.y * size.height);
  }
  var k = 1;
  while (k < n - 1 && arc[k] < s) {
    k++;
  }
  final seg = arc[k] - arc[k - 1];
  final t = seg > 1e-9 ? (s - arc[k - 1]) / seg : 0.0;
  final x = (pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t) * size.width;
  final y = (pts[k - 1].y + (pts[k].y - pts[k - 1].y) * t) * size.height;
  return Offset(x, y);
}

double _turnDeg(Offset a, Offset b, Offset c) {
  final v1x = b.dx - a.dx;
  final v1y = b.dy - a.dy;
  final v2x = c.dx - b.dx;
  final v2y = c.dy - b.dy;
  final l1 = _hypot(v1x, v1y);
  final l2 = _hypot(v2x, v2y);
  if (l1 < 1e-6 || l2 < 1e-6) return 0.0;
  final cos = ((v1x * v2x + v1y * v2y) / (l1 * l2)).clamp(-1.0, 1.0);
  return math.acos(cos) * 180.0 / math.pi;
}

/// Draw-time clean-up of a highlighter centre line in pixel coordinates.
/// Drops landing jitter, trims landing/lift-off hooks <= r, and applies a light
/// arc-length Gaussian (sigma 0.15r) narrowing to exact endpoints.
List<Offset> stabilizeHighlighterPoints(
  List<InkPoint> points,
  double halfWidthPx,
  Size size,
) {
  final r = math.max(0.4, halfWidthPx.isFinite ? halfWidthPx : 0.4);
  final src = <InkPoint>[
    for (final pt in points)
      if (_isFinitePoint(pt)) pt,
  ];
  if (src.isEmpty) return const <Offset>[];
  if (src.length <= 2) {
    return <Offset>[
      for (final pt in src) Offset(pt.x * size.width, pt.y * size.height),
    ];
  }

  final minStep = math.max(0.5, 0.08 * r);
  final kept = <InkPoint>[src.first];
  for (var i = 1; i < src.length - 1; i++) {
    final prev = kept.last;
    final d = _hypot(
      (src[i].x - prev.x) * size.width,
      (src[i].y - prev.y) * size.height,
    );
    if (d >= minStep) kept.add(src[i]);
  }
  final lastSrc = src.last;
  final lastKept = kept.last;
  final dLast = _hypot(
    (lastSrc.x - lastKept.x) * size.width,
    (lastSrc.y - lastKept.y) * size.height,
  );
  if (kept.length > 1 && dLast < minStep) {
    kept[kept.length - 1] = lastSrc;
  } else {
    kept.add(lastSrc);
  }

  var work = kept;
  if (work.length >= 3) {
    final arc = _arcLengthsPx(work, size);
    final n = work.length;
    final total = arc.last;
    if (total >= 3 * r) {
      final hookLen = math.min(r, total * 0.25);

      var start = 0;
      final s0 = _pointAtArcPx(work, arc, math.min(r, total * 0.3), size);
      final s1 = _pointAtArcPx(work, arc, math.min(3 * r, total * 0.6), size);
      final d0x = s1.dx - s0.dx;
      final d0y = s1.dy - s0.dy;
      final d0 = _hypot(d0x, d0y);
      if (d0 > 1e-6) {
        var best = (work[0].x * size.width * d0x + work[0].y * size.height * d0y) / d0;
        for (var i = 1; i < n - 1 && arc[i] <= hookLen; i++) {
          final q = (work[i].x * size.width * d0x + work[i].y * size.height * d0y) / d0;
          if (q < best - 0.05) {
            best = q;
            start = i;
          }
        }
      }
      for (var i = 1; i < n - 2 && arc[i] <= hookLen; i++) {
        var after = -1;
        for (var k = i + 1; k < n; k++) {
          if (arc[k] - arc[i] >= r) {
            after = k;
            break;
          }
        }
        if (after < 0) break;
        if (_turnDeg(
              Offset(work[0].x * size.width, work[0].y * size.height),
              Offset(work[i].x * size.width, work[i].y * size.height),
              Offset(work[after].x * size.width, work[after].y * size.height),
            ) >
            100.0) {
          start = math.max(start, i);
        }
      }

      var end = n - 1;
      final e0 = _pointAtArcPx(work, arc, total - math.min(3 * r, total * 0.6), size);
      final e1 = _pointAtArcPx(work, arc, total - math.min(r, total * 0.3), size);
      final d1x = e1.dx - e0.dx;
      final d1y = e1.dy - e0.dy;
      final d1 = _hypot(d1x, d1y);
      if (d1 > 1e-6) {
        var best =
            (work[n - 1].x * size.width * d1x + work[n - 1].y * size.height * d1y) / d1;
        for (var i = n - 2; i > start && total - arc[i] <= hookLen; i--) {
          final q = (work[i].x * size.width * d1x + work[i].y * size.height * d1y) / d1;
          if (q > best + 0.05) {
            best = q;
            end = i;
          }
        }
      }
      for (var i = n - 2; i > start + 1 && total - arc[i] <= hookLen; i--) {
        var before = -1;
        for (var k = i - 1; k >= 0; k--) {
          if (arc[i] - arc[k] >= r) {
            before = k;
            break;
          }
        }
        if (before < 0) break;
        if (_turnDeg(
              Offset(work[before].x * size.width, work[before].y * size.height),
              Offset(work[i].x * size.width, work[i].y * size.height),
              Offset(work[n - 1].x * size.width, work[n - 1].y * size.height),
            ) >
            100.0) {
          end = math.min(end, i);
        }
      }

      if (end > start && (start > 0 || end < n - 1)) {
        work = work.sublist(start, end + 1);
      }
    }
  }

  final out = <Offset>[
    for (final pt in work) Offset(pt.x * size.width, pt.y * size.height),
  ];

  if (out.length >= 3) {
    final arc = List<double>.filled(out.length, 0.0);
    for (var i = 1; i < out.length; i++) {
      arc[i] = arc[i - 1] + (out[i] - out[i - 1]).distance;
    }
    final total = arc.last;
    final sigmaMax = 0.15 * r;
    final smoothed = List<Offset>.of(out);
    for (var i = 1; i < out.length - 1; i++) {
      final sigma = math.min(sigmaMax, math.min(arc[i], total - arc[i]) / 2.0);
      if (sigma < 0.05) continue;
      final reach = sigma * 3.0;
      final inv2s2 = 1.0 / (2.0 * sigma * sigma);
      var wSum = 0.0;
      var xSum = 0.0;
      var ySum = 0.0;
      for (var k = i; k >= 0 && arc[i] - arc[k] <= reach; k--) {
        final d = arc[i] - arc[k];
        final w = math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += out[k].dx * w;
        ySum += out[k].dy * w;
      }
      for (var k = i + 1; k < out.length && arc[k] - arc[i] <= reach; k++) {
        final d = arc[k] - arc[i];
        final w = math.exp(-d * d * inv2s2);
        wSum += w;
        xSum += out[k].dx * w;
        ySum += out[k].dy * w;
      }
      if (wSum > 0) {
        smoothed[i] = Offset(xSum / wSum, ySum / wSum);
      }
    }
    return smoothed;
  }

  return out;
}

bool strokeHasHardwarePressure(List<InkPoint> points) {
  var minP = double.infinity;
  var maxP = -double.infinity;
  for (final pt in points) {
    if (!pt.pressure.isFinite) continue;
    if (pt.pressure < minP) minP = pt.pressure;
    if (pt.pressure > maxP) maxP = pt.pressure;
  }
  if (!(maxP >= minP) || maxP - minP < 0.02) return false;
  return minP < 0.32 || maxP > 0.84;
}

class _Centreline {
  _Centreline({
    required this.n,
    required this.xs,
    required this.ys,
    required this.ps,
    required this.tilts,
    required this.ts,
    required this.cum,
  });

  final int n;
  final List<double> xs;
  final List<double> ys;
  final List<double> ps;
  final List<double> tilts;
  final List<int> ts;
  final List<double> cum;
}

_Centreline _buildCentrelinePx(
  List<InkPoint> points,
  Size size,
  double minStepPx, {
  double refineStepPx = 0.0,
  double refineStartPx = 0.0,
  double refineEndPx = 0.0,
}) {
  final step = math.max(1e-4, minStepPx);
  final kept = <InkPoint>[];
  for (final pt in points) {
    if (!_isFinitePoint(pt)) continue;
    if (kept.isEmpty) {
      kept.add(pt);
    } else {
      final prev = kept.last;
      final d = _hypot(
        (pt.x - prev.x) * size.width,
        (pt.y - prev.y) * size.height,
      );
      if (d >= step) kept.add(pt);
    }
  }
  if (kept.isNotEmpty) {
    final last = points.lastWhere(_isFinitePoint, orElse: () => kept.last);
    if (last != kept.last) {
      final d = _hypot(
        (last.x - kept.last.x) * size.width,
        (last.y - kept.last.y) * size.height,
      );
      if (kept.length > 1) {
        kept[kept.length - 1] = last;
      } else if (d > 1e-4) {
        kept.add(last);
      }
    }
  }

  final m = kept.length;
  if (m < 2) {
    return _Centreline(
      n: m,
      xs: [for (final p in kept) p.x * size.width],
      ys: [for (final p in kept) p.y * size.height],
      ps: [for (final p in kept) p.pressure.isFinite ? p.pressure : 0.5],
      tilts: [for (final p in kept) p.tilt.isFinite ? p.tilt : 0.0],
      ts: [for (final p in kept) p.t],
      cum: List<double>.filled(m, 0.0),
    );
  }

  var chordTotal = 0.0;
  for (var i = 0; i < m - 1; i++) {
    chordTotal += _hypot(
      (kept[i + 1].x - kept[i].x) * size.width,
      (kept[i + 1].y - kept[i].y) * size.height,
    );
  }

  final segSteps = List<int>.filled(m - 1, 1);
  var chord = 0.0;
  for (var i = 0; i < m - 1; i++) {
    final seg = _hypot(
      (kept[i + 1].x - kept[i].x) * size.width,
      (kept[i + 1].y - kept[i].y) * size.height,
    );
    var steps = seg > 12 ? 3 : seg > 4 ? 2 : 1;
    if (refineStepPx > 0 &&
        seg > refineStepPx &&
        (chord < refineStartPx || chord + seg > chordTotal - refineEndPx)) {
      steps = math.max(steps, math.min(16, (seg / refineStepPx).ceil()));
    }
    segSteps[i] = steps;
    chord += seg;
  }

  final xs = <double>[];
  final ys = <double>[];
  final ps = <double>[];
  final tilts = <double>[];
  final ts = <int>[];
  final cum = <double>[];

  void push(double x, double y, double p, double tilt, int t) {
    if (xs.isNotEmpty) {
      final d = _hypot(x - xs.last, y - ys.last);
      if (d < 1e-6) return;
      cum.add(cum.last + d);
    } else {
      cum.add(0.0);
    }
    xs.add(x);
    ys.add(y);
    ps.add(p.isFinite ? p : 0.5);
    tilts.add(tilt.isFinite ? tilt : 0.0);
    ts.add(t);
  }

  push(
    kept[0].x * size.width,
    kept[0].y * size.height,
    kept[0].pressure,
    kept[0].tilt,
    kept[0].t,
  );
  for (var i = 0; i < m - 1; i++) {
    final a = kept[math.max(0, i - 1)];
    final b = kept[i];
    final c = kept[i + 1];
    final d = kept[math.min(m - 1, i + 2)];
    final steps = segSteps[i];
    for (var s = 1; s <= steps; s++) {
      final t = s / steps;
      if (s == steps) {
        push(c.x * size.width, c.y * size.height, c.pressure, c.tilt, c.t);
        continue;
      }
      final t2 = t * t;
      final t3 = t2 * t;
      final ax = a.x * size.width;
      final bx = b.x * size.width;
      final cx = c.x * size.width;
      final dx = d.x * size.width;
      final ay = a.y * size.height;
      final by = b.y * size.height;
      final cy = c.y * size.height;
      final dy = d.y * size.height;
      final x = 0.5 *
          (2 * bx +
              (cx - ax) * t +
              (2 * ax - 5 * bx + 4 * cx - dx) * t2 +
              (3 * bx - ax - 3 * cx + dx) * t3);
      final y = 0.5 *
          (2 * by +
              (cy - ay) * t +
              (2 * ay - 5 * by + 4 * cy - dy) * t2 +
              (3 * by - ay - 3 * cy + dy) * t3);
      push(
        x,
        y,
        b.pressure + (c.pressure - b.pressure) * t,
        b.tilt + (c.tilt - b.tilt) * t,
        (b.t + (c.t - b.t) * t).round(),
      );
    }
  }

  return _Centreline(
    n: xs.length,
    xs: xs,
    ys: ys,
    ps: ps,
    tilts: tilts,
    ts: ts,
    cum: cum,
  );
}

const double _penPressureBase = 0.66;
const double _penPressureGain = 0.5;
const double _penPressureGamma = 0.9;
const double _penVelocityThin = 0.2;
const double _penVelocityWindow = 3.0;
const double _penWidthSmoothing = 1.5;
const double _penStartFloor = 0.55;
const double _penEndFloorSlow = 0.7;
const double _penEndFloorFast = 0.22;
const double _penEndSpeedWindow = 2.0;

double _penPressureWidthFactor(double p) {
  final pc = (p.isFinite ? p : 0.5).clamp(0.04, 1.0);
  return _penPressureBase + _penPressureGain * math.pow(pc, _penPressureGamma);
}

List<double> _penRadii(_Centreline cl, double baseSizePx, bool hardware) {
  final n = cl.n;
  if (n == 0) return const <double>[];
  final size = math.max(0.4, baseSizePx.isFinite ? baseSizePx : 2.0);
  final half = size / 2.0;
  final total = cl.cum.last;
  final timed = cl.ts.last > cl.ts.first;

  List<double>? vel;
  if (timed && n >= 2) {
    vel = List<double>.filled(n, 0.0);
    var j = 0;
    for (var i = 1; i < n; i++) {
      while (j < i - 1 && cl.cum[i] - cl.cum[j + 1] >= _penVelocityWindow) {
        j++;
      }
      final ds = cl.cum[i] - cl.cum[j];
      final dt = math.max(4, cl.ts[i] - cl.ts[j]);
      vel[i] = ds / dt;
    }
    vel[0] = vel[1];
  }

  final body = List<double>.filled(n, 0.0);
  for (var i = 0; i < n; i++) {
    var w = _penPressureWidthFactor(cl.ps[i]);
    if (hardware && vel != null) {
      w *= 1.0 - _penVelocityThin * _smoothstep(0.2, 1.6, vel[i]);
    }
    body[i] = half * w;
  }
  for (var i = 1; i < n; i++) {
    final k = 1.0 - math.exp(-(cl.cum[i] - cl.cum[i - 1]) / _penWidthSmoothing);
    body[i] = body[i - 1] + k * (body[i] - body[i - 1]);
  }
  for (var i = n - 2; i >= 0; i--) {
    final k = 1.0 - math.exp(-(cl.cum[i + 1] - cl.cum[i]) / _penWidthSmoothing);
    body[i] = body[i + 1] + k * (body[i] - body[i + 1]);
  }

  final strength = _smoothstep(0.8 * size, 4.0 * size, total);
  var startLen = (1.5 * size).clamp(1.5, 6.0);
  var endLen = (2.5 * size).clamp(2.0, 10.0);
  if (startLen + endLen > total * 0.8 && total > 0) {
    final f = (total * 0.8) / (startLen + endLen);
    startLen *= f;
    endLen *= f;
  }

  var liftSpeed = 0.0;
  if (vel != null) {
    for (var i = n - 1; i >= 0 && total - cl.cum[i] <= _penEndSpeedWindow; i--) {
      if (vel[i] > liftSpeed) liftSpeed = vel[i];
    }
  }
  final endFloor = _penEndFloorSlow -
      (_penEndFloorSlow - _penEndFloorFast) * _smoothstep(0.25, 1.5, liftSpeed);

  final radii = List<double>.filled(n, 0.0);
  for (var i = 0; i < n; i++) {
    var taper = 1.0;
    if (strength > 0) {
      if (startLen > 0 && cl.cum[i] < startLen) {
        final f = _penStartFloor +
            (1.0 - _penStartFloor) * _easeOutCubic(cl.cum[i] / startLen);
        taper = math.min(taper, 1.0 - strength * (1.0 - f));
      }
      final rem = total - cl.cum[i];
      if (endLen > 0 && rem < endLen) {
        final f = endFloor + (1.0 - endFloor) * _easeOutCubic(rem / endLen);
        taper = math.min(taper, 1.0 - strength * (1.0 - f));
      }
    }
    radii[i] = math.max(0.2, body[i] * taper);
  }
  return radii;
}

List<double> _radiiForStyle(
  _Centreline cl,
  double baseSizePx,
  bool hardware,
  PenStyle style,
) {
  switch (style) {
    case PenStyle.pen:
      return _penRadii(cl, baseSizePx, hardware);
    case PenStyle.ballpoint:
      final n = cl.n;
      if (n == 0) return const <double>[];
      final half = math.max(0.4, baseSizePx) / 2.0;
      final total = cl.cum.last;
      final taperLen = math.min(6.0, total * 0.16);
      return List<double>.generate(n, (i) {
        final p = cl.ps[i].clamp(0.05, 1.0);
        final pScale = 0.84 + p * 0.22;
        var taper = 1.0;
        if (taperLen > 0) {
          final s = cl.cum[i];
          final e = total - s;
          if (s < taperLen) taper = math.min(taper, 0.78 + 0.22 * (s / taperLen));
          if (e < taperLen) taper = math.min(taper, 0.72 + 0.28 * (e / taperLen));
        }
        return math.max(0.25, half * pScale * taper);
      });
    case PenStyle.pencil:
      final n = cl.n;
      if (n == 0) return const <double>[];
      final half = math.max(0.4, baseSizePx) / 2.0;
      return List<double>.generate(n, (i) {
        final p = cl.ps[i].clamp(0.04, 1.0);
        final tiltMag = cl.tilts[i].clamp(0.0, 1.0);
        final pressureScale = 0.45 + p * 0.70;
        final tiltMult = 1.0 + tiltMag * 1.4;
        return math.max(0.35, half * pressureScale * tiltMult);
      });
    case PenStyle.fountain:
      final n = cl.n;
      if (n == 0) return const <double>[];
      final half = math.max(0.4, baseSizePx) / 2.0;
      final total = cl.cum.last;
      final taperLen = math.min(10.0, total * 0.24);
      const nibAngle = 35.0 * math.pi / 180.0;
      return List<double>.generate(n, (i) {
        final p = cl.ps[i].clamp(0.04, 1.0);
        double dirMod = 1.0;
        if (n >= 2) {
          final a = math.max(0, i - 1);
          final b = math.min(n - 1, i + 1);
          final dx = cl.xs[b] - cl.xs[a];
          final dy = cl.ys[b] - cl.ys[a];
          if (_hypot(dx, dy) > 1e-4) {
            final theta = math.atan2(dy, dx);
            dirMod = 0.62 + 0.62 * math.sin(theta - nibAngle).abs();
          }
        }
        var taper = 1.0;
        if (taperLen > 0) {
          final s = cl.cum[i];
          final e = total - s;
          if (s < taperLen) taper = math.min(taper, 0.48 + 0.52 * (s / taperLen));
          if (e < taperLen) taper = math.min(taper, 0.36 + 0.64 * (e / taperLen));
        }
        final pressureScale = 0.44 + math.pow(p, 0.78) * 0.88;
        return math.max(0.28, half * pressureScale * dirMod * taper);
      });
    case PenStyle.brush:
      final n = cl.n;
      if (n == 0) return const <double>[];
      final half = math.max(0.4, baseSizePx) / 2.0;
      final total = cl.cum.last;
      final taperLen = math.min(14.0, total * 0.28);
      return List<double>.generate(n, (i) {
        final p = cl.ps[i].clamp(0.04, 1.0);
        var taper = 1.0;
        if (taperLen > 0) {
          final s = cl.cum[i];
          final e = total - s;
          if (s < taperLen) {
            taper = math.min(taper, 0.38 + 0.62 * _easeOutCubic(s / taperLen));
          }
          if (e < taperLen) {
            taper = math.min(taper, 0.24 + 0.76 * _easeOutCubic(e / taperLen));
          }
        }
        final pressureScale = 0.36 + math.pow(p, 0.75) * 1.38;
        return math.max(0.32, half * pressureScale * taper);
      });
  }
}

int _locate(List<double> cum, int lo, int hi, double s, int hint) {
  var k = hint.clamp(lo, hi - 1);
  while (k > lo && cum[k] > s) {
    k--;
  }
  while (k < hi - 1 && cum[k + 1] < s) {
    k++;
  }
  return k;
}

final double _cosSplit = math.cos(65.0 * math.pi / 180.0);
const double _minTangentDot = 0.17;

List<bool> _computeSplitFlags(_Centreline cl, List<double> radii) {
  final n = cl.n;
  final flags = List<bool>.filled(n, false);
  if (n == 0) return flags;
  flags[0] = true;
  flags[n - 1] = true;
  if (n < 3) return flags;
  final total = cl.cum.last;
  final cosTurn = List<double>.filled(n, 1.0);
  final win = List<double>.filled(n, 1.0);

  for (var i = 1; i < n - 1; i++) {
    final w = math.max(1.2 * radii[i], 1.0);
    win[i] = w;
    final sb = math.max(0.0, cl.cum[i] - w);
    final sf = math.min(total, cl.cum[i] + w);
    final kb = _locate(cl.cum, 0, n - 1, sb, i - 1);
    final kf = _locate(cl.cum, 0, n - 1, sf, i);
    final segB = cl.cum[kb + 1] - cl.cum[kb];
    final tb = segB > 1e-12 ? (sb - cl.cum[kb]) / segB : 0.0;
    final bx = cl.xs[kb] + (cl.xs[kb + 1] - cl.xs[kb]) * tb;
    final by = cl.ys[kb] + (cl.ys[kb + 1] - cl.ys[kb]) * tb;
    final segF = cl.cum[kf + 1] - cl.cum[kf];
    final tf = segF > 1e-12 ? (sf - cl.cum[kf]) / segF : 0.0;
    final fx = cl.xs[kf] + (cl.xs[kf + 1] - cl.xs[kf]) * tf;
    final fy = cl.ys[kf] + (cl.ys[kf + 1] - cl.ys[kf]) * tf;
    final v1x = cl.xs[i] - bx;
    final v1y = cl.ys[i] - by;
    final v2x = fx - cl.xs[i];
    final v2y = fy - cl.ys[i];
    final l1 = _hypot(v1x, v1y);
    final l2 = _hypot(v2x, v2y);
    if (l1 > 1e-6 && l2 > 1e-6) {
      cosTurn[i] = (v1x * v2x + v1y * v2y) / (l1 * l2);
    }
  }

  for (var i = 1; i < n - 1; i++) {
    final c = cosTurn[i];
    if (c >= _cosSplit) continue;
    var isMax = true;
    for (var k = i - 1; k >= 1 && cl.cum[i] - cl.cum[k] < win[i]; k--) {
      if (cosTurn[k] < c) {
        isMax = false;
        break;
      }
    }
    if (isMax) {
      for (var k = i + 1; k < n - 1 && cl.cum[k] - cl.cum[i] < win[i]; k++) {
        if (cosTurn[k] <= c) {
          isMax = false;
          break;
        }
      }
    }
    if (isMax) flags[i] = true;
  }
  return flags;
}

bool _segmentFolds(
  _Centreline cl,
  List<double> radii,
  int k,
  double t0x,
  double t0y,
  double t1x,
  double t1y,
) {
  final ux = cl.xs[k + 1] - cl.xs[k];
  final uy = cl.ys[k + 1] - cl.ys[k];
  final len = _hypot(ux, uy);
  if (len < 1e-9) return false;
  final dx = ux / len;
  final dy = uy / len;
  if (t0x * dx + t0y * dy < _minTangentDot ||
      t1x * dx + t1y * dy < _minTangentDot) {
    return true;
  }
  final r0 = radii[k];
  final r1 = radii[k + 1];
  final lDot = (cl.xs[k + 1] - t1y * r1 - (cl.xs[k] - t0y * r0)) * dx +
      (cl.ys[k + 1] + t1x * r1 - (cl.ys[k] + t0x * r0)) * dy;
  final rDot = (cl.xs[k + 1] + t1y * r1 - (cl.xs[k] + t0y * r0)) * dx +
      (cl.ys[k + 1] - t1x * r1 - (cl.ys[k] - t0x * r0)) * dy;
  return lDot <= 0 || rDot <= 0;
}

/// Builds a cusp-safe, non-zero-filled [Path] for a pen stroke in pixel space.
Path buildPenInkPath(
  List<InkPoint> points,
  double baseSizeNorm,
  Size size, {
  PenStyle penStyle = PenStyle.pen,
}) {
  final path = Path()..fillType = PathFillType.nonZero;
  final finite = points.where(_isFinitePoint).toList(growable: false);
  if (finite.isEmpty) return path;

  final baseSizePx = math.max(0.6, baseSizeNorm * size.width);
  final minStepPx = penStyle == PenStyle.pen
      ? math.max(0.25, baseSizePx * 0.12)
      : math.max(0.18, baseSizePx * 0.08);
  final endLen = (2.5 * baseSizePx).clamp(2.0, 10.0);
  final cl = _buildCentrelinePx(
    finite,
    size,
    minStepPx,
    refineStepPx: 0.75,
    refineStartPx: (1.5 * baseSizePx).clamp(1.5, 6.0),
    refineEndPx: endLen,
  );

  if (cl.n == 0) return path;
  final hardware = strokeHasHardwarePressure(finite);
  final radii = _radiiForStyle(cl, baseSizePx, hardware, penStyle);
  if (cl.n == 1 || cl.cum.last < 0.25) {
    path.addOval(
      Rect.fromCircle(center: Offset(cl.xs[0], cl.ys[0]), radius: radii[0]),
    );
    return path;
  }

  final splitFlags = _computeSplitFlags(cl, radii);
  final splitIndices = <int>[];
  for (var i = 0; i < cl.n; i++) {
    if (splitFlags[i]) splitIndices.add(i);
  }

  for (var s = 0; s < splitIndices.length - 1; s++) {
    final a = splitIndices[s];
    final b = splitIndices[s + 1];
    if (b <= a) continue;
    final count = b - a + 1;
    final tx = List<double>.filled(count, 1.0);
    final ty = List<double>.filled(count, 0.0);

    final sa = cl.cum[a];
    final sb = cl.cum[b];
    for (var i = a; i <= b; i++) {
      final h = math.max(radii[i], 0.8);
      final s0 = math.max(sa, cl.cum[i] - h);
      final s1 = math.min(sb, cl.cum[i] + h);
      final k0 = _locate(cl.cum, a, b, s0, i - 1);
      final k1 = _locate(cl.cum, a, b, s1, i);
      final seg0 = cl.cum[k0 + 1] - cl.cum[k0];
      final t0 = seg0 > 1e-12 ? (s0 - cl.cum[k0]) / seg0 : 0.0;
      final seg1 = cl.cum[k1 + 1] - cl.cum[k1];
      final t1 = seg1 > 1e-12 ? (s1 - cl.cum[k1]) / seg1 : 0.0;
      var dx = (cl.xs[k1] + (cl.xs[k1 + 1] - cl.xs[k1]) * t1) -
          (cl.xs[k0] + (cl.xs[k0 + 1] - cl.xs[k0]) * t0);
      var dy = (cl.ys[k1] + (cl.ys[k1 + 1] - cl.ys[k1]) * t1) -
          (cl.ys[k0] + (cl.ys[k0 + 1] - cl.ys[k0]) * t0);
      var len = _hypot(dx, dy);
      if (len < 1e-9) {
        final j = i < b ? i : i - 1;
        dx = cl.xs[j + 1] - cl.xs[j];
        dy = cl.ys[j + 1] - cl.ys[j];
        len = _hypot(dx, dy);
      }
      final o = i - a;
      if (len >= 1e-12) {
        tx[o] = dx / len;
        ty[o] = dy / len;
      }
    }

    var start = a;
    while (start < b) {
      var end = start;
      while (end < b &&
          !_segmentFolds(
            cl,
            radii,
            end,
            tx[end - a],
            ty[end - a],
            tx[end + 1 - a],
            ty[end + 1 - a],
          )) {
        end++;
      }
      if (end == start) {
        path.addOval(
          Rect.fromCircle(
            center: Offset(cl.xs[start], cl.ys[start]),
            radius: radii[start],
          ),
        );
        start++;
        continue;
      }
      _traceRibbonPiece(path, cl, radii, a, start, end, tx, ty);
      start = end;
    }
  }

  return path;
}

void _traceRibbonPiece(
  Path path,
  _Centreline cl,
  List<double> radii,
  int baseIdx,
  int start,
  int end,
  List<double> tx,
  List<double> ty,
) {
  final m = end - start + 1;
  if (m < 2) return;
  final lx = List<double>.filled(m, 0.0);
  final ly = List<double>.filled(m, 0.0);
  final rx = List<double>.filled(m, 0.0);
  final ry = List<double>.filled(m, 0.0);

  for (var i = 0; i < m; i++) {
    final idx = start + i;
    final o = idx - baseIdx;
    final nx = -ty[o];
    final ny = tx[o];
    final r = radii[idx];
    lx[i] = cl.xs[idx] + nx * r;
    ly[i] = cl.ys[idx] + ny * r;
    rx[i] = cl.xs[idx] - nx * r;
    ry[i] = cl.ys[idx] - ny * r;
  }

  path.moveTo(lx[0], ly[0]);
  for (var i = 1; i < m - 1; i++) {
    path.quadraticBezierTo(
      lx[i],
      ly[i],
      (lx[i] + lx[i + 1]) * 0.5,
      (ly[i] + ly[i + 1]) * 0.5,
    );
  }
  path.lineTo(lx[m - 1], ly[m - 1]);

  final endR = radii[end];
  if (endR > 1e-3) {
    final a = math.atan2(ly[m - 1] - cl.ys[end], lx[m - 1] - cl.xs[end]);
    path.arcTo(
      Rect.fromCircle(center: Offset(cl.xs[end], cl.ys[end]), radius: endR),
      a,
      -math.pi,
      false,
    );
  } else {
    path.lineTo(rx[m - 1], ry[m - 1]);
  }

  for (var i = m - 2; i >= 1; i--) {
    path.quadraticBezierTo(
      rx[i],
      ry[i],
      (rx[i] + rx[i - 1]) * 0.5,
      (ry[i] + ry[i - 1]) * 0.5,
    );
  }
  path.lineTo(rx[0], ry[0]);

  final startR = radii[start];
  if (startR > 1e-3) {
    final a = math.atan2(ry[0] - cl.ys[start], rx[0] - cl.xs[start]);
    path.arcTo(
      Rect.fromCircle(center: Offset(cl.xs[start], cl.ys[start]), radius: startR),
      a,
      -math.pi,
      false,
    );
  }
  path.close();
}

class _CachedStrokePath {
  const _CachedStrokePath({
    required this.width,
    required this.height,
    required this.strokeWidth,
    required this.pointCount,
    required this.tool,
    required this.penStyle,
    required this.path,
  });

  final double width;
  final double height;
  final double strokeWidth;
  final int pointCount;
  final InkTool tool;
  final PenStyle penStyle;
  final Path path;
}

final Expando<_CachedStrokePath> _committedPathCache =
    Expando<_CachedStrokePath>('slopnotes_committed_ink_path');

/// Returns a cached [Path] for committed strokes, keyed by `stroke.points`
/// list identity plus canvas dimensions, point count, tool, and penStyle.
Path getOrBuildCommittedStrokePath(InkStroke stroke, Size size) {
  final pts = stroke.points;
  final hit = _committedPathCache[pts];
  if (hit != null &&
      hit.width == size.width &&
      hit.height == size.height &&
      hit.strokeWidth == stroke.width &&
      hit.pointCount == pts.length &&
      hit.tool == stroke.tool &&
      hit.penStyle == stroke.penStyle) {
    return hit.path;
  }

  final Path built;
  if (stroke.tool == InkTool.highlighter) {
    built = _buildHighlighterCenterlinePath(pts, stroke.width * size.width / 2, size);
  } else {
    built = buildPenInkPath(pts, stroke.width, size, penStyle: stroke.penStyle);
  }

  _committedPathCache[pts] = _CachedStrokePath(
    width: size.width,
    height: size.height,
    strokeWidth: stroke.width,
    pointCount: pts.length,
    tool: stroke.tool,
    penStyle: stroke.penStyle,
    path: built,
  );
  return built;
}

Path _buildHighlighterCenterlinePath(
  List<InkPoint> points,
  double halfWidthPx,
  Size size,
) {
  final stabilized = stabilizeHighlighterPoints(points, halfWidthPx, size);
  final path = Path();
  if (stabilized.isEmpty) return path;
  if (stabilized.length == 1) {
    path.addOval(
      Rect.fromCircle(center: stabilized.first, radius: math.max(2.0, halfWidthPx)),
    );
    return path;
  }
  path.moveTo(stabilized.first.dx, stabilized.first.dy);
  for (var i = 1; i < stabilized.length - 1; i++) {
    final p0 = stabilized[i];
    final p1 = stabilized[i + 1];
    path.quadraticBezierTo(
      p0.dx,
      p0.dy,
      (p0.dx + p1.dx) * 0.5,
      (p0.dy + p1.dy) * 0.5,
    );
  }
  path.lineTo(stabilized.last.dx, stabilized.last.dy);
  return path;
}
