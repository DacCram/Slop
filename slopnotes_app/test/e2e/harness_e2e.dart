import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show Brightness, PointerDeviceKind;

import 'package:archive/archive.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/main.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/sync/migration_service.dart';
import 'package:slopnotes_spike/sync/sync_engine.dart';

enum E2EViewport {
  desktop(Size(1280, 800)),
  tabletLandscape(Size(1024, 768)),
  tabletPortrait(Size(768, 1024)),
  phone(Size(390, 844)),
  phoneBoundary480(Size(480, 800)),
  desktopBoundary481(Size(481, 800));

  const E2EViewport(this.size);
  final Size size;
}

void setE2EViewport(WidgetTester tester, E2EViewport preset) {
  setCustomE2EViewport(tester, preset.size);
}

void setCustomE2EViewport(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

class E2EAppHarness {
  E2EAppHarness._({
    required this.storage,
    required this.settingsStore,
    required this.workspaceStore,
    required this.previewStore,
    required this.todoStore,
    required this.syncEngine,
    required this.httpClient,
  });

  final MemoryPlatformStorage storage;
  final SettingsStore settingsStore;
  final WorkspaceStore workspaceStore;
  final PreviewStore previewStore;
  final TodoStore todoStore;
  final SyncEngine syncEngine;
  final MockClient httpClient;
  bool _disposed = false;

  static Future<E2EAppHarness> create({
    bool skipFirstRunMigration = true,
    bool seedStarterWorkspace = true,
    SlopSettings? initialSettings,
    List<SlopTodoItem> initialTodos = const <SlopTodoItem>[],
    String? notesAuthToken,
    String? geminiApiKey,
    String? slopcardsToken,
    String? openPageId,
    Future<http.Response> Function(http.Request request)? httpHandler,
  }) async {
    final storage = MemoryPlatformStorage();
    if (skipFirstRunMigration) {
      await storage.writeString(
        'migration_setup_done.json',
        jsonEncode(<String, Object?>{'done': true}),
      );
    }

    final settingsStore = SettingsStore(storage: storage)
      ..seedInMemoryForTest(initialSettings);
    if (notesAuthToken != null ||
        geminiApiKey != null ||
        slopcardsToken != null) {
      await settingsStore.updateSecrets(
        notesAuthToken: notesAuthToken,
        geminiApiKey: geminiApiKey,
        slopcardsToken: slopcardsToken,
      );
    }

    final workspaceStore = WorkspaceStore(storage: storage);
    if (seedStarterWorkspace) {
      workspaceStore.seedInMemoryForTest();
    }

    final previewStore = PreviewStore(storage: storage);
    final todoStore = TodoStore(storage: storage)
      ..seedInMemoryForTest(initialTodos);

    if (openPageId != null) {
      await storage.writeString(
        'last_route.json',
        jsonEncode(<String, Object?>{
          'route': 'editor',
          'libraryTab': 'all',
          'pageId': openPageId,
        }),
      );
    }

    final mockClient = MockClient(
      httpHandler ??
          (http.Request req) async => http.Response(
                jsonEncode(<String, Object?>{'ok': true}),
                200,
                headers: const <String, String>{
                  'content-type': 'application/json',
                },
              ),
    );

    final syncEngine = SyncEngine(
      workspace: workspaceStore,
      settingsStore: settingsStore,
      httpClient: mockClient,
      debounceDuration: const Duration(milliseconds: 50),
      maxWaitDuration: const Duration(milliseconds: 200),
    );
    workspaceStore.onLocalMutation = syncEngine.markDirty;

    final harness = E2EAppHarness._(
      storage: storage,
      settingsStore: settingsStore,
      workspaceStore: workspaceStore,
      previewStore: previewStore,
      todoStore: todoStore,
      syncEngine: syncEngine,
      httpClient: mockClient,
    );
    addTearDown(harness.dispose);
    return harness;
  }

  Future<void> mount(
    WidgetTester tester, {
    E2EViewport viewport = E2EViewport.desktop,
    Brightness platformBrightness = Brightness.light,
  }) async {
    setE2EViewport(tester, viewport);
    tester.platformDispatcher.platformBrightnessTestValue = platformBrightness;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await tester.pumpWidget(
      SlopNotesApp(
        storageOverride: storage,
        settingsStoreOverride: settingsStore,
        workspaceStoreOverride: workspaceStore,
        previewStoreOverride: previewStore,
        todoStoreOverride: todoStore,
        syncEngineOverride: syncEngine,
      ),
    );
    addTearDown(() async {
      while (tester.takeException() != null) {}
      final oldElements = <Element>[];
      void collectPostOrder(Element el) {
        el.visitChildren(collectPostOrder);
        oldElements.add(el);
      }

      final rootEl = tester.binding.rootElement;
      if (rootEl != null) {
        collectPostOrder(rootEl);
      }

      await tester.pumpWidget(SizedBox.shrink(key: UniqueKey()));
      while (tester.takeException() != null) {}
      tester.binding.buildOwner?.finalizeTree();
      while (tester.takeException() != null) {}

      for (final el in oldElements) {
        if (el.mounted && !el.debugIsDefunct && !el.debugIsActive) {
          try {
            el.unmount();
          } catch (_) {}
        }
      }
      while (tester.takeException() != null) {}

      await tester.pumpWidget(SizedBox.expand(key: UniqueKey()));
      while (tester.takeException() != null) {}
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 200));
        while (tester.takeException() != null) {}
      }
    });
    await pumpSafe(tester, const Duration(milliseconds: 60));
  }

  Future<void> openEditorFromDashboard(WidgetTester tester) async {
    final resume = find.text('Resume Page');
    if (resume.evaluate().isNotEmpty) {
      await tester.tap(resume.first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
    }
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    syncEngine.dispose();
    httpClient.close();
  }
}

