import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/widgets/continuous_canvas.dart';

InkStroke _stroke(String id, {int colorArgb = 0xF0141413}) {
  return InkStroke(
    id: id,
    pageIndex: 0,
    colorArgb: colorArgb,
    tool: InkTool.pen,
    points: const <InkPoint>[
      InkPoint(x: 0.20, y: 0.30, pressure: 0.7, tilt: 0),
      InkPoint(x: 0.24, y: 0.34, pressure: 0.7, tilt: 0),
    ],
  );
}

void main() {
  test('Copy captures only selected strokes/text boxes with page index', () {
    final clipboard = LassoSelectionActions.copy(
      pageStrokes: <InkStroke>[_stroke('s_in'), _stroke('s_out')],
      selectedStrokeIds: const <String>{'s_in'},
      textBoxes: const <TextBoxItem>[
        TextBoxItem(id: 'tb_in', x: 10, y: 20, text: 'a'),
        TextBoxItem(id: 'tb_out', x: 30, y: 40, text: 'b'),
      ],
      selectedTextBoxIds: const <String>{'tb_out'},
      pageIndex: 2,
    );

    expect(clipboard.pageIndex, 2);
    expect(clipboard.strokes.map((s) => s.id), <String>['s_in']);
    expect(clipboard.textBoxes.map((t) => t.id), <String>['tb_out']);
    expect(clipboard.itemCount, 2);
  });

  test('Clone issues fresh IDs, offsets content and preserves payload', () {
    final clipboard = LassoSelectionActions.copy(
      pageStrokes: <InkStroke>[_stroke('s_in', colorArgb: 0xFF1E40AF)],
      selectedStrokeIds: const <String>{'s_in'},
      textBoxes: const <TextBoxItem>[
        TextBoxItem(
          id: 'tb_in',
          x: 100,
          y: 200,
          width: 120,
          height: 40,
          text: 'hello',
          fontSize: 17,
          bold: true,
          colorHex: '#B91C1C',
        ),
      ],
      selectedTextBoxIds: const <String>{'tb_in'},
      pageIndex: 0,
    );

    final result = LassoSelectionActions.clone(
      clipboard: clipboard,
      targetPageIndex: 1,
      worldOffset: const Offset(40, 25),
      pageSize: const Size(1000, 500),
    );

    expect(result.strokeIds.length, 1);
    expect(result.textBoxIds.length, 1);
    expect(result.strokeIds.first, isNot('s_in'));
    expect(result.textBoxIds.first, isNot('tb_in'));

    final clonedStroke = result.strokes.single;
    expect(clonedStroke.pageIndex, 1);
    expect(clonedStroke.colorArgb, 0xFF1E40AF);
    expect(clonedStroke.tool, InkTool.pen);
    expect(clonedStroke.points.first.x, closeTo(0.24, 1e-9));
    expect(clonedStroke.points.first.y, closeTo(0.35, 1e-9));

    final clonedBox = result.textBoxes.single;
    expect(clonedBox.x, 140);
    expect(clonedBox.y, 225);
    expect(clonedBox.text, 'hello');
    expect(clonedBox.fontSize, 17);
    expect(clonedBox.bold, isTrue);
    expect(clonedBox.colorHex, '#B91C1C');
  });

  test('Recolour applies only to selected strokes and text boxes', () {
    final strokes = <InkStroke>[_stroke('s_in'), _stroke('s_out')];
    final recolored = LassoSelectionActions.recolorStrokes(
      strokes: strokes,
      selectedIds: const <String>{'s_in'},
      colorArgb: 0xFF15803D,
    );
    expect(recolored.first.colorArgb, 0xFF15803D);
    expect(recolored.last.colorArgb, 0xF0141413);

    final boxes = const <TextBoxItem>[
      TextBoxItem(id: 'tb_in', x: 0, y: 0, colorHex: '#1A1A1A'),
      TextBoxItem(id: 'tb_out', x: 0, y: 0, colorHex: '#1A1A1A'),
    ];
    final recoloredBoxes = LassoSelectionActions.recolorTextBoxes(
      textBoxes: boxes,
      selectedIds: const <String>{'tb_in'},
      colorHex: '#B91C1C',
    );
    expect(recoloredBoxes.first.colorHex, '#B91C1C');
    expect(recoloredBoxes.last.colorHex, '#1A1A1A');
  });

  test('Promote carries text through and outlines math conversions', () {
    final result = LassoSelectionActions.promote(
      selectedTextBoxes: const <TextBoxItem>[
        TextBoxItem(id: 'tb_low', x: 100, y: 260, text: 'y'),
        TextBoxItem(
          id: 'tb_high',
          x: 100,
          y: 200,
          text: 'x^2',
          fontSize: 18,
          bold: true,
          colorHex: '#B91C1C',
        ),
      ],
      bounds: const Rect.fromLTWH(90, 190, 150, 110),
      fallbackColorHex: '#1A1A1A',
      isMath: true,
      textBoxId: 'tb_new',
      outlineId: 'vs_new',
    );

    expect(result.textBox.id, 'tb_new');
    expect(result.textBox.text, 'x^2\ny');
    expect(result.textBox.fontSize, 18);
    expect(result.textBox.bold, isTrue);
    expect(result.textBox.colorHex, '#B91C1C');
    expect(result.consumedTextBoxIds, <String>{'tb_low', 'tb_high'});
    expect(result.outline, isNotNull);
    expect(result.outline!.id, 'vs_new');
    expect(result.outline!.kind, VectorShapeKind.roundedRect);
  });

  test('Ink-only promotion is honest about the missing OCR', () {
    final result = LassoSelectionActions.promote(
      selectedTextBoxes: const <TextBoxItem>[],
      bounds: const Rect.fromLTWH(10, 20, 0, 0),
      fallbackColorHex: '#D97757',
      isMath: false,
      textBoxId: 'tb_new',
      outlineId: 'vs_new',
    );

    expect(result.textBox.text, 'Type here');
    expect(result.textBox.colorHex, '#D97757');
    expect(result.textBox.width, 240);
    expect(result.outline, isNull);
    expect(result.consumedTextBoxIds, isEmpty);
  });
}
