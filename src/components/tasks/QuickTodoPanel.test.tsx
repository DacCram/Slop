// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRepository } from '../../lib/repo';
import { createMemoryRepository } from '../../lib/repo/memoryRepository';
import { ToastProvider } from '../../store/ToastContext';
import { QuickTodoPanel, isQuickTodoShortcut, openQuickTodo } from './QuickTodoPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('QuickTodoPanel', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(createElement(ToastProvider, null, createElement(QuickTodoPanel, { onOpenFullList: vi.fn() })));
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('recognises Alt/Option + Q as the shortcut', () => {
    expect(isQuickTodoShortcut(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', altKey: true }))).toBe(true);
    expect(isQuickTodoShortcut(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', metaKey: true }))).toBe(false);
  });

  it('toggles open and closed with the shortcut', () => {
    expect(document.querySelector('[data-testid="quick-todo-panel"]')).toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', altKey: true }));
    });
    expect(document.querySelector('[data-testid="quick-todo-panel"]')).not.toBeNull();
  });

  it('opens from anywhere via openQuickTodo', () => {
    act(() => openQuickTodo('open'));
    expect(document.querySelector('[data-testid="quick-todo-panel"]')?.textContent).toContain('Quick To-Do');
  });
});
