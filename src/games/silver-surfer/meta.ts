// Silver Surfer storage + sound helpers (kept from the previous build: Hub conventions, not core).
import { readSetting, writeSetting } from '../../lib/repo';

export const SILVER_SURFER_HIGH_SCORE_KEY = 'recall.silversurfer.highScore';
export const SILVER_SURFER_FLASHCARDS_KEY = 'recall.silversurfer.flashcards';
export const SILVER_SURFER_MUTED_KEY = 'recall.silversurfer.muted';
export const SILVER_SURFER_CAREER_KEY = 'recall.silversurfer.career';

export interface SilverSurferCareerStats {
  runs: number;
  totalDist: number;
  totalSurfed: number;
  totalRefills: number;
  bestAltitude: number;
  totalRings: number;
  totalRoofBounces: number;
}

const DEFAULT_CAREER_STATS: SilverSurferCareerStats = {
  runs: 0,
  totalDist: 0,
  totalSurfed: 0,
  totalRefills: 0,
  bestAltitude: 0,
  totalRings: 0,
  totalRoofBounces: 0,
};

export function loadSilverSurferCareerStats(): SilverSurferCareerStats {
  try {
    const raw = readSetting(SILVER_SURFER_CAREER_KEY);
    if (!raw) return { ...DEFAULT_CAREER_STATS };
    const parsed = JSON.parse(raw) as Partial<SilverSurferCareerStats>;
    return {
      runs: Math.max(0, Math.floor(Number(parsed.runs) || 0)),
      totalDist: Math.max(0, Math.floor(Number(parsed.totalDist) || 0)),
      totalSurfed: Math.max(0, Math.floor(Number(parsed.totalSurfed) || 0)),
      totalRefills: Math.max(0, Math.floor(Number(parsed.totalRefills) || 0)),
      bestAltitude: Math.max(0, Number((Number(parsed.bestAltitude) || 0).toFixed(1))),
      totalRings: Math.max(0, Math.floor(Number(parsed.totalRings) || 0)),
      totalRoofBounces: Math.max(0, Math.floor(Number(parsed.totalRoofBounces) || 0)),
    };
  } catch {
    return { ...DEFAULT_CAREER_STATS };
  }
}

export function recordSilverSurferRunStats(run: {
  distance: number;
  starshipsSurfed: number;
  airRefills: number;
  maxAltitude: number;
  ringsCollected?: number;
  roofBounces?: number;
}): SilverSurferCareerStats {
  const prev = loadSilverSurferCareerStats();
  const next: SilverSurferCareerStats = {
    runs: prev.runs + 1,
    totalDist: prev.totalDist + Math.max(0, Math.floor(run.distance)),
    totalSurfed: prev.totalSurfed + Math.max(0, Math.floor(run.starshipsSurfed)),
    totalRefills: prev.totalRefills + Math.max(0, Math.floor(run.airRefills)),
    bestAltitude: Math.max(prev.bestAltitude, Math.max(0, Number(run.maxAltitude.toFixed(1)))),
    totalRings: prev.totalRings + Math.max(0, Math.floor(run.ringsCollected ?? 0)),
    totalRoofBounces: prev.totalRoofBounces + Math.max(0, Math.floor(run.roofBounces ?? 0)),
  };
  try {
    writeSetting(SILVER_SURFER_CAREER_KEY, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
  return next;
}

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

// ---------------------------------------------------------------------------
// Procedural audio (Web Audio API, no sample files).
//
// Signal flow:
//   one-shots / drive rig --> master GainNode --> DynamicsCompressor --> destination
//   pickups & jingles     --> reverb send --> ConvolverNode (synthetic IR) --> master
//
// Everything is defensive: when AudioContext is missing (jsdom / SSR) or throws,
// every exported function quietly returns.
// ---------------------------------------------------------------------------

let surferAudioContext: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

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

function resumeIfSuspended(ctx: AudioContext): void {
  if (ctx.state === 'suspended') {
    try {
      void ctx.resume().catch(() => {});
    } catch {
      // ignore
    }
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Pink-weighted white noise: rich roar/rumble rather than harsh hiss, but
  // still enough top end for whooshes and glass once filtered.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.22) * 1.55));
  }
  // Short crossfade at the loop point so looping rigs never click.
  const fade = Math.min(512, Math.floor(length / 8));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
  }
  noiseBuffer = buffer;
  return buffer;
}

// ---------------------------------------------------------------------------
// Master bus
// ---------------------------------------------------------------------------

interface SurferBus {
  ctx: AudioContext;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  reverbIn: GainNode;
}
let surferBus: SurferBus | null = null;
let surferBusSilenced = false;

export function suspendSurferAudio(): void {
  const ctx = surferAudioContext;
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    if (thrusterRig) {
      thrusterRig.out.gain.cancelScheduledValues(now);
      thrusterRig.out.gain.setValueAtTime(SILENCE, now);
      thrusterRig.last.set(thrusterRig.out.gain, SILENCE);
    }
    if (surferBus && surferBus.ctx === ctx) {
      surferBus.master.gain.cancelScheduledValues(now);
      surferBus.master.gain.setValueAtTime(SILENCE, now);
      surferBusSilenced = true;
    }
    if (ctx.state === 'running') {
      void ctx.suspend().catch(() => {});
    }
  } catch {
    // Ignore suspend errors
  }
}

export function resumeSurferAudio(): void {
  if (typeof document !== 'undefined' && document.hidden) return;
  const ctx = surferAudioContext;
  if (!ctx) return;
  try {
    resumeIfSuspended(ctx);
    if (surferBus && surferBus.ctx === ctx && surferBusSilenced) {
      const now = ctx.currentTime;
      surferBus.master.gain.cancelScheduledValues(now);
      surferBus.master.gain.setValueAtTime(0.85, now);
      surferBusSilenced = false;
    }
  } catch {
    // Ignore resume errors
  }
}

function buildImpulseResponse(ctx: AudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const ir = ctx.createBuffer(2, length, rate);
  const preDelay = Math.floor(rate * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      if (i < preDelay) {
        data[i] = 0;
        continue;
      }
      const t = (i - preDelay) / (length - preDelay);
      // Exponential-ish decay, gently darkening over time (one-pole lowpass
      // whose coefficient grows with t) for a smooth, airy tail.
      const env = Math.pow(1 - t, 3.2);
      const white = Math.random() * 2 - 1;
      const k = 0.15 + t * 0.7;
      lp = lp * k + white * (1 - k);
      data[i] = lp * env * 0.9;
    }
  }
  return ir;
}