Future<void> pumpSafe(
  WidgetTester tester, [
  Duration total = const Duration(milliseconds: 100),
]) async {
  const step = Duration(milliseconds: 50);
  var remaining = total;
  await tester.pump();
  final firstEx = tester.takeException();
  if (firstEx != null) {
    throw firstEx;
  }
  while (remaining > Duration.zero) {
    final slice = remaining > step ? step : remaining;
    await tester.pump(slice);
    final ex = tester.takeException();
    if (ex != null) {
      throw ex;
    }
    remaining -= slice;
  }
}

Future<void> flushCanvasTimers(WidgetTester tester) async {
  await tester.pump(const Duration(milliseconds: 700));
  await tester.pump(const Duration(milliseconds: 250));
}

Finder findAnyText(List<String> candidates) {
  for (final label in candidates) {
    final f = find.text(label);
    if (f.evaluate().isNotEmpty) return f;
  }
  return find.text(candidates.first);
}

Finder findTextOrTooltip(String label, String tooltip) {
  final byText = find.text(label);
  if (byText.evaluate().isNotEmpty) return byText;
  final byTip = find.byTooltip(tooltip);
  if (byTip.evaluate().isNotEmpty) return byTip;
  return find.bySemanticsLabel(label);
}

Future<void> ensureAndTap(WidgetTester tester, Finder finder) async {
  final el = finder.evaluate().first;
  if (Scrollable.maybeOf(el) != null) {
    await Scrollable.ensureVisible(el, alignment: 0.5);
  } else {
    await tester.ensureVisible(finder);
  }
  await tester.pump();
  await tester.tap(finder);
}

