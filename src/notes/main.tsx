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
import './motion/iconMotion.css';
import './motion/surfaceMotion.css';
import './motion/deskSurfaces.css';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { NotesApp } from './NotesApp';
import { applyStoredNotesTheme } from './hooks/notesTheme';
import { installMotionRuntime } from './motion/motionRuntime';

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
installMotionRuntime();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotesApp />
  </React.StrictMode>,
);