function getBus(ctx: AudioContext): SurferBus | null {
  if (surferBus && surferBus.ctx === ctx) return surferBus;
  try {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(4, ctx.currentTime);
    compressor.attack.setValueAtTime(0.004, ctx.currentTime);
    compressor.release.setValueAtTime(0.2, ctx.currentTime);
    compressor.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.85, ctx.currentTime);
    master.connect(compressor);

    const reverbIn = ctx.createGain();
    reverbIn.gain.setValueAtTime(1, ctx.currentTime);
    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = buildImpulseResponse(ctx, 1.2);
      const wet = ctx.createGain();
      wet.gain.setValueAtTime(0.42, ctx.currentTime);
      reverbIn.connect(convolver);
      convolver.connect(wet);
      wet.connect(master);
    } catch {
      // No convolver support: the send simply goes nowhere (dry signal only).
    }

    surferBus = { ctx, master, compressor, reverbIn };
    return surferBus;
  } catch {
    return null;
  }
}

interface Out {
  dry: AudioNode;
  wet: AudioNode | null;
}

function getOut(ctx: AudioContext): Out {
  const bus = getBus(ctx);
  if (bus) return { dry: bus.master, wet: bus.reverbIn };
  return { dry: ctx.destination, wet: null };
}

/** Route through a stereo panner when supported (pan -1..1). */
function panned(ctx: AudioContext, out: Out, pan: number | undefined, start: number, panEnd?: number): Out {
  if (pan === undefined || typeof ctx.createStereoPanner !== 'function') return out;
  try {
    const p = ctx.createStereoPanner();
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    p.pan.setValueAtTime(clamp(pan), start);
    if (panEnd !== undefined) p.pan.linearRampToValueAtTime(clamp(panEnd), start + 0.4);
    p.connect(out.dry);
    return { dry: p, wet: out.wet };
  } catch {
    return out;
  }
}

// ---------------------------------------------------------------------------
// One-shot voice helpers
// ---------------------------------------------------------------------------

const SILENCE = 0.0001;

function envelope(
  ctx: AudioContext,
  out: Out,
  start: number,
  peak: number,
  attack: number,
  dur: number,
  reverb = 0,
): GainNode {
  const g = ctx.createGain();
  const a = Math.max(0.002, Math.min(attack, dur * 0.9));
  g.gain.setValueAtTime(SILENCE, start);
  g.gain.linearRampToValueAtTime(Math.max(SILENCE * 2, peak), start + a);
  g.gain.exponentialRampToValueAtTime(SILENCE, start + dur);
  g.connect(out.dry);
  if (reverb > 0 && out.wet) {
    const send = ctx.createGain();
    send.gain.setValueAtTime(reverb, start);
    g.connect(send);
    send.connect(out.wet);
  }
  return g;
}

interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  Q?: number;
}

function makeFilter(ctx: AudioContext, spec: FilterSpec, start: number, sweep: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = spec.type;
  f.frequency.setValueAtTime(spec.freq, start);
  if (spec.freqEnd !== undefined) {
    f.frequency.exponentialRampToValueAtTime(Math.max(20, spec.freqEnd), start + sweep);
  }
  if (spec.Q !== undefined) f.Q.setValueAtTime(spec.Q, start);
  return f;
}

interface ToneOpts {
  type?: OscillatorType;
  freq: number;
  freqEnd?: number;
  /** Seconds the pitch sweep takes (defaults to dur). */
  sweep?: number;
  start: number;
  dur: number;
  gain: number;
  attack?: number;
  reverb?: number;
  detune?: number;
  filter?: FilterSpec;
}

function tone(ctx: AudioContext, out: Out, o: ToneOpts): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, o.start);
  if (o.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.freqEnd), o.start + (o.sweep ?? o.dur));
  }
  if (o.detune) osc.detune.setValueAtTime(o.detune, o.start);
  const g = envelope(ctx, out, o.start, o.gain, o.attack ?? 0.004, o.dur, o.reverb ?? 0);
  if (o.filter) {
    const f = makeFilter(ctx, o.filter, o.start, o.sweep ?? o.dur);
    osc.connect(f);
    f.connect(g);
  } else {
    osc.connect(g);
  }
  osc.start(o.start);
  osc.stop(o.start + o.dur + 0.03);
  return osc;
}

interface NoiseOpts extends FilterSpec {
  start: number;
  dur: number;
  gain: number;
  attack?: number;
  sweep?: number;
  reverb?: number;
  rate?: number;
}

function noise(ctx: AudioContext, out: Out, o: NoiseOpts): void {
  const src = ctx.createBufferSource();
  const buf = getNoiseBuffer(ctx);
  src.buffer = buf;
  src.loop = true;
  if (o.rate) src.playbackRate.setValueAtTime(o.rate, o.start);
  const f = makeFilter(ctx, o, o.start, o.sweep ?? o.dur);
  const g = envelope(ctx, out, o.start, o.gain, o.attack ?? 0.003, o.dur, o.reverb ?? 0);
  src.connect(f);
  f.connect(g);
  src.start(o.start, Math.random() * (buf.duration - 0.1));
  src.stop(o.start + o.dur + 0.03);
}

/** Pitch wobble (spring / boing) applied to an existing oscillator. */
function wobble(ctx: AudioContext, osc: OscillatorNode, start: number, dur: number, rate: number, depth: number): void {
  const lfo = ctx.createOscillator();
  const depthGain = ctx.createGain();
  lfo.frequency.setValueAtTime(rate, start);
  depthGain.gain.setValueAtTime(depth, start);
  depthGain.gain.exponentialRampToValueAtTime(Math.max(0.5, depth * 0.05), start + dur);
  lfo.connect(depthGain);
  depthGain.connect(osc.frequency);
  lfo.start(start);
  lfo.stop(start + dur + 0.03);
}

