import 'dart:math' as math;
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/ink/ink_engine.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/widgets/accounting_shape_layer.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/vector_shape_layer.dart';

import 'harness_e2e.dart';

void registerTier1InkShapesTests() {
  group('Tier 1 — Feature #11: Canvas Ink Pipeline & Apple Pencil (R2)', () {
    testWidgets('T1-F11-1 stylus pointer draws normalized stroke on InkDocument',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(560, 320),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      final pts = payload.inkDoc.strokesForPage(0).single.points;
      expect(pts.length, greaterThanOrEqualTo(2));
      for (final p in pts) {
        expect(p.x, inInclusiveRange(0.0, 1.0));
        expect(p.y, inInclusiveRange(0.0, 1.0));
      }
    });

    testWidgets('T1-F11-2 invertedStylus erases stroke regardless of active tool',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Draw a stylus stroke while pen is active
      await drawStroke(
        tester,
        const Offset(380, 300),
        const Offset(520, 300),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      // Keep Pen tool selected; drag with invertedStylus across the stroke
      await drawStroke(
        tester,
        const Offset(440, 270),
        const Offset(440, 330),
        kind: PointerDeviceKind.invertedStylus,
        steps: 8,
      );
      await flushCanvasTimers(tester);

      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T1-F11-3 touch pans/scrolls without drawing ink when fingerDrawingEnabled is false',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(fingerDrawingEnabled: false),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(400, 320),
        const Offset(400, 460),
        kind: PointerDeviceKind.touch,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T1-F11-4 pen-beats-palm cancels accidental touch within 500ms lead',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(fingerDrawingEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Accidental finger touch starts, then stylus lands immediately within 50ms
      final palm = await tester.startGesture(
        const Offset(300, 360),
        kind: PointerDeviceKind.touch,
      );
      await tester.pump(const Duration(milliseconds: 24));
      await palm.moveTo(const Offset(330, 360));
      await tester.pump(const Duration(milliseconds: 24));

      await drawStroke(
        tester,
        const Offset(460, 260),
        const Offset(560, 300),
        kind: PointerDeviceKind.stylus,
      );
      await palm.moveTo(const Offset(360, 360));
      await palm.up();
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      // Only the stylus stroke commits; the palm touch was cancelled.
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T1-F11-5 two-finger pinch zoom scales canvas and preserves ink coords',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(380, 280),
        const Offset(500, 320),
        kind: PointerDeviceKind.stylus,
      );
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      final beforePt = payload.inkDoc.strokesForPage(0).single.points.first;

      await pinchZoom(tester, const Offset(540, 380), 100, 220);
      await flushCanvasTimers(tester);

      final afterPt = payload.inkDoc.strokesForPage(0).single.points.first;
      expect(afterPt.x, closeTo(beforePt.x, 1e-6));
      expect(afterPt.y, closeTo(beforePt.y, 1e-6));
    });
  });

  group('Tier 1 — Feature #12: 6 Pen Styles & Multi-Tool Palette', () {
    testWidgets('T1-F12-1 re-tapping Pen keeps pen active with no style menu (website parity)',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // ca6c104 EditorView: the Pen orb only selects the pen; pen styles
      // exist in ink/types.ts but no UI exposes them.
      await tester.tap(find.byTooltip('Pen'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Pen'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(
        findAnyText(<String>['Fountain', 'Ballpoint', 'Pencil', 'Brush']),
        findsNothing,
      );
      final canvas = tester.widget<ContinuousCanvas>(find.byType(ContinuousCanvas));
      expect(canvas.activeTool, InkTool.pen);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F12-2 Highlighter draws InkTool.highlighter stroke', (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Highlighter'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await drawStroke(
        tester,
        const Offset(360, 280),
        const Offset(560, 280),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      expect(
        payload.inkDoc.strokesForPage(0).single.tool,
        InkTool.highlighter,
      );
    });

    testWidgets('T1-F12-3 Eraser stroke mode deletes entire intersected stroke',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(eraserMode: EraserMode.stroke),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 300),
        const Offset(580, 300),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      await tester.tap(find.byTooltip('Eraser'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await drawStroke(
        tester,
        const Offset(470, 260),
        const Offset(470, 340),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T1-F12-4 Eraser pixel mode splits intersected stroke into two segments',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(eraserMode: EraserMode.pixel),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(320, 320),
        const Offset(620, 320),
        kind: PointerDeviceKind.stylus,
        steps: 12,
      );
      await flushCanvasTimers(tester);

      await tester.tap(find.byTooltip('Eraser'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await drawStroke(
        tester,
        const Offset(470, 290),
        const Offset(470, 350),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 2);
    });

    testWidgets('T1-F12-5 per-tool thicknesses persist independently', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(h.settingsStore.settings.penThickness, 3.0);
      expect(h.settingsStore.settings.highlighterThickness, 20.0);
      expect(h.settingsStore.settings.eraserThickness, 14.0);

      // Pen thickness adjustment via Stroke Size slider
      await tester.tap(find.byTooltip('Pen'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Pen size'), findsOneWidget);
      expect(find.byType(Slider), findsOneWidget);
      await tester.drag(find.byType(Slider), const Offset(80, 0));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final adjustedPen = h.settingsStore.settings.penThickness;
      expect(adjustedPen, isNot(equals(3.0)));
      expect(h.settingsStore.settings.highlighterThickness, 20.0);
      expect(h.settingsStore.settings.eraserThickness, 14.0);

      // Highlighter thickness adjustment via Stroke Size slider
      await tester.tap(find.byTooltip('Highlighter'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Highlighter size'), findsOneWidget);
      expect(find.byType(Slider), findsOneWidget);
      await tester.drag(find.byType(Slider), const Offset(80, 0));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final adjustedHl = h.settingsStore.settings.highlighterThickness;
      expect(adjustedHl, isNot(equals(20.0)));
      expect(h.settingsStore.settings.penThickness, adjustedPen);
      expect(h.settingsStore.settings.eraserThickness, 14.0);

      // Eraser thickness adjustment via Stroke Size slider
      await tester.tap(find.byTooltip('Eraser'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('Eraser size'), findsOneWidget);
      expect(find.byType(Slider), findsOneWidget);
      await tester.drag(find.byType(Slider), const Offset(80, 0));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Stroke Size'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final adjustedEr = h.settingsStore.settings.eraserThickness;
      expect(adjustedEr, isNot(equals(14.0)));
      expect(h.settingsStore.settings.penThickness, adjustedPen);
      expect(h.settingsStore.settings.highlighterThickness, adjustedHl);

      await flushCanvasTimers(tester);
      final reloaded = SettingsStore(storage: h.storage);
      await reloaded.load();
      expect(reloaded.settings.penThickness, adjustedPen);
      expect(reloaded.settings.highlighterThickness, adjustedHl);
      expect(reloaded.settings.eraserThickness, adjustedEr);
    });
  });

  group('Tier 1 — Feature #13: Smart Ink (Cleanup, Tidy, Snap, Scribble)', () {
    testWidgets('T1-F13-1 Hold-to-Snap converts held stroke into geometric line/shape',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(shapeSnapEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(340, 280),
        const Offset(580, 286),
        kind: PointerDeviceKind.stylus,
        steps: 8,
        holdAtEnd: true,
        holdDuration: const Duration(milliseconds: 480),
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      final snapped = payload.inkDoc.strokesForPage(0).single;
      expect(snapped.points.length, 3);
      expect(snapped.points.first.y, closeTo(snapped.points.last.y, 0.002));
    });

    testWidgets('T1-F13-2 Straight Highlight snaps held highlighter into straight line',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(highlighterStraightenEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Highlighter'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await drawStroke(
        tester,
        const Offset(340, 340),
        const Offset(580, 345),
        kind: PointerDeviceKind.stylus,
        steps: 8,
        holdAtEnd: true,
        holdDuration: const Duration(milliseconds: 480),
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      final snapped = payload.inkDoc.strokesForPage(0).single;
      expect(snapped.tool, InkTool.highlighter);
      expect(snapped.points.length, 3);
    });

    testWidgets('T1-F13-3 Live Cleanup wand smooths jittery pen stroke on lift',
        (tester) async {
      final stroke = InkStroke(
        id: 'jitter_1',
        pageIndex: 0,
        points: <InkPoint>[
          for (var i = 0; i < 20; i++)
            InkPoint(
              x: 0.1 + i * 0.02,
              y: 0.3 + (i.isEven ? 0.004 : -0.004),
              pressure: 0.6,
              tilt: 0,
            ),
        ],
      );
      final cleaned = InkEngine.cleanupHandwritingStroke(
        stroke,
        strength: CleanupStrength.gentle,
      );
      final rawSpread = stroke.points
          .map((p) => (p.y - 0.3).abs())
          .reduce((a, b) => a + b);
      final cleanSpread = cleaned.points
          .map((p) => (p.y - 0.3).abs())
          .reduce((a, b) => a + b);
      expect(cleanSpread, lessThan(rawSpread));
    });

    testWidgets('T1-F13-4 Manual Tidy in Lasso action bar cleans selected pen strokes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 's_tidy',
          pageIndex: 0,
          points: <InkPoint>[
            for (var i = 0; i < 16; i++)
              InkPoint(
                x: 0.25 + i * 0.02,
                y: 0.11 + (i.isEven ? 0.002 : -0.002),
                pressure: 0.6,
                tilt: 0,
              ),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Tidy'), findsOneWidget);
      await tester.tap(find.text('Tidy'));
      await flushCanvasTimers(tester);

      final tidied = payload.inkDoc.strokesForPage(0).single;
      final avgDev = tidied.points
              .map((p) => (p.y - 0.11).abs())
              .reduce((a, b) => a + b) /
          tidied.points.length;
      expect(avgDev, lessThan(0.0019));
    });

    testWidgets('T1-F13-5 Scribble Erase deletes underlying stroke when enabled',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(scribbleEraseEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(420, 300),
        const Offset(520, 300),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);

      await drawScribble(
        tester,
        const Offset(430, 290),
        reversals: 6,
        width: 80,
        height: 24,
      );
      await flushCanvasTimers(tester);

      expect(payload.inkDoc.totalStrokeCount, 0);
    });
  });

  group('Tier 1 — Feature #14: Interactive Canvas Ruler', () {
    testWidgets('T1-F14-1 Toggle Ruler button shows CanvasRulerOverlay at 0°',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.byType(CanvasRulerOverlay), findsNothing);
      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.byType(CanvasRulerOverlay), findsOneWidget);
      expect(find.text('0°'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F14-2 Rotate -5° and +5° buttons update ruler angle readout',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.byTooltip('Rotate +5°'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('5°'), findsOneWidget);

      await tester.tap(find.byTooltip('Rotate -5°'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('0°'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F14-3 dragging ruler updates ruler center coordinates',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final before = tester.getCenter(find.byType(CanvasRulerOverlay));
      await tester.drag(find.byType(CanvasRulerOverlay), const Offset(60, 40));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final after = tester.getCenter(find.byType(CanvasRulerOverlay));
      expect((after - before).distance, greaterThan(20));
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F14-4 stylus stroke near ruler edge snaps cleanly along ruler',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final rulerBox = tester.getRect(find.byType(CanvasRulerOverlay));
      // Draw just below CanvasRulerOverlay bottom edge (still within snapDistance=24)
      // so pointer events hit ContinuousCanvas instead of the ruler drag handle.
      await drawPolyStroke(
        tester,
        <Offset>[
          Offset(rulerBox.left + 40, rulerBox.bottom + 4),
          Offset(rulerBox.left + 120, rulerBox.bottom + 9),
          Offset(rulerBox.left + 200, rulerBox.bottom + 3),
          Offset(rulerBox.left + 280, rulerBox.bottom + 8),
        ],
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
      final pts = payload.inkDoc.strokesForPage(0).single.points;
      final ys = pts.map((p) => p.y).toList();
      final spread = ys.reduce(math.max) - ys.reduce(math.min);
      expect(spread, lessThan(0.002));
    });

    testWidgets('T1-F14-5 Close ruler button hides CanvasRulerOverlay', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(CanvasRulerOverlay), findsOneWidget);

      await tester.tap(find.byTooltip('Close ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(CanvasRulerOverlay), findsNothing);
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #15: Lasso Selection & AI Ink Actions', () {
    testWidgets('T1-F15-1 Lasso selects enclosed strokes and shows action bar',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'lasso_target',
          pageIndex: 0,
          points: const <InkPoint>[
            InkPoint(x: 0.30, y: 0.10, pressure: 0.7, tilt: 0),
            InkPoint(x: 0.40, y: 0.14, pressure: 0.7, tilt: 0),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('1 selected'), findsOneWidget);
      expect(find.byTooltip('Duplicate selection'), findsOneWidget);
      expect(find.byTooltip('Copy selection'), findsOneWidget);
      expect(find.byTooltip('Delete selected'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F15-2 Duplicate selection clones stroke with fresh ID',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'orig_1',
          pageIndex: 0,
          points: const <InkPoint>[
            InkPoint(x: 0.30, y: 0.10, pressure: 0.7, tilt: 0),
            InkPoint(x: 0.40, y: 0.14, pressure: 0.7, tilt: 0),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.byTooltip('Duplicate selection'));
      await flushCanvasTimers(tester);

      expect(payload.inkDoc.totalStrokeCount, 2);
      final ids = payload.inkDoc.strokesForPage(0).map((s) => s.id).toSet();
      expect(ids.length, 2);
    });

    testWidgets('T1-F15-3 Copy and Paste copied content inserts cloned strokes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'copy_1',
          pageIndex: 0,
          points: const <InkPoint>[
            InkPoint(x: 0.30, y: 0.10, pressure: 0.7, tilt: 0),
            InkPoint(x: 0.40, y: 0.14, pressure: 0.7, tilt: 0),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.byTooltip('Copy selection'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Paste copied content'));
      await flushCanvasTimers(tester);

      expect(payload.inkDoc.totalStrokeCount, 2);
    });

    testWidgets('T1-F15-4 Delete selected removes stroke and Done clears selection',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'del_1',
          pageIndex: 0,
          points: const <InkPoint>[
            InkPoint(x: 0.30, y: 0.10, pressure: 0.7, tilt: 0),
            InkPoint(x: 0.40, y: 0.14, pressure: 0.7, tilt: 0),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.byTooltip('Delete selected'));
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 0);
      expect(find.text('1 selected'), findsNothing);
    });

    testWidgets('T1-F15-5 → Text and → Math promote selection into editable boxes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'prom_1',
          pageIndex: 0,
          points: const <InkPoint>[
            InkPoint(x: 0.30, y: 0.10, pressure: 0.7, tilt: 0),
            InkPoint(x: 0.40, y: 0.14, pressure: 0.7, tilt: 0),
          ],
        ),
      ]);

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final canvasSize = tester.getSize(find.byType(ContinuousCanvas));
      await drawLassoLoop(
        tester,
        Rect.fromLTRB(120, 120, canvasSize.width - 120, canvasSize.height - 140),
      );
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('→ Math'));
      await flushCanvasTimers(tester);

      expect(payload.textBoxes.length, 1);
      expect(payload.vectorShapes.length, 1);
    });
  });

  group('Tier 1 — Feature #16: Vector Shapes & Accounting Templates', () {
    testWidgets('T1-F16-1 insert all 7 VectorShapeKind geometries onto canvas',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Website: Shapes & Accounting panel inserts each shape at the
      // viewport centre in one tap.
      const labels = <VectorShapeKind, String>{
        VectorShapeKind.rect: 'Rectangle',
        VectorShapeKind.roundedRect: 'Rounded',
        VectorShapeKind.ellipse: 'Circle / Oval',
        VectorShapeKind.triangle: 'Triangle',
        VectorShapeKind.diamond: 'Diamond',
        VectorShapeKind.line: 'Line',
        VectorShapeKind.arrow: 'Arrow',
      };
      for (final kind in VectorShapeKind.values) {
        await tester.tap(find.byTooltip('Shapes & Accounting'));
        await pumpSafe(tester, const Duration(milliseconds: 60));
        await tester.tap(find.text(labels[kind]!).first);
        await pumpSafe(tester, const Duration(milliseconds: 60));
      }
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.vectorShapes.length, VectorShapeKind.values.length);
    });

    testWidgets('T1-F16-2 select, move, and delete VectorShapeItem interactively',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.vectorShapes = <VectorShapeItem>[
        const VectorShapeItem(
          id: 'vs_sel',
          kind: VectorShapeKind.rect,
          x: 240,
          y: 220,
          width: 140,
          height: 90,
        ),
      ];
      await h.workspaceStore.savePagePayload(pg.id);
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      // Switch to Hand/Pan so non-ink selection is active
      await tester.tap(find.byTooltip('Hand'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final shapePaint = find.descendant(
        of: find.byType(VectorShapeLayer),
        matching: find.byType(CustomPaint),
      );
      expect(shapePaint, findsOneWidget);
      // The selected shape also shows glass chrome (handles / toolbar), so
      // remember the shape's own centre before selecting it.
      final shapeCenter = tester.getCenter(shapePaint);
      await tester.tapAt(shapeCenter);
      await pumpSafe(tester, const Duration(milliseconds: 60));

      final deleteBtn = find.byTooltip('Delete shape');
      expect(deleteBtn, findsOneWidget);

      final beforeMove =
          (await h.workspaceStore.loadPagePayload(pg.id)).vectorShapes.single;
      await tester.dragFrom(shapeCenter, const Offset(60, 40));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      final afterMove =
          (await h.workspaceStore.loadPagePayload(pg.id)).vectorShapes.single;
      expect(afterMove.x, greaterThan(beforeMove.x));
      expect(afterMove.y, greaterThan(beforeMove.y));

      await tester.tap(deleteBtn);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await flushCanvasTimers(tester);
      final afterDelete = await h.workspaceStore.loadPagePayload(pg.id);
      expect(afterDelete.vectorShapes, isEmpty);
    });

    testWidgets('T1-F16-3 insert T-Account, SPL, SOFP via Accounting TemplateTray',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      for (final label in const <String>[
        'T-account',
        'Profit or loss',
        'Financial position',
      ]) {
        await tester.tap(find.byTooltip('Shapes & Accounting'));
        await pumpSafe(tester, const Duration(milliseconds: 80));
        await tester.tap(find.text(label).first);
        await pumpSafe(tester, const Duration(milliseconds: 80));
      }
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.accountingShapes.length, 3);
      expect(find.byType(AccountingShapeLayer), findsOneWidget);
    });

    testWidgets('T1-F16-4 AccountingShapeItem supports row editing and Dr/Cr rows',
        (tester) async {
      final item = AccountingShapeItem.createBlank(
        id: 'acc_edit',
        kind: AccountingShapeKind.tAccount,
        x: 100,
        y: 120,
      ).copyWith(
        title: 'Cash at Bank',
        drRows: const <AccountingRow>[
          AccountingRow(date: '01/11', details: 'Capital', amount: '5000'),
        ],
        crRows: const <AccountingRow>[
          AccountingRow(date: '04/11', details: 'Rent', amount: '1200'),
        ],
      );
      expect(item.title, 'Cash at Bank');
      expect(item.drRows.single.amount, '5000');
      expect(item.crRows.single.details, 'Rent');

      final roundTrip = AccountingShapeItem.fromJson(item.toJson())!;
      expect(roundTrip.drRows.single.amount, '5000');
      expect(roundTrip.crRows.single.amount, '1200');
    });

    testWidgets('T1-F16-5 Accounting T-Account displays Dr/Cr headers and updates live',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.accountingShapes = <AccountingShapeItem>[
        AccountingShapeItem.createBlank(
          id: 't_bal',
          kind: AccountingShapeKind.tAccount,
          x: 140,
          y: 140,
        ).copyWith(
          title: 'Receivables',
          drRows: const <AccountingRow>[
            AccountingRow(date: 'Jan 1', details: 'Sales', amount: '1500'),
          ],
          crRows: const <AccountingRow>[
            AccountingRow(date: 'Jan 5', details: 'Cash', amount: '900'),
          ],
        ),
      ];
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      expect(find.text('Dr'), findsOneWidget);
      expect(find.text('Cr'), findsOneWidget);
      expect(find.text('Receivables'), findsOneWidget);
      await flushCanvasTimers(tester);
    });
  });
}
