export type PinchEngineKind = 'ios-pointer' | 'macos-safari-gesture' | 'wheel-ctrl';

export interface PinchPlatformEnv {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasGestureEvent: boolean;
}

export interface PinchDebugEntry {
  id: number;
  t: number;
  type: string;
  pointerCount: number;
  ctrlKey: boolean;
  metaKey: boolean;
  gestureScale: number | null;
  deltaY: number | null;
  vvScale: number;
  pageZoom: number;
  prevented: boolean;
  appliedBy: PinchEngineKind | 'none';
}

export function readPinchPlatformEnv(): PinchPlatformEnv {
  if (typeof navigator === 'undefined') {
    return {
      userAgent: '',
      platform: '',
      maxTouchPoints: 0,
      hasGestureEvent: false,
    };
  }
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasGestureEvent: typeof window !== 'undefined' && 'GestureEvent' in window,
  };
}

function resolveEnv(env?: Partial<PinchPlatformEnv>): PinchPlatformEnv {
  if (!env) return readPinchPlatformEnv();
  const fallback = readPinchPlatformEnv();
  return {
    userAgent: env.userAgent ?? fallback.userAgent,
    platform: env.platform ?? fallback.platform,
    maxTouchPoints: env.maxTouchPoints ?? fallback.maxTouchPoints,
    hasGestureEvent: env.hasGestureEvent ?? fallback.hasGestureEvent,
  };
}

export function isIpadDevice(env?: Partial<PinchPlatformEnv>): boolean {
  const { userAgent, platform, maxTouchPoints } = resolveEnv(env);
  return (
    /iPad/i.test(userAgent) ||
    ((platform === 'MacIntel' || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1)
  );
}

export function isIosOrIpadOs(env?: Partial<PinchPlatformEnv>): boolean {
  const resolved = resolveEnv(env);
  return /iPad|iPhone|iPod/i.test(resolved.userAgent) || isIpadDevice(resolved);
}

export function isMacOsSafari(env?: Partial<PinchPlatformEnv>): boolean {
  const resolved = resolveEnv(env);
  if (isIosOrIpadOs(resolved)) return false;
  const isMac =
    /Macintosh/i.test(resolved.userAgent) || /Mac/i.test(resolved.platform);
  const isSafari =
    /Safari/i.test(resolved.userAgent) &&
    !/Chrome|Chromium|CriOS|FxiOS|Firefox|Edg|OPR/i.test(resolved.userAgent);
  return isMac && isSafari && Boolean(resolved.hasGestureEvent);
}

export function detectPinchEngine(env?: Partial<PinchPlatformEnv>): PinchEngineKind {
  const resolved = resolveEnv(env);
  if (isIosOrIpadOs(resolved)) return 'ios-pointer';
  if (isMacOsSafari(resolved)) return 'macos-safari-gesture';
  return 'wheel-ctrl';
}

export function shouldShowPinchDebugOverlay(
  _env?: Partial<PinchPlatformEnv>,
  search?: string,
): boolean {
  const query =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!query) return false;
  return new URLSearchParams(query).get('pinchDebug') === '1';
}

export interface WheelMotionSample {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  dtMs: number;
}

export interface WheelGestureState {
  count: number;
  firstAbsY: number | null;
  sawHorizontal: boolean;
  sawSmallDelta: boolean;
  sawVaryingDelta: boolean;
  sawNonPixelMode: boolean;
  lastTime: number;
}

export function createWheelGestureState(): WheelGestureState {
  return {
    count: 0,
    firstAbsY: null,
    sawHorizontal: false,
    sawSmallDelta: false,
    sawVaryingDelta: false,
    sawNonPixelMode: false,
    lastTime: 0,
  };
}

export function recordWheelGestureSample(
  state: WheelGestureState,
  sample: { deltaX: number; deltaY: number; deltaMode: number; now: number },
): WheelGestureState {
  const absX = Math.abs(sample.deltaX);
  const absY = Math.abs(sample.deltaY);
  const isFresh = sample.now - state.lastTime > 120 || state.count === 0;
  if (isFresh) {
    return {
      count: 1,
      firstAbsY: absY,
      sawHorizontal: absX > 0,
      sawSmallDelta: absY > 0 && absY < 48,
      sawVaryingDelta: false,
      sawNonPixelMode: sample.deltaMode !== 0,
      lastTime: sample.now,
    };
  }
  return {
    count: state.count + 1,
    firstAbsY: state.firstAbsY,
    sawHorizontal: state.sawHorizontal || absX > 0,
    sawSmallDelta: state.sawSmallDelta || (absY > 0 && absY < 48),
    sawVaryingDelta:
      state.sawVaryingDelta ||
      (state.firstAbsY !== null && Math.abs(absY - state.firstAbsY) > 1.5),
    sawNonPixelMode: state.sawNonPixelMode || sample.deltaMode !== 0,
    lastTime: sample.now,
  };
}

export function shouldTriggerWheelMomentum(state: WheelGestureState): boolean {
  if (state.sawNonPixelMode || state.count < 2) return false;
  return state.sawHorizontal || (state.sawSmallDelta && state.sawVaryingDelta);
}