/** Scattered high, short sine pings = glass tinkle / sparkle. */
function tinkle(
  ctx: AudioContext,
  out: Out,
  start: number,
  count: number,
  spread: number,
  gain: number,
  lo = 2600,
  hi = 7200,
): void {
  for (let i = 0; i < count; i++) {
    const t = start + Math.pow(Math.random(), 1.6) * spread;
    const f = lo + Math.random() * (hi - lo);
    const d = 0.05 + Math.random() * 0.16;
    tone(ctx, out, {
      freq: f,
      freqEnd: f * (0.97 + Math.random() * 0.02),
      start: t,
      dur: d,
      gain: gain * (0.45 + Math.random() * 0.55),
      attack: 0.002,
      reverb: 0.5,
    });
  }
}

/** FM bell / metallic ping. */
function fmBell(
  ctx: AudioContext,
  out: Out,
  start: number,
  freq: number,
  ratio: number,
  index: number,
  dur: number,
  gain: number,
  reverb = 0.4,
): void {
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  mod.frequency.setValueAtTime(freq * ratio, start);
  modGain.gain.setValueAtTime(freq * index, start);
  modGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.02), start + dur);
  mod.connect(modGain);
  const car = tone(ctx, out, { freq, start, dur, gain, attack: 0.002, reverb });
  modGain.connect(car.frequency);
  mod.start(start);
  mod.stop(start + dur + 0.03);
}

// ---------------------------------------------------------------------------
// Continuous drive rig (EV motor whine + road + wind + cold-gas thrusters)
// ---------------------------------------------------------------------------

interface DriveRig {
  ctx: AudioContext;
  out: GainNode;
  motorA: OscillatorNode;
  motorB: OscillatorNode;
  motorGain: GainNode;
  inverter: OscillatorNode;
  inverterGain: GainNode;
  vibratoDepth: GainNode;
  roadFilter: BiquadFilterNode;
  roadGain: GainNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
  thrustFilter: BiquadFilterNode;
  thrustGain: GainNode;
  subOsc: OscillatorNode;
  subFilter: BiquadFilterNode;
  subGain: GainNode;
  last: Map<AudioParam, number>;
}
let thrusterRig: DriveRig | null = null;

function ensureThrusterRig(ctx: AudioContext): DriveRig | null {
  if (thrusterRig && thrusterRig.ctx === ctx) return thrusterRig;
  try {
    const now = ctx.currentTime;
    const out = getOut(ctx);
    const buf = getNoiseBuffer(ctx);

    const rigOut = ctx.createGain();
    rigOut.gain.setValueAtTime(SILENCE, now);
    rigOut.connect(out.dry);

    // --- Electric motor whine: two detuned partials + soft inverter harmonic
    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(SILENCE, now);
    const motorTone = ctx.createBiquadFilter();
    motorTone.type = 'lowpass';
    motorTone.frequency.setValueAtTime(2600, now);
    motorTone.Q.setValueAtTime(0.5, now);
    motorTone.connect(motorGain);
    motorGain.connect(rigOut);

    const motorA = ctx.createOscillator();
    motorA.type = 'sine';
    motorA.frequency.setValueAtTime(180, now);
    const motorB = ctx.createOscillator();
    motorB.type = 'triangle';
    motorB.frequency.setValueAtTime(180, now);
    motorB.detune.setValueAtTime(9, now);
    const motorBLevel = ctx.createGain();
    motorBLevel.gain.setValueAtTime(0.55, now);
    motorA.connect(motorTone);
    motorB.connect(motorBLevel);
    motorBLevel.connect(motorTone);

    const inverter = ctx.createOscillator();
    inverter.type = 'sine';
    inverter.frequency.setValueAtTime(540, now);
    inverter.detune.setValueAtTime(-6, now);
    const inverterGain = ctx.createGain();
    inverterGain.gain.setValueAtTime(SILENCE, now);
    inverter.connect(inverterGain);
    inverterGain.connect(rigOut);

    // Subtle vibrato so the whine feels mechanical rather than a test tone
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(5.3, now);
    const vibratoDepth = ctx.createGain();
    vibratoDepth.gain.setValueAtTime(0.8, now);
    lfo.connect(vibratoDepth);
    vibratoDepth.connect(motorA.frequency);
    vibratoDepth.connect(motorB.frequency);

    // --- Road / tyre rumble
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = buf;
    roadSrc.loop = true;
    const roadFilter = ctx.createBiquadFilter();
    roadFilter.type = 'lowpass';
    roadFilter.frequency.setValueAtTime(160, now);
    roadFilter.Q.setValueAtTime(0.9, now);
    const roadGain = ctx.createGain();
    roadGain.gain.setValueAtTime(SILENCE, now);
    roadSrc.connect(roadFilter);
    roadFilter.connect(roadGain);
    roadGain.connect(rigOut);

    // --- Wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    windSrc.playbackRate.setValueAtTime(0.93, now);
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(700, now);
    windFilter.Q.setValueAtTime(0.6, now);
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(SILENCE, now);
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(rigOut);

    // --- Cold-gas thrusters: filtered noise roar + sub layer
    const thrustSrc = ctx.createBufferSource();
    thrustSrc.buffer = buf;
    thrustSrc.loop = true;
    thrustSrc.playbackRate.setValueAtTime(1.07, now);
    const thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = 'bandpass';
    thrustFilter.frequency.setValueAtTime(900, now);
    thrustFilter.Q.setValueAtTime(0.75, now);
    const thrustGain = ctx.createGain();
    thrustGain.gain.setValueAtTime(SILENCE, now);
    thrustSrc.connect(thrustFilter);
    thrustFilter.connect(thrustGain);
    thrustGain.connect(rigOut);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(52, now);
    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.setValueAtTime(200, now);
    subFilter.Q.setValueAtTime(1.2, now);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(SILENCE, now);
    subOsc.connect(subFilter);
    subFilter.connect(subGain);
    subGain.connect(rigOut);

    const dur = buf.duration;
    motorA.start(now);
    motorB.start(now);
    inverter.start(now);
    lfo.start(now);
    subOsc.start(now);
    // Different loop offsets keep the three noise layers decorrelated.
    roadSrc.start(now, 0);
    windSrc.start(now, dur * 0.37);
    thrustSrc.start(now, dur * 0.71);

    thrusterRig = {
      ctx,
      out: rigOut,
      motorA,
      motorB,
      motorGain,
      inverter,
      inverterGain,
      vibratoDepth,
      roadFilter,
      roadGain,
      windFilter,
      windGain,
      thrustFilter,
      thrustGain,
      subOsc,
      subFilter,
      subGain,
      last: new Map(),
    };
    return thrusterRig;
  } catch {
    return null;
  }
}

