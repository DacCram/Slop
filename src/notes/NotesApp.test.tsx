// @vitest-environment jsdom
// App-shell contract (C3): Ctrl/Cmd+F in the editor is offered to the editor's search field
// first (cancelable 'slopnotes:editor-search'), and the command palette only opens when nobody
// claims it; Ctrl/Cmd+K always toggles the palette; the palette is prefetched at idle so a tap
// opens it (and focuses its input) synchronously; html[data-device] and one status-bar scrim.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const shared = vi.hoisted(() => ({
  lastRoute: null as string | null,
  paletteProps: [] as Array<{ initialView?: string }>,
}));

vi.mock('./data/NotesContext', () => {
  const page = {
    id: 'pg_1',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Week 1',
    updatedWallMs: 1,
    deleted: false,
  };
  const state = {
    loaded: true,
    notebooks: [{ id: 'nb_1', title: 'AC113' }],
    sections: [{ id: 'sec_1', notebookId: 'nb_1' }],
    pages: [page],
    markPageViewed: () => {},
    createNotebookWithStarter: async () => ({ notebook: {}, page }),
    createSection: async () => ({ id: 'sec_1' }),
    createPage: async () => page,
    renamePage: async () => {},
  };
  return {
    NotesProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    useNotes: () => state,
  };
});
vi.mock('./data/idbStore', () => ({
  getNotebookLastPageId: () => null,
  setNotebookLastPageId: () => {},
  readNotesSetting: (key: string) => (key === 'slopnotes.lastRoute' ? shared.lastRoute : null),
  writeNotesSetting: () => {},
}));
vi.mock('./hooks/useNotesAppearance', () => ({
  AppearanceProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('./components/PairingApprovalModal', () => ({ PairingApprovalModal: () => null }));
vi.mock('./views/DashboardView', () => ({
  DashboardView: ({ onOpenCommandPalette }: { onOpenCommandPalette: () => void }) => (
    <div data-testid="dashboard-view">
      <button
        type="button"
        data-testid="btn-dashboard-search"
        onClick={() => onOpenCommandPalette()}
      />
    </div>
  ),
}));
vi.mock('./views/EditorView', () => ({
  EditorView: () => <div data-testid="editor-view" />,
}));
vi.mock('./views/LibraryView', () => ({ LibraryView: () => null }));
vi.mock('./mobile/MobileShell', () => ({
  MobileShell: () => <div data-testid="mobile-shell" />,
}));
vi.mock('./components/NotesCommandPalette', () => ({
  NotesCommandPalette: (props: { initialView?: string; onClose: () => void }) => {
    shared.paletteProps.push({ initialView: props.initialView });
    return (
      <div data-testid="command-palette" data-initial-view={props.initialView ?? ''}>
        <input data-testid="command-palette-input" />
      </div>
    );
  },
}));

async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
    await new Promise((r) => setTimeout(r, 0));
  });
}

function press(key: string, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    cancelable: true,
    bubbles: true,
    ...init,
  });
  act(() => {
    window.dispatchEvent(ev);
  });
  return ev;
}

describe('NotesApp shell', () => {
  let host: HTMLDivElement;
  let root: Root;
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules(); // fresh palette prefetch state per test
    shared.lastRoute = null;
    shared.paletteProps = [];
    delete document.documentElement.dataset.device;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  async function mount(route?: { view: 'editor'; pageId: string }) {
    shared.lastRoute = route ? JSON.stringify(route) : null;
    const { NotesApp } = await import('./NotesApp');
    await act(async () => {
      root.render(<NotesApp />);
    });
    await settle();
  }

  it('sets html[data-device] and renders the status-bar scrim once', async () => {
    await mount();
    expect(document.documentElement.dataset.device).toBe('desktop');
    const scrims = document.querySelectorAll('.sn-statusbar-scrim');
    expect(scrims).toHaveLength(1);
    expect(scrims[0].getAttribute('aria-hidden')).toBe('true');
    expect(q('dashboard-view')).not.toBeNull();
  });

  it('Ctrl+F in the editor goes to the editor search field when it claims the event', async () => {
    await mount({ view: 'editor', pageId: 'pg_1' });
    expect(q('editor-view')).not.toBeNull();

    const seen: CustomEvent[] = [];
    const claim = (e: Event) => {
      seen.push(e as CustomEvent);
      e.preventDefault();
    };
    window.addEventListener('slopnotes:editor-search', claim);
    try {
      const key = press('f');
      expect(key.defaultPrevented).toBe(true); // no browser find bar
      expect(seen).toHaveLength(1);
      expect(seen[0].cancelable).toBe(true);
      expect(seen[0].detail).toEqual({ scope: 'page' });
      await settle();
      expect(q('command-palette')).toBeNull();

      // Cmd works the same as Ctrl.
      press('F', { ctrlKey: false, metaKey: true });
      expect(seen).toHaveLength(2);
      await settle();
      expect(q('command-palette')).toBeNull();
    } finally {
      window.removeEventListener('slopnotes:editor-search', claim);
    }
  });

  it('Ctrl+F in the editor falls back to the palette when nobody claims it', async () => {
    await mount({ view: 'editor', pageId: 'pg_1' });
    const seen: Event[] = [];
    const listen = (e: Event) => seen.push(e);
    window.addEventListener('slopnotes:editor-search', listen);
    try {
      press('f');
      await settle();
      expect(seen).toHaveLength(1);
      expect(q('command-palette')).not.toBeNull();
    } finally {
      window.removeEventListener('slopnotes:editor-search', listen);
    }
  });

  it('Ctrl+K toggles the palette and never fires the editor search event', async () => {
    await mount({ view: 'editor', pageId: 'pg_1' });
    const seen: Event[] = [];
    const listen = (e: Event) => {
      seen.push(e);
      e.preventDefault();
    };
    window.addEventListener('slopnotes:editor-search', listen);
    try {
      press('k');
      await settle();
      expect(q('command-palette')).not.toBeNull();
      press('k');
      await settle();
      expect(q('command-palette')).toBeNull();
      expect(seen).toHaveLength(0);
    } finally {
      window.removeEventListener('slopnotes:editor-search', listen);
    }
  });

  it('Ctrl+F outside the editor toggles the palette without the editor event', async () => {
    await mount();
    const seen: Event[] = [];
    const listen = (e: Event) => seen.push(e);
    window.addEventListener('slopnotes:editor-search', listen);
    try {
      press('f');
      await settle();
      expect(q('command-palette')).not.toBeNull();
      expect(seen).toHaveLength(0);
    } finally {
      window.removeEventListener('slopnotes:editor-search', listen);
    }
  });

  it('prefetches the palette at idle, so a tap opens and focuses it synchronously', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // jsdom has no requestIdleCallback, like Safari: the setTimeout fallback must prefetch.
    expect('requestIdleCallback' in window).toBe(false);
    shared.lastRoute = null;
    const { NotesApp } = await import('./NotesApp');
    await act(async () => {
      root.render(<NotesApp />);
    });
    await act(async () => {
      vi.advanceTimersByTime(1600);
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    // One click, no awaiting: the palette is mounted and its input focused in the same task.
    act(() => q('btn-dashboard-search')!.click());
    const input = q('command-palette-input');
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect(q('command-palette')!.dataset.initialView).toBe('');
  });
});
