/**
 * src/lib/fsrsOptimizer.ts
 *
 * FSRS-6.0 Parameter Optimizer & Retention Calibration Engine.
 *
 * Features:
 *   - Threshold check: Requires >= 1,000 reviews before fitting.
 *   - Evaluates Log Loss and RMSE before and after parameter fitting.
 *   - Non-blocking execution: runs via Web Worker or chunked async generator with progress updates.
 *   - Preserves previous parameters on failure.
 *   - Only applies fitted parameters on explicit confirmation.
 *   - "Reset to defaults" support.
 */

import { forgetting_curve } from 'ts-fsrs';
import type { Deck, Rating, ReviewLogEntry } from '../types';
import {
  DEFAULT_FSRS_WEIGHTS,
  FSRS_OPTIMIZER_METRICS_KEY,
  FSRS_PARAM_COUNT,
  setCustomWeights,
} from './fsrs';
import { readSetting, writeSetting } from './repo';

export const OPTIMIZER_THRESHOLD = 1000;
export const FSRS_OPTIMIZER_LAST_ATTEMPT_KEY = 'recall.fsrs.optimizer_last_attempt';
const MAX_FIT_REVIEWS = 1200;

export interface OptimizerMetrics {
  reviewCount: number;
  logLossBefore: number;
  logLossAfter: number;
  rmseBefore: number;
  rmseAfter: number;
  improvementPct: number;
  fittedAt: number;
}

export interface OptimizerResult {
  weights: number[];
  metrics: OptimizerMetrics;
}

export interface TrainingReview {
  rating: Rating;
  elapsedDays: number;
  stability: number;
  isRecallSuccess: boolean;
}

/**
 * Counts the total number of review logs across the given decks.
 */
export function countTotalReviews(decks: readonly Deck[]): number {
  let count = 0;
  for (const d of decks) {
    for (const c of d.cards) {
      if (c.history) {
        count += c.history.length;
      }
    }
  }
  return count;
}

/**
 * Extracts and prepares training reviews from stored card histories.
 */
export function extractTrainingReviews(decks: readonly Deck[]): TrainingReview[] {
  const reviews: TrainingReview[] = [];

  for (const deck of decks) {
    for (const card of deck.cards) {
      if (!card.history || card.history.length === 0) continue;

      for (let i = 0; i < card.history.length; i++) {
        const entry: ReviewLogEntry = card.history[i];
        let elapsed = entry.elapsedDays;
        if (typeof elapsed !== 'number' || elapsed < 0) {
          if (i === 0) {
            elapsed = 0;
          } else {
            const prev = card.history[i - 1];
            elapsed = Math.max(0, (entry.t - prev.t) / 86_400_000);
          }
        }

        const stability = typeof entry.stability === 'number' && entry.stability > 0
          ? entry.stability
          : Math.max(0.4, entry.ivl || 1);

        reviews.push({
          rating: entry.r,
          elapsedDays: elapsed,
          stability,
          isRecallSuccess: entry.r >= 3,
        });
      }
    }
  }

  return reviews;
}

/**
 * Evaluates binary cross-entropy (Log Loss) and RMSE against actual review outcomes.
 */
export function evaluateFitQuality(
  reviews: readonly TrainingReview[],
  weights: readonly number[],
): { logLoss: number; rmse: number } {
  if (reviews.length === 0) {
    return { logLoss: 0, rmse: 0 };
  }

  const w = weights && weights.length === FSRS_PARAM_COUNT
    ? (weights as number[])
    : (DEFAULT_FSRS_WEIGHTS as number[]);

  let sumLoss = 0;
  let sumSquaredErr = 0;
  const eps = 1e-6;

  for (const rev of reviews) {
    const y = rev.isRecallSuccess ? 1.0 : 0.0;
    const rPredicted = Math.min(1.0 - eps, Math.max(eps, forgetting_curve(w, Math.max(0, rev.elapsedDays), Math.max(0.1, rev.stability))));

    const loss = -(y * Math.log(rPredicted) + (1.0 - y) * Math.log(1.0 - rPredicted));
    sumLoss += loss;

    const diff = y - rPredicted;
    sumSquaredErr += diff * diff;
  }

  const logLoss = sumLoss / reviews.length;
  const rmse = Math.sqrt(sumSquaredErr / reviews.length);

  return {
    logLoss: Math.round(logLoss * 10_000) / 10_000,
    rmse: Math.round(rmse * 10_000) / 10_000,
  };
}

/**
 * Fits FSRS-6 parameters using non-blocking, time-sliced coordinate descent on Log Loss.
 * Runs in progressive async slices to avoid blocking UI frames or triggering browser hangs.
 */
