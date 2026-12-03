import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/gestures.dart' show kSecondaryMouseButton;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/ink/ink_engine.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/viewport_transform.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/accounting_shape_layer.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';

import 'harness_e2e.dart';

void registerTier2InkShapesTests() {
  group('Tier 2 — Feature #11 Edge/Boundary: Canvas Ink Pipeline & Apple Pencil', () {
    testWidgets('T2-F11-1 post-pen touch within 400ms grace period is rejected as palm',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(fingerDrawingEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(360, 260),
        const Offset(460, 260),
        kind: PointerDeviceKind.stylus,
      );
      // Immediate touch right after pen lift (<400ms wall-clock grace)
      await drawStroke(
        tester,
        const Offset(360, 340),
        const Offset(460, 340),
        kind: PointerDeviceKind.touch,
        steps: 4,
        stepDelay: const Duration(milliseconds: 5),
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F11-2 secondary mouse button does not draw ink stroke',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final g = await tester.startGesture(
        const Offset(400, 300),
        kind: PointerDeviceKind.mouse,
        buttons: kSecondaryMouseButton,
      );
      await g.moveTo(const Offset(520, 300));
      await tester.pump(const Duration(milliseconds: 16));
      await g.up();
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T2-F11-3 sanitizeViewportTransform resets NaN/Infinity/offscreen viewports',
        (tester) async {
      const corrupt = PersistedViewport(
        tx: double.nan,
        ty: double.infinity,
        scale: -2.0,
        worldY: 0,
        updatedAtMs: 1,
      );
      expect(corrupt.isValid, isFalse);
      final clean = sanitizeViewportTransform(
        saved: corrupt,
        viewportSize: const Size(1280, 800),
        worldWidth: 1480,
        worldHeight: 2200,
        hasPrintouts: false,
      );
      expect(clean.scale.isFinite, isTrue);
      expect(clean.offset.dx.isFinite, isTrue);
      expect(clean.offset.dy.isFinite, isTrue);
    });

    testWidgets('T2-F11-4 1-point stylus tap finishes cleanly without exception',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      final g = await tester.startGesture(
        const Offset(450, 320),
        kind: PointerDeviceKind.stylus,
      );
      await tester.pump(const Duration(milliseconds: 16));
      await g.up();
      await flushCanvasTimers(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('T2-F11-5 multi-page printout maps stylus strokes to exact slice pageIndex',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_multi',
              kind: PrintoutKind.pdf,
              fileName: 'multi.pdf',
              storedPath: 'documents/multi.pdf',
              sha256: 'm1',
              pageCount: 3,
              pageSizes: <PageSizeEntry>[
                PageSizeEntry(widthPt: 595, heightPt: 842),
                PageSizeEntry(widthPt: 595, heightPt: 842),
                PageSizeEntry(widthPt: 595, heightPt: 842),
              ],
            ),
          ],
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(460, 260),
        const Offset(560, 260),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.strokesForPage(0), hasLength(1));
    });
  });

  group('Tier 2 — Feature #12 Edge/Boundary: Pen Styles & Multi-Tool Palette', () {
    testWidgets('T2-F12-1 switching pen and highlighter preserves independent colors and widths',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(
          penColorHex: '#1E40AF',
          penThickness: 4.5,
          highlighterColorHex: '#FDE047',
          highlighterThickness: 24.0,
        ),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Highlighter'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Pen'));
      await flushCanvasTimers(tester);

      expect(h.settingsStore.settings.penColorHex, '#1E40AF');
      expect(h.settingsStore.settings.penThickness, 4.5);
      expect(h.settingsStore.settings.highlighterColorHex, '#FDE047');
      expect(h.settingsStore.settings.highlighterThickness, 24.0);
    });

    testWidgets('T2-F12-2 pixel eraser on empty space produces 0 changes and no undo entry',
        (tester) async {
      final doc = InkDocument();
      final changed = doc.eraseSegment(
        pageIndex: 0,
        from: const Offset(0.1, 0.1),
        to: const Offset(0.4, 0.4),
        radius: 0.03,
        pixelMode: true,
      );
      expect(changed, 0);
      expect(doc.canUndo, isFalse);
    });

    testWidgets('T2-F12-3 InkTool.text ignores touch tap per Apple Pencil / finger separation',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Text'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      final g = await tester.startGesture(
        const Offset(450, 320),
        kind: PointerDeviceKind.touch,
      );
      await tester.pump(const Duration(milliseconds: 16));
      await g.up();
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.textBoxes, isEmpty);
    });

    testWidgets('T2-F12-4 thickness bounds clamp cleanly on deserialization',
        (tester) async {
      final low = SlopSettings.fromJson(<String, Object?>{
        'penThickness': 0.0,
        'highlighterThickness': 1.0,
        'eraserThickness': 0.5,
      });
      expect(low.penThickness, 1.0);
      expect(low.highlighterThickness, 8.0);
      expect(low.eraserThickness, 6.0);
    });

    testWidgets('T2-F12-5 Obsidian paper renders dark background and auto-inverts black strokes',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(paperTone: PaperTone.obsidian),
      );
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawStroke(
        tester,
        const Offset(380, 280),
        const Offset(520, 280),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).last);
      expect(scaffold.backgroundColor, isNotNull);
      expect(relativeLuminance(scaffold.backgroundColor!), lessThan(0.08));
      expect(
        resolveStrokeRenderColor(
          const Color(0xFF000000),
          isHighlighter: false,
          darkPaper: true,
        ),
        const Color(0xFFFFFFFF),
      );
      expect(h.workspaceStore.pageById(pg.id)?.paperTone, PaperTone.obsidian);
      expect(tester.takeException(), isNull);
    });
  });

  group('Tier 2 — Feature #13 Edge/Boundary: Smart Ink', () {
    testWidgets('T2-F13-1 Straight Highlight never snaps closed loop into rect or ellipse',
        (tester) async {
      final loop = InkStroke(
        id: 'hl_loop',
        pageIndex: 0,
        tool: InkTool.highlighter,
        points: const <InkPoint>[
          InkPoint(x: 0.2, y: 0.2, pressure: 0.5, tilt: 0),
          InkPoint(x: 0.4, y: 0.2, pressure: 0.5, tilt: 0),
          InkPoint(x: 0.4, y: 0.4, pressure: 0.5, tilt: 0),
          InkPoint(x: 0.2, y: 0.4, pressure: 0.5, tilt: 0),
          InkPoint(x: 0.2, y: 0.21, pressure: 0.5, tilt: 0),
        ],
      );
      expect(InkEngine.detectAndSnapShape(loop, lineOnly: true), isNull);
    });

    testWidgets('T2-F13-2 Tidy leaves highlighter untouched and preserves >=55 deg sharp corners',
        (tester) async {
      final cornerPen = InkStroke(
        id: 'corner_1',
        pageIndex: 0,
        tool: InkTool.pen,
        points: <InkPoint>[
          for (var i = 0; i <= 6; i++)
            InkPoint(x: 0.1 + i * 0.02, y: 0.2, pressure: 0.6, tilt: 0),
          for (var i = 1; i <= 6; i++)
            InkPoint(x: 0.22, y: 0.2 + i * 0.02, pressure: 0.6, tilt: 0),
        ],
      );
      final hl = cornerPen.copyWith(id: 'hl_keep', tool: InkTool.highlighter);
      final out = LassoSelectionActions.tidyStrokes(
        strokes: <InkStroke>[cornerPen, hl],
        selectedIds: const <String>{'corner_1', 'hl_keep'},
        scale: 1.0,
      );
      expect(out[1].points.length, hl.points.length);
      // Right-angle corner vertex remains intact near (0.22, 0.2)
      expect(
        out[0].points.any((p) => (p.x - 0.22).abs() < 0.01 && (p.y - 0.2).abs() < 0.01),
        isTrue,
      );
    });

    testWidgets('T2-F13-3 disabling shapeSnapEnabled prevents hold-to-snap mutation',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(shapeSnapEnabled: false),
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
      expect(payload.inkDoc.strokesForPage(0).single.points.length, greaterThan(3));
    });

    testWidgets('T2-F13-4 disabling scribbleEraseEnabled keeps rapid zig-zag as stroke',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(scribbleEraseEnabled: false),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await drawScribble(tester, const Offset(400, 300), reversals: 6);
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F13-5 short <4-point stroke is safely skipped by cleanup and snap',
        (tester) async {
      final tiny = InkStroke(
        id: 'tiny',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.1, y: 0.1, pressure: 0.5, tilt: 0),
          InkPoint(x: 0.11, y: 0.11, pressure: 0.5, tilt: 0),
        ],
      );
      expect(InkEngine.cleanupHandwritingStroke(tiny).points.length, 2);
      expect(InkEngine.detectAndSnapShape(tiny), isNull);
    });
  });

  group('Tier 2 — Feature #14 Edge/Boundary: Interactive Canvas Ruler', () {
    testWidgets('T2-F14-1 ruler angle readout wraps cleanly modulo 360°',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Rotate -5°'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      expect(find.text('355°'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F14-2 stylus passes through ruler overlay to draw ink below',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      final rect = tester.getRect(find.byType(CanvasRulerOverlay));

      await drawStroke(
        tester,
        Offset(rect.left + 60, rect.bottom + 4),
        Offset(rect.right - 60, rect.bottom + 4),
        kind: PointerDeviceKind.stylus,
      );
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F14-3 finger drag on ruler does not emit an ink stroke',
        (tester) async {
      final h = await E2EAppHarness.create(
        initialSettings: const SlopSettings(fingerDrawingEnabled: true),
      );
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));

      await tester.drag(find.byType(CanvasRulerOverlay), const Offset(50, 30));
      await flushCanvasTimers(tester);

      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(payload.inkDoc.totalStrokeCount, 0);
    });

    testWidgets('T2-F14-4 toggling ruler off and back on preserves position/angle cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Rotate +5°'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('5°'), findsOneWidget);

      await tester.tap(find.byTooltip('Close ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await tester.tap(find.byTooltip('Ruler'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('5°'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F14-5 snapPointToRuler ignores points outside snapDistance',
        (tester) async {
      final far = InkEngine.snapPointToRuler(
        point: const Offset(400, 500),
        rulerCenter: const Offset(400, 200),
        angleRad: 0,
        snapDistance: 24,
      );
      expect(far, const Offset(400, 500));
    });
  });

  group('Tier 2 — Feature #15 Edge/Boundary: Lasso Selection', () {
    testWidgets('T2-F15-1 empty lasso loop selects nothing and hides action bar',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Lasso'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await drawLassoLoop(tester, const Rect.fromLTWH(200, 200, 80, 80));
      await flushCanvasTimers(tester);

      expect(find.textContaining('selected'), findsNothing);
    });

    testWidgets('T2-F15-2 tapping LassoActionBar does not start a new lasso underneath',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'bar_1',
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
      await pumpSafe(tester, const Duration(milliseconds: 60));

      // Tapping Copy keeps selection active rather than clearing/re-lasso
      await tester.tap(find.byTooltip('Copy selection'));
      await pumpSafe(tester, const Duration(milliseconds: 60));
      expect(find.text('1 selected'), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F15-3 Paste button disabled when LassoClipboard is empty',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.replacePageStrokes(0, <InkStroke>[
        InkStroke(
          id: 'paste_chk',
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
      await pumpSafe(tester, const Duration(milliseconds: 60));

      expect(find.byTooltip('Paste (copy something first)'), findsOneWidget);
      await tester.tap(find.byTooltip('Paste (copy something first)'));
      await flushCanvasTimers(tester);
      expect(payload.inkDoc.totalStrokeCount, 1);
    });

    testWidgets('T2-F15-4 Lasso excludes strokes outside polygon bounds',
        (tester) async {
      final inside = InkStroke(
        id: 'in',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
          InkPoint(x: 0.25, y: 0.25, pressure: 0.7, tilt: 0),
        ],
      );
      final outside = InkStroke(
        id: 'out',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.8, y: 0.8, pressure: 0.7, tilt: 0),
          InkPoint(x: 0.85, y: 0.85, pressure: 0.7, tilt: 0),
        ],
      );
      final selected = InkEngine.selectStrokesInPolygon(
        strokes: <InkStroke>[inside, outside],
        polygon: const <Offset>[
          Offset(0.1, 0.1),
          Offset(0.35, 0.1),
          Offset(0.35, 0.35),
          Offset(0.1, 0.35),
        ],
      );
      expect(selected, <String>{'in'});
    });

    testWidgets('T2-F15-5 degenerate <3-point polygon returns empty selection safely',
        (tester) async {
      final stroke = InkStroke(
        id: 's1',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
        ],
      );
      expect(
        InkEngine.selectStrokesInPolygon(
          strokes: <InkStroke>[stroke],
          polygon: const <Offset>[Offset(0, 0), Offset(1, 1)],
        ),
        isEmpty,
      );
    });
  });

  group('Tier 2 — Feature #16 Edge/Boundary: Vector Shapes & Accounting Templates', () {
    testWidgets('T2-F16-1 blank accounting templates have empty titles and zero prefilled amounts',
        (tester) async {
      for (final kind in AccountingShapeKind.values) {
        final item = AccountingShapeItem.createBlank(
          id: 'blank_${kind.name}',
          kind: kind,
          x: 0,
          y: 0,
        );
        expect(item.title, isEmpty);
        expect(item.drRows.every((r) => r.amount.isEmpty && r.details.isEmpty), isTrue);
        expect(item.crRows.every((r) => r.amount.isEmpty && r.details.isEmpty), isTrue);
        expect(
          item.statementRows.every((r) => r.amount.isEmpty && r.details.isEmpty),
          isTrue,
        );
      }
    });

    testWidgets('T2-F16-2 AccountingShapeLayer ignores pointer taps when inkToolActive is true',
        (tester) async {
      var selected = false;
      final item = AccountingShapeItem.createBlank(
        id: 'acc_passthru',
        kind: AccountingShapeKind.tAccount,
        x: 20,
        y: 20,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Stack(
              children: <Widget>[
                AccountingShapeLayer(
                  shapes: <AccountingShapeItem>[item],
                  inkToolActive: true,
                  selectedId: null,
                  darkPaper: false,
                  onSelect: (_) => selected = true,
                  onUpdate: (_) {},
                  onDelete: (_) {},
                ),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.text('Dr'));
      await tester.pump();
      expect(selected, isFalse);
    });

    testWidgets('T2-F16-3 handwritten T-Account title preserves isHandwrittenTitle flag',
        (tester) async {
      final item = AccountingShapeItem.createBlank(
        id: 'hw_1',
        kind: AccountingShapeKind.tAccount,
        x: 100,
        y: 100,
        isHandwrittenTitle: true,
      );
      expect(item.isHandwrittenTitle, isTrue);
      final roundTrip = AccountingShapeItem.fromJson(item.toJson())!;
      expect(roundTrip.isHandwrittenTitle, isTrue);
    });

    testWidgets('T2-F16-4 AccountingShapeLayer delete button removes shape cleanly',
        (tester) async {
      String? deletedId;
      final item = AccountingShapeItem.createBlank(
        id: 'acc_del',
        kind: AccountingShapeKind.tAccount,
        x: 20,
        y: 20,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Stack(
              children: <Widget>[
                AccountingShapeLayer(
                  shapes: <AccountingShapeItem>[item],
                  inkToolActive: false,
                  selectedId: 'acc_del',
                  darkPaper: false,
                  onSelect: (_) {},
                  onUpdate: (_) {},
                  onDelete: (id) => deletedId = id,
                ),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.byIcon(Icons.close));
      await tester.pump();
      expect(deletedId, 'acc_del');
    });

    testWidgets('T2-F16-5 VectorShapeItem fromJson falls back safely on unknown kind',
        (tester) async {
      final parsed = VectorShapeItem.fromJson(<String, Object?>{
        'id': 'vs_x',
        'kind': 'nonexistent_shape',
        'x': 10,
        'y': 20,
        'w': 100,
        'h': 60,
      });
      expect(parsed, isNotNull);
      expect(parsed!.kind, VectorShapeKind.rect);
    });
  });
}