Future<bool> tapFirstPresent(
  WidgetTester tester,
  List<Finder> candidates,
) async {
  for (final finder in candidates) {
    if (finder.evaluate().isNotEmpty) {
      await tester.ensureVisible(finder.first);
      await tester.pump();
      await tester.tap(finder.first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      return true;
    }
  }
  return false;
}

Future<void> drawStroke(
  WidgetTester tester,
  Offset from,
  Offset to, {
  PointerDeviceKind kind = PointerDeviceKind.stylus,
  int steps = 6,
  Duration stepDelay = const Duration(milliseconds: 16),
  double pressure = 0.7,
  double tilt = 0.1,
  bool holdAtEnd = false,
  Duration holdDuration = const Duration(milliseconds: 450),
}) async {
  final gesture = await tester.startGesture(from, kind: kind);
  await tester.pump(stepDelay);
  for (var i = 1; i <= steps; i++) {
    final t = i / steps;
    final pos = Offset.lerp(from, to, t)!;
    await gesture.moveTo(pos, timeStamp: stepDelay * i);
    await tester.pump(stepDelay);
  }
  if (holdAtEnd) {
    await tester.pump(holdDuration);
  }
  await gesture.up();
  await tester.pump(const Duration(milliseconds: 30));
}

Future<void> drawPolyStroke(
  WidgetTester tester,
  List<Offset> points, {
  PointerDeviceKind kind = PointerDeviceKind.stylus,
  Duration stepDelay = const Duration(milliseconds: 16),
  bool holdAtEnd = false,
  Duration holdDuration = const Duration(milliseconds: 450),
}) async {
  if (points.isEmpty) return;
  final gesture = await tester.startGesture(points.first, kind: kind);
  await tester.pump(stepDelay);
  for (var i = 1; i < points.length; i++) {
    await gesture.moveTo(points[i], timeStamp: stepDelay * i);
    await tester.pump(stepDelay);
  }
  if (holdAtEnd) {
    await tester.pump(holdDuration);
  }
  await gesture.up();
  await tester.pump(const Duration(milliseconds: 30));
}

Future<void> drawScribble(
  WidgetTester tester,
  Offset origin, {
  PointerDeviceKind kind = PointerDeviceKind.stylus,
  int reversals = 6,
  double width = 80.0,
  double height = 22.0,
}) async {
  final vertices = <Offset>[];
  for (var i = 0; i <= reversals; i++) {
    final dx = i.isEven ? 0.0 : width;
    final dy = (i / reversals) * height;
    vertices.add(origin + Offset(dx, dy));
  }
  // Subdivide each leg so the stroke smoother records >= 12 points for
  // InkEngine.detectScribbleToErase while preserving all X reversals.
  final pts = <Offset>[vertices.first];
  for (var i = 1; i < vertices.length; i++) {
    final prev = vertices[i - 1];
    final next = vertices[i];
    for (var s = 1; s <= 4; s++) {
      pts.add(Offset.lerp(prev, next, s / 4)!);
    }
  }
  await drawPolyStroke(
    tester,
    pts,
    kind: kind,
    stepDelay: const Duration(milliseconds: 12),
  );
}

Future<void> drawLassoLoop(
  WidgetTester tester,
  Rect bounds, {
  PointerDeviceKind kind = PointerDeviceKind.stylus,
}) async {
  await drawPolyStroke(
    tester,
    <Offset>[
      bounds.topLeft,
      bounds.topRight,
      bounds.bottomRight,
      bounds.bottomLeft,
      bounds.topLeft + const Offset(2, 2),
    ],
    kind: kind,
  );
}

Future<void> pinchZoom(
  WidgetTester tester,
  Offset center,
  double startDist,
  double endDist, {
  int steps = 6,
}) async {
  final halfStart = startDist / 2;
  final halfEnd = endDist / 2;
  final g1 = await tester.startGesture(
    center - Offset(halfStart, 0),
    kind: PointerDeviceKind.touch,
  );
  final g2 = await tester.startGesture(
    center + Offset(halfStart, 0),
    kind: PointerDeviceKind.touch,
  );
  await tester.pump(const Duration(milliseconds: 16));
  for (var i = 1; i <= steps; i++) {
    final half = halfStart + (halfEnd - halfStart) * (i / steps);
    await g1.moveTo(center - Offset(half, 0));
    await g2.moveTo(center + Offset(half, 0));
    await tester.pump(const Duration(milliseconds: 16));
  }
  await g1.up();
  await g2.up();
  await tester.pump(const Duration(milliseconds: 50));
}

Uint8List buildMinimalPdfBytes({int pageCount = 1}) {
  final kids = List<String>.generate(pageCount, (i) => '${i + 3} 0 R').join(' ');
  final buf = StringBuffer()
    ..writeln('%PDF-1.4')
    ..writeln('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj')
    ..writeln(
      '2 0 obj << /Type /Pages /Kids [$kids] /Count $pageCount >> endobj',
    );
  for (var i = 0; i < pageCount; i++) {
    final objNum = i + 3;
    buf.writeln(
      '$objNum 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >> endobj',
    );
  }
  buf
    ..writeln('trailer << /Size ${pageCount + 3} /Root 1 0 R >>')
    ..writeln('%%EOF');
  return Uint8List.fromList(utf8.encode(buf.toString()));
}

Uint8List _zipOf(Map<String, String> files) {
  final archive = Archive();
  files.forEach((name, content) {
    final bytes = utf8.encode(content);
    archive.addFile(ArchiveFile(name, bytes.length, bytes));
  });
  return Uint8List.fromList(ZipEncoder().encode(archive));
}

Uint8List buildSyntheticPptxBytes({
  String title = 'Lecture Slide 1',
  int slideCount = 2,
}) {
  final files = <String, String>{
    'ppt/presentation.xml':
        '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
  };
  for (var i = 1; i <= slideCount; i++) {
    files['ppt/slides/slide$i.xml'] =
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>$title - Slide $i</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>';
  }
  return _zipOf(files);
}

Uint8List buildSyntheticDocxBytes({
  String heading = 'Week 10 Lecture',
  String body = 'Accounting ledger overview',
}) {
  return _zipOf(<String, String>{
    'word/document.xml':
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>$heading</w:t></w:r></w:p><w:p><w:r><w:t>$body</w:t></w:r></w:p></w:body></w:document>',
  });
}

Uint8List buildSyntheticXlsxBytes({
  String sheetName = 'Trial Balance',
  String cellText = 'Revenue',
}) {
  return _zipOf(<String, String>{
    'xl/workbook.xml':
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="$sheetName" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/sharedStrings.xml':
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>$cellText</t></si></sst>',
    'xl/worksheets/sheet1.xml':
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
  });
}

String buildWebBackupSnapshotJson({
  List<Map<String, Object?>> notebooks = const <Map<String, Object?>>[],
  List<Map<String, Object?>> sections = const <Map<String, Object?>>[],
  List<Map<String, Object?>> pages = const <Map<String, Object?>>[],
  List<Map<String, Object?>> templates = const <Map<String, Object?>>[],
  Map<String, Object?> stats = const <String, Object?>{},
  String? checksumOverride,
}) {
  final state = <String, Object?>{
    'notebooks': notebooks,
    'sections': sections,
    'pages': pages,
    'templates': templates,
    'stats': stats,
  };
  final checksum =
      checksumOverride ?? MigrationService.computeWebChecksum(jsonEncode(state));
  return jsonEncode(<String, Object?>{
    'app': 'slopnotes',
    'version': 1,
    'id': 'snap_e2e_1',
    'createdAt': 1764300000000,
    'notebookCount': notebooks.length,
    'pageCount': pages.length,
    'checksum': checksum,
    'state': state,
  });
}

/// Website `hashSectionPassword`: plain SHA-256 hex (stored on the section).
String computeWebsitePasswordHash(String code) =>
    sha256.convert(utf8.encode(code)).toString();

String computeSectionLockHash(String code) =>
    sha256.convert(utf8.encode('slopnotes-lock:$code')).toString();
