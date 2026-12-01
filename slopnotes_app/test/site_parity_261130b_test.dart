import 'dart:ui' show PointerDeviceKind;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/ink/ink_engine.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/canvas_ruler.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/desk_art.dart';
import 'package:slopnotes_spike/widgets/editor_search_bar.dart';
import 'package:slopnotes_spike/widgets/share_pdf_popover.dart';
import 'package:slopnotes_spike/widgets/template_tray.dart';

void main() {
  final tokens = SlopTokens.resolve(
    surfaceMode: SlopSurfaceMode.fuchsia,
    shadeIndex: 0,
    themePreset: SlopThemePreset.rose,
    fontMode: SlopFontMode.defaultFont,
  );

  test('StrokePointSmoother smooths and finishes at lift-off point', () {
    final smoother = StrokePointSmoother(viewScale: 1.0);
    final p1 = smoother.push(
      const RawInkSample(
        x: 0.1,
        y: 0.1,
        pressure: 0.5,
        tilt: 0,
        tMs: 1000,
        isStylus: true,
      ),
      forceAccept: true,
    );
    expect(p1, isNotNull);

    final p2 = smoother.push(
      const RawInkSample(
        x: 0.2,
        y: 0.12,
        pressure: 0.6,
        tilt: 0,
        tMs: 1016,
        isStylus: true,
      ),
    );
    expect(p2, isNotNull);

    final tail = smoother.finish(
      const RawInkSample(
        x: 0.25,
        y: 0.14,
        pressure: 0.55,
        tilt: 0,
        tMs: 1032,
        isStylus: true,
      ),
    );
    expect(tail, isNotNull);
    expect(tail!.x, closeTo(0.25, 0.001));
    expect(tail.y, closeTo(0.14, 0.001));
  });

  test('Held highlighter snaps lines only and never closes into rect/ellipse', () {
    final lineStroke = InkStroke(
      id: 'hl_1',
      pageIndex: 0,
      tool: InkTool.highlighter,
      points: <InkPoint>[
        for (var i = 0; i < 10; i++)
          InkPoint(
            x: 0.1 + i * 0.04,
            y: 0.3 + (i.isEven ? 0.002 : -0.002),
            pressure: 0.5,
            tilt: 0,
          ),
      ],
    );
    final snapped = InkEngine.detectAndSnapShape(lineStroke, lineOnly: true);
    expect(snapped, isNotNull);
    expect(snapped!.points.length, greaterThanOrEqualTo(2));
    // Horizontal snap aligns y
    expect(snapped.points.first.y, closeTo(snapped.points.last.y, 0.0001));

    // A closed loop should NOT snap when lineOnly is true
    final loopStroke = InkStroke(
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
    expect(InkEngine.detectAndSnapShape(loopStroke, lineOnly: true), isNull);
  });

  test('LassoSelectionActions.tidyStrokes cleans selected pen strokes only', () {
    final pen = InkStroke(
      id: 'pen_1',
      pageIndex: 0,
      tool: InkTool.pen,
      points: <InkPoint>[
        for (var i = 0; i < 16; i++)
          InkPoint(
            x: 0.1 + i * 0.02,
            y: 0.2 + (i.isEven ? 0.004 : -0.004),
            pressure: 0.5,
            tilt: 0,
          ),
      ],
    );
    final hl = pen.copyWith(id: 'hl_1', tool: InkTool.highlighter);
    final tidied = LassoSelectionActions.tidyStrokes(
      strokes: <InkStroke>[pen, hl],
      selectedIds: const <String>{'pen_1', 'hl_1'},
      scale: 1.0,
    );
    expect(tidied.length, 2);
    // Highlighter is untouched
    expect(tidied[1].points.length, hl.points.length);
  });

  test('WorkspaceStore movePageToNotebook and updateNotebookColor persist', () async {
    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage);
    await ws.load();
    final nb1 = await ws.createNotebook('Source');
    final nb2 = await ws.createNotebook('Target');
    final pg = ws.pagesForNotebook(nb1.id).first;

    await ws.updateNotebookColor(nb2.id, '#3B82F6');
    expect(ws.notebookById(nb2.id)?.colorHex, '#3B82F6');

    final moved = await ws.movePageToNotebook(pg.id, nb2.id);
    expect(moved, isNotNull);
    expect(moved!.notebookId, nb2.id);
    expect(ws.pagesForNotebook(nb2.id).any((p) => p.id == pg.id), isTrue);
  });

  test('SlopSettings persists new studio flags', () {
    const s = SlopSettings(
      autoFadeChromeEnabled: true,
      pencilHoverPreviewEnabled: false,
      highlighterStraightenEnabled: false,
      quickNotesNotebookId: 'nb_qn',
    );
    final decoded = SlopSettings.fromJson(s.toJson());
    expect(decoded.autoFadeChromeEnabled, isTrue);
    expect(decoded.pencilHoverPreviewEnabled, isFalse);
    expect(decoded.highlighterStraightenEnabled, isFalse);
    expect(decoded.quickNotesNotebookId, 'nb_qn');
  });

  testWidgets('DeskArt InkUnderline and InkTrail render without error',
      (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: <Widget>[
              InkUnderline(color: tokens.accent),
              InkTrail(
                tokens: tokens,
                days: const <InkTrailDay>[
                  InkTrailDay(
                    date: '2026-11-29',
                    label: 'Sun',
                    count: 2,
                    ratio: 0.5,
                    isToday: false,
                  ),
                  InkTrailDay(
                    date: '2026-11-30',
                    label: 'Mon',
                    count: 4,
                    ratio: 1.0,
                    isToday: true,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 800));
    expect(find.byType(InkUnderline), findsOneWidget);
    expect(find.byType(InkTrail), findsOneWidget);
  });

  testWidgets('SharePdfPopover renders preparing, ready and error states',
      (tester) async {
    var shared = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SharePdfPopover(
            tokens: tokens,
            state: const SharePdfState(
              phase: SharePdfPhase.ready,
              fileName: 'Lecture 1.pdf',
              byteCount: 820000,
            ),
            onShareNow: () => shared = true,
            onSavePdf: () {},
            onCancel: () {},
          ),
        ),
      ),
    );
    expect(find.text('PDF READY'), findsOneWidget);
    expect(find.text('Lecture 1.pdf'), findsOneWidget);
    expect(find.text('820 KB · PDF'), findsOneWidget);
    await tester.tap(find.text('Share PDF'));
    expect(shared, isTrue);
  });

  testWidgets('TemplateTray renders 4 accounting tiles and triggers onPlace',
      (tester) async {
    AccountingTemplateTileKind? placed;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: TemplateTray(
            tokens: tokens,
            onPlace: (kind, _) => placed = kind,
          ),
        ),
      ),
    );
    expect(find.text('Profit or loss'), findsOneWidget);
    expect(find.text('Financial position'), findsOneWidget);
    await tester.tap(find.text('Profit or loss'));
    expect(placed, AccountingTemplateTileKind.spl);
  });

  testWidgets('EditorSearchBar finds text boxes and jumps to match',
      (tester) async {
    final ws = WorkspaceStore(storage: MemoryPlatformStorage());
    await ws.load();
    final nb = await ws.createNotebook('Accounting');
    final pg = ws.pagesForNotebook(nb.id).first;

    List<SearchHighlightRect> hits = const <SearchHighlightRect>[];
    double? jumpedY;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EditorSearchBar(
            tokens: tokens,
            page: pg,
            textBoxes: const <TextBoxItem>[
              TextBoxItem(
                id: 'tb1',
                x: 100,
                y: 420,
                text: 'Depreciation expense',
              ),
            ],
            outline: const <OutlineEntry>[],
            workspace: ws,
            onHitsChanged: (rects, _) => hits = rects,
            onJumpToWorldY: (y) => jumpedY = y,
            onOpenPage: (_) {},
          ),
        ),
      ),
    );

    await tester.enterText(find.byType(TextField), 'depreciation');
    await tester.pump();
    expect(hits.length, 1);
    expect(jumpedY, 420);
  });

  testWidgets('ContentsDrawer switches between Contents and Overview tabs',
      (tester) async {
    int? jumpedPage;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ContentsDrawer(
            tokens: tokens,
            outline: const <OutlineEntry>[],
            currentPage: 1,
            pageCount: 4,
            pinned: true,
            onTogglePin: () {},
            onClose: () {},
            onSelectEntry: (_) {},
            onAddChapter: () {},
            onRenameEntry: (_, _) {},
            onDeleteEntry: (_) {},
            onSetStartHere: (_) {},
            onJumpToPage: (p) => jumpedPage = p,
          ),
        ),
      ),
    );
    expect(find.text('Contents (0)'), findsOneWidget);
    await tester.tap(find.text('Overview'));
    await tester.pumpAndSettle();
    expect(find.text('Overview (4)'), findsOneWidget);
    await tester.tap(find.text('p.3'));
    expect(jumpedPage, 3);
  });

  testWidgets(
      'ContinuousCanvas pen-beats-palm cancels early touch and blocks post-pen palm',
      (tester) async {
    final inkDoc = InkDocument();
    final ctrl = ContinuousCanvasController();
    const page = NotePage(
      id: 'p1',
      notebookId: 'n1',
      sectionId: 's1',
      title: 'Test Page',
      order: 0,
      createdAtMs: 1,
      updatedAtMs: 1,
    );
    final settings = const SlopSettings().copyWith(
      fingerDrawingEnabled: true,
      autoFadeChromeEnabled: true,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SizedBox(
            width: 800,
            height: 600,
            child: ContinuousCanvas(
              page: page,
              inkDoc: inkDoc,
              textBoxes: const <TextBoxItem>[],
              activeTextBoxId: null,
              vectorShapes: const <VectorShapeItem>[],
              accountingShapes: const <AccountingShapeItem>[],
              ruler: const RulerState(),
              activeTool: InkTool.pen,
              activeVectorShapeKind: VectorShapeKind.rect,
              settings: settings,
              tokens: tokens,
              controller: ctrl,
              onRulerChange: (_) {},
              onViewportChanged: (_) {},
              onInkCommitted: () {},
              onTextBoxesChanged: (_) {},
              onActiveTextBoxChanged: (_) {},
              onVectorShapesChanged: (_) {},
              onAccountingShapesChanged: (_) {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();

    // 1. Accidental palm touch lands first.
    final palm = await tester.startGesture(
      const Offset(200, 200),
      kind: PointerDeviceKind.touch,
    );
    await palm.moveBy(const Offset(10, 10));

    // 2. Stylus lands within _kPalmLeadMs: should cancel palm stroke and draw stylus stroke.
    final stylus = await tester.startGesture(
      const Offset(300, 300),
      kind: PointerDeviceKind.stylus,
    );
    await stylus.moveBy(const Offset(40, 20));
    expect(ctrl.inkingFadeNotifier.value, isTrue);

    await palm.moveBy(const Offset(50, 50));
    await palm.up();
    await stylus.up();

    // Only the stylus stroke should exist (palm stroke was cancelled).
    expect(inkDoc.strokesForPage(0).length, 1);

    // 3. Another touch lands immediately after pen lift (< 400ms grace): rejected.
    final postPalm = await tester.startGesture(
      const Offset(150, 150),
      kind: PointerDeviceKind.touch,
    );
    await postPalm.moveBy(const Offset(40, 40));
    await postPalm.up();
    expect(inkDoc.strokesForPage(0).length, 1);

    // Flush the 650ms inkingFadeNotifier clear timer.
    await tester.pump(const Duration(milliseconds: 700));
    expect(ctrl.inkingFadeNotifier.value, isFalse);
    ctrl.dispose();
  });

  testWidgets('ContinuousCanvas LassoMode.rect selects and tidies stroke',
      (tester) async {
    final inkDoc = InkDocument();
    final ctrl = ContinuousCanvasController();
    const page = NotePage(
      id: 'p2',
      notebookId: 'n1',
      sectionId: 's1',
      title: 'Lasso Page',
      order: 0,
      createdAtMs: 1,
      updatedAtMs: 1,
    );
    final settings = const SlopSettings().copyWith(
      lassoMode: LassoMode.rect,
      fingerDrawingEnabled: true,
    );
    var committedCount = 0;

    Widget buildCanvas(InkTool tool) => MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 800,
              height: 600,
              child: ContinuousCanvas(
                page: page,
                inkDoc: inkDoc,
                textBoxes: const <TextBoxItem>[],
                activeTextBoxId: null,
                vectorShapes: const <VectorShapeItem>[],
                accountingShapes: const <AccountingShapeItem>[],
                ruler: const RulerState(),
                activeTool: tool,
                activeVectorShapeKind: VectorShapeKind.rect,
                settings: settings,
                tokens: tokens,
                controller: ctrl,
                onRulerChange: (_) {},
                onViewportChanged: (_) {},
                onInkCommitted: () => committedCount++,
                onTextBoxesChanged: (_) {},
                onActiveTextBoxChanged: (_) {},
                onVectorShapesChanged: (_) {},
                onAccountingShapesChanged: (_) {},
              ),
            ),
          ),
        );

    await tester.pumpWidget(buildCanvas(InkTool.pen));
    await tester.pump();

    // Draw a 3+ point stroke in screen space.
    final pen = await tester.startGesture(
      const Offset(200, 200),
      kind: PointerDeviceKind.stylus,
    );
    await pen.moveTo(const Offset(240, 215));
    await pen.moveTo(const Offset(280, 200));
    await pen.up();
    await tester.pump();
    expect(inkDoc.strokesForPage(0).length, 1);

    // Switch to rect lasso and enclose the drawn stroke.
    await tester.pumpWidget(buildCanvas(InkTool.lasso));
    await tester.pump();

    final lasso = await tester.startGesture(
      const Offset(160, 160),
      kind: PointerDeviceKind.stylus,
    );
    await lasso.moveTo(const Offset(320, 260));
    await lasso.up();
    await tester.pump();

    expect(find.text('Tidy'), findsOneWidget);
    await tester.tap(find.text('Tidy'));
    await tester.pump();
    expect(committedCount, 2);
    expect(ctrl.globalToWorld(const Offset(400, 300)), isNotNull);
    ctrl.dispose();
  });
}
