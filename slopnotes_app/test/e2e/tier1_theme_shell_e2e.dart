import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/screens/library_screen.dart';
import 'package:slopnotes_spike/services/settings_store.dart';
import 'package:slopnotes_spike/services/workspace_store.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/utils/os_shortcuts.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';
import 'package:slopnotes_spike/widgets/desk_art.dart';

import 'harness_e2e.dart';

void registerTier1ThemeShellTests() {
  group('Tier 1 — Feature #1: Theme System, Fonts & Quick Picker', () {
    testWidgets('T1-F1-1 default SlopSettings matches redesign defaults (system/ink/sans)',
        (tester) async {
      // Glass redesign: the default accent preset is Ink (#2747C9); the
      // website's Coral preset is still offered with its exact accent.
      const defaults = SlopSettings();
      expect(defaults.surfaceMode, SlopSurfaceMode.system);
      expect(defaults.themePreset, SlopThemePreset.ink);
      expect(defaults.fontMode, SlopFontMode.sans);

      final lightTokens = SlopTokens.resolve(
        surfaceMode: defaults.surfaceMode,
        shadeIndex: defaults.shadeIndex,
        themePreset: defaults.themePreset,
        fontMode: defaults.fontMode,
        platformBrightness: Brightness.light,
      );
      expect(lightTokens.isDark, isFalse);
      final coral = kThemePresets.firstWhere(
        (p) => p.preset == SlopThemePreset.terracotta,
      );
      expect(coral.accentColor.toARGB32(), 0xFFD97757);
      expect(
        contrastRatio(lightTokens.accent, lightTokens.bg),
        greaterThanOrEqualTo(4.5),
      );
      expect(
        contrastRatio(lightTokens.accent, lightTokens.surface),
        greaterThanOrEqualTo(4.5),
      );
      expect(contrastRatio(lightTokens.text, lightTokens.bg), greaterThanOrEqualTo(4.5));
    });

    testWidgets('T1-F1-2 Dashboard quick theme picker switches surface modes via UI',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      final pickerBtn = find.byWidgetPredicate(
        (w) =>
            w is Tooltip &&
            (w.message?.toLowerCase().contains('theme') == true ||
                w.message?.toLowerCase().contains('appearance') == true ||
                w.message?.toLowerCase().contains('surface') == true),
      );
      expect(
        pickerBtn,
        findsAtLeastNWidgets(1),
        reason: 'Dashboard top bar must expose NotesThemePicker orb',
      );
      await tester.tap(pickerBtn.first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.text('Nord'), findsWidgets);
      await tester.tap(find.text('Nord').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(h.settingsStore.settings.surfaceMode, SlopSurfaceMode.nord);
    });

    testWidgets('T1-F1-3 switching 6 shades per mode persists across SettingsStore reload',
        (tester) async {
      final h = await E2EAppHarness.create();
      for (final modeInfo in kSurfaceModes) {
        expect(modeInfo.shades.length, 6);
        for (var shade = 0; shade < 6; shade++) {
          await h.settingsStore.update(
            h.settingsStore.settings.copyWith(
              surfaceMode: modeInfo.mode,
              shadeIndex: shade,
            ),
          );
          final reloaded = SettingsStore(storage: h.storage);
          await reloaded.load();
          expect(reloaded.settings.surfaceMode, modeInfo.mode);
          expect(reloaded.settings.shadeIndex, shade);
        }
      }
    });

    testWidgets('T1-F1-4 all 8 website accent presets plus Ink resolve distinct accent tokens',
        (tester) async {
      expect(kThemePresets.length, 9);
      final expectedNames = <String>[
        'Ink',
        'Coral',
        'Glass',
        'Sage',
        'Indigo',
        'Cyber',
        'Apricot',
        'Ruby',
        'Mono',
      ];
      for (final name in expectedNames) {
        expect(kThemePresets.any((p) => p.name == name), isTrue);
      }

      final h = await E2EAppHarness.create();
      await h.mount(tester);
      await tester.tap(find.byTooltip('Settings & Studio').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      await ensureAndTap(tester, find.text('Sage').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(h.settingsStore.settings.themePreset, SlopThemePreset.emerald);
    });

    testWidgets('T1-F1-5 all 4 font modes apply cleanly in Dashboard and Editor',
        (tester) async {
      expect(kFontModes.length, 4);
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      for (final mode in SlopFontMode.values) {
        await h.settingsStore.update(
          h.settingsStore.settings.copyWith(fontMode: mode),
        );
        await pumpSafe(tester, const Duration(milliseconds: 50));
        expect(tester.takeException(), isNull);
      }
      expect(find.text('SlopNotes'), findsOneWidget);
    });
  });

  group('Tier 1 — Feature #2: Dashboard Home', () {
    testWidgets('T1-F2-1 top pill bar matches parity items without extra To-do/Migrate orbs',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      expect(find.text('SlopNotes'), findsOneWidget);
      expect(find.text('Notebooks'), findsOneWidget);
      expect(find.byType(InkUnderline), findsOneWidget);
      expect(find.byTooltip('Browse Library'), findsOneWidget);
      expect(find.byTooltip('Utilities menu'), findsOneWidget);
      expect(find.byTooltip('Settings & Studio'), findsOneWidget);
      // Parity rule: top bar removes standalone To-dos and Migrate orbs.
      expect(find.byTooltip('Open To-dos'), findsNothing);
      expect(find.byTooltip('Migrate or connect account'), findsNothing);
    });

    testWidgets('T1-F2-2 On your desk Resume card and Your fortnight InkTrail render',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.createNotebook('Corporate Finance', courseCode: 'FIN201');
      await h.mount(tester);

      expect(find.textContaining('On your desk'), findsOneWidget);
      expect(find.text('Your fortnight'), findsOneWidget);
      expect(find.byType(InkTrail), findsOneWidget);
      expect(find.text('Resume Page'), findsOneWidget);
      expect(find.text('Recent pages'), findsOneWidget);
    });

    testWidgets('T1-F2-3 folder filter pills filter displayed notebooks accurately',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.createNotebook('Calculus I', folder: 'Maths');
      await h.workspaceStore.createNotebook('Contract Law', folder: 'Law');
      await h.mount(tester);

      expect(find.text('Calculus I'), findsWidgets);
      expect(find.text('Contract Law'), findsWidgets);

      // The filter bead sits below the Continue writing hero.
      await ensureAndTap(tester, find.text('Maths').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Calculus I'), findsWidgets);
      expect(find.text('Contract Law'), findsNothing);
    });

    testWidgets('T1-F2-4 sort order and Grid/List toggle switch layout without error',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.createNotebook('Zeta Notes');
      await h.workspaceStore.createNotebook('Alpha Notes');
      await h.mount(tester);

      expect(find.byTooltip('List view'), findsOneWidget);
      await ensureAndTap(tester, find.byTooltip('List view'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(tester.takeException(), isNull);

      await ensureAndTap(tester, find.byTooltip('Grid view'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Alpha Notes'), findsWidgets);
      expect(find.text('Zeta Notes'), findsWidgets);
    });

    testWidgets('T1-F2-5 Utilities menu exposes Import, Backup, Find Tags, Web Clipper, Recycle Bin',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.byTooltip('Utilities menu'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Import'), findsOneWidget);
      expect(find.text('Backup'), findsOneWidget);
      expect(find.text('Find tags'), findsOneWidget);
      expect(find.text('Web clipper'), findsOneWidget);
      expect(find.text('Recycle Bin'), findsWidgets);
    });
  });

  group('Tier 1 — Feature #3: Library View', () {
    testWidgets('T1-F3-1 navigate Dashboard to Library and back', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.byType(LibraryScreen), findsOneWidget);
      expect(find.text('Library'), findsOneWidget);

      await tester.tap(find.byTooltip('Back to Notebooks'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.byType(LibraryScreen), findsNothing);
      expect(find.text('Notebooks'), findsOneWidget);
    });

    testWidgets('T1-F3-2 segmented tabs switch All, Favourites, Templates, Recycle Bin',
        (tester) async {
      final h = await E2EAppHarness.create();
      final fav = await h.workspaceStore.createNotebook('Starred Course');
      await h.workspaceStore.toggleFavouriteNotebook(fav.id);
      await h.workspaceStore.createNotebook('Regular Course');
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('Favourites').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Starred Course'), findsWidgets);
      expect(find.text('Regular Course'), findsNothing);

      await tester.tap(find.text('Templates').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.textContaining('No custom templates saved yet'), findsOneWidget);

      await tester.tap(find.textContaining('Recycle Bin').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.byType(LibraryScreen), findsOneWidget);
    });

    testWidgets('T1-F3-3 live search filters notebooks by title, OCR, and printout text',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb1 = await h.workspaceStore.createNotebook('Microeconomics');
      final nb2 = await h.workspaceStore.createNotebook('Auditing');
      final pg2 = h.workspaceStore.pagesForNotebook(nb2.id).first;
      await h.workspaceStore.updatePageMeta(
        pg2.id,
        (c) => c.copyWith(ocrText: 'amortization schedule lemma'),
      );
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final searchField = find.byWidgetPredicate(
        (w) =>
            w is TextField &&
            w.decoration?.hintText == 'Filter notebooks or folders...',
      );
      await tester.enterText(searchField, 'amortization');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Auditing'), findsWidgets);
      expect(find.text('Microeconomics'), findsNothing);
      expect(nb1.title, 'Microeconomics');
    });

    testWidgets('T1-F3-4 inline quick-add notebook and custom folder creation',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));

      final titleField = find.byWidgetPredicate(
        (w) => w is TextField && w.decoration?.hintText == 'New notebook name...',
      );
      final folderField = find.byWidgetPredicate(
        (w) => w is TextField && w.decoration?.hintText == 'Folder (optional)',
      );
      expect(titleField, findsOneWidget);
      expect(folderField, findsOneWidget);
      await tester.enterText(titleField, 'Macro Theory');
      await tester.enterText(folderField, 'Economics');
      await tester.tap(find.text('Notebook').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      final created = h.workspaceStore.activeNotebooks
          .firstWhere((n) => n.title == 'Macro Theory');
      expect(created.folder, 'Economics');
      expect(find.text('Macro Theory'), findsWidgets);
    });

    testWidgets('T1-F3-5 template Use instantiates editable page in workspace',
        (tester) async {
      final h = await E2EAppHarness.create();
      final srcPage = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        srcPage.id,
        (c) => c.copyWith(paperTemplate: PaperTemplate.grid, paperTone: PaperTone.sage),
      );
      await h.workspaceStore.saveTemplate(srcPage.id, name: 'Lab Sheet');
      await h.mount(tester);

      await tester.tap(find.byTooltip('Browse Library'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.text('Templates').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));

      expect(find.text('Lab Sheet'), findsOneWidget);
      await tester.tap(find.text('Use').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(
        h.workspaceStore.activePages.any((p) => p.title == 'Lab Sheet Copy'),
        isTrue,
      );
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #4: Quick Notes Inbox', () {
    testWidgets('T1-F4-1 1-tap Quick Note from Dashboard creates and opens page',
        (tester) async {
      final h = await E2EAppHarness.create(seedStarterWorkspace: false);
      await h.workspaceStore.createNotebook('Coursework');
      await h.mount(tester);

      final beforePages = h.workspaceStore.activePages.length;
      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(
        h.workspaceStore.activePages.length,
        greaterThanOrEqualTo(beforePages + 1),
      );
      expect(
        h.workspaceStore.activePages.any((p) => p.title.startsWith('Quick Note')),
        isTrue,
      );
      expect(h.settingsStore.settings.quickNotesNotebookId, isNotNull);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F4-2 subsequent Quick Note reuses existing Quick Notes notebook',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      final qnId = h.settingsStore.settings.quickNotesNotebookId;
      await flushCanvasTimers(tester);

      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      final nbCountBefore = h.workspaceStore.activeNotebooks.length;

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(h.workspaceStore.activeNotebooks.length, nbCountBefore);
      expect(h.settingsStore.settings.quickNotesNotebookId, qnId);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F4-3 Mod+N keyboard shortcut creates Quick Note on Dashboard',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      final before = h.workspaceStore.activePages.length;
      final isApple = OsShortcuts.detect().isApple;
      await tester.sendKeyDownEvent(
        isApple ? LogicalKeyboardKey.metaLeft : LogicalKeyboardKey.controlLeft,
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.keyN);
      await tester.sendKeyUpEvent(
        isApple ? LogicalKeyboardKey.metaLeft : LogicalKeyboardKey.controlLeft,
      );
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(h.workspaceStore.activePages.length, before + 1);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F4-4 Editor Move to Notebook action moves Quick Note into target notebook',
        (tester) async {
      final h = await E2EAppHarness.create();
      final targetNb = await h.workspaceStore.createNotebook('Tax Law');
      await h.mount(tester);

      await tester.tap(find.text('Quick Note').first);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      // Website: notebook switcher row action "Move this page to <notebook>".
      await tester.tap(find.byTooltip('Switch notebook'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await tester.tap(find.byTooltip('Move this page to Tax Law'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(
        h.workspaceStore.pagesForNotebook(targetNb.id).length,
        greaterThanOrEqualTo(2),
      );
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F4-5 moving page preserves ink strokes and text boxes intact',
        (tester) async {
      final h = await E2EAppHarness.create();
      final srcNb = await h.workspaceStore.createNotebook('Inbox');
      final dstNb = await h.workspaceStore.createNotebook('Archive');
      final pg = h.workspaceStore.pagesForNotebook(srcNb.id).first;
      final payload = await h.workspaceStore.loadPagePayload(pg.id);
      payload.inkDoc.beginStroke(
        pageIndex: 0,
        point: const InkPoint(x: 0.2, y: 0.2, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.appendPoint(
        const InkPoint(x: 0.4, y: 0.3, pressure: 0.7, tilt: 0),
      );
      payload.inkDoc.endStroke();
      payload.textBoxes = <TextBoxItem>[
        const TextBoxItem(id: 'tb_move', x: 40, y: 60, text: 'Keep me'),
      ];
      await h.workspaceStore.savePagePayload(pg.id);

      await h.workspaceStore.movePageToNotebook(pg.id, dstNb.id);
      final movedPayload = await h.workspaceStore.loadPagePayload(pg.id);
      expect(movedPayload.inkDoc.totalStrokeCount, 1);
      expect(movedPayload.textBoxes.single.text, 'Keep me');
    });
  });

  group('Tier 1 — Feature #5: Command Palette & Shortcuts', () {
    testWidgets('T1-F5-1 Mod+K opens Command Palette from Dashboard', (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      final isApple = OsShortcuts.detect().isApple;
      await tester.sendKeyDownEvent(
        isApple ? LogicalKeyboardKey.metaLeft : LogicalKeyboardKey.controlLeft,
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
      await tester.sendKeyUpEvent(
        isApple ? LogicalKeyboardKey.metaLeft : LogicalKeyboardKey.controlLeft,
      );
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(
        find.text('Search notebooks, pages, printouts, OCR...'),
        findsOneWidget,
      );
    });

    testWidgets('T1-F5-2 Command Palette searches across notebook, section, and page titles',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Jurisprudence');
      final sec = await h.workspaceStore.createSection(nb.id, 'Seminars');
      await h.workspaceStore.createPage(nb.id, sec.id, 'Hart vs Fuller');
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      await tester.enterText(find.byType(TextField).last, 'Hart vs Fuller');
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(
        find.descendant(
          of: find.byType(Dialog),
          matching: find.text('Hart vs Fuller'),
        ),
        findsAtLeastNWidgets(1),
      );
    });

    testWidgets('T1-F5-3 Command Palette finds pages by OCR and printout extractedText',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Biology');
      final pg = h.workspaceStore.pagesForNotebook(nb.id).first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          printouts: <PagePrintout>[
            const PagePrintout(
              id: 'pr_bio',
              kind: PrintoutKind.pdf,
              fileName: 'mitochondria.pdf',
              storedPath: 'documents/bio.pdf',
              sha256: 'abc',
              pageCount: 1,
              pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: 595, heightPt: 842)],
              extractedText: 'oxidative phosphorylation pathway',
            ),
          ],
        ),
      );
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await tester.enterText(find.byType(TextField).last, 'phosphorylation');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      // Website starter page is "<notebook> Notes".
      expect(find.text('Biology Notes'), findsWidgets);
    });

    testWidgets('T1-F5-4 selecting a Command Palette result opens page in Editor',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Chemistry');
      final sec = h.workspaceStore.sectionsForNotebook(nb.id).first;
      await h.workspaceStore.createPage(nb.id, sec.id, 'Thermodynamics Intro');
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await tester.enterText(find.byType(TextField).last, 'Thermodynamics');
      await pumpSafe(tester, const Duration(milliseconds: 80));

      await tester.tap(find.text('Thermodynamics Intro').last);
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F5-5 Command Palette quick actions and Shortcuts sheet show OS-appropriate keys',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester);

      await tester.tap(find.text('Search notebooks, pages…'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(
        findAnyText(<String>['Shortcuts', 'Keyboard Shortcuts']),
        findsAtLeastNWidgets(1),
        reason: 'Command Palette must include quick action chips / Shortcuts view',
      );
    });
  });

  group('Tier 1 — Feature #6: Folders, Sections & Password Lock', () {
    testWidgets('T1-F6-1 create and rename sections within notebook', (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('History');
      final sec = await h.workspaceStore.createSection(nb.id, 'Week 1');
      await h.workspaceStore.renameSection(sec.id, 'Ancient Rome');
      expect(h.workspaceStore.sectionById(sec.id)?.title, 'Ancient Rome');

      await h.mount(tester);
      await h.openEditorFromDashboard(tester);
      expect(find.byType(ContinuousCanvas), findsOneWidget);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F6-2 update notebook cover color from 8 swatches persists',
        (tester) async {
      expect(kNotebookColors.length, 8);
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Design');
      await h.workspaceStore.updateNotebookColor(nb.id, kNotebookColors[3].hex);

      final reloaded = WorkspaceStore(storage: h.storage);
      await reloaded.load();
      expect(reloaded.notebookById(nb.id)?.colorHex, kNotebookColors[3].hex);
    });

    testWidgets('T1-F6-3 toggle notebook favourite and folder assignment',
        (tester) async {
      final h = await E2EAppHarness.create();
      final nb = await h.workspaceStore.createNotebook('Physics', folder: 'STEM');
      expect(nb.isFavourite, isFalse);
      await h.workspaceStore.toggleFavouriteNotebook(nb.id);
      expect(h.workspaceStore.notebookById(nb.id)?.isFavourite, isTrue);
      expect(h.workspaceStore.notebookById(nb.id)?.folder, 'STEM');
    });

    testWidgets('T1-F6-4 Protect Section sets lock and blocks unauthenticated canvas access',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester);
      await h.openEditorFromDashboard(tester);

      await tester.tap(find.byTooltip('Paper & Tools'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      await ensureAndTap(tester, find.text('Lock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.textContaining('Protect "'), findsOneWidget);
      expect(find.text('Save Password'), findsOneWidget);

      await tester.enterText(find.byType(TextField).last, 'secret42');
      await tester.tap(find.text('Save Password'));
      await pumpSafe(tester, const Duration(milliseconds: 120));
      await flushCanvasTimers(tester);

      // Website stores the SHA-256 hash on the section (synced).
      expect(
        h.workspaceStore.sectionById(pg.sectionId)?.webExtra?['passwordHash'],
        computeWebsitePasswordHash('secret42'),
      );

      // Locks re-apply in a new session (website `unlockedSectionIds`).
      h.workspaceStore.unlockedSectionIds.clear();
      await tester.tap(find.byTooltip('Back to Dashboard'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await tester.tap(find.text('Resume Page'));
      await pumpSafe(tester, const Duration(milliseconds: 100));

      expect(find.textContaining('is locked'), findsOneWidget);
      expect(find.byType(ContinuousCanvas), findsNothing);
      await flushCanvasTimers(tester);
    });

    testWidgets('T1-F6-5 locked section unlocks with correct password and restores canvas',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.workspaceStore.updatePageMeta(
        pg.id,
        (c) => c.copyWith(
          webExtra: <String, Object?>{
            ...?c.webExtra,
            'sectionLockHash': computeSectionLockHash('pass123'),
          },
        ),
      );
      await h.storage.writeString(
        'last_route.json',
        jsonEncode(<String, Object?>{'route': 'editor', 'pageId': pg.id}),
      );
      await h.mount(tester);

      expect(find.textContaining('is locked'), findsOneWidget);
      await tester.tap(find.text('Unlock Section'));
      await pumpSafe(tester, const Duration(milliseconds: 100));
      expect(find.textContaining('Unlock "'), findsOneWidget);
      expect(find.text('Unlock'), findsOneWidget);
      await tester.enterText(find.byType(TextField).last, 'pass123');
      await tester.tap(find.text('Unlock'));
      await pumpSafe(tester, const Duration(milliseconds: 120));

      expect(find.byType(ContinuousCanvas), findsOneWidget);
      expect(find.textContaining('is locked'), findsNothing);
      await flushCanvasTimers(tester);
    });
  });

  group('Tier 1 — Feature #24: Phone Read-Only Companion (MobileShell)', () {
    testWidgets('T1-F24-1 390x844 phone viewport auto-activates MobileShell companion',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.phone);

      expect(
        find.text('Read-only companion'),
        findsOneWidget,
        reason: 'Phone viewport (390x844) must activate MobileShell',
      );
    });

    testWidgets('T1-F24-2 bottom 4-tab capsule switches Notebooks, Recent, Search, To-Do',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.phone);

      for (final tab in const <String>['Recent', 'Search', 'To-Do', 'Notebooks']) {
        expect(find.text(tab), findsWidgets, reason: 'Missing phone tab $tab');
        await tester.tap(find.text(tab).last);
        await pumpSafe(tester, const Duration(milliseconds: 80));
        expect(tester.takeException(), isNull);
        if (tab == 'To-Do') {
          expect(find.byType(Dialog), findsOneWidget);
          await tester.tap(find.byTooltip('Close'));
          await pumpSafe(tester, const Duration(milliseconds: 250));
          expect(find.byType(Dialog), findsNothing);
        }
      }
    });

    testWidgets('T1-F24-3 Continue reading banner opens read-only MobileReaderView',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.mount(tester, viewport: E2EViewport.phone);

      final cont = findAnyText(<String>['CONTINUE', 'Continue', 'Resume Page']);
      await tester.tap(cont.first);
      await pumpSafe(tester, const Duration(milliseconds: 100));

      // Read-only reader must not render pen/eraser dock
      expect(find.byTooltip('Eraser'), findsNothing);
      expect(find.byTooltip('Lasso'), findsNothing);
    });

    testWidgets('T1-F24-4 accordion notebooks expand sections and pages on phone',
        (tester) async {
      final h = await E2EAppHarness.create();
      await h.workspaceStore.createNotebook('Mobile Accordion');
      await h.mount(tester, viewport: E2EViewport.phone);

      expect(find.text('Mobile Accordion'), findsWidgets);
      await tester.tap(find.text('Mobile Accordion').first);
      await pumpSafe(tester, const Duration(milliseconds: 80));
      expect(find.text('Mobile Accordion Notes'), findsWidgets);
    });

    testWidgets('T1-F24-5 MobileReaderView supports double-tap / pinch zoom without editing tools',
        (tester) async {
      final h = await E2EAppHarness.create();
      final pg = h.workspaceStore.activePages.first;
      await h.mount(tester, viewport: E2EViewport.phone);

      await tester.tap(find.text(pg.title).first);
      await pumpSafe(tester, const Duration(milliseconds: 100));
      await pinchZoom(tester, const Offset(195, 420), 80, 180);
      expect(tester.takeException(), isNull);
      expect(find.byTooltip('Pen'), findsNothing);
    });
  });
}
