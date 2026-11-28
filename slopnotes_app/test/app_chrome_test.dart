import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/build_info.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/save_state.dart';
import 'package:slopnotes_spike/models/stylus_sample.dart';
import 'package:slopnotes_spike/theme.dart';
import 'package:slopnotes_spike/widgets/app_chrome.dart';

Widget wrap(Widget child) {
  return MaterialApp(
    theme: buildSlopTheme(),
    home: Scaffold(body: child),
  );
}

void main() {
  testWidgets('top bar shows document identity, saved state and build', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final save = ValueNotifier<SaveState>(
      SaveState.saved(DateTime(2026, 1, 2, 3, 4, 5)),
    );
    addTearDown(save.dispose);

    await tester.pumpWidget(
      wrap(
        SlopTopBar(
          documentName: 'Lecture 04.pdf',
          pageCount: 12,
          saveState: save,
          onOpenPdf: () {},
          onRetrySave: () {},
          busy: false,
        ),
      ),
    );

    expect(find.text('Lecture 04.pdf'), findsOneWidget);
    expect(find.text('PDF · 12 pages'), findsOneWidget);
    expect(find.textContaining('Saved '), findsOneWidget);
    expect(find.textContaining('build $kBuildNumber'), findsOneWidget);
    expect(find.text('Open PDF'), findsOneWidget);
  });

  testWidgets('saved indicator reflects saving and failed states', (
    WidgetTester tester,
  ) async {
    final save = ValueNotifier<SaveState>(const SaveState.saving());
    addTearDown(save.dispose);
    var retries = 0;

    await tester.pumpWidget(
      wrap(
        SavedIndicator(
          state: save,
          compact: false,
          onRetry: () => retries++,
        ),
      ),
    );

    expect(find.text('Saving…'), findsOneWidget);

    save.value = const SaveState.failed('disk full');
    await tester.pump();

    expect(find.text('Save failed · retry'), findsOneWidget);
    await tester.tap(find.text('Save failed · retry'));
    expect(retries, 1);
  });

  testWidgets('bottom bar disables clear when the page has no ink', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final page = ValueNotifier<int>(0);
    final zoom = ValueNotifier<double>(1);
    final live = ValueNotifier<StylusSample?>(null);
    addTearDown(page.dispose);
    addTearDown(zoom.dispose);
    addTearDown(live.dispose);

    var cleared = 0;

    await tester.pumpWidget(
      wrap(
        SizedBox(
          width: 1100,
          child: SlopBottomBar(
            tool: InkTool.pen,
            onToolChanged: (_) {},
            page: page,
            zoom: zoom,
            pageCount: 3,
            ink: InkDocument(),
            onClearPage: () => cleared++,
            onResetZoom: () {},
            liveInput: live,
          ),
        ),
      ),
    );

    expect(find.text('Page 1 / 3'), findsOneWidget);
    expect(find.text('100%'), findsOneWidget);
    expect(find.text('Touch scrolls · Pencil inks'), findsOneWidget);

    final clear = tester.widget<TextButton>(
      find.widgetWithText(TextButton, 'Clear page'),
    );
    expect(clear.onPressed, isNull);
    expect(cleared, 0);
  });
}
