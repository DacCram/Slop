// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PageShapeItem } from '../data/types';
import { createVectorShapeItem, duplicateVectorShape, translateVectorShape, VectorShapeLayer } from './VectorShapeLayer';
import { lineEndpoints, shapeBounds, shapeDashArray, shapeGeometry } from './vectorShapeGeometry';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const legacyLine: PageShapeItem = {
  id: 'l1',
  kind: 'line',
  x: 100,
  y: 100,
  width: 200,
  height: 40,
  strokeColor: '#141413',
  strokeWidth: 2,
  rotationDeg: 90,
};

describe('vector shape geometry', () => {
  it('older lines run across the middle of their box, turned by their rotation', () => {
    const { from, to } = lineEndpoints(legacyLine);
    expect(from.x).toBeCloseTo(200, 5);
    expect(from.y).toBeCloseTo(20, 5);
    expect(to.x).toBeCloseTo(200, 5);
    expect(to.y).toBeCloseTo(220, 5);
  });

  it('arrows get a head at the end by default, and optionally at the start', () => {
    const arrow = createVectorShapeItem('arrow', 0, 0);
    expect(shapeGeometry(arrow).heads).toHaveLength(1);
    expect(shapeGeometry({ ...arrow, arrowStart: true }).heads).toHaveLength(2);
    expect(shapeGeometry({ ...arrow, arrowEnd: false }).heads).toHaveLength(0);
    expect(shapeGeometry(createVectorShapeItem('line', 0, 0)).heads).toHaveLength(0);
  });

  it('closed shapes rotate about their centre; new kinds have outlines', () => {
    const sq: PageShapeItem = { ...createVectorShapeItem('rect', 0, 0), width: 100, height: 100, rotationDeg: 45 };
    const b = shapeBounds(sq);
    expect(b.maxX - b.minX).toBeCloseTo(Math.SQRT2 * 100, 3);
    for (const kind of ['hexagon', 'star', 'parallelogram', 'speech'] as const) {
      const g = shapeGeometry(createVectorShapeItem(kind, 0, 0));
      expect(g.paths[0].pts.length).toBeGreaterThan(3);
      expect(g.fillable).toBe(true);
    }
  });

  it('dash patterns scale with the outline', () => {
    expect(shapeDashArray({ dash: 'dashed', strokeWidth: 2 })).toEqual([6.4, 4.8]);
    expect(shapeDashArray({ strokeWidth: 2 })).toBeNull();
  });

  it('moving and duplicating a line moves both ends', () => {
    const line = createVectorShapeItem('line', 0, 0);
    const moved = translateVectorShape(line, 10, 5);
    expect(moved.from).toEqual({ x: line.from!.x + 10, y: line.from!.y + 5 });
    const copy = duplicateVectorShape(line);
    expect(copy.id).not.toBe(line.id);
    expect(copy.to!.x).toBe(line.to!.x + 24);
  });
});

describe('VectorShapeLayer interaction', () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    host = null;
    root = null;
  });

  function mount(shape: PageShapeItem, props: Partial<React.ComponentProps<typeof VectorShapeLayer>> = {}) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const onSelectShape = vi.fn();
    const onChangeShape = vi.fn();
    const parentDown = vi.fn();
    host.addEventListener('pointerdown', parentDown);
    act(() => {
      root!.render(
        <VectorShapeLayer
          shapes={[shape]}
          darkPaper={false}
          scale={1}
          selectedShapeId={null}
          onSelectShape={onSelectShape}
          onChangeShape={onChangeShape}
          onDeleteShape={vi.fn()}
          {...props}
        />,
      );
    });
    return { onSelectShape, onChangeShape, parentDown };
  }

  function down(el: Element, pointerType: string) {
    const evt = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
    Object.assign(evt, { pointerId: 3, pointerType });
    el.dispatchEvent(evt);
  }

  it('with an ink tool, the Pencil passes through a shape to the page; a finger still selects it', () => {
    const rect = createVectorShapeItem('rect', 40, 40);
    const { onSelectShape, parentDown } = mount(rect, { penPassThrough: true });
    const hit = host!.querySelector('[data-vector-hit="true"]')!;
    down(hit, 'pen');
    expect(onSelectShape).not.toHaveBeenCalled();
    expect(parentDown).toHaveBeenCalledTimes(1);
    down(hit, 'touch');
    expect(onSelectShape).toHaveBeenCalledWith(rect.id);
  });

  it('dragging a selected line end moves only that end, snapping to 45 degrees', () => {
    const line = createVectorShapeItem('line', 0, 100);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const onChangeShape = vi.fn();
    act(() => {
      root!.render(
        <VectorShapeLayer
          shapes={[line]}
          darkPaper={false}
          scale={1}
          selectedShapeId={line.id}
          onSelectShape={vi.fn()}
          onChangeShape={onChangeShape}
          onDeleteShape={vi.fn()}
        />,
      );
    });
    const handle = host.querySelector(`[data-testid="vector-end-to-${line.id}"]`)!;
    const fire = (type: string, x: number, y: number) => {
      const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.assign(evt, { pointerId: 4, pointerType: 'mouse' });
      handle.dispatchEvent(evt);
    };
    act(() => {
      fire('pointerdown', 180, 120);
      fire('pointermove', 180 - 40, 120 + 138);
      fire('pointerup', 180 - 40, 120 + 138);
    });
    const last = onChangeShape.mock.calls[onChangeShape.mock.calls.length - 1][0] as PageShapeItem;
    expect(last.from).toEqual(line.from);
    // From (0,120): dx 140, dy 138 is within 5 degrees of 45 -> exactly diagonal.
    expect(last.to!.x - last.from!.x).toBeCloseTo(last.to!.y - last.from!.y, 5);
  });
});
