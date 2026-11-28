import 'package:flutter/foundation.dart';

enum SavePhase { idle, saving, saved, failed }

@immutable
class SaveState {
  const SaveState({required this.phase, this.at, this.message});

  const SaveState.idle() : this(phase: SavePhase.idle);

  const SaveState.saving() : this(phase: SavePhase.saving);

  const SaveState.saved(DateTime time)
    : this(phase: SavePhase.saved, at: time);

  const SaveState.failed(String message)
    : this(phase: SavePhase.failed, message: message);

  final SavePhase phase;
  final DateTime? at;
  final String? message;
}
