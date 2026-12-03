import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/command_palette.dart';

void main() {
  testWidgets('CommandPalette exposes 5 chips, searches notebooks/pages/tags, and toggles Shortcuts',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ws = WorkspaceStore(storage: MemoryPlatformStorage())
      ..seedInMemoryForTest();
    final nb = await ws.createNotebook('Accounting 116', folder: 'Year 1');
    final pg = ws.pagesForNotebook(nb.id).first;
    await ws.renamePage(pg.id, 'Consolidated Statements');
    await ws.updatePageMeta(
      pg.id,
      (c) => c.copyWith(
        webExtra: <String, Object?>{'tags': <String>['IFRS10']},
      ),
    );
    final deletedNb = await ws.createNotebook('Deleted Course');
    await ws.deleteNotebook(deletedNb.id);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

    final openedPages = <NotePage>[];
    var quickNotes = 0;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => showCommandPalette(
                  context: ctx,
                  tokens: tokens,
                  workspace: ws,
                  onOpenPage: openedPages.add,
                  onQuickNote: () => quickNotes++,
                  onOpenImport: () {},
                  onOpenLibrary: () {},
                  onOpenSettings: () {},
                ),
                child: const Text('Open Palette'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open Palette'));
    await tester.pumpAndSettle();

    // 5 Quick Action Chips
    expect(find.text('Quick Note'), findsOneWidget);
    expect(find.text('Import OneNote / PDF'), findsOneWidget);
    expect(find.text('Library'), findsOneWidget);
    expect(find.text('Shortcuts'), findsOneWidget);
    expect(find.text('Settings'), findsOneWidget);

    // Search by tag & verify deleted notebooks excluded
    await tester.enterText(find.byType(TextField).last, 'IFRS10');
    await tester.pump();
    expect(find.text('Consolidated Statements'), findsOneWidget);
    expect(find.text('Deleted Course'), findsNothing);

    // Toggle Shortcuts sheet and verify 4 groups
    await tester.tap(find.text('Shortcuts'));
    await tester.pump();
    expect(find.text('NAVIGATE'), findsOneWidget);
    expect(find.text('EDIT'), findsOneWidget);
    expect(find.text('PEN AND TOOLS'), findsOneWidget);
    expect(find.text('IPAD AND PEN'), findsOneWidget);

    // Toggle back & select via Enter
    await tester.tap(find.text('Shortcuts'));
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(openedPages.map((p) => p.id), contains(pg.id));
    expect(quickNotes, 0);
  });
}
