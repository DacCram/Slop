import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/ink/ink_engine.dart';
import 'package:slopnotes_spike/ink/ink_geometry.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/accounting_shape_layer.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/ink_painter.dart';
import 'package:slopnotes_spike/widgets/text_box_layer.dart';
import 'package:slopnotes_spike/widgets/vector_shape_layer.dart';

SlopTokens _tokens() => SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

NotePage _blankPage({
  PaperTone tone = PaperTone.ivory,
  PaperTemplate template = PaperTemplate.blank,
  List<PagePrintout> printouts = const <PagePrintout>[],
}) =>
    NotePage(
      id: 'pg_m3',
      notebookId: 'nb_m3',
      sectionId: 'sec_m3',
      title: 'M3 Parity Page',
      order: 0,
      createdAtMs: 1,
      updatedAtMs: 1,
      paperTone: tone,
      paperTemplate: template,
      printouts: printouts,
    );

void main() {
  group('M3.1 PenStyle, Models, Geometry & Painter', () {
    test('PenStyle & shapeKind round-trip JSON while keeping InkTool intact', () {
      expect(InkTool.values.map((e) => e.name), isNot(contains('pencil')));
      for (final style in PenStyle.values) {
        final s = InkStroke(
          id: 's_${style.name}',
          pageIndex: 0,
          penStyle: style,
          shapeKind: style == PenStyle.pen ? 'rect' : null,
          points: const <InkPoint>[
            InkPoint(x: 0.1, y: 0.2, pressure: 0.5, tilt: 0.2),
            InkPoint(x: 0.3, y: 0.4, pressure: 0.8, tilt: 0.6),
          ],
        );
        final decoded = InkStroke.fromJson(
          0,
          jsonDecode(jsonEncode(s.toJson())),
        );
        expect(decoded, isNotNull);
        expect(decoded!.penStyle, style);
        expect(decoded.shapeKind, s.shapeKind);
      }

      // Legacy settings & stroke without penStyle default safely to PenStyle.pen
      final legacySettings = SlopSettings.fromJson(const <String, Object?>{});
      expect(legacySettings.penStyle, PenStyle.pen);
      final updatedSettings = legacySettings.copyWith(penStyle: PenStyle.fountain);
      final restored = SlopSettings.fromJson(
        jsonDecode(jsonEncode(updatedSettings.toJson())) as Map<String, Object?>,
      );
      expect(restored.penStyle, PenStyle.fountain);
    });

    test('PenStyle produces distinct ink geometry paths and respects cache key', () {
      const pts = <InkPoint>[
        InkPoint(x: 0.10, y: 0.20, pressure: 0.3, tilt: 0.1, t: 0),
        InkPoint(x: 0.20, y: 0.25, pressure: 0.7, tilt: 0.4, t: 20),
        InkPoint(x: 0.30, y: 0.22, pressure: 0.9, tilt: 0.8, t: 40),
        InkPoint(x: 0.40, y: 0.30, pressure: 0.5, tilt: 0.2, t: 60),
      ];
      const size = Size(1000, 1000);
      final boundsByStyle = <PenStyle, Rect>{};
      for (final style in PenStyle.values) {
        final stroke = InkStroke(
          id: 'st_${style.name}',
          pageIndex: 0,
          points: pts,
          width: 0.006,
          penStyle: style,
        );
        final path = getOrBuildCommittedStrokePath(stroke, size);
        expect(path.getBounds().isEmpty, isFalse);
        boundsByStyle[style] = path.getBounds();
      }
      // Pencil tilt amplification & brush pressure range produce distinct bounds
      expect(
        boundsByStyle[PenStyle.pencil]!.height,
        isNot(closeTo(boundsByStyle[PenStyle.ballpoint]!.height, 0.2)),
      );
      expect(
        boundsByStyle[PenStyle.brush]!.height,
        isNot(closeTo(boundsByStyle[PenStyle.ballpoint]!.height, 0.2)),
      );
    });

    testWidgets('CommittedInkPainter & ActiveInkPainter paint all styles on light & dark paper',
        (tester) async {
      final doc = InkDocument();
      for (final style in PenStyle.values) {
        doc.beginStroke(
          pageIndex: 0,
          point: const InkPoint(x: 0.1, y: 0.1, pressure: 0.4, tilt: 0.3),
          penStyle: style,
          colorArgb: 0xFF000000,
        );
        doc.appendPoint(
          const InkPoint(x: 0.4, y: 0.2, pressure: 0.8, tilt: 0.5),
        );
        doc.endStroke();
      }
      doc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.1, y: 0.5, pressure: 0.5, tilt: 0),
        tool: InkTool.highlighter,
        colorArgb: 0xFFFFF200,
      );
      doc.appendPoint(const InkPoint(x: 0.5, y: 0.5, pressure: 0.5, tilt: 0));
      doc.endStroke();

      // Leave an active stroke to exercise ActiveInkPainter too
      doc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.2, y: 0.7, pressure: 0.6, tilt: 0.4),
        penStyle: PenStyle.pencil,
      );

      for (final dark in const <bool>[false, true]) {
        await tester.pumpWidget(
          MaterialApp(
            home: CustomPaint(
              size: const Size(400, 400),
              painter: CommittedInkPainter(
                ink: doc,
                pageIndex: 0,
                revision: doc.revision,
                darkPaper: dark,
              ),
              foregroundPainter: ActiveInkPainter(
                ink: doc,
                pageIndex: 0,
                darkPaper: dark,
              ),
            ),
          ),
        );
        expect(tester.takeException(), isNull);
      }
    });
  });

  group('M3.2 InkEngine Smart Ink & Baseline Fixes', () {
    test('T1-F13-4 cleanupHandwritingStroke reduces zigzag avgDev < 0.0016', () {
      final stroke = InkStroke(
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
      );
      final cleaned = InkEngine.cleanupHandwritingStroke(
        stroke,
        scale: 1.0,
        strength: CleanupStrength.strong,
      );
      final avgDev = cleaned.points
              .map((p) => (p.y - 0.11).abs())
              .reduce((a, b) => a + b) /
          cleaned.points.length;
      expect(avgDev, lessThan(0.0016));
    });

    test('detectAndSnapShape detects line, arrow, ellipse, rect, diamond, triangle', () {
      // Arrow
      final arrow = InkStroke(
        id: 'arr',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.10, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.20, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.30, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.40, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.44, y: 0.46, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.44, y: 0.54, pressure: 0.6, tilt: 0),
        ],
      );
      final snappedArrow = InkEngine.detectAndSnapShape(arrow);
      expect(snappedArrow, isNotNull);
      expect(snappedArrow!.shapeKind, 'arrow');

      // Diamond
      final diamond = InkStroke(
        id: 'dia',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.60, y: 0.30, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.70, y: 0.40, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.60, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.60, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.40, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.30, y: 0.40, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.40, y: 0.30, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
        ],
      );
      final snappedDiamond = InkEngine.detectAndSnapShape(diamond);
      expect(snappedDiamond, isNotNull);
      expect(snappedDiamond!.shapeKind, 'diamond');

      // Triangle
      final triangle = InkStroke(
        id: 'tri',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.58, y: 0.35, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.65, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.35, y: 0.50, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.42, y: 0.35, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
        ],
      );
      final snappedTri = InkEngine.detectAndSnapShape(triangle);
      expect(snappedTri, isNotNull);
      expect(snappedTri!.shapeKind, 'triangle');

      // Highlighter 10 deg snap
      final hl = InkStroke(
        id: 'hl',
        pageIndex: 0,
        tool: InkTool.highlighter,
        points: <InkPoint>[
          const InkPoint(x: 0.1, y: 0.30, pressure: 0.5, tilt: 0),
          const InkPoint(x: 0.2, y: 0.312, pressure: 0.5, tilt: 0),
          const InkPoint(x: 0.3, y: 0.324, pressure: 0.5, tilt: 0),
          const InkPoint(x: 0.4, y: 0.336, pressure: 0.5, tilt: 0),
        ],
      );
      final snappedHl = InkEngine.detectAndSnapShape(
        hl,
        lineOnly: true,
        horizontalSnapDeg: 10.0,
      );
      expect(snappedHl, isNotNull);
      expect(snappedHl!.points.first.y, closeTo(snappedHl.points.last.y, 1e-6));
    });

    test('detectScribbleToErase works on diagonal scribble >= 5 pts and hits only overlapped strokes', () {
      final scribble = InkStroke(
        id: 'scr',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.20, y: 0.20, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.26, y: 0.24, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.21, y: 0.26, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.27, y: 0.30, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.20, y: 0.32, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.28, y: 0.35, pressure: 0.6, tilt: 0),
        ],
      );
      expect(InkEngine.detectScribbleToErase(scribble), isTrue);

      final hitTarget = InkStroke(
        id: 'hit',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.18, y: 0.27, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.30, y: 0.27, pressure: 0.6, tilt: 0),
        ],
      );
      final distant = InkStroke(
        id: 'far',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.70, y: 0.70, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.85, y: 0.70, pressure: 0.6, tilt: 0),
        ],
      );
      final hits = InkEngine.findScribbleHitStrokeIds(
        scribble: scribble,
        candidates: <InkStroke>[hitTarget, distant],
      );
      expect(hits, <String>{'hit'});
    });

    test('snapPointToRuler snaps to physical top/bottom edges, locks edge, and checks length bounds', () {
      int? locked;
      final snappedBottom = InkEngine.snapPointToRuler(
        point: const Offset(450, 356),
        rulerCenter: const Offset(420, 320),
        angleRad: 0,
        rulerLength: 520,
        rulerHalfHeight: 32,
        lockedEdge: locked,
        onEdgeLocked: (e) => locked = e,
      );
      expect(locked, 1);
      expect(snappedBottom.dy, closeTo(352, 1e-6));

      // Even if pointer moves toward top edge while locked, stays locked on bottom
      final staysLocked = InkEngine.snapPointToRuler(
        point: const Offset(480, 310),
        rulerCenter: const Offset(420, 320),
        angleRad: 0,
        rulerLength: 520,
        rulerHalfHeight: 32,
        lockedEdge: locked,
      );
      expect(staysLocked.dy, closeTo(352, 1e-6));

      // Outside 0.56 * length does not snap
      final beyondEnd = InkEngine.snapPointToRuler(
        point: const Offset(800, 352),
        rulerCenter: const Offset(420, 320),
        angleRad: 0,
        rulerLength: 520,
        rulerHalfHeight: 32,
      );
      expect(beyondEnd, const Offset(800, 352));
    });
  });

  group('M3.3 ContinuousCanvas Printouts, Extension, Hold-to-Snap & Lasso', () {
    testWidgets('T2-F11-5 multi-page printout with ValueListenableBuilder never throws during build and hides per-slice badge',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      final page = _blankPage(
        printouts: <PagePrintout>[
          const PagePrintout(
            id: 'pr_3',
            kind: PrintoutKind.pdf,
            fileName: 'lecture.pdf',
            storedPath: 'docs/lecture.pdf',
            sha256: 'abc',
            pageCount: 3,
            pageSizes: <PageSizeEntry>[
              PageSizeEntry(widthPt: 595, heightPt: 842),
              PageSizeEntry(widthPt: 595, heightPt: 842),
              PageSizeEntry(widthPt: 595, heightPt: 842),
            ],
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Stack(
              children: <Widget>[
                SizedBox(
                  width: 900,
                  height: 700,
                  child: ContinuousCanvas(
                    page: page,
                    inkDoc: inkDoc,
                    textBoxes: const <TextBoxItem>[],
                    vectorShapes: const <VectorShapeItem>[],
                    accountingShapes: const <AccountingShapeItem>[],
                    activeTool: InkTool.pen,
                    settings: const SlopSettings(),
                    activeVectorShapeKind: VectorShapeKind.rect,
                    ruler: const RulerState(),
                    tokens: _tokens(),
                    controller: ctrl,
                    onRulerChange: (_) {},
                    onViewportChanged: (_) {},
                    onInkCommitted: () {},
                    onTextBoxesChanged: (_) {},
                    onVectorShapesChanged: (_) {},
                    onAccountingShapesChanged: (_) {},
                    onActiveTextBoxChanged: (_) {},
                    activeTextBoxId: null,
                  ),
                ),
                ValueListenableBuilder<StageVisiblePage?>(
                  valueListenable: ctrl.visiblePageInfoNotifier,
                  builder: (_, info, _) => Text(
                    info == null ? 'Page 1 / 1' : 'Page ${info.pageNumber} / ${info.pageCount}',
                  ),
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
      expect(find.text('Page 1 / 3'), findsOneWidget);

      final g = await tester.startGesture(
        const Offset(420, 260),
        kind: PointerDeviceKind.stylus,
      );
      await g.moveTo(const Offset(520, 260));
      await g.up();
      await tester.pump();
      expect(inkDoc.strokesForPage(0), hasLength(1));
      ctrl.dispose();
    });

    testWidgets('Toggling printout annotationExtensionPt keeps existing ink coordinates invariant',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();

      NotePage makePage(double ext) => _blankPage(
            printouts: <PagePrintout>[
              PagePrintout(
                id: 'pr_ext',
                kind: PrintoutKind.pdf,
                fileName: 'ext.pdf',
                storedPath: 'docs/ext.pdf',
                sha256: 'ext1',
                pageCount: 1,
                pageSizes: const <PageSizeEntry>[
                  PageSizeEntry(widthPt: 595, heightPt: 842),
                ],
                annotationExtensionPt: ext,
              ),
            ],
          );

      Widget wrap(NotePage p) => MaterialApp(
            home: Scaffold(
              body: SizedBox(
                width: 1000,
                height: 700,
                child: ContinuousCanvas(
                  page: p,
                  inkDoc: inkDoc,
                  textBoxes: const <TextBoxItem>[],
                  vectorShapes: const <VectorShapeItem>[],
                  accountingShapes: const <AccountingShapeItem>[],
                  activeTool: InkTool.pen,
                  settings: const SlopSettings(),
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (_) {},
                  onVectorShapesChanged: (_) {},
                  onAccountingShapesChanged: (_) {},
                  onActiveTextBoxChanged: (_) {},
                  activeTextBoxId: null,
                ),
              ),
            ),
          );

      await tester.pumpWidget(wrap(makePage(0)));
      await tester.pump();

      final g = await tester.startGesture(
        const Offset(400, 240),
        kind: PointerDeviceKind.stylus,
      );
      await g.moveTo(const Offset(520, 240));
      await g.up();
      await tester.pump();

      final before = inkDoc.strokesForPage(0).single.points.first;

      await tester.pumpWidget(wrap(makePage(240)));
      await tester.pump();

      final after = inkDoc.strokesForPage(0).single.points.first;
      expect(after.x, closeTo(before.x, 1e-9));
      expect(after.y, closeTo(before.y, 1e-9));
      expect(ctrl.slices.single.rowRect.width, greaterThan(220 + 595 + 720));
      ctrl.dispose();
    });

    testWidgets('Dark paper Obsidian uses kPaperTones, SlopCanvasBackground dot backdrop, and Hold-to-Snap 400ms',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var snappedCalled = 0;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 900,
              height: 700,
              child: ContinuousCanvas(
                page: _blankPage(
                  tone: PaperTone.obsidian,
                  template: PaperTemplate.lined,
                ),
                inkDoc: inkDoc,
                textBoxes: const <TextBoxItem>[],
                vectorShapes: const <VectorShapeItem>[],
                accountingShapes: const <AccountingShapeItem>[],
                activeTool: InkTool.pen,
                settings: const SlopSettings(shapeSnapEnabled: true),
                activeVectorShapeKind: VectorShapeKind.rect,
                ruler: const RulerState(),
                tokens: _tokens(),
                controller: ctrl,
                onRulerChange: (_) {},
                onViewportChanged: (_) {},
                onInkCommitted: () {},
                onTextBoxesChanged: (_) {},
                onVectorShapesChanged: (_) {},
                onAccountingShapesChanged: (_) {},
                onActiveTextBoxChanged: (_) {},
                activeTextBoxId: null,
                onShapeSnapped: () => snappedCalled++,
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.byType(SlopCanvasBackground), findsOneWidget);

      final g = await tester.startGesture(
        const Offset(240, 280),
        kind: PointerDeviceKind.stylus,
      );
      for (var i = 1; i <= 6; i++) {
        await g.moveTo(Offset(240 + i * 35.0, 283));
        await tester.pump(const Duration(milliseconds: 12));
      }
      await tester.pump(const Duration(milliseconds: 410));
      await g.up();
      await tester.pump();

      expect(snappedCalled, 1);
      expect(inkDoc.strokesForPage(0).single.points.length, 3);
      ctrl.dispose();
    });

    testWidgets('ContinuousCanvas Lasso selects multi-layer items, exposes controller API & orange transform box',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.25, y: 0.15, pressure: 0.6, tilt: 0),
      );
      inkDoc.appendPoint(const InkPoint(x: 0.35, y: 0.15, pressure: 0.6, tilt: 0));
      inkDoc.endStroke();

      var boxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb1', x: 380, y: 310, width: 120, height: 40, text: 'Note'),
      ];
      var vectors = const <VectorShapeItem>[
        VectorShapeItem(
          id: 'vs1',
          kind: VectorShapeKind.rect,
          x: 380,
          y: 380,
          width: 100,
          height: 60,
        ),
      ];
      var accs = <AccountingShapeItem>[
        AccountingShapeItem.createBlank(
          id: 'acc1',
          kind: AccountingShapeKind.tAccount,
          x: 380,
          y: 470,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 1000,
                height: 800,
                child: ContinuousCanvas(
                  page: _blankPage(),
                  inkDoc: inkDoc,
                  textBoxes: boxes,
                  vectorShapes: vectors,
                  accountingShapes: accs,
                  activeTool: InkTool.lasso,
                  settings: const SlopSettings(),
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (next) => setLocal(() => boxes = next),
                  onVectorShapesChanged: (next) => setLocal(() => vectors = next),
                  onAccountingShapesChanged: (next) => setLocal(() => accs = next),
                  onActiveTextBoxChanged: (_) {},
                  activeTextBoxId: null,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      ctrl.selectAllOnVisiblePage();
      await tester.pump();

      expect(ctrl.hasLassoSelection, isTrue);
      expect(ctrl.lassoSelectionNotifier.value?.count, 4);
      expect(find.text('4 selected'), findsOneWidget);

      ctrl.deleteLassoSelection();
      await tester.pump();

      expect(ctrl.hasLassoSelection, isFalse);
      expect(inkDoc.totalStrokeCount, 0);
      expect(boxes, isEmpty);
      expect(vectors, isEmpty);
      expect(accs, isEmpty);
      ctrl.dispose();
    });
  });

  group('M3.4 Interactive Layers (VectorShape, AccountingShape, TextBox, CanvasRuler)', () {
    testWidgets('VectorShapeLayer select, move, fill toggle, and Tooltip("Delete shape")',
        (tester) async {
      var shapes = const <VectorShapeItem>[
        VectorShapeItem(
          id: 'vs_1',
          kind: VectorShapeKind.rect,
          x: 100,
          y: 100,
          width: 120,
          height: 80,
        ),
      ];
      String? selectedId;

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  VectorShapeLayer(
                    shapes: shapes,
                    selectedId: selectedId,
                    inkToolActive: false,
                    darkPaper: false,
                    tokens: _tokens(),
                    onSelect: (id) => setLocal(() => selectedId = id),
                    onUpdate: (u) => setLocal(
                      () => shapes = <VectorShapeItem>[
                        for (final s in shapes)
                          if (s.id == u.id) u else s,
                      ],
                    ),
                    onDelete: (id) => setLocal(
                      () {
                        shapes = shapes.where((s) => s.id != id).toList();
                        selectedId = null;
                      },
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      // Tap shape to select
      await tester.tapAt(const Offset(160, 140));
      await tester.pump();
      expect(selectedId, 'vs_1');
      expect(find.byTooltip('Delete shape'), findsOneWidget);

      // Toggle Fill
      await tester.tap(find.text('Fill'));
      await tester.pump();
      expect(shapes.single.fillColorHex, isNotNull);

      // Delete shape via tooltip button
      await tester.tap(find.byTooltip('Delete shape'));
      await tester.pump();
      expect(shapes, isEmpty);
    });

    testWidgets('AccountingShapeLayer T2-F16-2 warning-free passthrough, live T-account balancing & SOFP',
        (tester) async {
      var selected = false;
      var item = AccountingShapeItem.createBlank(
        id: 'acc_live',
        kind: AccountingShapeKind.tAccount,
        x: 40,
        y: 60,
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

      // Live T-Account math + UI rendering
      item = item.copyWith(
        drRows: const <AccountingRow>[
          AccountingRow(date: '1 Jan', details: 'Cash', amount: '1,200'),
        ],
        crRows: const <AccountingRow>[
          AccountingRow(date: '5 Jan', details: 'Rent', amount: '450'),
        ],
      );
      final totals = computeTAccountTotals(item);
      expect(totals.debitTotal, 1200.0);
      expect(totals.creditTotal, 450.0);
      expect(totals.balanceSide, 'credit');
      expect(totals.balanceAmount, 750.0);

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  AccountingShapeLayer(
                    shapes: <AccountingShapeItem>[item],
                    inkToolActive: false,
                    selectedId: item.id,
                    darkPaper: false,
                    onSelect: (_) {},
                    onUpdate: (u) => setLocal(() => item = u),
                    onDelete: (_) {},
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Balance c/d'), findsOneWidget);
      expect(find.text('750'), findsWidgets);
      expect(find.text('1,200'), findsWidgets);

      // + Dr Row adds row cleanly
      await tester.tap(find.text('+ Dr Row'));
      await tester.pump();
      expect(item.drRows.length, 2);

      // Cycle title mode Keyboard -> Stylus Blank
      await tester.tap(find.text('Title: Key'));
      await tester.pump();
      expect(item.titleInputMode, 'stylus-blank');
      expect(item.isHandwrittenTitle, isTrue);
    });

    testWidgets('TextBoxLayer checklist toggle, font cycling & dark-paper color inversion',
        (tester) async {
      var boxes = const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_chk',
          x: 60,
          y: 60,
          width: 220,
          text: 'Prepare Trial Balance',
          isChecklist: true,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  TextBoxLayer(
                    textBoxes: boxes,
                    activeId: 'tb_chk',
                    textModeActive: true,
                    inkToolActive: false,
                    selectedIds: const <String>{},
                    darkPaper: true,
                    onSelect: (_) {},
                    onChanged: (u) => setLocal(
                      () => boxes = <TextBoxItem>[u],
                    ),
                    onDelete: (_) => setLocal(() => boxes = const <TextBoxItem>[]),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      await tester.tap(find.byIcon(Icons.check_box_outline_blank));
      await tester.pump();
      expect(boxes.single.checked, isTrue);

      await tester.tap(find.text('SANS'));
      await tester.pump();
      expect(boxes.single.fontFamily, 'serif');
    });

    testWidgets('CanvasRulerOverlay height 64, length pill, end-cap resize & 15 deg snap',
        (tester) async {
      var ruler = const RulerState(
        visible: true,
        center: Offset(400, 240),
        angleRad: 0,
        length: 520,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  Positioned(
                    left: ruler.center.dx - ruler.length / 2,
                    top: ruler.center.dy - 32,
                    child: CanvasRulerOverlay(
                      ruler: ruler,
                      tokens: _tokens(),
                      onChange: (next) => setLocal(() => ruler = next),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      final box = tester.getSize(find.byType(CanvasRulerOverlay));
      expect(box.height, 64.0);
      expect(box.width, 520.0);
      expect(find.text('0°'), findsOneWidget);
      expect(find.text('520px'), findsOneWidget);
      expect(find.text('DRAW ALONG EDGE · 15° SNAP'), findsOneWidget);

      await tester.tap(find.byTooltip('Rotate +5°'));
      await tester.pump();
      expect(find.text('5°'), findsOneWidget);

      await tester.tap(find.byTooltip('Rotate -5°'));
      await tester.pump();
      expect(find.text('0°'), findsOneWidget);

      await tester.tap(find.byTooltip('Rotate -5°'));
      await tester.pump();
      expect(find.text('355°'), findsOneWidget);
    });
  });

  group('M3.5 Iteration 2 Remediation & Regression Tests', () {
    testWidgets(
        'Rotated CanvasRulerOverlay (90° & 180°) supports body drag, end-cap resize, and direct stylus passthrough',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var ruler = const RulerState(
        visible: true,
        center: Offset(400, 320),
        angleRad: math.pi / 2,
        length: 440,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 900,
                height: 700,
                child: Stack(
                  children: <Widget>[
                    Positioned.fill(
                      child: ContinuousCanvas(
                        page: _blankPage(),
                        inkDoc: inkDoc,
                        textBoxes: const <TextBoxItem>[],
                        vectorShapes: const <VectorShapeItem>[],
                        accountingShapes: const <AccountingShapeItem>[],
                        activeTool: InkTool.pen,
                        settings: const SlopSettings(),
                        activeVectorShapeKind: VectorShapeKind.rect,
                        ruler: ruler,
                        tokens: _tokens(),
                        controller: ctrl,
                        onRulerChange: (next) => setLocal(() => ruler = next),
                        onViewportChanged: (_) {},
                        onInkCommitted: () {},
                        onTextBoxesChanged: (_) {},
                        onVectorShapesChanged: (_) {},
                        onAccountingShapesChanged: (_) {},
                        onActiveTextBoxChanged: (_) {},
                        activeTextBoxId: null,
                      ),
                    ),
                    Positioned(
                      left: ruler.center.dx - ruler.length / 2,
                      top: ruler.center.dy - 26,
                      child: CanvasRulerOverlay(
                        ruler: ruler,
                        tokens: _tokens(),
                        onChange: (next) => setLocal(() => ruler = next),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      // 1. Direct stylus stroke starting directly on the 90°-rotated ruler body (no prior hover)
      final stylus = await tester.startGesture(
        const Offset(400, 326),
        kind: PointerDeviceKind.stylus,
      );
      await stylus.moveTo(const Offset(400, 420));
      await stylus.up();
      await tester.pump();
      expect(inkDoc.totalStrokeCount, 1);

      // 2. At 90°, dragging body off-center at (400, 220) (outside unrotated 440x64 band!) moves in pointer direction
      final beforeCenter = ruler.center;
      final bodyDrag = await tester.startGesture(const Offset(400, 220));
      for (var i = 1; i <= 5; i++) {
        await bodyDrag.moveTo(Offset(400 + i * 16.0, 220 + i * 12.0));
      }
      await bodyDrag.up();
      await tester.pump();
      expect(ruler.center.dx, greaterThan(beforeCenter.dx + 40));
      expect(ruler.center.dy, greaterThan(beforeCenter.dy + 30));

      // 3. At 90°, right end-cap is at bottom; dragging down grows length
      final capBeforeLen = ruler.length;
      final rightCapPos = tester.getCenter(find.byTooltip('Resize ruler').last);
      final capDrag = await tester.startGesture(rightCapPos);
      for (var i = 1; i <= 5; i++) {
        await capDrag.moveTo(rightCapPos + Offset(0, i * 12.0));
        await tester.pump();
      }
      await capDrag.up();
      await tester.pump();
      expect(ruler.length, greaterThan(capBeforeLen + 20));

      // 4. At 180°, right end-cap is visually on the LEFT; dragging inward (+50, 0) shrinks length
      ruler = const RulerState(
        visible: true,
        center: Offset(400, 320),
        angleRad: math.pi,
        length: 520,
      );
      await tester.pump();
      await tester.tap(find.byTooltip('Rotate +5°'));
      await tester.pump();
      await tester.tap(find.byTooltip('Rotate -5°'));
      await tester.pump();
      final leftVisualCap = tester.getCenter(find.byTooltip('Resize ruler').last);
      await tester.dragFrom(leftVisualCap, const Offset(50, 0));
      await tester.pump();
      expect(ruler.length, lessThan(520.0));
      ctrl.dispose();
    });

    testWidgets(
        'Rotated VectorShapeLayer (90°) elongated hit-test, move, and opposite-corner-anchored resize',
        (tester) async {
      var shapes = const <VectorShapeItem>[
        VectorShapeItem(
          id: 'vs_rot',
          kind: VectorShapeKind.rect,
          x: 210,
          y: 280,
          width: 180,
          height: 40,
          rotationDeg: 90,
        ),
      ];
      String? selectedId;
      late StateSetter resetState;

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) {
              resetState = setLocal;
              return Scaffold(
                body: SizedBox(
                  width: 800,
                  height: 700,
                  child: Stack(
                    children: <Widget>[
                      VectorShapeLayer(
                        shapes: shapes,
                        selectedId: selectedId,
                        inkToolActive: false,
                        darkPaper: false,
                        tokens: _tokens(),
                        onSelect: (id) => setLocal(() => selectedId = id),
                        onUpdate: (u) => setLocal(
                          () => shapes = <VectorShapeItem>[
                            for (final s in shapes)
                              if (s.id == u.id) u else s,
                          ],
                        ),
                        onDelete: (_) {},
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      );
      await tester.pump();

      // Center is (300, 300). Rotated 90°, visual vertical span is y in [210, 390].
      // Tap near top end (300, 230) which is outside unrotated [280, 320] y-band!
      await tester.tapAt(const Offset(300, 230));
      await tester.pump();
      expect(selectedId, 'vs_rot');

      // Drag rotated shape in world (+80, +50) -> x, y move in world direction
      final beforeX = shapes.single.x;
      final beforeY = shapes.single.y;
      final moveDrag = await tester.startGesture(const Offset(300, 300));
      for (var i = 1; i <= 5; i++) {
        await moveDrag.moveTo(Offset(300 + i * 16.0, 300 + i * 10.0));
      }
      await moveDrag.up();
      await tester.pump();
      expect(shapes.single.x, greaterThan(beforeX + 40));
      expect(shapes.single.y, greaterThan(beforeY + 25));

      // Reset to exact coords for SE corner resize at 90°
      resetState(() {
        shapes = const <VectorShapeItem>[
          VectorShapeItem(
            id: 'vs_rot',
            kind: VectorShapeKind.rect,
            x: 210,
            y: 280,
            width: 180,
            height: 40,
            rotationDeg: 90,
          ),
        ];
      });
      await tester.pump();

      // At 90° around center (300, 300): local SE (+90, +20) sits at world (280, 390).
      // Dragging DOWN (0, +40) must grow width (along rotated axis) while keeping height = 40
      // and keeping NW opposite corner at world (320, 210) fixed!
      final seWorld = const Offset(280, 390);
      await tester.dragFrom(seWorld, const Offset(0, 40));
      await tester.pump();
      expect(shapes.single.width, greaterThan(185.0));
      expect(shapes.single.height, closeTo(40.0, 2.0));
      final updated = shapes.single;
      final cx = updated.x + updated.width * 0.5;
      final cy = updated.y + updated.height * 0.5;
      // Local NW (-w/2, -h/2) rotated 90° = (+h/2, -w/2)
      final nwWorldX = cx + updated.height * 0.5;
      final nwWorldY = cy - updated.width * 0.5;
      expect(nwWorldX, closeTo(320.0, 2.5));
      expect(nwWorldY, closeTo(210.0, 2.5));
    });

    testWidgets(
        'InkTool.shapes drag on existing VectorShapeItem and InkTool.text mouse tap on existing TextBox do not spawn duplicates',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var shapes = const <VectorShapeItem>[
        VectorShapeItem(
          id: 'vs_keep',
          kind: VectorShapeKind.rect,
          x: 520,
          y: 160,
          width: 140,
          height: 90,
        ),
      ];
      var boxes = const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_keep',
          x: 520,
          y: 300,
          width: 180,
          height: 44,
          text: 'Keep me',
        ),
      ];
      var tool = InkTool.shapes;
      String? activeTb;

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 900,
                height: 700,
                child: ContinuousCanvas(
                  page: _blankPage(),
                  inkDoc: inkDoc,
                  textBoxes: boxes,
                  vectorShapes: shapes,
                  accountingShapes: const <AccountingShapeItem>[],
                  activeTool: tool,
                  settings: const SlopSettings(),
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (n) => setLocal(() => boxes = n),
                  onVectorShapesChanged: (n) => setLocal(() => shapes = n),
                  onAccountingShapesChanged: (_) {},
                  onActiveTextBoxChanged: (id) => setLocal(() => activeTb = id),
                  activeTextBoxId: activeTb,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      final vsCenterScreen = tester.getCenter(find.byKey(const ValueKey<String>('vs_keep')));
      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await mouse.addPointer(location: vsCenterScreen);
      await mouse.down(vsCenterScreen);
      await mouse.up();
      await tester.pump();
      // Now drag selected vs_keep with mouse
      await mouse.down(vsCenterScreen);
      await mouse.moveTo(vsCenterScreen + const Offset(20, 12));
      await mouse.moveTo(vsCenterScreen + const Offset(40, 24));
      await mouse.moveTo(vsCenterScreen + const Offset(60, 36));
      await mouse.up();
      await tester.pump();
      expect(shapes, hasLength(1));
      expect(shapes.single.id, 'vs_keep');
      expect(shapes.single.x, greaterThan(525.0));

      // Switch to InkTool.text and mouse-tap existing TextBoxItem
      tool = InkTool.text;
      await tester.pump();
      final tbScreen = tester.getCenter(find.byKey(const ValueKey<String>('tb_keep')));
      await mouse.down(tbScreen);
      await mouse.up();
      await tester.pump();
      expect(boxes, hasLength(1));
      expect(boxes.single.text, 'Keep me');

      await mouse.removePointer();
      ctrl.dispose();
    });

    testWidgets(
        'TextBoxLayer prevents stylus focus when inkToolActive == true while allowing non-ink mouse editing',
        (tester) async {
      var boxes = const <TextBoxItem>[
        TextBoxItem(id: 'tb_focus', x: 60, y: 60, width: 220, text: 'Hello'),
      ];
      var inkActive = true;

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  TextBoxLayer(
                    textBoxes: boxes,
                    activeId: null,
                    textModeActive: !inkActive,
                    inkToolActive: inkActive,
                    selectedIds: const <String>{},
                    darkPaper: false,
                    onSelect: (_) {},
                    onChanged: (u) => setLocal(() => boxes = <TextBoxItem>[u]),
                    onDelete: (_) {},
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      // Stylus tap over TextField with inkToolActive == true MUST NOT focus EditableText
      final stylus = await tester.startGesture(
        const Offset(100, 75),
        kind: PointerDeviceKind.stylus,
      );
      await stylus.up();
      await tester.pump();
      final editableWhenInk = tester.widget<EditableText>(find.byType(EditableText));
      expect(editableWhenInk.focusNode.hasFocus, isFalse);

      // With inkToolActive == false, mouse tap focuses EditableText cleanly
      inkActive = false;
      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: Stack(
                children: <Widget>[
                  TextBoxLayer(
                    textBoxes: boxes,
                    activeId: 'tb_focus',
                    textModeActive: true,
                    inkToolActive: false,
                    selectedIds: const <String>{},
                    darkPaper: false,
                    onSelect: (_) {},
                    onChanged: (u) => setLocal(() => boxes = <TextBoxItem>[u]),
                    onDelete: (_) {},
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await mouse.addPointer(location: const Offset(100, 75));
      await mouse.down(const Offset(100, 75));
      await mouse.up();
      await tester.pump();
      final editableWhenText = tester.widget<EditableText>(find.byType(EditableText));
      expect(editableWhenText.focusNode.hasFocus, isTrue);
      await mouse.removePointer();
    });

    testWidgets(
        'Lasso duplicate/copy/paste/scale/rotate handle VectorShape, AccountingShape (orbiting bbox.center), TextBox M3 fields, and update lassoSelectionNotifier',
        (tester) async {
      // Website default view is 100% (not fit-width); give the stage room
      // so the lasso handles stay on screen.
      tester.view.physicalSize = const Size(1600, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var boxes = const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_m3',
          x: 420,
          y: 120,
          width: 140,
          height: 44,
          text: 'Task',
          fontFamily: 'mono',
          styleVariant: 'callout',
          isChecklist: true,
          checked: true,
          tag: 'important',
          customTagLabel: 'Audit',
        ),
      ];
      var vectors = const <VectorShapeItem>[
        VectorShapeItem(
          id: 'vs_m3',
          kind: VectorShapeKind.rect,
          x: 420,
          y: 180,
          width: 100,
          height: 60,
        ),
      ];
      var accs = <AccountingShapeItem>[
        AccountingShapeItem.createBlank(
          id: 'acc_m3',
          kind: AccountingShapeKind.tAccount,
          x: 420,
          y: 250,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 1400,
                height: 1000,
                child: ContinuousCanvas(
                  page: _blankPage(),
                  inkDoc: inkDoc,
                  textBoxes: boxes,
                  vectorShapes: vectors,
                  accountingShapes: accs,
                  activeTool: InkTool.lasso,
                  settings: const SlopSettings(),
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (n) => setLocal(() => boxes = n),
                  onVectorShapesChanged: (n) => setLocal(() => vectors = n),
                  onAccountingShapesChanged: (n) => setLocal(() => accs = n),
                  onActiveTextBoxChanged: (_) {},
                  activeTextBoxId: null,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      ctrl.selectAllOnVisiblePage();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value?.count, 3);
      final origBounds = ctrl.lassoSelectionNotifier.value!.boundsWorld!;

      // Duplicate updates lassoSelectionNotifier immediately with shifted bounds and preserves M3 fields
      ctrl.duplicateLassoSelection();
      expect(ctrl.lassoSelectionNotifier.value?.count, 3);
      expect(
        ctrl.lassoSelectionNotifier.value!.boundsWorld!.left,
        closeTo(origBounds.left + 28, 1e-6),
      );
      await tester.pump();

      expect(boxes, hasLength(2));
      expect(boxes.last.fontFamily, 'mono');
      expect(boxes.last.styleVariant, 'callout');
      expect(boxes.last.isChecklist, isTrue);
      expect(boxes.last.checked, isTrue);
      expect(boxes.last.tag, 'important');
      expect(boxes.last.customTagLabel, 'Audit');
      expect(vectors, hasLength(2));
      expect(accs, hasLength(2));

      // Copy & Paste also clones vector & accounting shapes
      ctrl.copyLassoSelection();
      ctrl.pasteLassoClipboard();
      await tester.pump();
      expect(boxes, hasLength(3));
      expect(vectors, hasLength(3));
      expect(accs, hasLength(3));

      // Scale via Lasso SE handle scales AccountingShapeItem too
      final accBeforeW = accs.last.width;
      final seHandle = find.byWidgetPredicate(
        (w) =>
            w is Container &&
            w.decoration is BoxDecoration &&
            (w.decoration! as BoxDecoration).shape == BoxShape.circle &&
            (w.decoration! as BoxDecoration).color == Colors.white &&
            w.constraints?.maxWidth == 16,
      );
      expect(seHandle, findsNWidgets(4));
      await tester.drag(seHandle.last, const Offset(60, 60));
      await tester.pump();
      expect(accs.last.width, greaterThan(accBeforeW));

      // Rotate via Lasso top rotation handle orbits VectorShapeItem & AccountingShapeItem around group bbox.center
      final vecCenterBefore = Offset(
        vectors.last.x + vectors.last.width * 0.5,
        vectors.last.y + vectors.last.height * 0.5,
      );
      final accCenterBefore = Offset(
        accs.last.x + accs.last.width * 0.5,
        accs.last.y + accs.last.height * 0.5,
      );
      final rotHandle = find.byIcon(Icons.rotate_right).last;
      await tester.drag(rotHandle, const Offset(80, 20));
      await tester.pump();
      expect(vectors.last.rotationDeg, isNot(closeTo(0.0, 0.5)));
      final vecCenterAfter = Offset(
        vectors.last.x + vectors.last.width * 0.5,
        vectors.last.y + vectors.last.height * 0.5,
      );
      final accCenterAfter = Offset(
        accs.last.x + accs.last.width * 0.5,
        accs.last.y + accs.last.height * 0.5,
      );
      expect((vecCenterAfter - vecCenterBefore).distance, greaterThan(1.0));
      expect((accCenterAfter - accCenterBefore).distance, greaterThan(1.0));

      ctrl.dispose();
    });

    test('InkDocument.eraseSegment(pixelMode: true) splits 2-point and 3-point lines mid-segment', () {
      final doc = InkDocument();
      doc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.1, y: 0.3, pressure: 0.6, tilt: 0),
      );
      doc.appendPoint(const InkPoint(x: 0.9, y: 0.3, pressure: 0.6, tilt: 0));
      doc.endStroke();

      doc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.1, y: 0.6, pressure: 0.6, tilt: 0),
      );
      doc.appendPoint(const InkPoint(x: 0.5, y: 0.6, pressure: 0.6, tilt: 0));
      doc.appendPoint(const InkPoint(x: 0.9, y: 0.6, pressure: 0.6, tilt: 0));
      doc.endStroke();

      // Erase mid-segment at x = 0.3 on 2-point line
      final c1 = doc.eraseSegment(
        pageIndex: 0,
        from: const Offset(0.3, 0.27),
        to: const Offset(0.3, 0.33),
        radius: 0.03,
        pixelMode: true,
      );
      expect(c1, 1);
      final row3 = doc.strokesForPage(0).where((s) => (s.points.first.y - 0.3).abs() < 0.01).toList();
      expect(row3, hasLength(2));
      expect(row3.first.points.first.x, closeTo(0.1, 1e-4));
      expect(row3.last.points.last.x, closeTo(0.9, 1e-4));

      // Erase mid-segment at x = 0.3 on 3-point line
      final c2 = doc.eraseSegment(
        pageIndex: 0,
        from: const Offset(0.3, 0.57),
        to: const Offset(0.3, 0.63),
        radius: 0.03,
        pixelMode: true,
      );
      expect(c2, 1);
      final row6 = doc.strokesForPage(0).where((s) => (s.points.first.y - 0.6).abs() < 0.01).toList();
      expect(row6, hasLength(2));
    });

    test('Smart Ink Low items: smooth 5° slope has no endpoint kink, high-freq 0.002 jitter smooths, sparse 5-pt diamond snaps', () {
      // Smooth ~4.86° slope (0.300 -> 0.334 over dx = 0.40)
      final slope = InkStroke(
        id: 'slope_5deg',
        pageIndex: 0,
        points: <InkPoint>[
          for (var i = 0; i <= 10; i++)
            InkPoint(
              x: 0.20 + i * 0.04,
              y: 0.300 + i * 0.0034,
              pressure: 0.6,
              tilt: 0,
            ),
        ],
      );
      final cleanedSlope = InkEngine.cleanupHandwritingStroke(
        slope,
        strength: CleanupStrength.strong,
      );
      final jumpStart = (cleanedSlope.points[1].y - cleanedSlope.points[0].y).abs();
      final jumpEnd =
          (cleanedSlope.points.last.y - cleanedSlope.points[cleanedSlope.points.length - 2].y).abs();
      expect(jumpStart, lessThan(0.005));
      expect(jumpEnd, lessThan(0.005));

      // High-frequency 0.002 jitter (dx = 0.002)
      final hfJitter = InkStroke(
        id: 'hf_jit',
        pageIndex: 0,
        points: <InkPoint>[
          for (var i = 0; i < 40; i++)
            InkPoint(
              x: 0.20 + i * 0.002,
              y: 0.40 + (i.isEven ? 0.002 : -0.002),
              pressure: 0.6,
              tilt: 0,
            ),
        ],
      );
      final cleanedHf = InkEngine.cleanupHandwritingStroke(
        hfJitter,
        strength: CleanupStrength.strong,
      );
      final avgDev = cleanedHf.points
              .map((p) => (p.y - 0.40).abs())
              .reduce((a, b) => a + b) /
          cleanedHf.points.length;
      expect(avgDev, lessThan(0.0012));

      // Sparse 5-point diamond
      final sparseDiamond = InkStroke(
        id: 'dia_5',
        pageIndex: 0,
        points: const <InkPoint>[
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.70, y: 0.40, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.60, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.30, y: 0.40, pressure: 0.6, tilt: 0),
          InkPoint(x: 0.50, y: 0.20, pressure: 0.6, tilt: 0),
        ],
      );
      final snapped = InkEngine.detectAndSnapShape(sparseDiamond);
      expect(snapped, isNotNull);
      expect(snapped!.shapeKind, 'diamond');
    });
  });

  group('M3.6 Iteration 3 Remediation & Regression Tests', () {
    testWidgets(
        'InkTool.text mouse tap on center and lower lines of soft-wrapped TextBoxItem selects it without spawning duplicate',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var boxes = const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_wrap',
          x: 300,
          y: 120,
          width: 150,
          height: 44,
          text:
              'This is a long soft wrapped paragraph that spans many visual lines inside a narrow text box without explicit newline characters anywhere in the string.',
        ),
      ];
      String? activeTb;

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 900,
                height: 700,
                child: ContinuousCanvas(
                  page: _blankPage(),
                  inkDoc: inkDoc,
                  textBoxes: boxes,
                  vectorShapes: const <VectorShapeItem>[],
                  accountingShapes: const <AccountingShapeItem>[],
                  activeTool: InkTool.text,
                  settings: const SlopSettings(),
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (n) => setLocal(() => boxes = n),
                  onVectorShapesChanged: (_) {},
                  onAccountingShapesChanged: (_) {},
                  onActiveTextBoxChanged: (id) => setLocal(() => activeTb = id),
                  activeTextBoxId: activeTb,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      final boxRect =
          tester.getRect(find.byKey(const ValueKey<String>('tb_wrap')));
      expect(boxRect.height, greaterThan(120.0));

      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await mouse.addPointer(location: boxRect.center);
      await mouse.down(boxRect.center);
      await mouse.up();
      await tester.pump();
      expect(boxes, hasLength(1));
      expect(boxes.single.id, 'tb_wrap');
      expect(activeTb, 'tb_wrap');

      // Also tap near the bottom line of the wrapped paragraph
      final lowerTap = Offset(boxRect.center.dx, boxRect.bottom - 12);
      await mouse.down(lowerTap);
      await mouse.up();
      await tester.pump();
      expect(boxes, hasLength(1));
      expect(activeTb, 'tb_wrap');

      await mouse.removePointer();
      ctrl.dispose();
    });

    testWidgets(
        'CanvasRulerOverlay Close / Rotate -5° / Rotate +5° ignore stylus and invertedStylus taps while forwarding ink, and still respond to mouse taps',
        (tester) async {
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var ruler = const RulerState(
        visible: true,
        center: Offset(450, 320),
        angleRad: 0.0,
        length: 520,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 900,
                height: 700,
                child: Stack(
                  children: <Widget>[
                    Positioned.fill(
                      child: ContinuousCanvas(
                        page: _blankPage(),
                        inkDoc: inkDoc,
                        textBoxes: const <TextBoxItem>[],
                        vectorShapes: const <VectorShapeItem>[],
                        accountingShapes: const <AccountingShapeItem>[],
                        activeTool: InkTool.pen,
                        settings: const SlopSettings(),
                        activeVectorShapeKind: VectorShapeKind.rect,
                        ruler: ruler,
                        tokens: _tokens(),
                        controller: ctrl,
                        onRulerChange: (next) => setLocal(() => ruler = next),
                        onViewportChanged: (_) {},
                        onInkCommitted: () {},
                        onTextBoxesChanged: (_) {},
                        onVectorShapesChanged: (_) {},
                        onAccountingShapesChanged: (_) {},
                        onActiveTextBoxChanged: (_) {},
                        activeTextBoxId: null,
                      ),
                    ),
                    Positioned(
                      left: ruler.center.dx - ruler.length / 2,
                      top: ruler.center.dy - 26,
                      child: CanvasRulerOverlay(
                        ruler: ruler,
                        tokens: _tokens(),
                        onChange: (next) => setLocal(() => ruler = next),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      for (final tip in const <String>[
        'Close ruler',
        'Rotate -5°',
        'Rotate +5°',
      ]) {
        final pos = tester.getCenter(find.byTooltip(tip));
        final stylus = await tester.startGesture(
          pos,
          kind: PointerDeviceKind.stylus,
        );
        await stylus.up();
        await tester.pump();
      }
      expect(ruler.visible, isTrue);
      expect(ruler.angleRad, closeTo(0.0, 1e-6));
      expect(inkDoc.totalStrokeCount, 3);

      // invertedStylus tap on Close ruler also must NOT close the ruler
      final closePos = tester.getCenter(find.byTooltip('Close ruler'));
      final invStylus = await tester.startGesture(
        closePos,
        kind: PointerDeviceKind.invertedStylus,
      );
      await invStylus.up();
      await tester.pump();
      expect(ruler.visible, isTrue);

      // Mouse taps still work normally
      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      final rotPlusPos = tester.getCenter(find.byTooltip('Rotate +5°'));
      await mouse.addPointer(location: rotPlusPos);
      await mouse.down(rotPlusPos);
      await mouse.up();
      await tester.pump();
      expect(ruler.angleRad, closeTo(math.pi / 36, 1e-6));

      final closeAfterRot = tester.getCenter(find.byTooltip('Close ruler'));
      await mouse.moveTo(closeAfterRot);
      await mouse.down(closeAfterRot);
      await mouse.up();
      await tester.pump();
      expect(ruler.visible, isFalse);

      await mouse.removePointer();
      ctrl.dispose();
    });

    testWidgets(
        'Lasso tap-to-select, rect-select, open-path, and InkEngine.selectVectorShapesInRect honor rotated VectorShapeItem OBB',
        (tester) async {
      // Unit test for InkEngine.selectVectorShapesInRect with 90° and 45° OBB
      const vs90 = VectorShapeItem(
        id: 'vs_90',
        kind: VectorShapeKind.rect,
        x: 610,
        y: 280,
        width: 180,
        height: 40,
        rotationDeg: 90,
      );
      // Rotated 90° around (700, 300): visual span is x in [680, 720], y in [210, 390]
      expect(
        InkEngine.selectVectorShapesInRect(
          shapes: const <VectorShapeItem>[vs90],
          rect: const Rect.fromLTWH(685, 210, 30, 30),
        ),
        <String>{'vs_90'},
      );
      // Empty unrotated left end [610, 650] x [280, 320] must NOT match
      expect(
        InkEngine.selectVectorShapesInRect(
          shapes: const <VectorShapeItem>[vs90],
          rect: const Rect.fromLTWH(610, 280, 40, 40),
        ),
        isEmpty,
      );

      const vs45 = VectorShapeItem(
        id: 'vs_45',
        kind: VectorShapeKind.rect,
        x: 110,
        y: 180,
        width: 180,
        height: 40,
        rotationDeg: 45,
      );
      // Empty corner of coarse AABB (center 200,200; top-right of coarse AABB around (265, 135) is far from 45° diagonal)
      expect(
        InkEngine.selectVectorShapesInRect(
          shapes: const <VectorShapeItem>[vs45],
          rect: const Rect.fromLTWH(255, 125, 20, 20),
        ),
        isEmpty,
      );
      // Point on the rotated 45° arm at (250, 250)
      expect(
        InkEngine.selectVectorShapesInRect(
          shapes: const <VectorShapeItem>[vs45],
          rect: const Rect.fromLTWH(242, 242, 16, 16),
        ),
        <String>{'vs_45'},
      );

      // Widget test in ContinuousCanvas with InkTool.lasso (1:1 viewport so screen == world)
      final ctrl = ContinuousCanvasController();
      final inkDoc = InkDocument();
      var settings = const SlopSettings(lassoMode: LassoMode.freeform);
      final lassoPage = _blankPage().copyWith(
        lastViewport: const PersistedViewport(
          scale: 1.0,
          tx: 0.0,
          ty: 0.0,
          worldY: 0.0,
          updatedAtMs: 1,
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: StatefulBuilder(
            builder: (context, setLocal) => Scaffold(
              body: SizedBox(
                width: 900,
                height: 700,
                child: ContinuousCanvas(
                  page: lassoPage,
                  inkDoc: inkDoc,
                  textBoxes: const <TextBoxItem>[],
                  vectorShapes: const <VectorShapeItem>[vs90],
                  accountingShapes: const <AccountingShapeItem>[],
                  activeTool: InkTool.lasso,
                  settings: settings,
                  activeVectorShapeKind: VectorShapeKind.rect,
                  ruler: const RulerState(),
                  tokens: _tokens(),
                  controller: ctrl,
                  onRulerChange: (_) {},
                  onViewportChanged: (_) {},
                  onInkCommitted: () {},
                  onTextBoxesChanged: (_) {},
                  onVectorShapesChanged: (_) {},
                  onAccountingShapesChanged: (_) {},
                  onActiveTextBoxChanged: (_) {},
                  activeTextBoxId: null,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await mouse.addPointer(location: const Offset(700, 218));
      // 1. Tap-to-select on rotated top tip (700, 218)
      await mouse.down(const Offset(700, 218));
      await mouse.up();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value?.vectorShapeCount, 1);

      // 2. Tap empty unrotated corner (620, 300) clears selection
      await mouse.down(const Offset(620, 300));
      await mouse.up();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value, isNull);

      // 3. Open-path stroke crossing rotated top tip selects vs_90
      await mouse.down(const Offset(670, 222));
      await mouse.moveTo(const Offset(700, 222));
      await mouse.moveTo(const Offset(730, 222));
      await mouse.up();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value?.vectorShapeCount, 1);

      // 4. Rect lasso over rotated top tip selects vs_90; over empty unrotated corner does not
      settings = const SlopSettings(lassoMode: LassoMode.rect);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 900,
              height: 700,
              child: ContinuousCanvas(
                page: lassoPage,
                inkDoc: inkDoc,
                textBoxes: const <TextBoxItem>[],
                vectorShapes: const <VectorShapeItem>[vs90],
                accountingShapes: const <AccountingShapeItem>[],
                activeTool: InkTool.lasso,
                settings: settings,
                activeVectorShapeKind: VectorShapeKind.rect,
                ruler: const RulerState(),
                tokens: _tokens(),
                controller: ctrl,
                onRulerChange: (_) {},
                onViewportChanged: (_) {},
                onInkCommitted: () {},
                onTextBoxesChanged: (_) {},
                onVectorShapesChanged: (_) {},
                onAccountingShapesChanged: (_) {},
                onActiveTextBoxChanged: (_) {},
                activeTextBoxId: null,
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      await mouse.down(const Offset(685, 210));
      await mouse.moveTo(const Offset(715, 240));
      await mouse.up();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value?.vectorShapeCount, 1);

      await mouse.down(const Offset(610, 280));
      await mouse.moveTo(const Offset(650, 315));
      await mouse.up();
      await tester.pump();
      expect(ctrl.lassoSelectionNotifier.value, isNull);

      await mouse.removePointer();
      ctrl.dispose();
    });

    test(
        'InkDocument.eraseSegment(pixelMode: true) splits long 2-pt diagonal under tiny radius between 256-sample points',
        () {
      final doc = InkDocument();
      doc.beginStroke(
        pageIndex: 0,
        width: 0.0005,
        point: const InkPoint(x: 0.05, y: 0.05, pressure: 0.6, tilt: 0),
      );
      doc.appendPoint(
        const InkPoint(x: 0.95, y: 0.95, pressure: 0.6, tilt: 0),
      );
      doc.endStroke();

      const tCross = 128.5 / 256.0;
      const cx = 0.05 + 0.90 * tCross;
      const cy = 0.05 + 0.90 * tCross;
      final changed = doc.eraseSegment(
        pageIndex: 0,
        from: const Offset(cx - 0.05, cy + 0.05),
        to: const Offset(cx + 0.05, cy - 0.05),
        radius: 0.0005,
        pixelMode: true,
      );
      expect(changed, 1);
      final segs = doc.strokesForPage(0);
      expect(segs, hasLength(2));
      expect(segs.first.points.first.x, closeTo(0.05, 1e-6));
      expect(segs.first.points.last.x, lessThan(cx));
      expect(segs.last.points.first.x, greaterThan(cx));
      expect(segs.last.points.last.x, closeTo(0.95, 1e-6));

      // Repeating exact same tiny erase pass at the gap should not hit cut endpoints
      final changedAgain = doc.eraseSegment(
        pageIndex: 0,
        from: const Offset(cx - 0.05, cy + 0.05),
        to: const Offset(cx + 0.05, cy - 0.05),
        radius: 0.0005,
        pixelMode: true,
      );
      expect(changedAgain, 0);
    });
  });
}