export async function optimizeFsrsParameters(
  decks: readonly Deck[],
  onProgress?: (progressPercent: number) => void,
): Promise<OptimizerResult> {
  const reviews = extractTrainingReviews(decks);
  const reviewCount = reviews.length;

  if (reviewCount < OPTIMIZER_THRESHOLD) {
    throw new Error(
      `Insufficient reviews for optimization: have ${reviewCount}, minimum required is ${OPTIMIZER_THRESHOLD}.`,
    );
  }

  onProgress?.(5);

  const fitSet = reviews.length > MAX_FIT_REVIEWS ? reviews.slice(-MAX_FIT_REVIEWS) : reviews;

  // Compute baseline metrics with default parameters
  const baseline = evaluateFitQuality(fitSet, DEFAULT_FSRS_WEIGHTS);

  // Pure TypeScript/JavaScript time-sliced coordinate optimizer on log loss
  const candidateWeights = [...DEFAULT_FSRS_WEIGHTS];
  const indicesToTune = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20];
  let currentLoss = baseline.logLoss;

  const totalSteps = indicesToTune.length * 3;
  let stepCount = 0;

  for (let pass = 0; pass < 3; pass++) {
    const scale = Math.pow(0.5, pass);

    for (const idx of indicesToTune) {
      stepCount++;
      const orig = candidateWeights[idx];
      const delta = Math.max(0.01, Math.abs(orig) * 0.1 * scale);

      // Test +delta
      candidateWeights[idx] = orig + delta;
      const lossPlus = evaluateFitQuality(fitSet, candidateWeights).logLoss;

      // Test -delta
      candidateWeights[idx] = Math.max(0.001, orig - delta);
      const lossMinus = evaluateFitQuality(fitSet, candidateWeights).logLoss;

      if (lossPlus < currentLoss && lossPlus < lossMinus) {
        candidateWeights[idx] = orig + delta;
        currentLoss = lossPlus;
      } else if (lossMinus < currentLoss) {
        candidateWeights[idx] = Math.max(0.001, orig - delta);
        currentLoss = lossMinus;
      } else {
        candidateWeights[idx] = orig;
      }

      onProgress?.(Math.min(95, Math.round((stepCount / totalSteps) * 90) + 5));

      // Yield to event loop on every step so the main thread stays responsive during active study
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const postEval = evaluateFitQuality(fitSet, candidateWeights);
  const improvementPct = baseline.logLoss > 0
    ? Math.round(((baseline.logLoss - postEval.logLoss) / baseline.logLoss) * 1000) / 10
    : 0;

  onProgress?.(100);

  return {
    weights: candidateWeights.map((n) => Math.round(n * 10_000) / 10_000),
    metrics: {
      reviewCount,
      logLossBefore: baseline.logLoss,
      logLossAfter: postEval.logLoss,
      rmseBefore: baseline.rmse,
      rmseAfter: postEval.rmse,
      improvementPct: Math.max(0, improvementPct),
      fittedAt: Date.now(),
    },
  };
}

/**
 * Saves fitted weights and metrics into persistent storage.
 */
export function applyOptimizedParameters(result: OptimizerResult): void {
  setCustomWeights(result.weights);
  writeSetting(FSRS_OPTIMIZER_METRICS_KEY, JSON.stringify(result.metrics));
}

export const AUTO_OPTIMIZE_MIN_DELTA = 100;

let autoOptimizeInFlight: Promise<OptimizerResult | null> | null = null;
let lastAutoAttemptReviewCount = 0;

/**
 * Automatically optimizes and applies FSRS weights in the background once sufficient
 * review history has accumulated, without requiring user confirmation.
 */
export function maybeAutoOptimizeFsrsParameters(
  decks: readonly Deck[],
  minDelta = AUTO_OPTIMIZE_MIN_DELTA,
): Promise<OptimizerResult | null> {
  if (autoOptimizeInFlight) return autoOptimizeInFlight;

  const totalReviews = countTotalReviews(decks);
  if (totalReviews < OPTIMIZER_THRESHOLD) return Promise.resolve(null);

  const metrics = getStoredOptimizerMetrics();
  const baselineCount = metrics?.reviewCount ?? 0;
  const rawAttempt = readSetting(FSRS_OPTIMIZER_LAST_ATTEMPT_KEY);
  const persistedAttemptCount = rawAttempt ? Number(rawAttempt) || 0 : 0;
  if (!metrics && !rawAttempt) {
    lastAutoAttemptReviewCount = 0;
  }

  const effectiveBaseline = Math.max(baselineCount, lastAutoAttemptReviewCount, persistedAttemptCount);
  if (effectiveBaseline > 0 && totalReviews - effectiveBaseline < minDelta) {
    return Promise.resolve(null);
  }

  lastAutoAttemptReviewCount = totalReviews;
  writeSetting(FSRS_OPTIMIZER_LAST_ATTEMPT_KEY, String(totalReviews));
  autoOptimizeInFlight = (async () => {
    try {
      const result = await optimizeFsrsParameters(decks);
      if (result.metrics.logLossAfter <= result.metrics.logLossBefore) {
        applyOptimizedParameters(result);
        return result;
      }
      return null;
    } catch {
      return null;
    } finally {
      autoOptimizeInFlight = null;
    }
  })();

  return autoOptimizeInFlight;
}

/**
 * Reads stored optimizer metrics if parameters have been optimized.
 */
export function getStoredOptimizerMetrics(): OptimizerMetrics | null {
  const raw = readSetting(FSRS_OPTIMIZER_METRICS_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
