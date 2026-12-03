import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/main.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';

/// Website (c0ba99e) editor features the glass redesign must keep reachable:
/// selection keyboard shortcuts, the paste pill, search commands, the page
/// switcher's "New Page" and the Contents filter.
void main() {
  Future<({WorkspaceStore ws, String Function() pageId})> pumpEditor(
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var lastPageId = '';
    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)
      ..seedInMemoryForTest()
      ..payloadLoaderOverride = (String pageId) async {
        lastPageId = pageId;
        return PagePayload(
          inkDoc: InkDocument(),
          textBoxes: <TextBoxItem>[
            const TextBoxItem(id: 'tb_a', x: 120, y: 140, text: 'alpha'),
            const TextBoxItem(id: 'tb_b', x: 120, y: 240, text: 'beta'),
          ],
          vectorShapes: <VectorShapeItem>[],
          accountingShapes: <AccountingShapeItem>[],
          outline: <OutlineEntry>[],
        );
      };
    await tester.pumpWidget(
      SlopNotesApp(
        storageOverride: storage,
        settingsStoreOverride: settings,
        workspaceStoreOverride: ws,
        previewStoreOverride: PreviewStore(storage: storage),
        todoStoreOverride: TodoStore(storage: storage)..seedInMemoryForTest(),
      ),
    );
    await tester.pump();
    await tester.tap(find.text('Resume Page'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(ContinuousCanvas), findsOneWidget);
    return (ws: ws, pageId: () => lastPageId);
  }

  Future<void> chord(WidgetTester tester, LogicalKeyboardKey key) async {
    final apple = defaultTargetPlatform == TargetPlatform.iOS ||
        defaultTargetPlatform == TargetPlatform.macOS;
    final mod =
        apple ? LogicalKeyboardKey.metaLeft : LogicalKeyboardKey.controlLeft;
    await tester.sendKeyDownEvent(mod);
    await tester.sendKeyEvent(key);
    await tester.sendKeyUpEvent(mod);
    await tester.pump();
  }

  testWidgets(
    'Mod+A/C/V, Esc, Delete and the paste pill work on the lasso selection',
    (tester) async {
      final h = await pumpEditor(tester);
      int boxes() =>
          h.ws.peekCachedPayload(h.pageId())?.textBoxes.length ?? -1;
      expect(boxes(), 2);

      await chord(tester, LogicalKeyboardKey.keyA);
      expect(find.text('2 selected'), findsOneWidget);

      await chord(tester, LogicalKeyboardKey.keyC);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pump();
      expect(find.text('2 selected'), findsNothing);

      // Lasso tool: copied content stays pasteable via the pill.
      await tester.sendKeyEvent(LogicalKeyboardKey.keyL);
      await tester.pump();
      expect(
        find.byKey(const ValueKey<String>('lasso-paste-pill')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const ValueKey<String>('lasso-paste-pill')));
      await tester.pump();
      expect(boxes(), 4);

      await chord(tester, LogicalKeyboardKey.keyV);
      expect(boxes(), 6);

      await chord(tester, LogicalKeyboardKey.keyA);
      expect(find.text('6 selected'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.delete);
      await tester.pump();
      expect(boxes(), 0);
    },
  );

  testWidgets('Arrow keys nudge the selection (Shift = 20px)', (tester) async {
    final h = await pumpEditor(tester);
    double ax() => h.ws
        .peekCachedPayload(h.pageId())!
        .textBoxes
        .firstWhere((t) => t.id == 'tb_a')
        .x;
    await chord(tester, LogicalKeyboardKey.keyA);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump();
    expect(ax(), 124);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.pump();
    expect(ax(), 104);
  });

  testWidgets('? opens the keyboard shortcut sheet', (tester) async {
    await pumpEditor(tester);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.slash, character: '?');
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.pumpAndSettle();
    expect(find.text('Nudge selection'), findsOneWidget);
  });

  testWidgets('Editor search offers website commands', (tester) async {
    await pumpEditor(tester);
    final field = find.descendant(
      of: find.byWidgetPredicate(
        (w) => w.runtimeType.toString() == 'EditorSearchBar',
      ),
      matching: find.byType(TextField),
    );
    expect(field, findsOneWidget);
    await tester.tap(field);
    await tester.enterText(field, 'go to');
    await tester.pump();
    final cmd = find.byKey(
      const ValueKey<String>('editor-search-command-go-to-page'),
    );
    expect(cmd, findsOneWidget);
    await tester.tap(cmd);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byKey(const ValueKey<String>('editor-search-command-go-to-page')),
        findsNothing);
  });

  testWidgets('Page switcher creates a new page', (tester) async {
    final h = await pumpEditor(tester);
    final before = h.ws.activePages.length;
    await tester.tap(find.byTooltip('Switch page (double-click to rename)'));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const ValueKey<String>('page-switcher-new-page')),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(h.ws.activePages.length, before + 1);
  });

  testWidgets('Contents drawer filters long outlines', (tester) async {
    final outline = <OutlineEntry>[
      for (var i = 1; i <= 30; i++)
        OutlineEntry(
          id: 'o$i',
          title: i == 17 ? 'Deferred tax' : 'Chapter $i',
          pageNumber: i,
        ),
    ];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SizedBox(
            width: 320,
            height: 700,
            child: ContentsDrawer(
              tokens: SlopTokens.resolve(
                surfaceMode: SlopSurfaceMode.system,
                shadeIndex: 0,
                themePreset: SlopThemePreset.terracotta,
                fontMode: SlopFontMode.sans,
              ),
              outline: outline,
              currentPage: 1,
              pinned: false,
              onTogglePin: () {},
              onClose: () {},
              onSelectEntry: (_) {},
              onAddChapter: () {},
              onRenameEntry: (_, _) {},
              onDeleteEntry: (_) {},
              onSetStartHere: (_) {},
            ),
          ),
        ),
      ),
    );
    final filter = find.descendant(
      of: find.byKey(const ValueKey<String>('outline-filter')),
      matching: find.byType(TextField),
    );
    expect(filter, findsOneWidget);
    await tester.enterText(filter, 'deferred');
    await tester.pump();
    expect(find.textContaining('Deferred tax'), findsOneWidget);
    expect(find.textContaining('Chapter 3'), findsNothing);
  });
}
