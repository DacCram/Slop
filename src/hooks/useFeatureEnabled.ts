import { useEffect, useState } from 'react';
import { isFeatureEnabled, type FeatureKey } from '../lib/features/featureSettings';

/** Reads a feature toggle and re-renders when it changes in Settings. */
export function useFeatureEnabled(key: FeatureKey): boolean {
  const [enabled, setEnabled] = useState(() => isFeatureEnabled(key));
  useEffect(() => {
    const refresh = () => setEnabled(isFeatureEnabled(key));
    window.addEventListener('recall:feature-settings-changed', refresh);
    return () => window.removeEventListener('recall:feature-settings-changed', refresh);
  }, [key]);
  return enabled;
}
