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
import 'package:slopnotes_spike/widgets/new_notebook_modal.dart';

void main() {
  testWidgets(
      'Dashboard renders SlopNotes wordmark, Resume card, Studio Rhythm and Notebooks',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final settings = SettingsStore();
    final ws = WorkspaceStore()..seedInMemoryForTest();
    final previews = PreviewStore();
    final todos = TodoStore();

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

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

    expect(find.text('SlopNotes'), findsOneWidget);
    expect(find.text('Notebooks'), findsOneWidget);
    expect(find.textContaining('On your desk'), findsOneWidget);
    expect(find.text('Your fortnight'), findsOneWidget);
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

  test('Default Fuchsia + Velvet Obsidian + Ruby theme has readable contrast', () {
    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

    expect(tokens.accent.toARGB32(), 0xFFF43F5E);
    expect(tokens.bg.toARGB32(), 0xFF1B0A18);
    expect(contrastRatio(tokens.text, tokens.bg), greaterThanOrEqualTo(4.5));
    expect(contrastRatio(tokens.text, tokens.surface), greaterThanOrEqualTo(4.5));
    expect(tokens.fontFamily, 'Plus Jakarta Sans');
  });

  testWidgets('NewNotebookModal matches old-site fields and default preview', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.fuchsia,
      shadeIndex: 0,
      themePreset: SlopThemePreset.rose,
      fontMode: SlopFontMode.defaultFont,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () {
                  showNewNotebookModal(
                    context: ctx,
                    tokens: tokens,
                    initialColorHex: '#F43F5E',
                  );
                },
                child: const Text('Open Modal'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open Modal'));
    await tester.pumpAndSettle();

    expect(find.text('NO'), findsOneWidget);
    expect(find.text('Untitled Notebook'), findsOneWidget);
    expect(find.text('1 sec · 1 page'), findsOneWidget);
    expect(find.text('TITLE'), findsOneWidget);
    expect(find.text('CODE (OPTIONAL)'), findsOneWidget);
    expect(find.text('FOLDER (OPTIONAL)'), findsOneWidget);
    expect(find.text('COVER JEWEL'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);
    expect(find.text('Create Notebook'), findsOneWidget);
  });
}
