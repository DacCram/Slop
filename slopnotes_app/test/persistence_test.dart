import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/services/document_store.dart';
import 'package:slopnotes_spike/services/ink_store.dart';

InkPoint point(double x, double y) {
  return InkPoint(x: x, y: y, pressure: 0.6, tilt: 0.1);
}

void main() {
  late Directory root;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('slopnotes_spike_test_');
  });

  tearDown(() async {
    if (await root.exists()) {
      await root.delete(recursive: true);
    }
  });

  group('DocumentStore', () {
    test('copies the PDF into the container and remembers it', () async {
      final store = DocumentStore(root);
      final bytes = Uint8List.fromList(List<int>.generate(256, (i) => i % 251));

      final stored = await store.importPdf(
        name: 'AC116 Lecture.pdf',
        bytes: bytes,
      );

      expect(stored.id, hasLength(16));
      expect(stored.name, 'AC116 Lecture.pdf');
      expect(await store.pdfFile(stored.id).readAsBytes(), bytes);

      final last = await store.loadLast();
      expect(last, isNotNull);
      expect(last!.id, stored.id);
      expect(last.name, 'AC116 Lecture.pdf');
      expect(last.pdfPath, store.pdfFile(stored.id).path);
    });

    test('reimporting the same bytes keeps the same document id', () async {
      final store = DocumentStore(root);
      final bytes = Uint8List.fromList(<int>[1, 2, 3, 4, 5]);

      final first = await store.importPdf(name: 'one.pdf', bytes: bytes);
      final second = await store.importPdf(name: 'two.pdf', bytes: bytes);

      expect(second.id, first.id);
      expect((await store.loadLast())!.name, 'two.pdf');
    });

    test('ignores a last pointer whose PDF is missing', () async {
      final store = DocumentStore(root);
      await store.root.create(recursive: true);
      await File('${store.root.path}/last.json').writeAsString(
        '{"id":"missing","name":"gone.pdf"}',
      );

      expect(await store.loadLast(), isNull);
    });

    test('ignores corrupt last pointer JSON', () async {
      final store = DocumentStore(root);
      await store.root.create(recursive: true);
      await File('${store.root.path}/last.json').writeAsString('{not json');

      expect(await store.loadLast(), isNull);
    });
  });

  group('InkStore', () {
    test('saves and reloads ink for a document', () async {
      final store = InkStore(root);
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      ink.appendPoint(point(0.2, 0.2));
      ink.endStroke();
      ink.beginStroke(pageIndex: 3, point: point(0.4, 0.5));
      ink.endStroke();

      await store.save('doc', ink.toJson());
      final loaded = await store.load('doc');

      expect(loaded.totalStrokeCount, 2);
      expect(loaded.strokeCountForPage(0), 1);
      expect(loaded.strokeCountForPage(3), 1);
      expect(loaded.strokesForPage(0).single.points, hasLength(2));
    });

    test('returns an empty document when no ink file exists', () async {
      final store = InkStore(root);

      final loaded = await store.load('never-inked');

      expect(loaded.totalStrokeCount, 0);
    });

    test('serializes concurrent saves so the newest snapshot wins', () async {
      final store = InkStore(root);
      final first = InkDocument();
      first.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      first.endStroke();

      final second = InkDocument();
      second.beginStroke(pageIndex: 0, point: point(0.1, 0.1));
      second.endStroke();
      second.beginStroke(pageIndex: 1, point: point(0.2, 0.2));
      second.endStroke();

      final a = store.save('doc', first.toJson());
      final b = store.save('doc', second.toJson());
      await Future.wait<void>(<Future<void>>[a, b]);

      final loaded = await store.load('doc');
      expect(loaded.totalStrokeCount, 2);
      expect(loaded.strokeCountForPage(1), 1);
    });

    test('load waits for a queued save', () async {
      final store = InkStore(root);
      final ink = InkDocument();
      ink.beginStroke(pageIndex: 0, point: point(0.3, 0.3));
      ink.endStroke();

      final pending = store.save('doc', ink.toJson());
      final loaded = await store.load('doc');

      expect(loaded.totalStrokeCount, 1);
      await pending;
    });

    test('reports corrupt ink instead of silently deleting it', () async {
      final store = InkStore(root);
      await store.root.create(recursive: true);
      await store.inkFile('doc').parent.create(recursive: true);
      await store.inkFile('doc').writeAsString('{"pages": nope');

      expect(
        () => store.load('doc'),
        throwsA(isA<InkStoreException>()),
      );
      expect(await store.inkFile('doc').exists(), isTrue);
    });
  });
}
