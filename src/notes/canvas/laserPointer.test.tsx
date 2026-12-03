// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { LaserPointer } from './LaserPointer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ active, onStageDown }: { active: boolean; onStageDown: (type: string) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={ref}>
      <LaserPointer active={active} containerRef={ref} />
      <div data-testid="stage" onPointerDown={(e) => onStageDown(e.nativeEvent.pointerType ?? 'mouse')} />
    </div>
  );
}

describe('LaserPointer', () => {
  it('takes pen and mouse input away from the page while on; fingers pass through', () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const onStageDown = vi.fn();
    act(() => root.render(<Harness active onStageDown={onStageDown} />));
    const stage = host.querySelector('[data-testid="stage"]')!;
    const down = (pointerType: string) => {
      const evt = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
      Object.assign(evt, { pointerId: 1, pointerType });
      stage.dispatchEvent(evt);
    };
    down('pen');
    down('mouse');
    expect(onStageDown).not.toHaveBeenCalled();
    down('touch');
    expect(onStageDown).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="laser-pointer-layer"]')).not.toBeNull();

    act(() => root.render(<Harness active={false} onStageDown={onStageDown} />));
    down('pen');
    expect(onStageDown).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-testid="laser-pointer-layer"]')).toBeNull();
    act(() => root.unmount());
    host.remove();
  });
});
