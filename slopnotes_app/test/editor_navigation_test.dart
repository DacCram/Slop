import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/main.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/viewport_transform.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';

void main() {
  testWidgets(
    'Dashboard to Editor renders editor chrome and non-empty canvas within 1s',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final storage = MemoryPlatformStorage();
      final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
      final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
      final previews = PreviewStore(storage: storage);
      final todos = TodoStore(storage: storage)..seedInMemoryForTest();

      await tester.pumpWidget(
        SlopNotesApp(
          storageOverride: storage,
          settingsStoreOverride: settings,
          workspaceStoreOverride: ws,
          previewStoreOverride: previews,
          todoStoreOverride: todos,
        ),
      );
      await tester.pump();

      expect(find.text('Notebooks'), findsOneWidget);
      await tester.tap(find.text('Resume Page'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(find.text('Fit'), findsOneWidget);
      expect(find.byTooltip('Back to Dashboard'), findsOneWidget);

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      expect(canvasSize.width, greaterThan(400));
      expect(canvasSize.height, greaterThan(400));
    },
  );

  test('Invalid or offscreen PersistedViewport resets cleanly to fit', () {
    const offscreen = PersistedViewport(
      tx: -99999,
      ty: -99999,
      scale: 1.0,
      worldY: 0,
      updatedAtMs: 1,
    );
    final resetOffscreen = sanitizeViewportTransform(
      saved: offscreen,
      viewportSize: const Size(1024, 768),
      worldWidth: 1480,
      worldHeight: 2200,
      hasPrintouts: false,
    );
    expect(resetOffscreen.offset.dx, greaterThan(-500));
    expect(resetOffscreen.offset.dy, closeTo(76.0, 0.01));
    expect(resetOffscreen.scale, inInclusiveRange(0.45, 2.0));

    const nanViewport = PersistedViewport(
      tx: double.nan,
      ty: double.infinity,
      scale: 0,
      worldY: 0,
      updatedAtMs: 1,
    );
    expect(nanViewport.isValid, isFalse);
    final resetNan = sanitizeViewportTransform(
      saved: nanViewport,
      viewportSize: const Size(1024, 768),
      worldWidth: 1480,
      worldHeight: 2200,
      hasPrintouts: false,
    );
    expect(resetNan.offset.dx.isFinite, isTrue);
    expect(resetNan.offset.dy.isFinite, isTrue);
    expect(resetNan.scale.isFinite, isTrue);
  });

  testWidgets(
    'Payload failure shows Retry and Return Home, and Retry recovers',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      var shouldFail = true;
      final storage = MemoryPlatformStorage();
      final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
      final ws = WorkspaceStore(storage: storage)
        ..seedInMemoryForTest()
        ..payloadLoaderOverride = (String pageId) async {
          if (shouldFail) {
            throw StateError('Simulated payload corruption');
          }
          return PagePayload(
            inkDoc: InkDocument(),
            textBoxes: <TextBoxItem>[],
            vectorShapes: <VectorShapeItem>[],
            accountingShapes: <AccountingShapeItem>[],
            outline: <OutlineEntry>[],
          );
        };
      final previews = PreviewStore(storage: storage);
      final todos = TodoStore(storage: storage)..seedInMemoryForTest();

      await tester.pumpWidget(
        SlopNotesApp(
          storageOverride: storage,
          settingsStoreOverride: settings,
          workspaceStoreOverride: ws,
          previewStoreOverride: previews,
          todoStoreOverride: todos,
        ),
      );
      await tester.pump();
      await tester.tap(find.text('Resume Page'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.byTooltip('Back to Dashboard'), findsOneWidget);
      expect(find.text('Fit'), findsOneWidget);
      expect(find.text('Retry'), findsOneWidget);
      expect(find.text('Return Home'), findsOneWidget);

      shouldFail = false;
      await tester.tap(find.text('Retry'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('Retry'), findsNothing);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
    },
  );
}