/** setTargetAtTime, skipped when the target hasn't meaningfully changed (keeps the automation timeline lean at 60 Hz). */
function glide(rig: DriveRig, param: AudioParam, value: number, now: number, tau: number): void {
  const prev = rig.last.get(param);
  if (prev !== undefined && Math.abs(prev - value) <= Math.max(1e-4, Math.abs(prev) * 0.004)) return;
  rig.last.set(param, value);
  param.setTargetAtTime(value, now, tau);
}

export interface ThrusterAudioState {
  active: boolean;
  flying: boolean;
  accelerating: boolean;
  muted: boolean;
  /** Forward speed in m/s (roughly 22..93). Drives motor pitch, road + wind level. */
  speed?: number;
  /** Wheels on the road (road rumble only plays when grounded). Defaults to !flying. */
  grounded?: boolean;
  /** Jetpack powerup active: louder, higher thruster roar. */
  jetpack?: boolean;
  /** Starship dorsal surfing: resonant metallic aero-glide harmonic. */
  surfing?: boolean;
  /** Slipstream draft behind traffic ahead: crisp aero-tunnel rush. */
  drafting?: boolean;
  /** Smoothed boost amount 0..1: raises motor pitch/load and wind. */
  boost?: number;
}

const SPEED_MIN = 22;
const SPEED_MAX = 93;

export function updateSurferThrusterAudio(state: ThrusterAudioState): void {
  const hidden = typeof document !== 'undefined' && document.hidden;
  const silent = !state.active || state.muted || hidden;
  if (hidden && surferAudioContext) {
    suspendSurferAudio();
    return;
  }
  if (silent && !thrusterRig) return;
  const ctx = getSurferAudioCtx();
  if (!ctx) return;
  try {
    if (!silent) {
      resumeSurferAudio();
    }
    const rig = silent ? thrusterRig : ensureThrusterRig(ctx);
    if (!rig) return;
    const now = ctx.currentTime;

    if (silent) {
      glide(rig, rig.out.gain, SILENCE, now, 0.05);
      return;
    }

    const jetpack = !!state.jetpack;
    const flying = !!state.flying || jetpack;
    const surfing = !!state.surfing;
    const drafting = !!state.drafting;
    const grounded = state.grounded ?? !flying;
    const boost = Math.max(0, Math.min(1, Number.isFinite(state.boost) ? (state.boost as number) : 0));
    const fallbackSpeed = state.accelerating ? 52 : 40;
    const speed = Number.isFinite(state.speed) ? (state.speed as number) : fallbackSpeed;
    const t = Math.max(0, Math.min(1, (speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)));
    const accel = state.accelerating ? 1 : 0;

    // Motor: exponential map 180 Hz @ 22 m/s -> 900 Hz @ 93 m/s (perceptually linear).
    let motorHz = 180 * Math.pow(5, t);
    motorHz *= 1 + boost * 0.1 + accel * 0.025 + (surfing ? 0.08 : 0);
    if (!grounded && !flying) motorHz *= 1.04; // unloaded wheels spin up slightly mid-hop
    const load = grounded ? 1 : surfing ? 0.85 : 0.6;
    const motorLevel = (0.045 + 0.04 * t + 0.03 * boost + 0.015 * accel) * load;
    const inverterLevel = (0.006 + 0.014 * t + 0.008 * boost) * load * (surfing ? 1.45 : 1);

    const roadLevel = grounded ? 0.035 + 0.13 * t : 0;
    const roadCut = 120 + 260 * t;
    const windLevel =
      0.012 + 0.1 * t * t + 0.03 * boost + (grounded ? 0 : 0.03) + (drafting ? 0.025 : 0);
    const windHz = 650 + 1700 * t + 400 * boost + (surfing ? 320 : 0) + (drafting ? 240 : 0);

    let thrustLevel = 0;
    let thrustHz = 900;
    let thrustQ = 0.75;
    let subLevel = 0;
    let subHz = 50;
    if (jetpack) {
      thrustLevel = 0.3 + 0.04 * accel;
      thrustHz = 1900 + 500 * accel;
      thrustQ = 0.6;
      subLevel = 0.13;
      subHz = 68;
    } else if (state.flying) {
      thrustLevel = state.accelerating ? 0.22 : 0.15;
      thrustHz = state.accelerating ? 1500 : 1050;
      thrustQ = state.accelerating ? 0.7 : 0.85;
      subLevel = state.accelerating ? 0.1 : 0.075;
      subHz = state.accelerating ? 60 : 52;
    }

    const tau = 0.06;
    const slow = 0.12; // thrusters fade in/out smoothly
    glide(rig, rig.out.gain, 0.5, now, tau);
    glide(rig, rig.motorA.frequency, motorHz, now, 0.09);
    glide(rig, rig.motorB.frequency, motorHz, now, 0.09);
    glide(rig, rig.inverter.frequency, motorHz * 3, now, 0.09);
    glide(rig, rig.vibratoDepth.gain, motorHz * 0.004, now, 0.2);
    glide(rig, rig.motorGain.gain, Math.max(SILENCE, motorLevel), now, tau);
    glide(rig, rig.inverterGain.gain, Math.max(SILENCE, inverterLevel), now, tau);
    glide(rig, rig.roadGain.gain, Math.max(SILENCE, roadLevel), now, grounded ? 0.05 : 0.03);
    glide(rig, rig.roadFilter.frequency, roadCut, now, tau);
    glide(rig, rig.windGain.gain, Math.max(SILENCE, windLevel), now, 0.15);
    glide(rig, rig.windFilter.frequency, windHz, now, 0.15);
    glide(rig, rig.thrustGain.gain, Math.max(SILENCE, thrustLevel), now, slow);
    glide(rig, rig.thrustFilter.frequency, thrustHz, now, slow);
    glide(rig, rig.thrustFilter.Q, thrustQ, now, slow);
    glide(rig, rig.subGain.gain, Math.max(SILENCE, subLevel), now, slow);
    glide(rig, rig.subOsc.frequency, subHz, now, slow);
    glide(rig, rig.subFilter.frequency, jetpack ? 280 : 200, now, slow);
  } catch {
    // Audio context may be unavailable before user interaction
  }
}

