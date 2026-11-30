import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';

// Self-hosted fonts via Fontsource (subset woff2, font-display: swap, zero layout shift)
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-400-italic.css';
import '@fontsource/eb-garamond/latin-700.css';
import '@fontsource/eb-garamond/latin-700-italic.css';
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
import { initMobileHaptics } from './lib/haptics';
import { bootstrapRepository } from './lib/repo/bootstrap';
import './index.css';

if (typeof window !== 'undefined') {
  const isStandalone =
    (window.navigator && ('standalone' in window.navigator) && (window.navigator as unknown as { standalone?: boolean }).standalone === true) ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (isStandalone) {
    document.documentElement.dataset.standalone = 'true';
  }
}

async function startApp() {
  await bootstrapRepository();
  if (typeof window !== 'undefined') {
    initMobileHaptics();
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 380, damping: 36, mass: 0.9 }}>
        <ToastProvider>
          <StoreProvider>
            <App />
          </StoreProvider>
        </ToastProvider>
      </MotionConfig>
    </StrictMode>,
  );
}

void startApp();
