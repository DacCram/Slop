import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/400-italic.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import './notes.css';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { NotesApp } from './NotesApp';
import { applyStoredNotesTheme } from './hooks/notesTheme';

// Polyfill Promise.withResolvers for iPadOS 17.0-17.3 Safari compatibility with pdfjs-dist
if (typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers !== 'function') {
  (Promise as unknown as {
    withResolvers: <T>() => {
      promise: Promise<T>;
      resolve: (value: T | PromiseLike<T>) => void;
      reject: (reason?: unknown) => void;
    };
  }).withResolvers = function withResolvers<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

applyStoredNotesTheme();

// Block Safari/iPadOS whole-site pinch-to-zoom at the highest capture phase without stopping propagation to the canvas
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const preventBrowserGesture = (e: Event) => {
    e.preventDefault();
  };
  const preventBrowserCtrlWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
    }
  };
  const preventBrowserMultiTouch = (e: TouchEvent) => {
    if (e.touches.length >= 2) {
      e.preventDefault();
    }
  };

  for (const target of [window, document] as const) {
    target.addEventListener('gesturestart', preventBrowserGesture, { passive: false, capture: true });
    target.addEventListener('gesturechange', preventBrowserGesture, { passive: false, capture: true });
    target.addEventListener('gestureend', preventBrowserGesture, { passive: false, capture: true });
    target.addEventListener('wheel', preventBrowserCtrlWheel as EventListener, { passive: false, capture: true });
    target.addEventListener('touchmove', preventBrowserMultiTouch as EventListener, { passive: false, capture: true });
  }

  const keepEditorPinned = () => {
    if (document.documentElement.dataset.editorActive === 'true') {
      window.scrollTo(0, 0);
    }
  };
  window.visualViewport?.addEventListener('resize', keepEditorPinned);
  window.visualViewport?.addEventListener('scroll', keepEditorPinned);
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotesApp />
  </React.StrictMode>,
);
