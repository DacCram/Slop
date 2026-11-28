import 'dart:io';

/// Writes a file through a same-directory temporary file so a crash cannot
/// leave a half-written ink document. Rename is atomic on iOS' filesystem.
Future<void> writeStringAtomic(File target, String contents) async {
  await target.parent.create(recursive: true);
  final temp = File(
    '${target.path}.tmp-${DateTime.now().microsecondsSinceEpoch}',
  );
  await temp.writeAsString(contents, flush: true);
  await _replace(temp, target);
}

Future<void> writeBytesAtomic(File target, List<int> bytes) async {
  await target.parent.create(recursive: true);
  final temp = File(
    '${target.path}.tmp-${DateTime.now().microsecondsSinceEpoch}',
  );
  await temp.writeAsBytes(bytes, flush: true);
  await _replace(temp, target);
}

Future<void> _replace(File temp, File target) async {
  try {
    await temp.rename(target.path);
  } on FileSystemException {
    // Windows does not replace an existing target with rename; iOS does. The
    // delete fallback keeps local test runs usable without changing the iOS
    // behaviour.
    if (await target.exists()) {
      await target.delete();
    }
    await temp.rename(target.path);
  }
}
