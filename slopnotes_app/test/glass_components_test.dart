import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:slopnotes_spike/models/settings.dart';
import 'package:slopnotes_spike/theme/slop_theme.dart';
import 'package:slopnotes_spike/widgets/glass/glass.dart';

SlopTokens _inkTokens({Brightness brightness = Brightness.light}) =>
    SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.ink,
      fontMode: SlopFontMode.sans,
      platformBrightness: brightness,
    );

Widget _host(Widget child, {bool disableAnimations = false}) {
  return MaterialApp(
    home: MediaQuery(
      data: MediaQueryData(
        size: const Size(800, 600),
        disableAnimations: disableAnimations,
      ),
      child: Scaffold(body: Center(child: child)),
    ),
  );
}

Finder _bead() => find.byKey(const ValueKey<String>('glass-bead'));

void main() {
  group('Ink tokens', () {
    test('system + ink resolves the spec palette (light and dark)', () {
      final light = _inkTokens();
      expect(light.isDark, isFalse);
      expect(light.deskTop.toARGB32(), 0xFFF4F6F9);
      expect(light.deskBottom.toARGB32(), 0xFFE9EDF2);
      expect(light.paper.toARGB32(), 0xFFFCFCFA);
      expect(light.text.toARGB32(), 0xFF1B1F27);
      expect(light.graphite.toARGB32(), 0xFF1B1F27);
      expect(light.accent.toARGB32(), 0xFF2747C9);
      expect(light.marker.toARGB32(), 0xFFF6D84A);
      expect(light.textMuted.toARGB32(), 0xFF5D6472);
      expect(light.textSubtle.toARGB32(), 0xFF8A919E);
      expect(contrastRatio(light.accent, light.bg), greaterThanOrEqualTo(4.5));
      expect(contrastRatio(light.text, light.paper), greaterThanOrEqualTo(7));
      expect(light.blurSigma, inInclusiveRange(18, 24));

      final dark = _inkTokens(brightness: Brightness.dark);
      expect(dark.isDark, isTrue);
      expect(dark.deskTop.toARGB32(), 0xFF151A22);
      expect(dark.deskBottom.toARGB32(), 0xFF0F1218);
      expect(dark.paper.toARGB32(), 0xFF1A1F28);
      expect(dark.text.toARGB32(), 0xFFE9ECF2);
      expect(dark.accent.toARGB32(), 0xFF7C93FF);
      expect(dark.marker.toARGB32(), 0xFFF2D04A);
      expect(contrastRatio(dark.accent, dark.bg), greaterThanOrEqualTo(4.5));
      expect(contrastRatio(dark.text, dark.bg), greaterThanOrEqualTo(4.5));
    });

    test('ink is the default preset and listed first', () {
      expect(const SlopSettings().themePreset, SlopThemePreset.ink);
      expect(kThemePresets.first.preset, SlopThemePreset.ink);
      expect(kThemePresets.first.name, 'Ink');
    });

    test('new tokens exist for every mode/preset and legacy modes keep bg', () {
      for (final mode in SlopSurfaceMode.values) {
        for (final preset in SlopThemePreset.values) {
          final t = SlopTokens.resolve(
            surfaceMode: mode,
            shadeIndex: 2,
            themePreset: preset,
            fontMode: SlopFontMode.sans,
          );
          expect(t.marker.a, 1.0);
          expect(t.beadFill.a, greaterThan(0));
          expect(t.paper, t.paperDefault);
          expect(t.glassFill, t.glass);
          if (!(mode == SlopSurfaceMode.system &&
              preset == SlopThemePreset.ink)) {
            expect(t.deskTop, t.bg, reason: '${mode.name}/${preset.name}');
            expect(t.deskBottom, t.bg);
          }
        }
      }
      // Ink preset on a custom surface only changes the accent.
      final sepiaInk = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.ink,
        fontMode: SlopFontMode.sans,
      );
      final sepiaCoral = SlopTokens.resolve(
        surfaceMode: SlopSurfaceMode.sepia,
        shadeIndex: 4,
        themePreset: SlopThemePreset.terracotta,
        fontMode: SlopFontMode.sans,
      );
      expect(sepiaInk.bg, sepiaCoral.bg);
      expect(sepiaInk.surface, sepiaCoral.surface);
      expect(sepiaInk.accent, isNot(sepiaCoral.accent));
    });
  });

  group('Settings', () {
    test('toolRailSide defaults to left and round-trips through JSON', () {
      const defaults = SlopSettings();
      expect(defaults.toolRailSide, ToolRailSide.left);
      expect(defaults.toJson()['toolRailSide'], 'left');

      final right = defaults.copyWith(toolRailSide: ToolRailSide.right);
      expect(right.toolRailOnRight, isTrue);
      final json = right.toJson();
      expect(json['toolRailSide'], 'right');
      final back = SlopSettings.fromJson(json);
      expect(back.toolRailSide, ToolRailSide.right);
      expect(back.themePreset, SlopThemePreset.ink);

      // copyWith without the field keeps it.
      expect(back.copyWith(rulerVisible: true).toolRailSide, ToolRailSide.right);

      // Missing / unknown values fall back to left.
      expect(SlopSettings.fromJson(const <String, Object?>{}).toolRailSide,
          ToolRailSide.left);
      expect(
        SlopSettings.fromJson(const <String, Object?>{'toolRailSide': 'up'})
            .toolRailSide,
        ToolRailSide.left,
      );
      expect(
        SlopSettings.fromJson(const <String, Object?>{'toolRailSide': 'RIGHT'})
            .toolRailSide,
        ToolRailSide.right,
      );
    });

    test('theme preset: missing or unknown falls back to ink; legacy kept', () {
      expect(SlopSettings.fromJson(const <String, Object?>{}).themePreset,
          SlopThemePreset.ink);
      expect(
        SlopSettings.fromJson(const <String, Object?>{'themePreset': 'nope'})
            .themePreset,
        SlopThemePreset.ink,
      );
      expect(
        SlopSettings.fromJson(
                const <String, Object?>{'themePreset': 'terracotta'})
            .themePreset,
        SlopThemePreset.terracotta,
      );
      final ink = SlopSettings.fromJson(
        const SlopSettings(themePreset: SlopThemePreset.ink).toJson(),
      );
      expect(ink.themePreset, SlopThemePreset.ink);
    });
  });

  group('BeadSelector', () {
    Widget selector(String selected, ValueChanged<String> onSelected) {
      return BeadSelector<String>(
        tokens: _inkTokens(),
        selected: selected,
        onSelected: onSelected,
        options: const <BeadOption<String>>[
          BeadOption<String>(
            value: 'pages',
            label: 'Pages',
            key: ValueKey<String>('seg-pages'),
          ),
          BeadOption<String>(
            value: 'contents',
            label: 'Contents',
            key: ValueKey<String>('seg-contents'),
          ),
          BeadOption<String>(
            value: 'search',
            label: 'Search results',
            key: ValueKey<String>('seg-search'),
          ),
        ],
      );
    }

    testWidgets('bead sits on the selected option and slides on tap',
        (tester) async {
      var selected = 'pages';
      await tester.pumpWidget(
        _host(
          StatefulBuilder(
            builder: (context, setState) => selector(
              selected,
              (v) => setState(() => selected = v),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(_bead(), findsOneWidget);
      final pagesCenter =
          tester.getCenter(find.byKey(const ValueKey<String>('seg-pages')));
      expect(tester.getCenter(_bead()).dx, closeTo(pagesCenter.dx, 0.5));

      await tester.tap(find.text('Search results'));
      expect(selected, 'search');
      await tester.pump(); // rebuild
      await tester.pump(); // post-frame measure starts the slide
      await tester.pump(const Duration(milliseconds: 100));
      final searchCenter =
          tester.getCenter(find.byKey(const ValueKey<String>('seg-search')));
      final mid = tester.getCenter(_bead()).dx;
      expect(mid, greaterThan(pagesCenter.dx + 1));
      expect(mid, lessThan(searchCenter.dx - 1));

      await tester.pumpAndSettle();
      expect(tester.getCenter(_bead()).dx, closeTo(searchCenter.dx, 0.5));
      expect(
        tester.getSize(_bead()).width,
        closeTo(
          tester.getSize(find.byKey(const ValueKey<String>('seg-search'))).width,
          0.5,
        ),
      );
    });

    testWidgets('reduced motion jumps the bead without animating',
        (tester) async {
      var selected = 'pages';
      await tester.pumpWidget(
        _host(
          StatefulBuilder(
            builder: (context, setState) => selector(
              selected,
              (v) => setState(() => selected = v),
            ),
          ),
          disableAnimations: true,
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Contents'));
      await tester.pump();
      await tester.pump();
      final target =
          tester.getCenter(find.byKey(const ValueKey<String>('seg-contents')));
      expect(tester.getCenter(_bead()).dx, closeTo(target.dx, 0.5));
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('vertical icon selector marks the active orb', (tester) async {
      await tester.pumpWidget(
        _host(
          BeadSelector<int>(
            tokens: _inkTokens(),
            axis: Axis.vertical,
            thickness: 48,
            trackStyle: BeadTrackStyle.none,
            selected: 2,
            onSelected: (_) {},
            options: const <BeadOption<int>>[
              BeadOption<int>(
                  value: 0, icon: Icons.pan_tool, tooltip: 'Hand',
                  key: ValueKey<String>('t0')),
              BeadOption<int>(
                  value: 1, icon: Icons.edit, tooltip: 'Pen',
                  key: ValueKey<String>('t1')),
              BeadOption<int>(
                  value: 2, icon: Icons.highlight, tooltip: 'Highlighter',
                  key: ValueKey<String>('t2')),
            ],
          ),
        ),
      );
      await tester.pumpAndSettle();
      final slot = tester.getRect(find.byKey(const ValueKey<String>('t2')));
      expect(slot.width, slot.height); // square orb slot
      expect(tester.getCenter(_bead()).dy, closeTo(slot.center.dy, 0.5));
      expect(find.byTooltip('Pen'), findsOneWidget);
    });
  });

  group('GlassOrb', () {
    testWidgets('disabled orb fades to 35%, ignores taps, reports disabled',
        (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(
        _host(
          GlassOrb(
            tokens: _inkTokens(),
            icon: Icons.undo,
            tooltip: 'Undo',
            semanticLabel: 'Undo',
            onPressed: null,
          ),
        ),
      );
      final opacity = tester.widget<Opacity>(
        find.descendant(
          of: find.byType(GlassOrb),
          matching: find.byType(Opacity),
        ),
      );
      expect(opacity.opacity, closeTo(0.35, 1e-9));
      expect(
        tester.getSemantics(find.byType(GlassOrb)),
        matchesSemantics(
          label: 'Undo',
          tooltip: 'Undo',
          isButton: true,
          hasEnabledState: true,
          isEnabled: false,
          hasSelectedState: true,
          isFocusable: false,
        ),
      );
      handle.dispose();
    });

    testWidgets('enabled orb taps, keeps a 44px touch target, scales on press',
        (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        _host(
          GlassOrb(
            tokens: _inkTokens(),
            icon: Icons.redo,
            tooltip: 'Redo',
            size: GlassMetrics.orbSmall,
            badgeCount: 3,
            onPressed: () => taps++,
          ),
        ),
      );
      expect(tester.getSize(find.byType(GlassOrb)), const Size(44, 44));
      expect(find.text('3'), findsOneWidget);
      expect(
        find.descendant(of: find.byType(GlassOrb), matching: find.byType(Opacity)),
        findsNothing,
      );

      final gesture =
          await tester.startGesture(tester.getCenter(find.byType(GlassOrb)));
      await tester.pumpAndSettle();
      final scale = tester.widget<AnimatedScale>(
        find.descendant(
          of: find.byType(GlassOrb),
          matching: find.byType(AnimatedScale),
        ),
      );
      expect(scale.scale, GlassMetrics.pressScale);
      expect(scale.duration, GlassMetrics.press);
      await gesture.up();
      await tester.pumpAndSettle();
      expect(taps, 1);

      await tester.tap(find.byTooltip('Redo'));
      expect(taps, 2);
    });

    testWidgets('legacy SlopOrbButton keeps its visual size as hit area',
        (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        _host(
          SlopOrbButton(
            tokens: _inkTokens(),
            icon: Icons.add,
            tooltip: 'Add',
            onTap: () => taps++,
          ),
        ),
      );
      expect(tester.getSize(find.byType(SlopOrbButton)), const Size(38, 38));
      await tester.tap(find.byTooltip('Add'));
      expect(taps, 1);
    });
  });

  group('ColorRing', () {
    testWidgets('lays out N swatches on the ring plus the custom slot',
        (tester) async {
      Color? picked;
      const colors = <Color>[
        Color(0xFF000000),
        Color(0xFF1D4ED8),
        Color(0xFFDC2626),
        Color(0xFF15803D),
        Color(0xFF7E22CE),
      ];
      final tokens = _inkTokens();
      await tester.pumpWidget(
        _host(
          ColorRing(
            tokens: tokens,
            colors: colors,
            selected: const Color(0xFF1D4ED8),
            onSelected: (c) => picked = c,
            radius: 70,
            customSlot: CustomColorSwatch(tokens: tokens, onPressed: () {}),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final ringCenter = tester.getCenter(find.byType(ColorRing));
      for (var i = 0; i < colors.length; i++) {
        final f = find.byKey(ValueKey<String>('color-ring-swatch-$i'));
        expect(f, findsOneWidget);
        final d = (tester.getCenter(f) - ringCenter).distance;
        expect(d, closeTo(70, 0.5));
      }
      expect(find.byKey(const ValueKey<String>('color-ring-swatch-5')),
          findsNothing);
      final custom = find.byKey(const ValueKey<String>('color-ring-custom'));
      expect(custom, findsOneWidget);
      expect((tester.getCenter(custom) - ringCenter).distance, closeTo(70, 0.5));

      // First swatch at the top (startAngle -pi/2).
      final first =
          tester.getCenter(find.byKey(const ValueKey<String>('color-ring-swatch-0')));
      expect(first.dx, closeTo(ringCenter.dx, 0.5));
      expect(first.dy, lessThan(ringCenter.dy));

      await tester.tap(find.byKey(const ValueKey<String>('color-ring-swatch-2')));
      expect(picked, const Color(0xFFDC2626));
    });

    test('slotOffsets spreads an arc end to end', () {
      final offsets = ColorRing.slotOffsets(
        count: 3,
        radius: 10,
        startAngle: 0,
        sweepAngle: math.pi,
      );
      expect(offsets.length, 3);
      expect(offsets[0].dx, closeTo(10, 1e-9));
      expect(offsets[1].dy, closeTo(10, 1e-9));
      expect(offsets[2].dx, closeTo(-10, 1e-9));
    });
  });

  group('GlassRail and others', () {
    testWidgets('rail bead tracks the child with the active key',
        (tester) async {
      final tokens = _inkTokens();
      Widget rail(String active) => GlassRail(
            tokens: tokens,
            activeKey: ValueKey<String>(active),
            children: <Widget>[
              GlassOrb(
                key: const ValueKey<String>('undo'),
                tokens: tokens,
                icon: Icons.undo,
                variant: GlassOrbVariant.plain,
                onPressed: () {},
              ),
              const GlassRailDivider(),
              GlassOrb(
                key: const ValueKey<String>('pen'),
                tokens: tokens,
                icon: Icons.edit,
                variant: GlassOrbVariant.plain,
                onPressed: () {},
              ),
              GlassOrb(
                key: const ValueKey<String>('eraser'),
                tokens: tokens,
                icon: Icons.cleaning_services,
                variant: GlassOrbVariant.plain,
                onPressed: () {},
              ),
            ],
          );
      await tester.pumpWidget(_host(rail('pen')));
      await tester.pumpAndSettle();
      expect(
        tester.getCenter(_bead()).dy,
        closeTo(tester.getCenter(find.byKey(const ValueKey<String>('pen'))).dy, 0.5),
      );
      await tester.pumpWidget(_host(rail('eraser')));
      await tester.pumpAndSettle();
      expect(
        tester.getCenter(_bead()).dy,
        closeTo(
          tester.getCenter(find.byKey(const ValueKey<String>('eraser'))).dy,
          0.5,
        ),
      );
    });

    testWidgets('capsule variants tap; disabled capsule does not',
        (tester) async {
      var taps = 0;
      final tokens = _inkTokens();
      await tester.pumpWidget(
        _host(
          Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              GlassCapsule(
                tokens: tokens,
                label: 'New page',
                icon: Icons.add,
                variant: GlassCapsuleVariant.primary,
                onPressed: () => taps++,
              ),
              GlassCapsule(
                tokens: tokens,
                label: 'Disabled',
                onPressed: null,
              ),
              SlopGlassButton(
                tokens: tokens,
                label: 'Legacy',
                onPressed: () => taps++,
              ),
            ],
          ),
        ),
      );
      await tester.tap(find.text('New page'));
      await tester.tap(find.text('Disabled'), warnIfMissed: false);
      await tester.tap(find.widgetWithText(SlopGlassButton, 'Legacy'));
      expect(taps, 2);
    });

    testWidgets('GlassPopover.show anchors below and dismisses outside',
        (tester) async {
      final tokens = _inkTokens();
      await tester.pumpWidget(
        _host(
          Builder(
            builder: (context) => TextButton(
              onPressed: () => GlassPopover.show<void>(
                context: context,
                tokens: tokens,
                anchorRect: GlassPopover.rectOf(context),
                title: 'Share',
                builder: (_) => const ListTile(title: Text('Export PDF')),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      );
      final anchor = tester.getRect(find.text('Open'));
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      expect(find.text('Export PDF'), findsOneWidget);
      final pop = tester.getRect(find.byType(GlassPopover));
      expect(pop.top, greaterThanOrEqualTo(anchor.bottom));
      expect(pop.width, 300);
      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(find.text('Export PDF'), findsNothing);
    });

    testWidgets('legacy segmented row still selects via label tap',
        (tester) async {
      var value = 'a';
      await tester.pumpWidget(
        _host(
          StatefulBuilder(
            builder: (context, setState) => SlopLiquidSegmentedRow<String>(
              tokens: _inkTokens(),
              selectedValue: value,
              onSelected: (v) => setState(() => value = v),
              options: const <SlopLiquidOption<String>>[
                SlopLiquidOption<String>(value: 'a', label: 'Notebooks'),
                SlopLiquidOption<String>(value: 'b', label: 'Recycle Bin'),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('Recycle Bin'));
      await tester.pumpAndSettle();
      expect(value, 'b');
      expect(
        tester.getCenter(_bead()).dx,
        closeTo(tester.getCenter(find.text('Recycle Bin')).dx, 1.0),
      );
    });

    testWidgets('search capsule shows clear orb only with text',
        (tester) async {
      final controller = TextEditingController();
      addTearDown(controller.dispose);
      await tester.pumpWidget(
        _host(
          GlassSearchCapsule(
            tokens: _inkTokens(),
            controller: controller,
            width: 320,
            hintText: 'Search notes',
            shortcutHint: 'Ctrl K',
            onClear: controller.clear,
          ),
        ),
      );
      expect(find.text('Search notes'), findsOneWidget);
      expect(find.byIcon(Icons.close_rounded), findsNothing);
      await tester.enterText(find.byType(TextField), 'ohm');
      await tester.pump();
      expect(find.byIcon(Icons.close_rounded), findsOneWidget);
      await tester.tap(find.byIcon(Icons.close_rounded));
      await tester.pump();
      expect(controller.text, isEmpty);
    });
  });
}
