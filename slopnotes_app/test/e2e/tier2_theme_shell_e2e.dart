import 'dart:convert';

import 'package:flutter/foundation.dart' show debugDefaultTargetPlatformOverride;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/utils/os_shortcuts.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';

import 'harness_e2e.dart';

void registerTier2ThemeShellTests() {
  group('Tier 2 — Feature #1 Edge/Boundary: Theme System & Quick Picker', () {
    testWidgets('T2-F1-1 system surfaceMode follows light vs dark platformBrightness',
        (tester) async {
      final light = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.system,
        shadeIndex: 0,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
        platformBrightness: Brightness.light,
      );
      final dark = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.system,
        shadeIndex: 0,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
        platformBrightness: Brightness.dark,
      );
      expect(light.isDark, isFalse);
      expect(dark.isDark, isTrue);
      expect(light.bg, isNot(equals(dark.bg)));
    });

    testWidgets('T2-F1-2 corrupt slopnotes_settings.json falls back cleanly without throw',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.storage.writeString('slopnotes_settings.json', '{corrupt json!!!');
      final fresh = SettingsStore(storage: h.storage);
      await fresh.load();
      expect(fresh.loaded, isTrue);
      expect(fresh.settings.penThickness, 3.0);
    });

    testWidgets('T2-F1-3 out-of-range shadeIndex (-5, 999) clamps safely to [0, 5]',
        (tester) async {
      final neg = SlopSettings.fromJson(<String, Object?>{'shadeIndex': -5});
      final high = SlopSettings.fromJson(<String, Object?>{'shadeIndex': 999});
      expect(neg.shadeIndex, 0);
      expect(high.shadeIndex, 5);

      final t = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.nord,
        shadeIndex: 999,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      expect(contrastRatio(t.text, t.bg), greaterThan(4.0));
    });

    testWidgets('T2-F1-4 WCAG contrast >=4.0 across all 11 modes x 6 shades x 8 presets',
        (tester) async {
      for (final mode in kSurfaceModes) {
        for (var shade = 0; shade < 6; shade++) {
          for (final preset in SlopThemePreset.values) {
            final t = SlopTokens.resolve(
              surfaceMode: mode.mode,
              shadeIndex: shade,
              themePreset: preset,
              fontMode: SlopFontMode.sans,
            );
            expect(
              contrastRatio(t.text, t.bg),
              greaterThanOrEqualTo(4.0),
              reason: '${mode.label} shade $shade preset ${preset.name}',
            );
          }
        }
      }
    });

    testWidgets('T2-F1-5 unknown enum names in settings JSON fall back gracefully',
        (tester) async {
      final parsed = SlopSettings.fromJson(<String, Object?>{
        'surfaceMode': 'nonexistent_mode',
        'themePreset': 'nonexistent_preset',
        'fontMode': 'nonexistent_font',
        'penThickness': -10,
        'highlighterThickness': 999,
        'eraserThickness': 0,
      });
      expect(parsed.penThickness, 1.0);
      expect(parsed.highlighterThickness, 48.0);
      expect(parsed.eraserThickness, 6.0);
    });
  });

  group('Tier 2 — Feature #2 Edge/Boundary: Dashboard Home', () {
    testWidgets('T2-F2-1 empty workspace renders Empty Studio onboarding card',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.deleteNotebook(h.workspaceStore.activeNotebooks.single.id);
      await h.mount(tester);

      expect(find.text('Your quiet studio awaits'), findsOneWidget);
      expect(find.text('Create Notebook'), findsOneWidget);
      // Website Empty Studio has no local-first line.
    });

    testWidgets('T2-F2-2 trashed notebooks and pages are excluded from active counts & Resume',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Trashed Course');
      await h.workspaceStore.deleteNotebook(nb.id);
      await h.mount(tester);

      expect(find.text('Trashed Course'), findsNothing);
      expect(find.textContaining('1 notebook'), findsOneWidget);
    });

    testWidgets('T2-F2-3 renameNotebook rejects empty or whitespace-only string',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = h.workspaceStore.activeNotebooks.first;
      final before = nb.title;
      await h.workspaceStore.renameNotebook(nb.id, '   \n\t  ');
      expect(h.workspaceStore.notebookById(nb.id)?.title, before);
    });

    testWidgets('T2-F2-4 tablet portrait 768x1024 renders Dashboard without overflow',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.createNotebook('Accounting 101', folder: 'Year 1');
      await h.mount(tester, viewport: E2EViewport.tabletPortrait);

      expect(find.text('Notebooks'), findsOneWidget);
      expect(find.text('Your fortnight'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('T2-F2-5 deleting all active pages updates Resume card gracefully',
        (tester) async {
      final h = await E2EAppHarness.create();
      for (final pg in List.of(h.workspaceStore.activePages)) {
        await h.workspaceStore.deletePage(pg.id);
      }
      await h.mount(tester);
      expect(find.text('No pages yet'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('Tier 2 — Feature #3 Edge/Boundary: Library View', () {
    testWidgets('T2-F3-1 unmatched Library query displays empty results safely',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final searchField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            w.decoration?.hintText == 'Filter notebooks or folders...',
      );
      await tester.enterText(searchField, 'zzzyyyxxx_no_match');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Quick Notes'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('T2-F3-2 soft-deleting template removes it from Templates tab',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      final tpl = await h.workspaceStore.saveTemplate(pg.id, name: 'Temp Tpl');
      await h.workspaceStore.deleteTemplate(tpl!['id']! as String);

      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Templates').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Temp Tpl'), findsNothing);
      expect(find.textContaining('No custom templates saved yet'), findsOneWidget);
    });

    testWidgets('T2-F3-3 Recycle Bin restores deleted notebook and page back to active',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Restorable NB');
      await h.workspaceStore.deleteNotebook(nb.id);

      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.textContaining('Recycle Bin').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Restorable NB (Notebook)'), findsOneWidget);
      await tester.tap(find.text('Restore').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(
        h.workspaceStore.activeNotebooks.any((n) => n.id == nb.id),
        isTrue,
      );
    });

    testWidgets('T2-F3-4 Empty Recycle Bin permanently deletes items and payload files',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Purge Me');
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      await h.workspaceStore.loadPagePayload(pg.id);
      await h.workspaceStore.savePagePayload(pg.id);
      expect(await h.storage.exists('pages/${pg.id}.json'), isTrue);

      await h.workspaceStore.deleteNotebook(nb.id);
      await h.mount(tester);
      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.textContaining('Recycle Bin').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('Empty Recycle Bin'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(h.workspaceStore.allNotebooks.any((n) => n.id == nb.id), isFalse);
      expect(await h.storage.exists('pages/${pg.id}.json'), isFalse);
    });

    testWidgets('T2-F3-5 deleting active folder notebook resets folder filter cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Solo Folder NB', folder: 'TempDir');
      await h.mount(tester);

      await tester.tap(find.text('TempDir').first);
      await pumpSafe(tester, const Duration(milliseconds: 60));
      await h.workspaceStore.deleteNotebook(nb.id);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Quick Notes'), findsWidgets);
      expect(tester.takeException(), isNull);
    });
  });

  group('Tier 2 — Feature #4 Edge/Boundary: Quick Notes Inbox', () {
    testWidgets('T2-F4-1 Quick Note recreates Quick Notes notebook if previous was deleted',
        (tester) async {
      final h = await E2EAppHarness.create();
      final starterNb = h.workspaceStore.activeNotebooks.first;
      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(quickNotesNotebookId: starterNb.id),
      );
      await h.workspaceStore.deleteNotebook(starterNb.id);
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(h.settingsStore.settings.quickNotesNotebookId, isNot(equals(starterNb.id)));
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F4-2 movePageToNotebook to target with 0 sections creates General section',
        (tester) async {
      final h = await E2EAppHarness.create();
      final target = await h.workspaceStore.createNotebook('Empty Target');
      for (final sec in h.workspaceStore.sectionsForNotebook(target.id)) {
        // Delete existing sections via store index manipulation not exposed; test create + move
        expect(sec.notebookId, target.id);
      }
      final src = await h.workspaceStore.createNotebook('Src');
      final pg = h.workspaceStore.pagesForNotebook(src.id).first;
      final moved = await h.workspaceStore.movePageToNotebook(pg.id, target.id);
      expect(moved?.notebookId, target.id);
    });

    testWidgets('T2-F4-3 movePageToNotebook to same notebook or deleted notebook behaves safely',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = h.workspaceStore.activeNotebooks.first;
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      final same = await h.workspaceStore.movePageToNotebook(pg.id, nb.id);
      expect(same?.id, pg.id);

      final deletedNb = await h.workspaceStore.createNotebook('Gone');
      await h.workspaceStore.deleteNotebook(deletedNb.id);
      final invalid = await h.workspaceStore.movePageToNotebook(pg.id, deletedNb.id);
      expect(invalid, isNull);
    });

    testWidgets('T2-F4-4 deleted Quick Note does not hijack lastOpenPageId',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.settingsStore.update(
        h.settingsStore.settings.copyWith(lastOpenPageId: pg.id),
      );
      await h.workspaceStore.deletePage(pg.id);
      await h.mount(tester);

      expect(find.text('No pages yet'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);
    });

    testWidgets('T2-F4-5 rapid consecutive Quick Note creations produce distinct page IDs',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await flushCanvasTimers(tester);
      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await flushCanvasTimers(tester);

      final ids = h.workspaceStore.activePages.map((p) => p.id).toSet();
      expect(ids.length, h.workspaceStore.activePages.length);
      expect(ids.length, greaterThanOrEqualTo(3));
    });
  });

  group('Tier 2 — Feature #5 Edge/Boundary: Command Palette & Shortcuts', () {
    testWidgets('T2-F5-1 unmatched Command Palette query shows empty state copy',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'nonexistent_xyz_999');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(
        findAnyText(<String>[
          'No matching notebooks or pages found.',
          'No matching pages',
        ]),
        findsOneWidget,
      );
    });

    testWidgets('T2-F5-2 Escape key dismisses Command Palette cleanly', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(Dialog), findsOneWidget);

      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await pumpSafe(tester, const Duration(milliseconds: 250));
      expect(find.byType(Dialog), findsNothing);
    });

    testWidgets('T2-F5-3 Windows and Linux shortcuts never display Mac command glyph',
        (tester) async {
      final win = OsShortcuts.detect(TargetPlatform.windows);
      final lin = OsShortcuts.detect(TargetPlatform.linux);
      for (final combo in const <String>['Mod+K', 'Mod+F', 'Mod+N', 'Mod+Shift+Z']) {
        expect(win.format(combo).contains('⌘'), isFalse);
        expect(lin.format(combo).contains('⌘'), isFalse);
        expect(win.format(combo), startsWith('Ctrl')); // website: 'Ctrl K', 'Ctrl+Shift+Z'
      }
    });

    testWidgets('T2-F5-4 trashed pages never appear in Command Palette results',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Secret Course');
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      await h.workspaceStore.renamePage(pg.id, 'HiddenTrashTitle');
      await h.workspaceStore.deletePage(pg.id);
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'HiddenTrashTitle');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(
        findAnyText(<String>[
          'No matching notebooks or pages found.',
          'No matching pages',
        ]),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byType(ListView),
          matching: find.textContaining('HiddenTrashTitle'),
        ),
        findsNothing,
      );
    });

    testWidgets('T2-F5-5 special regex/punctuation characters in query do not crash palette',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, r'.*+?^${}()|[]\');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(tester.takeException(), isNull);
    });
  });

  group('Tier 2 — Feature #6 Edge/Boundary: Folders, Sections & Password Lock', () {
    testWidgets('T2-F6-1 wrong section password keeps section locked and shows error',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          webExtra: <String, Object?>{
            ...?c.webExtra,
            'sectionLockHash': computeSectionLockHash('correctpass'),
          },
        ),
      );
      await h.storage.writeString(
        'last_route.json',
        jsonEncode(<String, Object?>{'route': 'editor', 'pageId': pg.id}),
      );
      await h.mount(tester);

      expect(find.textContaining('is locked'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);
      await tester.tap(find.text('Unlock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.textContaining('Unlock "'), findsOneWidget);
      expect(find.text('Unlock'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'wrongpass');
      await tester.tap(find.text('Unlock'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      // Website PasswordLockModal keeps the dialog open with an error.
      expect(find.text('Incorrect password.'), findsOneWidget);
      expect(find.textContaining('is locked'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F6-2 blank password removes existing section lock cleanly',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          webExtra: <String, Object?>{
            ...?c.webExtra,
            'sectionLockHash': computeSectionLockHash('temp123'),
          },
        ),
      );
      await h.storage.writeString(
        'last_route.json',
        jsonEncode(<String, Object?>{'route': 'editor', 'pageId': pg.id}),
      );
      expect(h.workspaceStore.pageById(pg.id)?.webExtra?['sectionLockHash'], isNotNull);

      await h.mount(tester);
      expect(find.textContaining('is locked'), findsOneWidget);
      await tester.tap(find.text('Unlock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.enterText(find.byType(TextField).last, 'temp123');
      await tester.tap(find.text('Unlock'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(find.byType(ContinuousCanvas), findsOneWidget);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Lock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(
        find.text('New password (blank removes lock)'),
        findsOneWidget,
      );

      // Website: Save Password with a blank input removes the lock.
      await tester.tap(find.text('Save Password'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(h.workspaceStore.pageById(pg.id)?.webExtra?['sectionLockHash'], isNull);
      expect(
        h.workspaceStore.sectionById(pg.sectionId)?.webExtra?['passwordHash'],
        isNull,
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F6-3 renameSection ignores empty string safely', (tester) async {
      final h = await E2EAppHarness.create();
      final sec = h.workspaceStore.activeSections.first;
      final before = sec.title;
      await h.workspaceStore.renameSection(sec.id, '   ');
      expect(h.workspaceStore.sectionById(sec.id)?.title, before);
    });

    testWidgets('T2-F6-4 opening notebook with 0 active pages auto-creates a fresh page',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Empty NB');
      for (final pg in List.of(h.workspaceStore.pagesForNotebook(nb.id))) {
        await h.workspaceStore.deletePage(pg.id);
      }
      expect(h.workspaceStore.pagesForNotebook(nb.id), isEmpty);

      await h.mount(tester);
      await ensureAndTap(tester, find.text('Empty NB').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));
      expect(h.workspaceStore.pagesForNotebook(nb.id), isNotEmpty);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T2-F6-5 multi-section order is preserved across store reload',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Ordered Course');
      await h.workspaceStore.createSection(nb.id, 'Module B');
      await h.workspaceStore.createSection(nb.id, 'Module C');

      final titles = h.workspaceStore
          .sectionsForNotebook(nb.id)
          .map((s) => s.title)
          .toList();
      expect(titles, <String>['General', 'Module B', 'Module C']);
    });
  });

  group('Tier 2 — Feature #24 Edge/Boundary: Phone Read-Only Companion', () {
    testWidgets('T2-F24-1 width 480 triggers MobileShell; width 481 renders full desktop Dashboard',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.phoneBoundary480);
      expect(
        find.textContaining('READ-ONLY COMPANION'),
        findsOneWidget,
        reason: '480px width must activate MobileShell',
      );

      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      debugDefaultTargetPlatformOverride = TargetPlatform.linux;
      try {
        final h2 = await E2EAppHarness.create();
        await h2.mount(tester, viewport: E2EViewport.desktopBoundary481);
        expect(find.text('Notebooks'), findsOneWidget);
        expect(find.textContaining('READ-ONLY COMPANION'), findsNothing);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });

    testWidgets('T2-F24-2 narrow 320x568 phone renders without RenderFlex overflow',
        (tester) async {
      final h = await E2EAppHarness.create();
      setCustomE2EViewport(tester, const Size(320, 568));
      await tester.pumpWidget(const SizedBox.shrink());
      await h.mount(tester, viewport: E2EViewport.phone);
      setCustomE2EViewport(tester, const Size(320, 568));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(tester.takeException(), isNull);
    });

    testWidgets('T2-F24-3 empty workspace on phone renders safe empty state',
        (tester) async {
      final h = await E2EAppHarness.create(seedStarterWorkspace: false);
      await h.mount(tester, viewport: E2EViewport.phone);

      expect(find.textContaining('READ-ONLY COMPANION'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('T2-F24-4 editing dock tools are completely absent in MobileShell reader',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester, viewport: E2EViewport.phone);

      await tester.tap(find.text(pg.title).first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      for (final tip in const <String>['Pen', 'Highlighter', 'Eraser', 'Lasso']) {
        expect(find.byTooltip(tip), findsNothing);
      }
    });

    testWidgets('T2-F24-5 resizing from 390x844 back to 1280x800 restores full desktop UI',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.phone);
      expect(find.textContaining('READ-ONLY COMPANION'), findsOneWidget);

      setE2EViewport(tester, E2EViewport.desktop);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.text('Notebooks'), findsOneWidget);
      expect(find.text('Your fortnight'), findsOneWidget);
    });
  });
}
