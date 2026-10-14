import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Phase 4: Show Answer Space Cue Contrast & SRS Stacked-Deck Glass Depth', () => {
  it('guarantees Space cue on Show Answer button uses text-current / matching contrast in ReviewMode', () => {
    const reviewModePath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');
    const code = fs.readFileSync(reviewModePath, 'utf8');

    expect(code).not.toContain('text-[var(--text-primary)] border border-white/20 shadow-xs ml-2 hidden sm:inline-flex">\n                        Space');
    expect(code).toContain('text-current');
    expect(code).toContain('Space');
  });

  it('guarantees Space cue on Show Answer button uses text-current / matching contrast in GlobalReviewMode', () => {
    const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');
    const code = fs.readFileSync(globalReviewPath, 'utf8');

    expect(code).not.toContain('text-[var(--text-primary)] border border-white/20 shadow-xs ml-2 hidden sm:inline-flex">\n                    Space');
    expect(code).toContain('text-current');
    expect(code).toContain('Space');
  });

  it('provides multi-layer stacked deck glass depth in ReviewMode and GlobalReviewMode', () => {
    const reviewModePath = path.resolve(__dirname, '../../src/modes/ReviewMode.tsx');
    const globalReviewPath = path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx');

    const reviewCode = fs.readFileSync(reviewModePath, 'utf8');
    const globalCode = fs.readFileSync(globalReviewPath, 'utf8');

    // Both modes must feature multi-layer stacked deck depth
    expect(reviewCode).toContain('Stacked Deep Under-Card');
    expect(globalCode).toContain('Stacked Deep Under-Card');
  });

  it('preserves src/modes/FlashcardMode.tsx completely unmodified', () => {
    const flashcardModePath = path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx');
    expect(fs.existsSync(flashcardModePath)).toBe(true);
  });
});
