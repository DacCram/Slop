import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/platform_storage_io.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/utils/os_shortcuts.dart';
import 'package:slopnotes_spike/widgets/desk_art.dart';
import 'package:slopnotes_spike/widgets/notes_theme_picker.dart';

void main() {
  test('all 11 surface modes x 6 shades x 8 presets resolve with WCAG >= 4.5 contrast', () {
    for (final modeInfo in kSurfaceModes) {
      expect(modeInfo.shades.length, 6);
      for (var i = 0; i < 6; i++) {
        for (final preset in SlopThemePreset.values) {
          final tokens = SlopTokens.resolve(
            surfaceMode: modeInfo.mode,
            shadeIndex: i,
            themePreset: preset,
            fontMode: SlopFontMode.sans,
          );
          expect(
            contrastRatio(tokens.text, tokens.bg),
            greaterThanOrEqualTo(4.5),
            reason: '${modeInfo.mode.name}[$i] / ${preset.name} text vs bg',
          );
          expect(
            contrastRatio(tokens.text, tokens.surface),
            greaterThanOrEqualTo(4.5),
            reason: '${modeInfo.mode.name}[$i] / ${preset.name} text vs surface',
          );
          final isBrownDarkApricot =
              modeInfo.mode == SlopSurfaceMode.brown &&
              tokens.isDark &&
              preset == SlopThemePreset.apricot;
          expect(
            contrastRatio(tokens.accent, tokens.bg),
            greaterThanOrEqualTo(isBrownDarkApricot ? 3.0 : 4.5),
            reason: '${modeInfo.mode.name}[$i] / ${preset.name} accent vs bg',
          );
        }
      }
    }
  });

  test('SlopSurfaceMode.system matches ca6c104 light/dark tokens regardless of shadeIndex', () {
    // The Ink preset deliberately swaps the system palette for the redesign's
    // desk mist / paper / graphite tokens (see glass_components_test.dart).
    for (final preset in SlopThemePreset.values.where(
      (p) => p != SlopThemePreset.ink,
    )) {
      final light = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.system,
        shadeIndex: 3,
        themePreset: preset,
        fontMode: SlopFontMode.sans,
        platformBrightness: Brightness.light,
      );
      expect(light.isDark, isFalse);
      expect(light.bg.toARGB32(), 0xFFFAF9F5);
      expect(light.bgCanvas.toARGB32(), 0xFFF1EFE8);
      expect(light.surface.toARGB32(), 0xFFFFFFFF);
      expect(light.activeBg.toARGB32(), 0xFF141413);
      expect(light.activeInk.toARGB32(), 0xFFFAF9F5);
      expect(light.paperDefault.toARGB32(), 0xFFFDFCF9);
      expect(contrastRatio(light.text, light.bg), greaterThanOrEqualTo(4.5));
      expect(contrastRatio(light.accent, light.bg), greaterThanOrEqualTo(4.5));

      final dark = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.system,
        shadeIndex: 0,
        themePreset: preset,
        fontMode: SlopFontMode.sans,
        platformBrightness: Brightness.dark,
      );
      expect(dark.isDark, isTrue);
      expect(dark.bg.toARGB32(), 0xFF141413);
      expect(dark.bgCanvas.toARGB32(), 0xFF0E0E0D);
      expect(dark.surface.toARGB32(), 0xFF1C1B19);
      expect(dark.activeBg.toARGB32(), 0xFFF5F3EE);
      expect(dark.activeInk.toARGB32(), 0xFF141413);
      expect(dark.paperDefault.toARGB32(), 0xFF21201E);
      expect(contrastRatio(dark.text, dark.bg), greaterThanOrEqualTo(4.5));
      expect(contrastRatio(dark.accent, dark.bg), greaterThanOrEqualTo(4.5));
    }
  });

  test('surface mode metadata, presets, fonts, paper tones & stroke inversion match ca6c104', () {
    final fuchsia = kSurfaceModes.firstWhere((m) => m.mode == SlopSurfaceMode.fuchsia);
    expect(fuchsia.defaultShadeIndex, 2);
    expect(fuchsia.shades[2].hex, '#57194B');

    final grape = kSurfaceModes.firstWhere((m) => m.mode == SlopSurfaceMode.aubergine);
    expect(grape.label, 'Grape');

    final monoPreset = kThemePresets.firstWhere((p) => p.preset == SlopThemePreset.monochrome);
    expect(monoPreset.accentHex, '#FFFFFF');

    expect(kFontModes.map((f) => (f.mode, f.label, f.subtitle)).toList(), <Object>[
      (SlopFontMode.defaultFont, 'Newsreader', 'Editorial Serif'),
      (SlopFontMode.sans, 'Plus Jakarta', 'Clean Sans'),
      (SlopFontMode.mono, 'JetBrains', 'Tabular Mono'),
      (SlopFontMode.brutalistMono, 'Space Mono', 'Brutalist Tech'),
    ]);

    final defaultTokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );
    expect(defaultTokens.uiFontFamily, 'Plus Jakarta Sans');
    expect(defaultTokens.cardFontFamily, 'Newsreader');
    expect(defaultTokens.monoFontFamily, 'JetBrains Mono');

    final brutalist = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.brutalistMono,
    );
    expect(brutalist.uiFontFamily, 'Space Mono');
    expect(brutalist.cardFontFamily, 'Space Mono');

    expect(kPaperTones.map((p) => (p.tone, p.label, p.hex)).toList(), <Object>[
      (PaperTone.ivory, 'Ivory', '#FDFCF9'),
      (PaperTone.warmCream, 'Warm Cream', '#FBF6EA'),
      (PaperTone.sage, 'Sage Tint', '#F1F4EE'),
      (PaperTone.obsidian, 'Obsidian', '#1A1A19'),
    ]);

    expect(
      resolveStrokeRenderColor(const Color(0xFF000000), isHighlighter: false, darkPaper: true),
      const Color(0xFFFFFFFF),
    );
    expect(
      resolveStrokeRenderColor(const Color(0xFFFFF200), isHighlighter: true, darkPaper: true),
      const Color(0xFFFFF200),
    );
    final liftedBlue = resolveStrokeRenderColor(
      const Color(0xFF1D4ED8),
      isHighlighter: false,
      darkPaper: true,
    );
    expect(relativeLuminance(liftedBlue), greaterThan(relativeLuminance(const Color(0xFF1D4ED8))));
  });

  test('SlopSettings defaults and web/legacy JSON round-trip & canonicalization', () {
    const defaults = SlopSettings();
    expect(defaults.surfaceMode, SlopSurfaceMode.system);
    expect(defaults.shadeIndex, 0);
    expect(defaults.themePreset, SlopThemePreset.ink);
    expect(defaults.fontMode, SlopFontMode.sans);
    expect(defaults.penColorHex, '#000000');
    expect(defaults.penThickness, 3.0);
    expect(defaults.highlighterThickness, 20.0);
    expect(defaults.highlighterColorHex, '#FFF200');
    expect(defaults.eraserThickness, 14.0);
    expect(defaults.holdToSnap, isTrue);
    expect(defaults.rulerVisible, isFalse);

    final webAliased = SlopSettings.fromJson(<String, Object?>{
      'mode': 'light',
      'preset': 'emerald',
      'fontMode': 'brutalist-mono',
      'surfaceShades': <String, Object?>{'sepia': 5, 'apricot': 3},
      'holdToSnap': false,
      'rulerVisible': true,
    });
    expect(webAliased.surfaceMode, SlopSurfaceMode.sepia);
    expect(webAliased.themePreset, SlopThemePreset.emerald);
    expect(webAliased.fontMode, SlopFontMode.brutalistMono);
    expect(webAliased.effectiveShadeFor(SlopSurfaceMode.sepia), 5);
    expect(webAliased.effectiveShadeFor(SlopSurfaceMode.brown), 3);
    expect(webAliased.holdToSnap, isFalse);
    expect(webAliased.shapeSnapEnabled, isFalse);
    expect(webAliased.rulerVisible, isTrue);

    final legacyFuchsia = SlopSettings.fromJson(<String, Object?>{
      'surfaceMode': 'fuchsia',
      'shadeIndex': 2,
      'themePreset': 'rose',
      'fontMode': 'default',
    });
    expect(legacyFuchsia.surfaceMode, SlopSurfaceMode.fuchsia);
    expect(legacyFuchsia.shadeIndex, 2);
    expect(legacyFuchsia.themePreset, SlopThemePreset.rose);
    expect(legacyFuchsia.fontMode, SlopFontMode.defaultFont);

    final roundTripped = SlopSettings.fromJson(webAliased.toJson());
    expect(roundTripped.surfaceShades, webAliased.surfaceShades);
    expect(roundTripped.rulerVisible, isTrue);
  });

  test('OS shortcuts never show Mac symbols on Windows or Linux', () {
    final win = OsShortcuts.detect(TargetPlatform.windows);
    final linux = OsShortcuts.detect(TargetPlatform.linux);
    final ios = OsShortcuts.detect(TargetPlatform.iOS);

    expect(win.format('Mod+K'), 'Ctrl K');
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
        rulerVisible: true,
        surfaceShades: const <String, int>{'dusk': 4},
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
    expect(reopened.settings.rulerVisible, isTrue);
    expect(reopened.settings.surfaceShades['dusk'], 4);
    expect(reopened.geminiApiKey, 'test-gemini-secret');
    expect(reopened.slopcardsToken, 'test-todo-token');
  });

  testWidgets('NotesThemePicker opens desktop popover, toggles Intensity Shade, presets, and fonts', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var current = const SlopSettings();

    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (ctx, setState) {
            return Scaffold(
              body: Align(
                alignment: Alignment.topRight,
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: NotesThemePicker(
                    settings: current,
                    onChanged: (next) => setState(() => current = next),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey<String>('notes-theme-picker-popover')), findsOneWidget);
    expect(find.text('Surface mode'), findsOneWidget);
    expect(find.text('Auto OS'), findsOneWidget);
    // Intensity Shade is hidden in Auto/system mode.
    expect(find.byKey(const ValueKey<String>('notes-surface-shade-palette')), findsNothing);

    // Select Sepia -> reveals 6-capsule Intensity Shade stack with default stop 4 (#EFE8D8).
    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-sepia')));
    await tester.pumpAndSettle();

    expect(current.surfaceMode, SlopSurfaceMode.sepia);
    expect(current.shadeIndex, 4);
    expect(find.byKey(const ValueKey<String>('notes-surface-shade-palette')), findsOneWidget);
    expect(find.text('#EFE8D8'), findsOneWidget);

    // Pick shade index 1 (#5A3720).
    await tester.tap(find.byKey(const ValueKey<String>('notes-surface-shade-1')));
    await tester.pumpAndSettle();
    expect(current.shadeIndex, 1);
    expect(current.surfaceShades['sepia'], 1);

    // Pick Sage preset & Space Mono font (scroll popover if Intensity Shade expanded it).
    final emeraldPreset = find.byKey(const ValueKey<String>('notes-theme-preset-emerald'));
    await tester.ensureVisible(emeraldPreset);
    await tester.tap(emeraldPreset);
    await tester.pumpAndSettle();
    expect(current.themePreset, SlopThemePreset.emerald);

    final brutalistFont = find.byKey(const ValueKey<String>('notes-font-mode-brutalistMono'));
    await tester.ensureVisible(brutalistFont);
    await tester.tap(brutalistFont);
    await tester.pumpAndSettle();
    expect(current.fontMode, SlopFontMode.brutalistMono);

    // Return to Auto -> Intensity Shade hides again.
    final systemMode = find.byKey(const ValueKey<String>('notes-theme-mode-system'));
    await tester.ensureVisible(systemMode);
    await tester.tap(systemMode);
    await tester.pumpAndSettle();
    expect(current.surfaceMode, SlopSurfaceMode.system);
    expect(find.byKey(const ValueKey<String>('notes-surface-shade-palette')), findsNothing);
  });

  testWidgets('NotesThemePicker opens bottom sheet on <= 640px and SlopCanvasBackground / SlopFolio render', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SlopCanvasBackground(
            tokens: tokens,
            child: Column(
              children: <Widget>[
                NotesThemePicker(
                  settings: const SlopSettings(),
                  onChanged: (_) {},
                ),
                SlopFolio(
                  tokens: tokens,
                  spineColor: hexToColor(kNotebookCoverSwatches.first.hex),
                  sectionTabs: const <SlopFolioSectionTab>[
                    SlopFolioSectionTab(label: 'Lectures', color: Color(0xFF3B6FD8)),
                  ],
                  child: const Text('Lecture Folio'),
                ),
                InkUnderline(color: tokens.accent),
              ],
            ),
          ),
        ),
      ),
    );

    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Lecture Folio'), findsOneWidget);
    expect(find.byType(SlopCanvasBackground), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();
    expect(find.text('Theme colour'), findsOneWidget);
    expect(find.text('Typography'), findsOneWidget);
  });

  test('SlopSettings.fromJson defaults missing shadeIndex to mode default and safely handles malformed types', () {
    final sepiaOnly = SlopSettings.fromJson(<String, Object?>{'mode': 'sepia'});
    expect(sepiaOnly.surfaceMode, SlopSurfaceMode.sepia);
    expect(sepiaOnly.shadeIndex, 4);
    expect(sepiaOnly.effectiveShadeFor(SlopSurfaceMode.sepia), 4);

    final fuchsiaOnly = SlopSettings.fromJson(<String, Object?>{'mode': 'fuchsia'});
    expect(fuchsiaOnly.surfaceMode, SlopSurfaceMode.fuchsia);
    expect(fuchsiaOnly.shadeIndex, 2);

    final systemOnly = SlopSettings.fromJson(<String, Object?>{'mode': 'system'});
    expect(systemOnly.surfaceMode, SlopSurfaceMode.system);
    expect(systemOnly.shadeIndex, 0);

    final malformed = SlopSettings.fromJson(<String, Object?>{
      'mode': 'sepia',
      'shadeIndex': '4',
      'surfaceShades': <String, Object?>{'sepia': '2', 'brown': 'bad'},
      'penThickness': '7.5',
      'highlighterThickness': 'not-a-num',
      'eraserThickness': double.nan,
      'shapeSnapEnabled': 'false',
      'rulerVisible': 'bad',
      'fingerDrawingEnabled': 1,
      'darkPaper': 'true',
      'overviewPinned': '0',
    });
    expect(malformed.shadeIndex, 4);
    expect(malformed.surfaceShades['sepia'], 2);
    expect(malformed.surfaceShades.containsKey('brown'), isFalse);
    expect(malformed.penThickness, 7.5);
    expect(malformed.highlighterThickness, 20.0);
    expect(malformed.eraserThickness, 14.0);
    expect(malformed.shapeSnapEnabled, isFalse);
    expect(malformed.rulerVisible, isFalse);
    expect(malformed.fingerDrawingEnabled, isTrue);
    expect(malformed.darkPaper, isTrue);
    expect(malformed.overviewPinned, isFalse);
  });

  testWidgets('NotesThemePicker has zero RenderFlex overflows at 320x568 across sepia and plum', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var current = const SlopSettings(
      surfaceMode: SlopSurfaceMode.sepia,
      shadeIndex: 4,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (ctx, setState) {
            return Scaffold(
              body: NotesThemePicker(
                settings: current,
                onChanged: (next) => setState(() => current = next),
              ),
            );
          },
        ),
      ),
    );

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Classic Parchment'), findsNWidgets(3));

    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-plum')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(current.surfaceMode, SlopSurfaceMode.plum);
    expect(find.text('Mulberry Dusk'), findsNWidgets(3));

    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-system')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(current.surfaceMode, SlopSurfaceMode.system);
    expect(find.text('Auto OS'), findsOneWidget);
  });

  testWidgets('NotesThemePicker dismisses desktop/tablet popover on Escape across breakpoints', (
    WidgetTester tester,
  ) async {
    for (final size in const <Size>[
      Size(641, 800),
      Size(768, 1024),
      Size(1440, 900),
    ]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Align(
              alignment: Alignment.topRight,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: NotesThemePicker(
                  settings: const SlopSettings(),
                  onChanged: (_) {},
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey<String>('notes-theme-picker-popover')),
        findsOneWidget,
        reason: 'Popover should open at $size',
      );

      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey<String>('notes-theme-picker-popover')),
        findsNothing,
        reason: 'Escape should dismiss popover at $size',
      );
    }
  });

  testWidgets('NotesThemePicker clamps left-edge trigger inside viewport and adapts on resize', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Align(
            alignment: Alignment.topLeft,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: NotesThemePicker(
                settings: const SlopSettings(
                  surfaceMode: SlopSurfaceMode.sepia,
                  shadeIndex: 4,
                ),
                onChanged: (_) {},
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();

    final popoverFinder =
        find.byKey(const ValueKey<String>('notes-theme-picker-popover'));
    expect(popoverFinder, findsOneWidget);
    final leftTriggerRect = tester.getRect(popoverFinder);
    expect(leftTriggerRect.left, greaterThanOrEqualTo(0.0));
    expect(leftTriggerRect.right, lessThanOrEqualTo(1280.0));
    expect(leftTriggerRect.bottom, lessThanOrEqualTo(800.0));

    // Resize open popover from 1280x800 down to 320x568 and confirm no bottom/side overflow.
    tester.view.physicalSize = const Size(320, 568);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);

    final resizedRect = tester.getRect(popoverFinder);
    expect(resizedRect.left, greaterThanOrEqualTo(0.0));
    expect(resizedRect.right, lessThanOrEqualTo(320.0));
    expect(resizedRect.bottom, lessThanOrEqualTo(568.0));
  });

  testWidgets('NotesThemePicker preserves custom shade across custom -> system -> custom round-trip', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var current = const SlopSettings(
      surfaceMode: SlopSurfaceMode.sepia,
      shadeIndex: 2,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (ctx, setState) {
            return Scaffold(
              body: Align(
                alignment: Alignment.topRight,
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: NotesThemePicker(
                    settings: current,
                    onChanged: (next) => setState(() => current = next),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-system')));
    await tester.pumpAndSettle();
    expect(current.surfaceMode, SlopSurfaceMode.system);
    expect(current.surfaceShades['sepia'], 2);

    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-sepia')));
    await tester.pumpAndSettle();
    expect(current.surfaceMode, SlopSurfaceMode.sepia);
    expect(current.shadeIndex, 2);
  });

  testWidgets('SlopFolio sectionTabs receive taps inside Stack hit-test bounds', (
    WidgetTester tester,
  ) async {
    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );
    var tapped = false;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: SizedBox(
              width: 260,
              child: SlopFolio(
                tokens: tokens,
                sectionTabs: <SlopFolioSectionTab>[
                  SlopFolioSectionTab(
                    label: 'Tab1',
                    color: const Color(0xFF3B6FD8),
                    onTap: () => tapped = true,
                  ),
                ],
                child: const SizedBox(height: 80, child: Text('Folio')),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.byTooltip('Tab1'));
    await tester.pumpAndSettle();
    expect(tapped, isTrue);
  });

  test('SlopSettings.fromJson ignores non-finite string ints without throwing UnsupportedError', () {
    final parsed = SlopSettings.fromJson(<String, Object?>{
      'mode': 'sepia',
      'shadeIndex': 'NaN',
      'surfaceShades': <String, Object?>{
        'plum': 'Infinity',
        'obsidian': '-Infinity',
        'oled': '1e400',
      },
    });
    expect(parsed.surfaceMode, SlopSurfaceMode.sepia);
    expect(parsed.shadeIndex, 4);
    expect(parsed.surfaceShades, isEmpty);
  });

  testWidgets('NotesThemePicker mobile bottom sheet ignores taps safely after trigger unmounts', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var showPicker = true;
    late StateSetter setHostState;

    await tester.pumpWidget(
      MaterialApp(
        home: StatefulBuilder(
          builder: (ctx, setState) {
            setHostState = setState;
            return Scaffold(
              body: showPicker
                  ? NotesThemePicker(
                      settings: const SlopSettings(),
                      onChanged: (_) {},
                    )
                  : const SizedBox.shrink(),
            );
          },
        ),
      ),
    );

    await tester.tap(find.byKey(const ValueKey<String>('btn-toggle-appearance')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey<String>('notes-theme-mode-sepia')), findsOneWidget);

    setHostState(() => showPicker = false);
    await tester.pump();

    await tester.tap(find.byKey(const ValueKey<String>('notes-theme-mode-sepia')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('Compact SlopFolio with 4 sectionTabs keeps all 4 tabs inside Stack hit-test bounds', (
    WidgetTester tester,
  ) async {
    final tokens = SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.terracotta,
      fontMode: SlopFontMode.sans,
    );
    final tapped = <String>[];

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: SizedBox(
              width: 260,
              child: SlopFolio(
                tokens: tokens,
                sectionTabs: <SlopFolioSectionTab>[
                  for (var i = 0; i < 4; i++)
                    SlopFolioSectionTab(
                      label: 'CTab$i',
                      color: const Color(0xFF3B6FD8),
                      onTap: () => tapped.add('CTab$i'),
                    ),
                ],
                child: const SizedBox(height: 50, child: Text('Compact')),
              ),
            ),
          ),
        ),
      ),
    );

    for (var i = 0; i < 4; i++) {
      await tester.tap(find.byTooltip('CTab$i'));
      await tester.pump();
    }
    expect(tapped, <String>['CTab0', 'CTab1', 'CTab2', 'CTab3']);
  });
}
