import 'dart:math' as math;

/// Hybrid Logical Clock matching `src/lib/sync-core/hlc.ts` (`<millis_hex_12>:<counter_hex_4>:<nodeId>`).
class HlcTimestamp {
  const HlcTimestamp({
    required this.millis,
    required this.counter,
    required this.nodeId,
  });

  final int millis;
  final int counter;
  final String nodeId;

  String format() {
    final m = millis.toRadixString(16).padLeft(12, '0');
    final c = counter.toRadixString(16).padLeft(4, '0');
    return '$m:$c:$nodeId';
  }

  static HlcTimestamp? tryParse(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    final parts = raw.split(':');
    if (parts.length < 3) return null;
    final millis = int.tryParse(parts[0], radix: 16);
    final counter = int.tryParse(parts[1], radix: 16);
    final nodeId = parts.sublist(2).join(':');
    if (millis == null || counter == null || nodeId.isEmpty) return null;
    return HlcTimestamp(millis: millis, counter: counter, nodeId: nodeId);
  }

  static int compareStrings(String a, String b) => a.compareTo(b);
}

class HlcClock {
  HlcClock({required String nodeId, int? millis, int counter = 0})
      : _current = HlcTimestamp(
          millis: millis ?? DateTime.now().millisecondsSinceEpoch,
          counter: counter,
          nodeId: nodeId,
        );

  static const int _maxCounter = 0xffff;
  static const int _maxDriftMs = 24 * 60 * 60 * 1000;

  HlcTimestamp _current;

  HlcTimestamp get current => _current;

  String tick([int? wallTimeMs]) {
    final wall = wallTimeMs ?? DateTime.now().millisecondsSinceEpoch;
    if (wall > _current.millis) {
      _current = HlcTimestamp(
        millis: wall,
        counter: 0,
        nodeId: _current.nodeId,
      );
    } else {
      final nextCounter = _current.counter + 1;
      if (nextCounter <= _maxCounter) {
        _current = HlcTimestamp(
          millis: _current.millis,
          counter: nextCounter,
          nodeId: _current.nodeId,
        );
      } else {
        _current = HlcTimestamp(
          millis: _current.millis + 1,
          counter: 0,
          nodeId: _current.nodeId,
        );
      }
    }
    return _current.format();
  }

  String receive(String remoteRaw, [int? wallTimeMs]) {
    final remote = HlcTimestamp.tryParse(remoteRaw);
    if (remote == null) return tick(wallTimeMs);
    final wall = wallTimeMs ?? DateTime.now().millisecondsSinceEpoch;
    if (remote.millis - wall > _maxDriftMs) {
      return tick(wall);
    }
    final nextMillis = math.max(_current.millis, math.max(remote.millis, wall));
    int nextCounter;
    if (nextMillis == _current.millis && nextMillis == remote.millis) {
      nextCounter = math.max(_current.counter, remote.counter) + 1;
    } else if (nextMillis == _current.millis) {
      nextCounter = _current.counter + 1;
    } else if (nextMillis == remote.millis) {
      nextCounter = remote.counter + 1;
    } else {
      nextCounter = 0;
    }
    if (nextCounter > _maxCounter) {
      _current = HlcTimestamp(
        millis: nextMillis + 1,
        counter: 0,
        nodeId: _current.nodeId,
      );
    } else {
      _current = HlcTimestamp(
        millis: nextMillis,
        counter: nextCounter,
        nodeId: _current.nodeId,
      );
    }
    return _current.format();
  }
}
