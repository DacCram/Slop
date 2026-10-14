import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Self-hosted fonts via Fontsource (subset woff2, font-display: swap, zero layout shift)
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/600.css';
import '@fontsource/newsreader/400-italic.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';

import App from './App';
import { StoreProvider } from './store/StoreContext';
import { ToastProvider } from './store/ToastContext';
import './index.css';

if (typeof window !== 'undefined') {
  const isStandalone =
    (window.navigator && ('standalone' in window.navigator) && (window.navigator as unknown as { standalone?: boolean }).standalone === true) ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (isStandalone) {
    document.documentElement.dataset.standalone = 'true';
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <StoreProvider>
        <App />
      </StoreProvider>
    </ToastProvider>
  </StrictMode>,
);