export function stopSurferThrusterAudio(): void {
  if (!thrusterRig || !surferAudioContext) return;
  try {
    const now = surferAudioContext.currentTime;
    thrusterRig.out.gain.setTargetAtTime(SILENCE, now, 0.03);
    thrusterRig.last.set(thrusterRig.out.gain, SILENCE);
  } catch {
    // Ignore audio stop failures on teardown
  }
}

// ---------------------------------------------------------------------------
// One-shot effects
// ---------------------------------------------------------------------------

export type SurferSoundEffect =
  | 'bolt'
  | 'multiplier'
  | 'roll'
  | 'hop'
  | 'ramp'
  | 'dive'
  | 'shield'
  | 'crash'
  | 'big_air'
  | 'land'
  | 'lane'
  | 'near_miss'
  | 'powerup_jetpack'
  | 'powerup_sneakers'
  | 'powerup_magnet'
  | 'powerup_hoverboard'
  | 'powerup_mystery'
  | 'powerup_end'
  | 'hoverboard_break'
  | 'super_jump'
  | 'starship_flyby'
  | 'milestone'
  | 'starship_launch'
  | 'air_refill'
  | 'starship_land'
  | 'orbital_ring'
  | 'roof_bounce'
  | 'gantry_vault'
  | 'booster_catch'
  | 'ship_flip';

export interface SurferSoundOptions {
  /** Stereo position -1 (left) .. 1 (right); used by 'lane' and 'near_miss'. */
  pan?: number;
}

// Coin streak tracking (Subway-Surfers-style rising pitch)
let lastBoltAt = -Infinity;
let boltStreak = 0;

function playBolt(ctx: AudioContext, out: Out, now: number): void {
  const gap = now - lastBoltAt;
  if (gap < 0.018) return; // same-frame duplicates would just stack volume
  boltStreak = gap < 0.6 ? Math.min(boltStreak + 1, 16) : 0;
  lastBoltAt = now;
  const m = Math.pow(2, (boltStreak * 0.5) / 12); // +half a semitone per coin, max +8
  // Classic two-partial ding: 1320 Hz blip then 1760 Hz ring.
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();
  o1.type = 'sine';
  o2.type = 'sine';
  o1.frequency.setValueAtTime(1320 * m, now);
  o2.frequency.setValueAtTime(1760 * m, now + 0.045);
  g1.gain.setValueAtTime(0.11, now);
  g1.gain.exponentialRampToValueAtTime(SILENCE, now + 0.075);
  g2.gain.setValueAtTime(SILENCE, now);
  g2.gain.setValueAtTime(0.1, now + 0.045);
  g2.gain.exponentialRampToValueAtTime(SILENCE, now + 0.24);
  o1.connect(g1);
  o2.connect(g2);
  g1.connect(out.dry);
  g2.connect(out.dry);
  if (out.wet) g2.connect(out.wet);
  o1.start(now);
  o1.stop(now + 0.085);
  o2.start(now + 0.045);
  o2.stop(now + 0.25);
}

