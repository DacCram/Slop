import 'dart:convert';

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
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/mobile_reader_view.dart';
import 'package:slopnotes_spike/widgets/mobile_shell.dart';

void main() {
  test('isPhoneCompanionViewport classifies touch phones vs tablets vs desktop', () {
    // Phone portrait & landscape with touch -> true
    expect(isPhoneCompanionViewport(const Size(390, 844), isTouch: true), isTrue);
    expect(isPhoneCompanionViewport(const Size(844, 390), isTouch: true), isTrue);
    // Tablet (iPad portrait & landscape) with touch -> false
    expect(isPhoneCompanionViewport(const Size(768, 1024), isTouch: true), isFalse);
    expect(isPhoneCompanionViewport(const Size(1024, 768), isTouch: true), isFalse);
    // Desktop boundary 480 vs 481 -> true vs false
    expect(isPhoneCompanionViewport(const Size(480, 800), isTouch: false), isTrue);
    expect(isPhoneCompanionViewport(const Size(481, 800), isTouch: false), isFalse);
    expect(isPhoneCompanionViewport(const Size(1280, 800), isTouch: false), isFalse);
  });

  testWidgets('MobileShell switches tabs, expands accordion, and opens read-only MobileReaderView',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final nb2 = await ws.createNotebook('Corporate Law', folder: 'Year 1');
    final pg2 = ws.pagesForNotebook(nb2.id).first;
    await ws.renamePage(pg2.id, 'Fiduciary Duties');
    final payload = await ws.loadPagePayload(pg2.id);
    payload.inkDoc.beginStroke(
      pageIndex: 0,
      point: const InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
    );
    payload.inkDoc.appendPoint(
      const InkPoint(x: 0.5, y: 0.3, pressure: 0.7, tilt: 0),
    );
    payload.inkDoc.endStroke();
    payload.textBoxes = <TextBoxItem>[
      const TextBoxItem(id: 'tb_1', x: 24, y: 40, text: 'Director loyalty'),
    ];
    await ws.savePagePayload(pg2.id);

    final previews = PreviewStore(storage: storage);
    final todos = TodoStore(storage: storage)..seedInMemoryForTest();
    await todos.addTodo('Read casebook');

    final tokens = SlopTokens.resolve(
      surfaceMode: settings.settings.surfaceMode,
      shadeIndex: settings.settings.effectiveShadeFor(settings.settings.surfaceMode),
      themePreset: settings.settings.themePreset,
      fontMode: settings.settings.fontMode,
    );

    var todoOpens = 0;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: MobileShell(
          tokens: tokens,
          workspace: ws,
          settingsStore: settings,
          previewStore: previews,
          todoStore: todos,
          onOpenSettings: () {},
          onOpenMigration: () {},
          onOpenTodos: () => todoOpens++,
        ),
      ),
    );
    await tester.pump();

    expect(find.textContaining('READ-ONLY COMPANION'), findsOneWidget);
    expect(find.text('CONTINUE'), findsOneWidget);
    expect(find.textContaining('JUST NOW'), findsOneWidget);
    expect(find.text('Year 1'), findsOneWidget);

    // Switch to Recent tab
    await tester.tap(find.text('Recent').last);
    await tester.pump();
    expect(find.text('Recent Pages'), findsOneWidget);

    // Switch to Search tab & search
    await tester.tap(find.text('Search').last);
    await tester.pump();
    await tester.enterText(find.byType(TextField).last, 'Fiduciary');
    await tester.pump();
    expect(find.text('Fiduciary Duties'), findsWidgets);

    // Tap To-Do button in bottom capsule
    await tester.tap(find.text('To-Do').last);
    await tester.pump();
    expect(todoOpens, 1);

    // Return to Notebooks tab and open MobileReaderView
    await tester.tap(find.text('Notebooks').last);
    await tester.pump();
    await tester.tap(find.text('Fiduciary Duties').first);
    await tester.pumpAndSettle();

    expect(find.byType(MobileReaderView), findsOneWidget);
    expect(find.text('Director loyalty'), findsOneWidget);
    expect(find.text('100%'), findsOneWidget);
    // Double-tap toggles 1.75x zoom
    await tester.tapAt(const Offset(195, 400));
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tapAt(const Offset(195, 400));
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.text('175%'), findsOneWidget);

    // Strictly read-only: no editing dock tools
    for (final tip in const <String>['Pen', 'Highlighter', 'Eraser', 'Lasso']) {
      expect(find.byTooltip(tip), findsNothing);
    }

    // Close reader and verify persisted viewport scale
    await tester.tap(find.byTooltip('Back to Notebooks'));
    await tester.pumpAndSettle();
    expect(find.byType(MobileReaderView), findsNothing);
    expect(ws.pageById(pg2.id)?.lastViewport?.scale, closeTo(1.75, 0.01));

    // Confirm no JSON serialization errors when reading workspace index
    final raw = await storage.readString('workspace_index.json');
    expect(raw, isNotNull);
    expect(() => jsonDecode(raw!), returnsNormally);
  });

  testWidgets('MobileReaderView flushes pending debounced viewport save on rapid exit',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final nb = await ws.createNotebook('Rapid Exit');
    final pg = ws.pagesForNotebook(nb.id).first;
    final payload = await ws.loadPagePayload(pg.id);
    payload.textBoxes = <TextBoxItem>[
      const TextBoxItem(id: 'tb_rapid', x: 20, y: 20, text: 'Quick check'),
    ];
    await ws.savePagePayload(pg.id);

    final tokens = SlopTokens.resolve(
      surfaceMode: settings.settings.surfaceMode,
      shadeIndex: settings.settings.effectiveShadeFor(settings.settings.surfaceMode),
      themePreset: settings.settings.themePreset,
      fontMode: settings.settings.fontMode,
    );

    var openReader = true;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: StatefulBuilder(
          builder: (context, setState) {
            if (!openReader) {
              return const Scaffold(body: Text('Closed'));
            }
            return MobileReaderView(
              tokens: tokens,
              page: pg,
              notebook: nb,
              workspace: ws,
              onClose: () => setState(() => openReader = false),
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('100%'), findsOneWidget);

    // Double-tap to zoom to 1.75x, then exit immediately (<250ms debounce)
    await tester.tapAt(const Offset(195, 400));
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tapAt(const Offset(195, 400));
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.text('175%'), findsOneWidget);

    await tester.tap(find.byTooltip('Back to Notebooks'));
    await tester.pumpAndSettle();
    expect(find.text('Closed'), findsOneWidget);
    expect(ws.pageById(pg.id)?.lastViewport?.scale, closeTo(1.75, 0.01));
  });

  testWidgets('MobileReaderView preserves both scroll offset and zoom on rapid exit',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final nb = await ws.createNotebook('Scroll Rapid Exit');
    final pg = ws.pagesForNotebook(nb.id).first;
    final payload = await ws.loadPagePayload(pg.id);
    payload.textBoxes = <TextBoxItem>[
      for (var i = 0; i < 12; i++)
        TextBoxItem(
          id: 'tb_scroll_$i',
          x: 20,
          y: 20.0 + i * 80,
          text: 'Paragraph line $i with enough text to ensure vertical scroll extent exceeds viewport height.',
        ),
    ];
    await ws.savePagePayload(pg.id);

    final tokens = SlopTokens.resolve(
      surfaceMode: settings.settings.surfaceMode,
      shadeIndex: settings.settings.effectiveShadeFor(settings.settings.surfaceMode),
      themePreset: settings.settings.themePreset,
      fontMode: settings.settings.fontMode,
    );

    var openReader = true;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: StatefulBuilder(
          builder: (context, setState) {
            if (!openReader) {
              return const Scaffold(body: Text('Closed'));
            }
            return MobileReaderView(
              tokens: tokens,
              page: pg,
              notebook: nb,
              workspace: ws,
              onClose: () => setState(() => openReader = false),
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1) Scroll vertically, then zoom, then exit immediately (<50ms < 250ms debounce)
    await tester.drag(find.byType(SingleChildScrollView).first, const Offset(0, -300));
    await tester.pump(const Duration(milliseconds: 10));
    await tester.tap(find.byTooltip('Zoom in'));
    await tester.pump(const Duration(milliseconds: 20));
    expect(find.text('125%'), findsOneWidget);

    await tester.tap(find.byTooltip('Back to Notebooks'));
    await tester.pumpAndSettle();
    expect(find.text('Closed'), findsOneWidget);
    final savedAfterScrollZoom = ws.pageById(pg.id)?.lastViewport;
    expect(savedAfterScrollZoom, isNotNull);
    expect(savedAfterScrollZoom!.scale, closeTo(1.25, 0.01));
    expect(savedAfterScrollZoom.worldY, greaterThan(0.0));

    // 2) Re-open (scroll restores), wait for debounce, zoom again, and rapid exit (<50ms)
    openReader = true;
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: StatefulBuilder(
          builder: (context, setState) {
            if (!openReader) {
              return const Scaffold(body: Text('Closed'));
            }
            return MobileReaderView(
              tokens: tokens,
              page: ws.pageById(pg.id)!,
              notebook: nb,
              workspace: ws,
              onClose: () => setState(() => openReader = false),
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 300));

    await tester.tap(find.byTooltip('Zoom in'));
    await tester.pump(const Duration(milliseconds: 20));
    expect(find.text('150%'), findsOneWidget);

    await tester.tap(find.byTooltip('Back to Notebooks'));
    await tester.pumpAndSettle();
    final savedAfterReopen = ws.pageById(pg.id)?.lastViewport;
    expect(savedAfterReopen, isNotNull);
    expect(savedAfterReopen!.scale, closeTo(1.5, 0.01));
    expect(savedAfterReopen.worldY, greaterThan(0.0));
  });
}
