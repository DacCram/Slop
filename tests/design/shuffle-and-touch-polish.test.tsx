import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('User Requests Polish: Shuffle in all modes, Half-wipe flip fix, and Homepage CSV widget removal', () => {
  it('guarantees "+ Drop CSV to Add Deck" is removed from Homepage (DashboardHome) and LibraryView keeps an import entry point', () => {
    const dashboardHomeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/DashboardHome.tsx'),
      'utf8',
    );
    const libraryViewSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/LibraryView.tsx'),
      'utf8',
    );

    // DashboardHome must NOT have the "+ Drop CSV to Add Deck" card
    expect(dashboardHomeSrc).not.toContain('+ Drop CSV to Add Deck');
    expect(dashboardHomeSrc).not.toContain('Gemini Notebook CSV');

    // LibraryView keeps a CSV import entry point (header circle + empty state); drag-and-drop is app-wide
    expect(libraryViewSrc).toContain('Import CSV');
    expect(libraryViewSrc).toContain('Import a CSV');
  });

  it('guarantees half-wipe card flip logic is completely removed from ReviewMode and GlobalReviewMode', () => {
    const reviewModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'),
      'utf8',
    );
    const globalReviewModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx'),
      'utf8',
    );

    // Neither ReviewMode nor GlobalReviewMode should have the half-wipe flip check (Math.abs(info.offset.x) > 40)
    expect(reviewModeSrc).not.toContain('Math.abs(info.offset.x) > 40');
    expect(reviewModeSrc).not.toContain('info.offset.y < -50');
    expect(globalReviewModeSrc).not.toContain('Math.abs(info.offset.x) > 40');
    expect(globalReviewModeSrc).not.toContain('info.offset.y < -50');
  });

  it('guarantees all study and arcade game modes have a Shuffle option', () => {
    const reviewModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/ReviewMode.tsx'),
      'utf8',
    );
    const globalReviewModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/GlobalReviewMode.tsx'),
      'utf8',
    );
    const learnModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/LearnMode.tsx'),
      'utf8',
    );
    const testModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/TestMode.tsx'),
      'utf8',
    );
    const blocksModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/BlocksMode.tsx'),
      'utf8',
    );
    const crossyRoadModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/CrossyRoadMode.tsx'),
      'utf8',
    );
    const fallingModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/FallingMode.tsx'),
      'utf8',
    );
    const matchModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/MatchMode.tsx'),
      'utf8',
    );
    const flashcardModeSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modes/FlashcardMode.tsx'),
      'utf8',
    );
    const studyOptionsSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/components/StudyOptionsModal.tsx'),
      'utf8',
    );

    // 1. ReviewMode (SRS single deck)
    expect(reviewModeSrc).toContain('data-testid="review-shuffle-button"');
    expect(reviewModeSrc).toContain('toggleShuffle');

    // 2. GlobalReviewMode (SRS multi-deck)
    expect(globalReviewModeSrc).toContain('data-testid="global-review-shuffle-button"');
    expect(globalReviewModeSrc).toContain('toggleShuffle');

    // 3. LearnMode
    expect(learnModeSrc).toContain('data-testid="learn-shuffle-button"');
    expect(learnModeSrc).toContain('shuffleCards');

    // 4. TestMode
    expect(testModeSrc).toContain('data-testid="test-shuffle-toggle"');
    expect(testModeSrc).toContain('data-testid="test-reshuffle-button"');

    // 5. BlocksMode
    expect(blocksModeSrc).toContain('data-testid="blocks-shuffle-button"');
    expect(blocksModeSrc).toContain('isShuffled');

    // 6. CrossyRoadMode
    expect(crossyRoadModeSrc).toContain('data-testid="roadster-shuffle-toggle"');
    expect(crossyRoadModeSrc).toContain('isShuffled');

    // 7. FallingMode
    expect(fallingModeSrc).toContain('data-testid="falling-shuffle-toggle"');
    expect(fallingModeSrc).toContain('isShuffled');

    // 8. MatchMode
    expect(matchModeSrc).toContain('data-testid="match-shuffle-button"');
    expect(matchModeSrc).toContain('reshuffleRemainingTiles');

    // 9. FlashcardMode
    expect(flashcardModeSrc).toContain('label="Shuffle"');
    expect(flashcardModeSrc).toContain('toggleShuffle');

    // 10. StudyOptionsModal
    expect(studyOptionsSrc).toContain('Shuffle Order');
    expect(studyOptionsSrc).toContain('isShuffle');
  });
});
