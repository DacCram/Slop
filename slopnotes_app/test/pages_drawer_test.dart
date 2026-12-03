import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/widgets/contents_drawer.dart';
import 'package:slopnotes_spike/widgets/editor_creative_dock.dart';
import 'package:slopnotes_spike/widgets/pages_drawer.dart';

import 'e2e/harness_e2e.dart';

Rect _rectOf(WidgetTester tester, Finder f) => tester.getRect(f.first);

void main() {
  testWidgets('Editor pages drawer: open, switch page, new page, contents tab',
      (tester) async {
    final h = await E2EAppHarness.create();
    final nb = h.workspaceStore.activeNotebooks.first;
    final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
    final second = await h.workspaceStore.createPage(nb.id, sec.id, 'Lecture 2');
    await h.mount(tester, viewport: E2EViewport.tabletPortrait);
    await h.openEditorFromDashboard(tester);

    await tester.tap(find.byTooltip('Toggle Sidebar'));
    await pumpSafe(tester, const Duration(milliseconds: 300));
    expect(find.byType(PagesDrawer), findsOneWidget);
    expect(
      find.byKey(ValueKey<String>('pages-drawer-page-${second.id}')),
      findsOneWidget,
    );

    // A single tap on a page title opens it straight away.
    await tester.tap(find.descendant(
      of: find.byType(PagesDrawer),
      matching: find.text('Lecture 2'),
    ));
    await pumpSafe(tester, const Duration(milliseconds: 100));
    expect(h.settingsStore.settings.lastOpenPageId, second.id);

    // New Page appends to the open section and opens it.
    final before = h.workspaceStore.pagesForSection(sec.id).length;
    await tester.tap(find.text('New Page'));
    await pumpSafe(tester, const Duration(milliseconds: 200));
    expect(h.workspaceStore.pagesForSection(sec.id).length, before + 1);

    // Contents tab shows the outline inline (embedded ContentsDrawer).
    await tester.tap(find.byKey(const ValueKey<String>('pages-drawer-tab-contents')));
    await pumpSafe(tester, const Duration(milliseconds: 300));
    expect(
      find.descendant(
        of: find.byType(PagesDrawer),
        matching: find.byType(ContentsDrawer),
      ),
      findsOneWidget,
    );
    await flushCanvasTimers(tester);
  });

  for (final size in const <Size>[Size(1024, 768), Size(768, 1024)]) {
    testWidgets('Pinned pages drawer keeps the tool rail visible at $size',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      setCustomE2EViewport(tester, size);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await h.openEditorFromDashboard(tester);
      await pumpSafe(tester, const Duration(milliseconds: 300));

      final topBarBottom = _rectOf(tester, find.byTooltip('Back to Dashboard')).bottom;
      final rail = _rectOf(tester, find.byType(EditorCreativeDock));
      expect(rail.top, greaterThanOrEqualTo(topBarBottom));
      expect(
        rail.overlaps(_rectOf(tester, find.byTooltip('Page overview'))),
        isFalse,
      );

      await tester.tap(find.byTooltip('Toggle Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 300));
      await tester.tap(find.byTooltip('Pin Sidebar'));
      await pumpSafe(tester, const Duration(milliseconds: 300));
      final drawer = _rectOf(tester, find.byType(PagesDrawer));
      final pinnedRail = _rectOf(tester, find.byType(EditorCreativeDock));
      expect(drawer.top, greaterThanOrEqualTo(topBarBottom));
      expect(drawer.overlaps(pinnedRail), isFalse);
      expect(pinnedRail.right, lessThanOrEqualTo(size.width));
      await flushCanvasTimers(tester);
    });
  }

  testWidgets('Pinned contents drawer keeps a right-hand rail visible',
      (tester) async {
    final h = await E2EAppHarness.create(
      initialSettings: const SlopSettings(toolRailSide: ToolRailSide.right),
    );
    await h.mount(tester);
    await h.openEditorFromDashboard(tester);
    await pumpSafe(tester, const Duration(milliseconds: 300));

    await tester.tap(find.byTooltip('Contents').first);
    await pumpSafe(tester, const Duration(milliseconds: 300));
    await tester.tap(find.byTooltip('Pin Contents'));
    await pumpSafe(tester, const Duration(milliseconds: 300));
    final contents = _rectOf(tester, find.byType(ContentsDrawer));
    final rail = _rectOf(tester, find.byType(EditorCreativeDock));
    expect(contents.overlaps(rail), isFalse);
    expect(rail.left, greaterThanOrEqualTo(0));
    await flushCanvasTimers(tester);
  });
}
