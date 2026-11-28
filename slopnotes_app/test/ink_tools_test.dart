import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/ink/ink_engine.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';

void main() {
  test('InkTool excludes pencil per UX parity spec', () {
    final names = InkTool.values.map((t) => t.name).toSet();
    expect(names.contains('pencil'), isFalse);
    expect(
      names,
      containsAll(<String>[
        'pan',
        'lasso',
        'pen',
        'highlighter',
        'eraser',
        'shapes',
        'text',
      ]),
    );
  });

  test('Lasso selects only strokes and text boxes inside polygon', () {
    final insideStroke = InkStroke(
      id: 's_in',
      pageIndex: 0,
      points: const <InkPoint>[
        InkPoint(x: 0.20, y: 0.20, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.25, y: 0.25, pressure: 0.7, tilt: 0),
      ],
    );
    final outsideStroke = InkStroke(
      id: 's_out',
      pageIndex: 0,
      points: const <InkPoint>[
        InkPoint(x: 0.70, y: 0.70, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.75, y: 0.75, pressure: 0.7, tilt: 0),
      ],
    );

    final poly = const <Offset>[
      Offset(0.10, 0.10),
      Offset(0.40, 0.10),
      Offset(0.40, 0.40),
      Offset(0.10, 0.40),
    ];

    final selected = InkEngine.selectStrokesInPolygon(
      strokes: <InkStroke>[insideStroke, outsideStroke],
      polygon: poly,
    );
    expect(selected, <String>{'s_in'});

    final tbIn = const TextBoxItem(id: 'tb_in', x: 0.15, y: 0.15, width: 0.1, height: 0.1);
    final tbOut = const TextBoxItem(id: 'tb_out', x: 0.65, y: 0.65, width: 0.1, height: 0.1);
    final selectedTb = InkEngine.selectTextBoxesInPolygon(
      textBoxes: <TextBoxItem>[tbIn, tbOut],
      polygon: poly,
    );
    expect(selectedTb, <String>{'tb_in'});
  });

  test('Hold-to-snap detects straight lines and pixel eraser splits strokes', () {
    final rawLine = InkStroke(
      id: 'line1',
      pageIndex: 0,
      points: const <InkPoint>[
        InkPoint(x: 0.10, y: 0.10, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.20, y: 0.102, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.30, y: 0.099, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.40, y: 0.101, pressure: 0.7, tilt: 0),
        InkPoint(x: 0.50, y: 0.10, pressure: 0.7, tilt: 0),
      ],
    );
    final snapped = InkEngine.detectAndSnapShape(rawLine);
    expect(snapped, isNotNull);
    expect(snapped!.points.length, 3);

    final doc = InkDocument();
    doc.beginStroke(
      pageIndex: 0,
      point: const InkPoint(x: 0.1, y: 0.5, pressure: 0.7, tilt: 0),
    );
    doc.appendPoint(const InkPoint(x: 0.2, y: 0.5, pressure: 0.7, tilt: 0));
    doc.appendPoint(const InkPoint(x: 0.3, y: 0.5, pressure: 0.7, tilt: 0));
    doc.appendPoint(const InkPoint(x: 0.4, y: 0.5, pressure: 0.7, tilt: 0));
    doc.appendPoint(const InkPoint(x: 0.5, y: 0.5, pressure: 0.7, tilt: 0));
    doc.endStroke();

    final changed = doc.eraseSegment(
      pageIndex: 0,
      from: const Offset(0.3, 0.48),
      to: const Offset(0.3, 0.52),
      radius: 0.03,
      pixelMode: true,
    );
    expect(changed, 1);
    expect(doc.strokesForPage(0).length, 2);
  });

  test('Blank accounting template has no prefilled amounts or sample names', () {
    final tAcc = AccountingShapeItem.createBlank(
      id: 'acc1',
      kind: AccountingShapeKind.tAccount,
      x: 100,
      y: 100,
    );
    expect(tAcc.title, isEmpty);
    expect(tAcc.drRows.every((r) => r.date.isEmpty && r.details.isEmpty && r.amount.isEmpty), isTrue);
    expect(tAcc.crRows.every((r) => r.date.isEmpty && r.details.isEmpty && r.amount.isEmpty), isTrue);
  });
}
