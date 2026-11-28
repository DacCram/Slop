// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { FlipCard, FaceContent } from '../../src/components/FlipCard';
import { resetWeightsToDefaults } from '../../src/lib/fsrs';
import {
  AUTO_OPTIMIZE_MIN_DELTA,
  FSRS_OPTIMIZER_LAST_ATTEMPT_KEY,
  OPTIMIZER_THRESHOLD,
  maybeAutoOptimizeFsrsParameters,
  optimizeFsrsParameters,
} from '../../src/lib/fsrsOptimizer';
import { readSetting, setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { createCard, createDeck } from '../../src/lib/storage';
import type { ReviewLogEntry } from '../../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDeckWithReviews(totalReviews: number) {
  const start = Date.now() - totalReviews * 86_400_000;
  const perCard = Math.ceil(totalReviews / 5);
  const cards = [];
  let created = 0;

  for (let c = 0; c < 5; c++) {
    const history: ReviewLogEntry[] = [];
    for (let i = 0; i < perCard && created < totalReviews; i++) {
      history.push({
        cardId: `opt-card-${c}`,
        t: start + created * 3_600_000,
        r: i % 5 === 0 ? 1 : 3,
        ivl: 4,
        ef: 2.5,
        s: i === 0 ? 'new' : 'review',
        elapsedDays: i === 0 ? 0 : 2,
        stability: 4,
        scheduler: 'fsrs',
      });
      created++;
    }
    const card = createCard(`Term ${c}`, `Definition ${c}`, ['opt']);
    card.id = `opt-card-${c}`;
    card.history = history;
    cards.push(card);
  }

  return createDeck('Mature Accounting Deck', cards);
}

