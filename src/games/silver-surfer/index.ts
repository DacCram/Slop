// Silver Surfer public API used by src/modes/SilverSurferMode.tsx.
// The names mirror the previous build's API so the Hub shell (session timer, revive-by-card,
// pause, game over) keeps working on top of the rebuilt core.
import {
  AIR, AIR_CANISTER, GAME_OVER_HEADLINES, GAME_OVER_QUIPS, ORBITAL_RING, PHYS, POWERUP, ROADSTER_PAINTS, SIGN_GANTRY,
  STARSHIP_FLOOR, STUNT_REWARDS, VEHICLE,
  type CameraMode, type PowerupKind, type RoadsterPaintId, type StarbasePadEvent, type VehicleType,
} from './logic/constants';
import {
  createRun, advanceRun, actLane, actRoll, actFastFall, reviveRun, clearCloseTrafficOnResume, activateHoverboard,
  type Run, type RunInput, type Vehicle, type ActivePowerups, type PowerupBanner, type MilestoneBanner, type StarshipWarning,
  type AirCanister, type AirRefillBanner, type OrbitalRing, type StuntCallout,
} from './logic/run';
import { playSilverSurferSound } from './meta';

export * from './meta';
export {
  AIR_CANISTER, GAME_OVER_HEADLINES, GAME_OVER_QUIPS, ORBITAL_RING, PHYS, POWERUP, ROADSTER_PAINTS, SIGN_GANTRY,
  STARSHIP_FLOOR, STUNT_REWARDS,
};
export type {
  CameraMode, PowerupKind, RoadsterPaintId, StarbasePadEvent, ActivePowerups, PowerupBanner, MilestoneBanner,
  StarshipWarning, AirCanister, AirRefillBanner, OrbitalRing, StuntCallout,
};
export const AIR_MAX = AIR.max;

export type SilverSurferState = Run & { muted: boolean };
export type SilverSurferInputState = RunInput;

/** High-entropy non-negative 31-bit seed so consecutive runs never share traffic or scenery. */
export function generateRandomRunSeed(): number {
  let entropy = ((Date.now() & 0xffffffff) ^ ((Math.random() * 0x100000000) >>> 0)) >>> 0;
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    entropy = (entropy ^ Math.floor(performance.now() * 1000)) >>> 0;
  }
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    entropy = (entropy ^ buf[0]) >>> 0;
  }
  const masked = entropy & 0x7fffffff;
  return masked === 0 ? 1 : masked;
}

export function createInitialSilverSurferState(seed?: number): SilverSurferState {
  const resolvedSeed = seed === undefined ? generateRandomRunSeed() : (seed & 0x7fffffff);
  const state = createRun({}, resolvedSeed) as SilverSurferState;
  state.muted = false;
  state.hooks.bolt = () => playSilverSurferSound('bolt', state.muted);
  state.hooks.disc = () => playSilverSurferSound('multiplier', state.muted);
  state.hooks.roll = () => playSilverSurferSound('roll', state.muted);
  state.hooks.hop = () => playSilverSurferSound('hop', state.muted);
  state.hooks.superJump = () => playSilverSurferSound('super_jump', state.muted);
  state.hooks.lane = (dir) => playSilverSurferSound('lane', state.muted, { pan: dir * 0.7 });
  state.hooks.land = () => playSilverSurferSound('land', state.muted);
  state.hooks.nearMiss = (pan) => playSilverSurferSound('near_miss', state.muted, { pan });
  state.hooks.starshipFlyby = (pan) => playSilverSurferSound('starship_flyby', state.muted, { pan });
  state.hooks.milestone = () => playSilverSurferSound('milestone', state.muted);
  state.hooks.ramp = () => playSilverSurferSound('ramp', state.muted);
  state.hooks.crash = () => playSilverSurferSound('crash', state.muted);
  state.hooks.bigAir = () => playSilverSurferSound('big_air', state.muted);
  state.hooks.powerup = (kind) => playSilverSurferSound(`powerup_${kind}`, state.muted);
  state.hooks.powerupEnd = () => playSilverSurferSound('powerup_end', state.muted);
  state.hooks.hoverboardBreak = () => playSilverSurferSound('hoverboard_break', state.muted);
  state.hooks.airRefill = () => playSilverSurferSound('air_refill', state.muted);
  state.hooks.starshipLand = () => playSilverSurferSound('starship_land', state.muted);
  state.hooks.ring = () => playSilverSurferSound('orbital_ring', state.muted);
  state.hooks.roofBounce = () => playSilverSurferSound('roof_bounce', state.muted);
  state.hooks.gantryVault = () => playSilverSurferSound('gantry_vault', state.muted);
  return state;
}

export interface StepSurferResult {
  crashed: boolean;
  crashVehicle: Vehicle | null;
}

export function stepSilverSurfer(
  state: SilverSurferState,
  dt: number,
  input: SilverSurferInputState,
  muted = false,
): StepSurferResult {
  state.muted = muted;
  const wasRunning = state.state === 'running';
  advanceRun(state, dt, input);
  const crashed = wasRunning && state.state === 'dead';
  return { crashed, crashVehicle: crashed ? state.deathBy : null };
}

/** Advance only the crash animation (used while the game-over / revive overlay is up). */
export function stepSilverSurferCrash(state: SilverSurferState, dt: number): void {
  if (state.state !== 'dead') return;
  const idle: RunInput = {
    steerLeftTrigger: false, steerRightTrigger: false, rollLeftTrigger: false, rollRightTrigger: false,
    hopTrigger: false, flyHeld: false, accelerate: false, dive: false,
  };
  advanceRun(state, dt, idle);
}

export function triggerLaneChange(state: SilverSurferState, dir: -1 | 1): boolean {
  return actLane(state, dir);
}

export function triggerBarrelRoll(
  state: SilverSurferState,
  dir: -1 | 1,
  muted = false,
  steerWithRoll = false,
): boolean {
  state.muted = muted;
  return actRoll(state, dir, steerWithRoll);
}

export function activateHoverboardCharge(state: SilverSurferState, muted = false): boolean {
  state.muted = muted;
  return activateHoverboard(state);
}

export function triggerFastFall(state: SilverSurferState, muted = false): boolean {
  state.muted = muted;
  const slammed = actFastFall(state);
  if (slammed) playSilverSurferSound('dive', muted);
  return slammed;
}

export function reviveSilverSurfer(state: SilverSurferState): void {
  reviveRun(state);
}

export function resumeSilverSurferFromPause(state: SilverSurferState): void {
  clearCloseTrafficOnResume(state);
}

export function formatCrashReason(type: VehicleType): string {
  return `Collided with ${VEHICLE[type]?.name ?? 'traffic'}!`;
}

export { SilverSurfer3DRenderer, type SceneBiome, type GraphicsQuality } from './render/renderer';