export function playSilverSurferSound(
  effect: SurferSoundEffect,
  muted = false,
  options?: SurferSoundOptions,
): void {
  if (muted) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const ctx = getSurferAudioCtx();
  if (!ctx) return;
  try {
    resumeSurferAudio();
    const now = ctx.currentTime + 0.005;
    const out = getOut(ctx);

    switch (effect) {
      case 'bolt':
        playBolt(ctx, out, now);
        break;

      case 'multiplier': {
        // Bright rising triad with octave sparkle
        [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
          const t = now + i * 0.06;
          tone(ctx, out, { type: 'triangle', freq: f, start: t, dur: 0.2, gain: 0.1, reverb: 0.35 });
          tone(ctx, out, { freq: f * 2, start: t, dur: 0.14, gain: 0.035, reverb: 0.35 });
        });
        break;
      }

      case 'roll': {
        // Low sweeping corkscrew whoosh + tyre scrub
        noise(ctx, out, { type: 'bandpass', freq: 320, freqEnd: 1750, sweep: 0.16, Q: 2, start: now, dur: 0.42, gain: 0.17, attack: 0.07 });
        noise(ctx, out, { type: 'lowpass', freq: 380, freqEnd: 140, Q: 0.8, start: now, dur: 0.25, gain: 0.1, attack: 0.01 });
        tone(ctx, out, { freq: 120, freqEnd: 58, start: now, dur: 0.16, gain: 0.12 });
        break;
      }

      case 'hop': {
        // Cold-gas thruster "pssht" + suspension unload thump
        noise(ctx, out, { type: 'highpass', freq: 1400, freqEnd: 2600, Q: 0.7, start: now, dur: 0.2, gain: 0.15, attack: 0.004 });
        noise(ctx, out, { type: 'bandpass', freq: 500, freqEnd: 1300, Q: 1.2, start: now, dur: 0.14, gain: 0.1 });
        tone(ctx, out, { freq: 110, freqEnd: 60, start: now, dur: 0.12, gain: 0.16 });
        tone(ctx, out, { type: 'triangle', freq: 220, freqEnd: 440, sweep: 0.1, start: now, dur: 0.12, gain: 0.05 });
        break;
      }

      case 'super_jump': {
        // Big spring "boing" + double thruster burst + whoosh
        const boing = tone(ctx, out, { type: 'triangle', freq: 150, freqEnd: 700, sweep: 0.3, start: now, dur: 0.42, gain: 0.13, attack: 0.006, reverb: 0.25 });
        wobble(ctx, boing, now, 0.42, 22, 60);
        tone(ctx, out, { freq: 90, freqEnd: 42, start: now, dur: 0.2, gain: 0.24 });
        noise(ctx, out, { type: 'highpass', freq: 1200, freqEnd: 3200, Q: 0.6, start: now, dur: 0.32, gain: 0.16 });
        noise(ctx, out, { type: 'bandpass', freq: 400, freqEnd: 2400, Q: 1.1, start: now + 0.03, dur: 0.5, gain: 0.12, attack: 0.08 });
        break;
      }

      case 'ramp': {
        // Rocket-assisted launch up the chevron ramp
        noise(ctx, out, { type: 'bandpass', freq: 260, freqEnd: 2400, sweep: 0.3, Q: 1.2, start: now, dur: 0.48, gain: 0.22, attack: 0.02 });
        tone(ctx, out, { type: 'sawtooth', freq: 95, freqEnd: 290, sweep: 0.3, start: now, dur: 0.36, gain: 0.1, filter: { type: 'lowpass', freq: 380, freqEnd: 1200 } });
        tone(ctx, out, { freq: 70, freqEnd: 40, start: now, dur: 0.22, gain: 0.2 });
        break;
      }

      case 'dive': {
        // Downward air dive whoosh
        noise(ctx, out, { type: 'bandpass', freq: 1700, freqEnd: 240, sweep: 0.18, Q: 1.6, start: now, dur: 0.22, gain: 0.15, attack: 0.01 });
        tone(ctx, out, { type: 'triangle', freq: 520, freqEnd: 140, start: now, dur: 0.18, gain: 0.05 });
        break;
      }

      case 'land': {
        // Suspension thump + short tyre chirp
        tone(ctx, out, { freq: 100, freqEnd: 42, sweep: 0.14, start: now, dur: 0.2, gain: 0.3 });
        noise(ctx, out, { type: 'lowpass', freq: 420, freqEnd: 120, Q: 1.0, start: now, dur: 0.14, gain: 0.16 });
        noise(ctx, out, { type: 'bandpass', freq: 2300, freqEnd: 1700, Q: 6, start: now + 0.012, dur: 0.11, gain: 0.12 });
        tone(ctx, out, { freq: 1950, freqEnd: 1500, start: now + 0.012, dur: 0.09, gain: 0.025 });
        break;
      }

      case 'lane': {
        // Quick tyre swish + air whoosh (kept cheap: fires constantly)
        const p = options?.pan;
        const o = panned(ctx, out, p === undefined ? undefined : p * 0.4, now, p === undefined ? undefined : p * 0.8);
        noise(ctx, o, { type: 'bandpass', freq: 650, freqEnd: 1800, sweep: 0.09, Q: 1.4, start: now, dur: 0.17, gain: 0.09, attack: 0.03 });
        noise(ctx, o, { type: 'highpass', freq: 2600, Q: 0.7, start: now, dur: 0.08, gain: 0.03, attack: 0.01 });
        break;
      }

      case 'near_miss': {
        // Doppler pass-by: rising swell, pitch falling as it goes by
        const p = options?.pan ?? 0;
        const o = panned(ctx, out, p * 0.3 + 0.0001, now, -p * 0.9);
        noise(ctx, o, { type: 'bandpass', freq: 2600, freqEnd: 420, sweep: 0.42, Q: 1.3, start: now, dur: 0.45, gain: 0.17, attack: 0.13 });
        noise(ctx, o, { type: 'lowpass', freq: 600, freqEnd: 160, Q: 0.7, start: now, dur: 0.38, gain: 0.1, attack: 0.12 });
        tone(ctx, o, { freq: 1150, freqEnd: 640, sweep: 0.36, start: now, dur: 0.4, gain: 0.04, attack: 0.13 });
        break;
      }

      case 'shield': {
        // Glassy shimmering activation chord
        [659.25, 987.77, 1318.51].forEach((f, i) => {
          const t = now + i * 0.05;
          tone(ctx, out, { freq: f, start: t, dur: 0.45, gain: 0.08, attack: 0.01, reverb: 0.5 });
          tone(ctx, out, { freq: f * 2.005, start: t, dur: 0.3, gain: 0.025, reverb: 0.5 });
        });
        break;
      }

      case 'big_air': {
        // Mini fanfare arpeggio
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          const t = now + i * 0.07;
          tone(ctx, out, { type: 'triangle', freq: f, start: t, dur: 0.38, gain: 0.1, reverb: 0.4 });
          tone(ctx, out, { type: 'square', freq: f, start: t, dur: 0.16, gain: 0.025, filter: { type: 'lowpass', freq: 2400 } });
        });
        tone(ctx, out, { freq: 2093, start: now + 0.28, dur: 0.5, gain: 0.04, reverb: 0.6 });
        break;
      }

      case 'crash': {
        // 1) Low boom
        tone(ctx, out, { freq: 115, freqEnd: 32, sweep: 0.5, start: now, dur: 0.65, gain: 0.45, attack: 0.003 });
        noise(ctx, out, { type: 'lowpass', freq: 900, freqEnd: 80, sweep: 0.45, Q: 0.9, start: now, dur: 0.5, gain: 0.3 });
        // 2) Metallic crunch: band-limited noise + inharmonic partials
        noise(ctx, out, { type: 'bandpass', freq: 1900, freqEnd: 700, sweep: 0.3, Q: 3.5, start: now, dur: 0.34, gain: 0.26, reverb: 0.2 });
        noise(ctx, out, { type: 'bandpass', freq: 3800, freqEnd: 2200, Q: 5, start: now + 0.01, dur: 0.2, gain: 0.12 });
        [
          { f: 237, type: 'square' as OscillatorType, g: 0.05, d: 0.28 },
          { f: 389, type: 'square' as OscillatorType, g: 0.04, d: 0.22 },
          { f: 571, type: 'sine' as OscillatorType, g: 0.06, d: 0.4 },
          { f: 1131, type: 'sine' as OscillatorType, g: 0.04, d: 0.5 },
          { f: 1717, type: 'sine' as OscillatorType, g: 0.03, d: 0.45 },
        ].forEach((p) => {
          tone(ctx, out, {
            type: p.type,
            freq: p.f,
            freqEnd: p.f * 0.86,
            start: now,
            dur: p.d,
            gain: p.g,
            reverb: 0.25,
            filter: p.type === 'square' ? { type: 'lowpass', freq: 1800 } : undefined,
          });
        });
        // 3) Glass tinkle tail
        noise(ctx, out, { type: 'highpass', freq: 5000, Q: 0.7, start: now + 0.04, dur: 0.35, gain: 0.07, reverb: 0.4 });
        tinkle(ctx, out, now + 0.06, 9, 0.6, 0.05);
        break;
      }

      case 'hoverboard_break': {
        // Shield board absorbs the hit: glassy shatter + whoosh + soft thud
        tone(ctx, out, { freq: 140, freqEnd: 55, start: now, dur: 0.25, gain: 0.22 });
        noise(ctx, out, { type: 'highpass', freq: 3500, freqEnd: 6000, Q: 0.8, start: now, dur: 0.3, gain: 0.14, reverb: 0.5 });
        noise(ctx, out, { type: 'bandpass', freq: 2200, freqEnd: 300, sweep: 0.5, Q: 1.1, start: now + 0.02, dur: 0.55, gain: 0.14, attack: 0.06 });
        tinkle(ctx, out, now, 14, 0.5, 0.06, 2800, 8200);
        fmBell(ctx, out, now, 1480, 1.41, 2.2, 0.6, 0.05, 0.6);
        break;
      }

      case 'powerup_jetpack': {
        // Ignition roar + rising sweep + bright confirm chime
        noise(ctx, out, { type: 'lowpass', freq: 250, freqEnd: 3800, sweep: 0.5, Q: 1.4, start: now, dur: 0.75, gain: 0.26, attack: 0.08 });
        tone(ctx, out, { freq: 48, freqEnd: 105, sweep: 0.5, start: now, dur: 0.7, gain: 0.22, attack: 0.04 });
        tone(ctx, out, { type: 'sawtooth', freq: 180, freqEnd: 900, sweep: 0.45, start: now + 0.02, dur: 0.55, gain: 0.06, attack: 0.05, filter: { type: 'lowpass', freq: 600, freqEnd: 4200, Q: 4 } });
        [1046.5, 1567.98].forEach((f, i) => {
          tone(ctx, out, { type: 'triangle', freq: f, start: now + 0.42 + i * 0.07, dur: 0.35, gain: 0.08, reverb: 0.5 });
        });
        break;
      }

      case 'powerup_sneakers': {
        // Two springy rising boings + sparkle
        const b1 = tone(ctx, out, { type: 'triangle', freq: 220, freqEnd: 660, sweep: 0.16, start: now, dur: 0.22, gain: 0.12, reverb: 0.25 });
        wobble(ctx, b1, now, 0.22, 26, 40);
        const b2 = tone(ctx, out, { type: 'triangle', freq: 330, freqEnd: 1320, sweep: 0.18, start: now + 0.15, dur: 0.28, gain: 0.12, reverb: 0.35 });
        wobble(ctx, b2, now + 0.15, 0.28, 30, 70);
        tone(ctx, out, { freq: 1760, start: now + 0.34, dur: 0.3, gain: 0.06, reverb: 0.5 });
        tone(ctx, out, { freq: 2637, start: now + 0.39, dur: 0.28, gain: 0.04, reverb: 0.5 });
        break;
      }

      case 'powerup_magnet': {
        // Electric zap + metallic FM shimmer
        tone(ctx, out, { type: 'square', freq: 2400, freqEnd: 220, sweep: 0.12, start: now, dur: 0.14, gain: 0.06, filter: { type: 'bandpass', freq: 1800, freqEnd: 500, Q: 3 } });
        noise(ctx, out, { type: 'bandpass', freq: 4000, freqEnd: 1200, sweep: 0.12, Q: 4, start: now, dur: 0.14, gain: 0.09 });
        fmBell(ctx, out, now + 0.08, 880, 2.76, 1.6, 0.6, 0.07);
        fmBell(ctx, out, now + 0.15, 1318.5, 2.76, 1.2, 0.55, 0.05);
        const shimmer = tone(ctx, out, { freq: 2637, start: now + 0.1, dur: 0.55, gain: 0.035, attack: 0.08, reverb: 0.6 });
        wobble(ctx, shimmer, now + 0.1, 0.55, 14, 60);
        break;
      }

      case 'powerup_hoverboard': {
        // Synth hum swell (filter opens) + resolve chime
        [110, 110.9, 220.4].forEach((f, i) => {
          tone(ctx, out, {
            type: 'sawtooth',
            freq: f,
            freqEnd: f * 1.5,
            sweep: 0.5,
            start: now,
            dur: 0.75,
            gain: i === 2 ? 0.04 : 0.06,
            attack: 0.3,
            reverb: 0.3,
            filter: { type: 'lowpass', freq: 220, freqEnd: 2600, Q: 6 },
          });
        });
        [659.25, 987.77, 1318.51].forEach((f, i) => {
          tone(ctx, out, { freq: f, start: now + 0.4 + i * 0.05, dur: 0.4, gain: 0.06, reverb: 0.55 });
        });
        break;
      }

      case 'powerup_mystery': {
        // Sparkly pentatonic arpeggio up two octaves
        [1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093, 2349.32, 2637.02].forEach((f, i) => {
          const t = now + i * 0.045;
          tone(ctx, out, { freq: f, start: t, dur: 0.22, gain: 0.07, reverb: 0.6 });
          tone(ctx, out, { type: 'triangle', freq: f / 2, start: t, dur: 0.12, gain: 0.03 });
        });
        tinkle(ctx, out, now + 0.3, 6, 0.3, 0.035, 3500, 8000);
        break;
      }

      case 'powerup_end': {
        // Soft descending two-note warning
        tone(ctx, out, { type: 'triangle', freq: 880, start: now, dur: 0.16, gain: 0.08, attack: 0.008, reverb: 0.3 });
        tone(ctx, out, { type: 'triangle', freq: 659.25, start: now + 0.17, dur: 0.26, gain: 0.08, attack: 0.008, reverb: 0.3 });
        break;
      }

      case 'starship_flyby': {
        // Massive bellyflop Starship overhead sonic pass: stereo Doppler air roar + sub drop
        const p = options?.pan ?? 0;
        const o = panned(ctx, out, p * 0.45, now, -p * 0.85);
        noise(ctx, o, { type: 'bandpass', freq: 1450, freqEnd: 210, sweep: 0.52, Q: 1.15, start: now, dur: 0.58, gain: 0.21, attack: 0.14 });
        noise(ctx, o, { type: 'lowpass', freq: 340, freqEnd: 95, sweep: 0.45, Q: 0.8, start: now, dur: 0.55, gain: 0.16, attack: 0.1 });
        tone(ctx, o, { type: 'sine', freq: 56, freqEnd: 28, sweep: 0.48, start: now, dur: 0.52, gain: 0.22, attack: 0.06 });
        tone(ctx, o, { type: 'triangle', freq: 680, freqEnd: 310, sweep: 0.42, start: now + 0.02, dur: 0.38, gain: 0.035, reverb: 0.35 });
        break;
      }

      case 'milestone': {
        // Crisp mission-control telemetry chord (fifth + octave bell shimmer)
        fmBell(ctx, out, now, 783.99, 2.0, 0.8, 0.42, 0.065, 0.45);
        fmBell(ctx, out, now + 0.07, 1174.66, 2.0, 0.7, 0.52, 0.06, 0.5);
        tone(ctx, out, { freq: 1567.98, start: now + 0.14, dur: 0.48, gain: 0.055, attack: 0.01, reverb: 0.55 });
        break;
      }

      case 'starship_launch': {
        // Distant Boca Chica Raptor booster launch rumble (gentle background bass & filtered crackle)
        noise(ctx, out, { type: 'lowpass', freq: 260, freqEnd: 110, sweep: 1.1, Q: 0.9, start: now, dur: 1.35, gain: 0.075, attack: 0.35, reverb: 0.45 });
        tone(ctx, out, { type: 'sine', freq: 44, freqEnd: 34, sweep: 1.0, start: now + 0.05, dur: 1.15, gain: 0.09, attack: 0.28 });
        break;
      }

      case 'air_refill': {
        // Pressurized cold-gas COPV nitrogen hiss + bright recharge harmonic chime
        noise(ctx, out, { type: 'bandpass', freq: 1800, freqEnd: 3600, sweep: 0.2, Q: 1.3, start: now, dur: 0.24, gain: 0.14, attack: 0.012 });
        tone(ctx, out, { type: 'triangle', freq: 880, freqEnd: 1174.66, sweep: 0.1, start: now, dur: 0.2, gain: 0.09, reverb: 0.4 });
        tone(ctx, out, { freq: 1318.51, start: now + 0.065, dur: 0.28, gain: 0.09, reverb: 0.45 });
        break;
      }

      case 'starship_land': {
        // Hollow stainless hull touchdown clunk + metallic resonance + tire chirp
        tone(ctx, out, { freq: 135, freqEnd: 58, sweep: 0.15, start: now, dur: 0.22, gain: 0.28 });
        fmBell(ctx, out, now + 0.008, 420, 1.62, 1.5, 0.36, 0.075, 0.35);
        noise(ctx, out, { type: 'bandpass', freq: 2200, freqEnd: 1600, Q: 4.5, start: now + 0.01, dur: 0.12, gain: 0.11 });
        break;
      }

      case 'orbital_ring': {
        // Supersonic orbital gate pass + plasma turbine overdrive surge + bright telemetry chord
        noise(ctx, out, { type: 'bandpass', freq: 650, freqEnd: 3800, sweep: 0.32, Q: 1.5, start: now, dur: 0.44, gain: 0.19, attack: 0.015, reverb: 0.35 });
        tone(ctx, out, { type: 'sine', freq: 92, freqEnd: 46, sweep: 0.28, start: now, dur: 0.32, gain: 0.2 });
        tone(ctx, out, { type: 'sawtooth', freq: 240, freqEnd: 720, sweep: 0.26, start: now, dur: 0.3, gain: 0.06, filter: { type: 'lowpass', freq: 900, freqEnd: 3600, Q: 3 } });
        fmBell(ctx, out, now + 0.01, 1046.5, 2.0, 0.9, 0.38, 0.07, 0.45);
        fmBell(ctx, out, now + 0.07, 1567.98, 2.0, 0.7, 0.42, 0.06, 0.5);
        break;
      }

      case 'roof_bounce': {
        // Sheet-metal roof rebound thud + springy coilover pop + tyre chirp
        tone(ctx, out, { freq: 118, freqEnd: 245, sweep: 0.12, start: now, dur: 0.18, gain: 0.2 });
        fmBell(ctx, out, now, 310, 1.48, 1.4, 0.24, 0.08, 0.25);
        const boing = tone(ctx, out, { type: 'triangle', freq: 210, freqEnd: 460, sweep: 0.14, start: now + 0.015, dur: 0.18, gain: 0.08, reverb: 0.2 });
        wobble(ctx, boing, now + 0.015, 0.18, 28, 32);
        noise(ctx, out, { type: 'bandpass', freq: 1900, freqEnd: 1200, Q: 4, start: now + 0.01, dur: 0.1, gain: 0.09 });
        break;
      }

      case 'gantry_vault': {
        // High clearance lattice whoosh + soaring two-note confirmation ping
        noise(ctx, out, { type: 'bandpass', freq: 1400, freqEnd: 480, sweep: 0.24, Q: 1.4, start: now, dur: 0.26, gain: 0.13, attack: 0.03, reverb: 0.3 });
        tone(ctx, out, { type: 'triangle', freq: 987.77, start: now + 0.01, dur: 0.18, gain: 0.075, reverb: 0.4 });
        tone(ctx, out, { freq: 1479.98, start: now + 0.08, dur: 0.32, gain: 0.075, reverb: 0.5 });
        break;
      }

      case 'booster_catch': {
        // Distant Super Heavy landing burn + Mechazilla chopstick hydraulic clamp + telemetry lock
        noise(ctx, out, { type: 'lowpass', freq: 340, freqEnd: 110, sweep: 0.75, Q: 1.0, start: now, dur: 0.85, gain: 0.09, attack: 0.06, reverb: 0.4 });
        tone(ctx, out, { type: 'sine', freq: 84, freqEnd: 36, sweep: 0.22, start: now + 0.18, dur: 0.3, gain: 0.14 });
        fmBell(ctx, out, now + 0.19, 520, 1.38, 1.6, 0.42, 0.055, 0.4);
        tone(ctx, out, { freq: 1174.66, start: now + 0.32, dur: 0.34, gain: 0.05, reverb: 0.45 });
        break;
      }

      case 'ship_flip': {
        // Distant Starship bellyflop-to-vertical flip maneuver + Raptor relight swell + pad ring
        noise(ctx, out, { type: 'bandpass', freq: 1500, freqEnd: 360, sweep: 0.55, Q: 1.2, start: now, dur: 0.65, gain: 0.085, attack: 0.08, reverb: 0.4 });
        noise(ctx, out, { type: 'lowpass', freq: 280, freqEnd: 120, sweep: 0.6, Q: 0.9, start: now + 0.12, dur: 0.72, gain: 0.075, attack: 0.12, reverb: 0.35 });
        tone(ctx, out, { type: 'sine', freq: 56, freqEnd: 38, sweep: 0.55, start: now + 0.1, dur: 0.65, gain: 0.085 });
        fmBell(ctx, out, now + 0.38, 783.99, 1.5, 0.8, 0.36, 0.045, 0.45);
        break;
      }

      default:
        break;
    }
  } catch {
    // Audio context may fail if user hasn't interacted
  }
}