describe('PC Swipe Stability, Card Drag Overflow & 3D Flip Fix', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
  });

  it('keeps FSRS optimizer non-blocking without main-thread WASM and persists auto-attempt threshold across resets', async () => {
    const optimizerSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/lib/fsrsOptimizer.ts'),
      'utf8',
    );
    const appSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/App.tsx'),
      'utf8',
    );

    // Must never invoke synchronous main-thread WASM computeParameters during study
    expect(optimizerSrc).not.toContain('binding-wasm32-wasip1');
    expect(optimizerSrc).not.toContain('computeParameters');
    // App background effect must wait until user is outside active study views
    expect(appSrc).toContain('if (isStudyView || totalFsrsReviewCount < OPTIMIZER_THRESHOLD) return;');

    const deck1500 = makeDeckWithReviews(1500);
    let progressUpdates = 0;
    const result = await optimizeFsrsParameters([deck1500], () => {
      progressUpdates++;
    });

    expect(progressUpdates).toBeGreaterThan(10);
    expect(result.metrics.reviewCount).toBe(1500);
    expect(result.metrics.logLossAfter).toBeLessThanOrEqual(result.metrics.logLossBefore);

    // Auto-optimize persists attempt count and throttles subsequent runs within AUTO_OPTIMIZE_MIN_DELTA
    expect(readSetting(FSRS_OPTIMIZER_LAST_ATTEMPT_KEY)).toBeNull();
    const firstAuto = await maybeAutoOptimizeFsrsParameters([deck1500]);
    expect(firstAuto).not.toBeNull();
    expect(readSetting(FSRS_OPTIMIZER_LAST_ATTEMPT_KEY)).toBe('1500');

    // Adding fewer than AUTO_OPTIMIZE_MIN_DELTA reviews must return null immediately
    const deck1520 = makeDeckWithReviews(1500 + Math.max(1, AUTO_OPTIMIZE_MIN_DELTA - 10));
    const skippedAuto = await maybeAutoOptimizeFsrsParameters([deck1520]);
    expect(skippedAuto).toBeNull();

    // Resetting weights clears the persisted attempt key cleanly
    resetWeightsToDefaults();
    expect(readSetting(FSRS_OPTIMIZER_LAST_ATTEMPT_KEY)).toBeNull();
    expect(OPTIMIZER_THRESHOLD).toBe(1000);
  });

  it('uses overflow-visible stages, rAF-quantized drag updates, single swipe wrapper, and immediate force advance in ReviewMode and GlobalReviewMode', () => {
    const reviewSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'),
      'utf8',
    );
    const globalReviewSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx'),
      'utf8',
    );

    for (const [name, src] of [
      ['ReviewMode.tsx', reviewSrc],
      ['GlobalReviewMode.tsx', globalReviewSrc],
    ] as const) {
      // Stage wrappers must allow tilted dragged cards to breathe without clipping
      expect(src, `${name} study-stage-aurora must be overflow-visible`).toContain(
        'study-stage-aurora flex-1 min-h-0 w-full px-3 py-1 sm:px-6 sm:py-3 flex flex-col justify-between sm:justify-center items-center gap-2 sm:gap-6 overflow-visible',
      );
      expect(src, `${name} outer stage wrapper must be overflow-visible`).toContain(
        'max-w-[780px] sm:min-h-[440px] sm:h-[min(500px,62vh)] max-sm:w-full max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:my-1 mx-auto flex flex-col items-center justify-center overflow-visible',
      );
      expect(src, `${name} inner canvas must be overflow-visible`).toContain(
        'relative w-full max-w-full h-full max-h-full flex-1 min-h-0 flex items-center justify-center overflow-visible',
      );

      // Single swipe initializer, snap-to-origin, and rAF throttling
      expect(src).toContain('dragListener={false}');
      expect(src).toContain('dragSnapToOrigin');
      expect(src).toContain('dragMomentum={false}');
      expect(src).toContain('dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}');
      expect(src).toContain('dragRafRef');
      expect(src).toContain('cancelDragRaf');
      expect(src).toContain('requestAnimationFrame(');

      // Single active swipeable motion.div must not be paired with an exiting duplicate sharing dragControls
      expect(src).not.toMatch(/<AnimatePresence[^>]*>\s*<motion\.div\s+ref=\{cardContainerRef\}/);
    }

    // GlobalReviewMode window listener hook must not tear down and rebind on every pixel of dragOffset
    expect(globalReviewSrc).not.toContain('}, [dragOffset.x, dragOffset.y]);');

    // ReviewMode force rating (swipe or 1-4 pre-flip) must not flip to reveal the answer before advancing,
    // and swipe-to-grade uses immediate advance (third arg = true)
    expect(reviewSrc).not.toContain('if (!revealed && force) {\n        setRevealed(true);');
    expect(reviewSrc).not.toContain('if (!revealed) {\n                        setRevealed(true);');
    expect(reviewSrc).toContain('rate(rating, true, true);');
  });

  it('gives FlipCard crisp z=0 text rendering at rest, 90deg face visibility gating, and flips on Space even when card is focused after drag', () => {
    let flippedState = false;
    const handleFlip = () => {
      flippedState = !flippedState;
    };

    act(() => {
      root.render(
        createElement(FlipCard, {
          flipped: flippedState,
          onFlip: handleFlip,
          front: createElement(FaceContent, { label: 'Term', text: 'Faithful Representation' }),
          back: createElement(FaceContent, { label: 'Answer', text: 'Complete, neutral, and free from error.' }),
        }),
      );
    });

    const perspectiveEl = container.querySelector('.perspective') as HTMLElement | null;
    expect(perspectiveEl).not.toBeNull();
    expect(perspectiveEl!.className).toContain('overflow-visible');
    expect(perspectiveEl!.style.perspective).toBe('1200px');

    const rotor = container.querySelector('.preserve-3d') as HTMLElement | null;
    expect(rotor).not.toBeNull();
    expect(rotor!.style.transformStyle).toBe('preserve-3d');
    expect(rotor!.className).not.toContain('transform-gpu');
    expect(rotor!.className).not.toContain('will-change-transform');

    const faces = Array.from(container.querySelectorAll('.backface-hidden')) as HTMLElement[];
    expect(faces).toHaveLength(2);

    const [frontFace, backFace] = faces;
    expect(frontFace.className).not.toContain('transform-gpu');
    expect(backFace.className).not.toContain('transform-gpu');
    expect(frontFace.style.backfaceVisibility).toBe('hidden');
    expect(backFace.style.backfaceVisibility).toBe('hidden');
    // Must stay at exact z=0 (no translateZ(1px) perspective scaling that blurs card text)
    expect(frontFace.style.transform).toBe('rotateY(0deg)');
    expect(backFace.style.transform).toBe('rotateY(180deg)');
    expect(frontFace.style.visibility).toBe('visible');
    expect(backFace.style.visibility).toBe('hidden');

    // Focusing the card (as happens after moving/dragging it) and pressing Space must call onFlip once and set defaultPrevented
    rotor!.focus();
    const spaceEvt = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    act(() => {
      rotor!.dispatchEvent(spaceEvt);
    });
    expect(spaceEvt.defaultPrevented).toBe(true);
    expect(flippedState).toBe(true);

    const cssSrc = fs.readFileSync(path.resolve(__dirname, '../../src/index.css'), 'utf8');
    expect(cssSrc).toContain('.preserve-3d .liquid-glass-card');
    expect(cssSrc).toContain('.preserve-3d .backface-hidden.liquid-glass-card');
    expect(cssSrc).toContain('backdrop-filter: none !important;');
  });
});
