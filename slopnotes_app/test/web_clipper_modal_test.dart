import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/web_clipper_modal.dart';

void main() {
  testWidgets('WebClipperModal fetches via /api/clip and saves annotatable PDF printout page',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = MemoryPlatformStorage();
    final ws = WorkspaceStore(storage: storage)..seedInMemoryForTest();
    final settings = SettingsStore(storage: storage)..seedInMemoryForTest();
    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

    final client = MockClient((req) async {
      if (req.url.path == '/api/clip') {
        final body = jsonDecode(req.body) as Map<String, dynamic>;
        if (body['url'].toString().contains('127.0.0.1')) {
          return http.Response(
            jsonEncode(<String, Object?>{
              'error': 'Private or local network URLs are not allowed',
            }),
            403,
          );
        }
        return http.Response(
          jsonEncode(<String, Object?>{
            'ok': true,
            'title': 'IFRS 15 Revenue Summary',
            'url': 'https://example.com/ifrs15',
            'text': 'Five-step revenue recognition model for contracts.',
          }),
          200,
        );
      }
      return http.Response('{}', 404);
    });
    addTearDown(client.close);

    final opened = <NotePage>[];
    await tester.pumpWidget(
      MaterialApp(
        theme: tokens.toThemeData(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => showWebClipperModal(
                  context: ctx,
                  tokens: tokens,
                  workspace: ws,
                  settingsStore: settings,
                  onOpenPage: opened.add,
                  httpClient: client,
                ),
                child: const Text('Open Clipper'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open Clipper'));
    await tester.pumpAndSettle();

    // Private URL returns 403 error message cleanly
    await tester.enterText(find.byType(TextField).at(1), 'http://127.0.0.1/test');
    await tester.tap(find.text('Fetch Page'));
    await tester.pumpAndSettle();
    expect(
      find.text('Private or local network URLs are not allowed'),
      findsOneWidget,
    );

    // Valid URL populates title and content
    await tester.enterText(
      find.byType(TextField).at(1),
      'https://example.com/ifrs15',
    );
    await tester.tap(find.text('Fetch Page'));
    await tester.pumpAndSettle();
    expect(find.text('IFRS 15 Revenue Summary'), findsOneWidget);

    // Save as Annotatable Page creates blank page with PDF printout
    await tester.tap(find.text('Save as Annotatable Page'));
    await tester.pumpAndSettle();

    expect(opened, hasLength(1));
    final created = opened.single;
    expect(created.title, 'IFRS 15 Revenue Summary');
    expect(created.printouts, hasLength(1));
    expect(created.printouts.first.kind, PrintoutKind.pdf);
    expect(created.webExtra?['source'], 'web-clipper');
    expect(await storage.exists(created.printouts.first.storedPath), isTrue);
  });
}
