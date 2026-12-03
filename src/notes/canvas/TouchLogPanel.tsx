import { useEffect, useRef, useState } from 'react';

/**
 * Opt-in on-device touch log, for input bugs that only Safari on a real iPad shows (for
 * example: a finger resting on the page, then the Pencil not drawing). Open the editor with
 * `?touchlog` in the address once; it stays on until "Off" is tapped. It only observes: window
 * capture listeners record each event, and bubble listeners note whether the stage
 * preventDefault-ed it. Nothing here changes how input is handled.
 */

const STORAGE_KEY = 'slopnotes.debug.touchlog';
const MAX_ENTRIES = 120;

interface LogEntry {
  n: number;
  t: number;
  type: string;
  detail: string;
  target: string;
  prevented: '?' | 'Y' | 'N';
}

export function isTouchLogEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (/[?&#]touchlog\b/.test(window.location.search + window.location.hash)) {
      window.localStorage.setItem(STORAGE_KEY, '1');
      return true;
    }
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) return '-';
  const tag = target.tagName.toLowerCase();
  const tid = target.getAttribute('data-testid');
  const layer = target.getAttribute('data-preview-layer');
  const flags = [
    target.closest('[data-no-canvas-touch="true"]') ? 'nct' : '',
    target.closest('[data-accounting-shape="true"]') ? 'acct' : '',
    target.closest('[data-stage-world="true"]') ? 'world' : '',
  ]
    .filter(Boolean)
    .join(',');
  return `${tag}${tid ? `#${tid}` : ''}${layer ? `[${layer}]` : ''}${flags ? `{${flags}}` : ''}`;
}

function describeTouches(list: TouchList): string {
  const parts: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i] as Touch & { touchType?: string };
    parts.push(
      `${t.identifier}:${t.touchType === 'stylus' ? 'S' : 'D'}@${Math.round(t.clientX)},${Math.round(
        t.clientY,
      )} r${Math.round(t.radiusX || 0)} f${(t.force || 0).toFixed(2)}`,
    );
  }
  return parts.join(' ');
}

export function TouchLogPanel() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(true);
  const counterRef = useRef(0);
  const pendingRef = useRef<LogEntry[]>([]);
  const lastMoveRef = useRef(0);

  useEffect(() => {
    const byEvent = new WeakMap<Event, LogEntry>();
    let flushRaf = 0;
    const flush = () => {
      flushRaf = 0;
      const add = pendingRef.current;
      pendingRef.current = [];
      if (add.length) setEntries((prev) => [...prev, ...add].slice(-MAX_ENTRIES));
    };
    const push = (e: Event, detail: string) => {
      const entry: LogEntry = {
        n: ++counterRef.current,
        t: Math.round(performance.now()),
        type: e.type,
        detail,
        target: describeTarget(e.target),
        prevented: '?',
      };
      byEvent.set(e, entry);
      pendingRef.current.push(entry);
      if (!flushRaf) flushRaf = window.requestAnimationFrame(flush);
    };
    const onCapture = (e: Event) => {
      if (e.type === 'touchmove' || e.type === 'pointermove') {
        // One move sample per 120 ms keeps the log readable.
        const now = performance.now();
        if (now - lastMoveRef.current < 120) return;
        lastMoveRef.current = now;
      }
      if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
        push(e, `chg[${describeTouches(e.changedTouches)}] all=${e.touches.length}`);
        return;
      }
      if (typeof PointerEvent !== 'undefined' && e instanceof PointerEvent) {
        push(
          e,
          `${e.pointerType}#${e.pointerId} @${Math.round(e.clientX)},${Math.round(e.clientY)} p${e.pressure.toFixed(
            2,
          )} btn${e.button}/${e.buttons}`,
        );
        return;
      }
      const scale = (e as Event & { scale?: number }).scale;
      push(e, typeof scale === 'number' ? `scale=${scale.toFixed(3)}` : '');
    };
    const onBubble = (e: Event) => {
      const entry = byEvent.get(e);
      if (entry) entry.prevented = e.defaultPrevented ? 'Y' : 'N';
    };
    const types = [
      'touchstart',
      'touchmove',
      'touchend',
      'touchcancel',
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'gesturestart',
      'gestureend',
      'contextmenu',
      'selectstart',
    ];
    for (const type of types) {
      window.addEventListener(type, onCapture, { capture: true, passive: true });
      window.addEventListener(type, onBubble, { passive: true });
    }
    return () => {
      if (flushRaf) window.cancelAnimationFrame(flushRaf);
      for (const type of types) {
        window.removeEventListener(type, onCapture, { capture: true });
        window.removeEventListener(type, onBubble);
      }
    };
  }, []);

  const text = () =>
    [
      `ua=${navigator.userAgent} maxTouchPoints=${navigator.maxTouchPoints}`,
      'n | ms | event | prevented | target | detail',
      ...entries.map((e) => `${e.n} | ${e.t} | ${e.type} | ${e.prevented} | ${e.target} | ${e.detail}`),
    ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };

  const turnOff = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    window.location.reload();
  };

  return (
    <div
      data-testid="touch-log-panel"
      data-no-canvas-touch="true"
      data-popover-root="true"
      className="pointer-events-auto fixed left-2 top-1/3 z-[80] w-[min(420px,calc(100vw-16px))] rounded-2xl bg-black/80 p-2 font-mono text-[10px] text-white shadow-xl"
    >
      <div className="flex items-center gap-1.5">
        <span className="font-semibold">Touch log ({entries.length})</span>
        <button type="button" className="ml-auto rounded-full bg-white/15 px-2.5 py-1" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="rounded-full bg-white/15 px-2.5 py-1" onClick={() => setEntries([])}>
          Clear
        </button>
        <button type="button" className="rounded-full bg-white/15 px-2.5 py-1" onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide' : 'Show'}
        </button>
        <button type="button" className="rounded-full bg-white/15 px-2.5 py-1" onClick={turnOff}>
          Off
        </button>
      </div>
      {open && (
        <div className="mt-1.5 max-h-[30vh] overflow-y-auto whitespace-pre leading-snug">
          {entries.slice(-40).map((e) => (
            <div key={e.n} className={e.type.startsWith('touch') ? 'text-sky-200' : e.type.startsWith('pointer') ? 'text-amber-200' : 'text-pink-200'}>
              {e.type} {e.prevented} {e.target} {e.detail}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
