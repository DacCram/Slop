import 'dart:typed_data';

import 'file_reader_io.dart'
    if (dart.library.js_interop) 'file_reader_web.dart' as impl;

Future<Uint8List?> readLocalFileBytes(String path) =>
    impl.readLocalFileBytes(path);
