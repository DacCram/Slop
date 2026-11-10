// Silver Surfer public API used by src/modes/SilverSurferMode.tsx.
// The names mirror the previous build's API so the Hub shell (session timer, revive-by-card,
// pause, game over) keeps working on top of the rebuilt core.
import { AIR, GAME_OVER_HEADLINES, GAME_OVER_QUIPS, VEHICLE, type VehicleType } from './logic/constants';
import { createRun, advanceRun, actLane, actRoll, reviveRun, type Run, type RunInput, type Vehicle } from './logic/run';
import { playSilverSurferSound } from './meta';

export * from './meta';
export { GAME_OVER_HEADLINES, GAME_OVER_QUIPS };
export const AIR_MAX = AIR.max;

export type SilverSurferState = Run & { muted: boolean };
export type SilverSurferInputState = RunInput;

export function createInitialSilverSurferState(seed = Date.now()): SilverSurferState {
  const state = createRun({}, seed & 0x7fffffff) as SilverSurferState;
  state.muted = false;
  state.hooks.bolt = () => playSilverSurferSound('bolt', state.muted);
  state.hooks.disc = () => playSilverSurferSound('multiplier', state.muted);
  state.hooks.roll = () => playSilverSurferSound('roll', state.muted);
  state.hooks.hop = () => playSilverSurferSound('hop', state.muted);
  state.hooks.crash = () => playSilverSurferSound('crash', state.muted);
  state.hooks.bigAir = () => playSilverSurferSound('big_air', state.muted);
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

export function triggerBarrelRoll(state: SilverSurferState, dir: -1 | 1, muted = false): boolean {
  state.muted = muted;
  return actRoll(state, dir);
}

export function reviveSilverSurfer(state: SilverSurferState): void {
  reviveRun(state);
}

export function formatCrashReason(type: VehicleType): string {
  return `Collided with ${VEHICLE[type]?.name ?? 'traffic'}!`;
}

export { SilverSurfer3DRenderer } from './render/renderer';
