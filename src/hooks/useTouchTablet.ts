import { useEffect, useState } from 'react';

const QUERY = '(pointer: coarse) and (min-width: 640px)';

/** True on touch-first tablets such as iPad (coarse pointer, at least the sm breakpoint wide). */
export function useTouchTablet(): boolean {
  const [match, setMatch] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY).matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setMatch(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return match;
}
