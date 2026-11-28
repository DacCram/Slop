import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/services/platform_storage_io.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/utils/os_shortcuts.dart';

void main() {
  test('all 11 surface modes x 6 shades resolve with readable contrast', () {
    for (final modeInfo in kSurfaceModes) {
      expect(modeInfo.shades.length, 6);
      for (var i = 0; i < 6; i++) {
        for (final preset in SlopThemePreset.values) {
          final tokens = SlopTokens.resolve(
            surfaceMode: modeInfo.mode,
            shadeIndex: i,
            themePreset: preset,
            fontMode: SlopFontMode.defaultFont,
          );
          expect(contrastRatio(tokens.text, tokens.bg), greaterThan(4.0));
        }
      }
    }
  });

  test('OS shortcuts never show Mac symbols on Windows or Linux', () {
    final win = OsShortcuts.detect(TargetPlatform.windows);
    final linux = OsShortcuts.detect(TargetPlatform.linux);
    final ios = OsShortcuts.detect(TargetPlatform.iOS);

    expect(win.format('Mod+K'), 'Ctrl+K');
    expect(linux.format('Mod+Shift+Z'), 'Ctrl+Shift+Z');
    expect(win.format('Mod+K').contains('⌘'), isFalse);
    expect(ios.format('Mod+K'), '⌘K');
  });

  test('per-tool thicknesses and secrets persist atomically', () async {
    final tmp = await Directory.systemTemp.createTemp('slop_settings_test_');
    addTearDown(() => tmp.delete(recursive: true));

    final store = SettingsStore(storage: IoPlatformStorage(rootDirectory: tmp));
    await store.load();
    await store.update(
      store.settings.copyWith(
        penThickness: 6.5,
        highlighterThickness: 24.0,
        eraserThickness: 32.0,
        handwritingCleanupEnabled: true,
        shapeSnapEnabled: false,
      ),
    );
    await store.updateSecrets(
      geminiApiKey: 'test-gemini-secret',
      slopcardsToken: 'test-todo-token',
    );

    final reopened = SettingsStore(storage: IoPlatformStorage(rootDirectory: tmp));
    await reopened.load();
    expect(reopened.settings.penThickness, 6.5);
    expect(reopened.settings.highlighterThickness, 24.0);
    expect(reopened.settings.eraserThickness, 32.0);
    expect(reopened.settings.handwritingCleanupEnabled, isTrue);
    expect(reopened.settings.shapeSnapEnabled, isFalse);
    expect(reopened.geminiApiKey, 'test-gemini-secret');
    expect(reopened.slopcardsToken, 'test-todo-token');
  });
}
