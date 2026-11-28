import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/screens/dashboard_screen.dart';
import 'package:slopnotes_spike/services/preview_store.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/todo_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/accounting_shape_layer.dart';

void main() {
  testWidgets(
      'Dashboard renders SlopNotes wordmark, Resume card, Studio Rhythm and Notebooks',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final tmp = Directory.systemTemp.createTempSync('slop_ui_test_');
    addTearDown(() {
      if (tmp.existsSync()) tmp.deleteSync(recursive: true);
    });

    final settings = SettingsStore(rootDirectory: tmp);
    final ws = WorkspaceStore(rootDirectory: tmp);
    final previews = PreviewStore(rootDirectory: tmp);
    final todos = TodoStore(rootDirectory: tmp);

    debugPrint('UI_TEST: 1 before runAsync');
    await tester.runAsync(() async {
      await settings.load();
      await ws.load();
      await todos.load();
    });
    debugPrint('UI_TEST: 2 after runAsync');

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

    debugPrint('UI_TEST: 3 before pumpWidget');
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: DashboardScreen(
          tokens: tokens,
          workspace: ws,
          settingsStore: settings,
          previewStore: previews,
          todoStore: todos,
          onOpenPage: (_) {},
          onOpenNotebook: (_) {},
          onOpenLibrary: (_) {},
          onImportDocument: () {},
        ),
      ),
    );
    debugPrint('UI_TEST: 4 after pumpWidget');

    expect(find.text('SlopNotes'), findsOneWidget);
    expect(find.text('Notebooks'), findsOneWidget);
    expect(find.text('RESUME'), findsOneWidget);
    expect(find.text('STUDIO RHYTHM'), findsOneWidget);
    expect(find.text('RECENT PAGES'), findsOneWidget);
  });

  testWidgets('AccountingShapeLayer ignores pointer when inkToolActive is true',
      (WidgetTester tester) async {
    var tapped = false;
    final blank = AccountingShapeItem.createBlank(
      id: 't1',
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
                shapes: <AccountingShapeItem>[blank],
                inkToolActive: true,
                selectedId: null,
                darkPaper: false,
                onSelect: (_) => tapped = true,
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
    expect(tapped, isFalse);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );
    expect(tokens.isDark, isTrue);
  });
}
