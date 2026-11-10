// Silver Surfer storage + sound helpers (kept from the previous build: Hub conventions, not core).
import { readSetting, writeSetting } from '../../lib/repo';

export const SILVER_SURFER_HIGH_SCORE_KEY = 'recall.silversurfer.highScore';
export const SILVER_SURFER_FLASHCARDS_KEY = 'recall.silversurfer.flashcards';
export const SILVER_SURFER_MUTED_KEY = 'recall.silversurfer.muted';

function getSilverSurferPoolKey(poolId?: string): string {
  const cleanPool = poolId && poolId.trim() ? poolId.trim() : 'all';
  return `${SILVER_SURFER_HIGH_SCORE_KEY}.${cleanPool}`;
}

export function loadSilverSurferHighScore(poolId?: string): number {
  const poolKey = getSilverSurferPoolKey(poolId);
  const rawPool = readSetting(poolKey);
  if (rawPool !== null && rawPool !== undefined) {
    const parsed = parseInt(rawPool, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

export function saveSilverSurferHighScore(score: number, poolId?: string): number {
  const cleanScore = Math.max(0, Math.floor(score));
  const poolKey = getSilverSurferPoolKey(poolId);
  const prevPool = loadSilverSurferHighScore(poolId);
  const nextPool = Math.max(prevPool, cleanScore);
  writeSetting(poolKey, String(nextPool));
  return nextPool;
}

export function isSilverSurferFlashcardsEnabled(): boolean {
  const raw = readSetting(SILVER_SURFER_FLASHCARDS_KEY);
  if (raw === null || raw === undefined) return true;
  return raw !== 'false' && raw !== '0';
}

export function setSilverSurferFlashcardsEnabled(enabled: boolean): void {
  writeSetting(SILVER_SURFER_FLASHCARDS_KEY, enabled ? 'true' : 'false');
}

export function isSilverSurferMuted(): boolean {
  const raw = readSetting(SILVER_SURFER_MUTED_KEY);
  return raw === 'true' || raw === '1';
}

export function setSilverSurferMuted(muted: boolean): void {
  writeSetting(SILVER_SURFER_MUTED_KEY, muted ? 'true' : 'false');
}

// Audio synthesizer for self-contained game sounds
let surferAudioContext: AudioContext | null = null;
function getSurferAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!surferAudioContext) {
    try {
      surferAudioContext = new AudioCtx();
    } catch {
      surferAudioContext = null;
    }
  }
  return surferAudioContext;
}

export function playSilverSurferSound(
  effect: 'bolt' | 'multiplier' | 'roll' | 'hop' | 'crash' | 'big_air',
  muted = false,
): void {
  if (muted) return;
  const ctx = getSurferAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (effect === 'bolt') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(650, now);
      osc.frequency.exponentialRampToValueAtTime(1300, now + 0.08);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (effect === 'multiplier') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
      osc.frequency.exponentialRampToValueAtTime(1760, now + 0.22);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.32);
    } else if (effect === 'roll') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(540, now + 0.25);
      osc.frequency.linearRampToValueAtTime(330, now + 0.5);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.start(now);
      osc.stop(now + 0.52);
    } else if (effect === 'hop') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (effect === 'big_air') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.1);
      osc.frequency.setValueAtTime(783.99, now + 0.2);
      osc.frequency.setValueAtTime(1046.5, now + 0.3);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      osc.start(now);
      osc.stop(now + 0.62);
    } else if (effect === 'crash') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(35, now + 0.4);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.46);
    }
  } catch {
    // Audio context may fail if user hasn't interacted
  }
}
