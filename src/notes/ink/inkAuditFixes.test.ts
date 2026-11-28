import { describe, expect, it } from 'vitest';
import {
  selectStrokeOrTextAtPoint,
  selectStrokesByFreeformWithTolerance,
  selectTextBoxesByPolygon,
} from './lasso';
import type { TextBoxItem } from '../data/types';
import { detectAndSnapShape, detectScribbleToErase, RULER_HALF_HEIGHT, snapPointToRuler } from './shapes';
import type { InkPoint, InkStroke, RulerState } from './types';

function makePt(x: number, y: number, t = 0): InkPoint {
  return { x, y, p: 0.6, tx: 0, ty: 0, t };
}

describe('Ink Engine Audit Fixes', () => {
  it('detects curved zig-zag scribble-to-erase over an existing stroke', () => {
    const target: InkStroke = {
      id: 'stk_target',
      tool: 'pen',
      color: '#000000',
      size: 3,
      opacity: 1,
      points: [makePt(100, 100), makePt(220, 100)],
      createdAt: 1,
      bbox: { minX: 96, minY: 96, maxX: 224, maxY: 104 },
    };
    const scribble: InkPoint[] = [
      makePt(120, 80, 10),
      makePt(140, 118, 20),
      makePt(162, 82, 30),
      makePt(182, 120, 40),
      makePt(204, 82, 50),
      makePt(218, 118, 60),
    ];
    expect(detectScribbleToErase(scribble, [target])).toEqual(['stk_target']);
  });

  it('snaps rough circle and wobbly line on hold', () => {
    const circlePts: InkPoint[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const jitter = (i % 2 === 0 ? 4 : -4);
      circlePts.push(makePt(200 + Math.cos(a) * (48 + jitter), 200 + Math.sin(a) * (46 - jitter), i * 15));
    }
    const snappedCircle = detectAndSnapShape(circlePts);
    expect(snappedCircle?.shapeKind).toBe('ellipse');

    const linePts = [makePt(20, 40), makePt(60, 44), makePt(100, 38), makePt(140, 42), makePt(180, 40)];
    const snappedLine = detectAndSnapShape(linePts);
    expect(snappedLine?.shapeKind).toBe('line');
  });

  it('snaps to physical ruler top and bottom edges rather than centerline', () => {
    const ruler: RulerState = { visible: true, cx: 400, cy: 300, angleDeg: 0, length: 500 };
    const topSnap = snapPointToRuler(350, 300 - RULER_HALF_HEIGHT + 5, ruler);
    expect(topSnap.snapped).toBe(true);
    expect(topSnap.y).toBeCloseTo(300 - RULER_HALF_HEIGHT, 1);

    const botSnap = snapPointToRuler(350, 300 + RULER_HALF_HEIGHT - 4, ruler);
    expect(botSnap.snapped).toBe(true);
    expect(botSnap.y).toBeCloseTo(300 + RULER_HALF_HEIGHT, 1);
  });

  it('selects small short strokes with lasso tolerance and tap-to-select', () => {
    const shortStroke: InkStroke = {
      id: 'stk_short',
      tool: 'pen',
      color: '#000000',
      size: 3,
      opacity: 1,
      points: [makePt(150, 150), makePt(162, 154)],
      createdAt: 1,
      bbox: { minX: 146, minY: 146, maxX: 166, maxY: 158 },
    };
    const dragNear = [
      { x: 142, y: 142 },
      { x: 156, y: 152 },
      { x: 170, y: 162 },
    ];
    expect(selectStrokesByFreeformWithTolerance([shortStroke], dragNear, 14)).toEqual(['stk_short']);
    expect(selectStrokeOrTextAtPoint([shortStroke], [], 156, 152, 16).strokeIds).toEqual(['stk_short']);

    const tb: TextBoxItem = {
      id: 'tb_lasso',
      x: 140,
      y: 140,
      width: 220,
      height: 60,
      text: 'Hello',
      fontFamily: 'sans',
      fontSize: 15,
      bold: false,
      italic: false,
      underline: false,
      color: '#000',
    };
    expect(selectTextBoxesByPolygon([tb], dragNear)).toEqual(['tb_lasso']);
  });

  it('excludes nearby strokes and text boxes outside an enclosing lasso loop', () => {
    const insideStroke: InkStroke = {
      id: 'stk_in',
      tool: 'pen',
      color: '#000',
      size: 3,
      opacity: 1,
      points: [makePt(120, 120), makePt(150, 120), makePt(180, 120)],
      createdAt: 1,
      bbox: { minX: 117, minY: 117, maxX: 183, maxY: 123 },
    };
    const outsideNearbyStroke: InkStroke = {
      id: 'stk_out',
      tool: 'pen',
      color: '#000',
      size: 3,
      opacity: 1,
      points: [makePt(120, 212), makePt(150, 212), makePt(180, 212)],
      createdAt: 1,
      bbox: { minX: 117, minY: 209, maxX: 183, maxY: 215 },
    };
    const loop = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
      { x: 100, y: 200 },
    ];
    expect(
      selectStrokesByFreeformWithTolerance([insideStroke, outsideNearbyStroke], loop, 8),
    ).toEqual(['stk_in']);

    const shortText: TextBoxItem = {
      id: 'tb_short',
      x: 50,
      y: 120,
      width: 300,
      height: 44,
      text: 'Hi',
      fontFamily: 'sans',
      fontSize: 15,
      bold: false,
      italic: false,
      underline: false,
      color: '#000',
    };
    // Loop only covers whitespace to the right of "Hi" (x=220..340)
    const rightWhitespaceLoop = [
      { x: 220, y: 100 },
      { x: 340, y: 100 },
      { x: 340, y: 180 },
      { x: 220, y: 180 },
    ];
    expect(selectTextBoxesByPolygon([shortText], rightWhitespaceLoop)).toEqual([]);
  });
});
