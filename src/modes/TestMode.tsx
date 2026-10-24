import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Filter,
  History,
  RotateCcw,
  Shuffle,
  SkipForward,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { Confetti } from '../components/Confetti';
import { FormattedCardText } from '../components/FormattedCardText';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { useOptionalStore } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { isReviewDue } from '../lib/sm2';
import { srsToday } from '../lib/date';
import { getWeakSpotCards } from '../lib/features/weak';
import { readSetting } from '../lib/repo';
import { fetchGeminiExplanation, GEMINI_API_KEY_STORAGE } from '../lib/gemini';
import {
  buildDeterministicWhyExplanation,
  buildOneLineGeminiWhyPrompt,
  sanitizeExplanationText,
} from '../lib/test/explanations';
import {
  calculateExamScores,
  getQuestionSections,
  loadTestHistory,
  NEGATIVE_MARKING_OPTIONS,
  orderQuestionsBySection,
  resolveActiveSectionState,
  saveTestAttempt,
  SECTION_TIMING_OPTIONS,
  type ExamSectionType,
  type NegativeMarkingPenalty,
  type SavedTestAttempt,
  type SectionTimingMinutes,
} from '../lib/test/examRealism';
import {
  buildMultipleChoiceOptions,
  buildTrueFalseQuestion,
  checkWrittenAnswer,
  resolvePromptAndAnswer,
  type PromptDirection,
} from '../lib/studyQuestions';
import { cx, shuffle } from '../lib/util';

export type TestScope = 'all' | 'due' | 'weak' | 'starred';
export type TestFormat = 'exam' | 'instant';
export type TestQuestionType = 'mc' | 'tf' | 'matching' | 'written';

export interface MatchingSubItem {
  cardId: string;
  promptText: string;
  correctAnswer: string;
}

export interface TestQuestion {
  id: string;
  type: TestQuestionType;
  card: SRSCard;
  marks?: number;
  promptLabel: string;
  answerLabel: string;
  promptText: string;
  expectedAnswer: string;
  // Multiple Choice
  mcOptions?: string[];
  mcCorrectIndex?: number;
  // True / False
  tfDisplayedAnswer?: string;
  tfIsTrue?: boolean;
  // Matching block (groups 2 to 5 cards into a matching matrix question)
  matchingItems?: MatchingSubItem[];
  matchingShuffledAnswers?: string[];
}

export interface TestQuestionResponse {
  answered: boolean;
  skipped?: boolean;
  userAnswer: string;
  /** For matching questions: cardId -> chosenAnswer */
  matchingAnswers?: Record<string, string>;
  isCorrect: boolean;
  earnedMarks?: number;
  overridden?: boolean;
  instantChecked?: boolean;
}

export interface TestModeProps {
  deck: Deck;
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onSelectSource?: (sourceId: string) => void;
  onPracticeMissedInLearn?: (missedCardIds: string[]) => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
}

export function TestMode({
  deck,
  onExit,
  onSwitchMode,
  onSelectSource,
  onPracticeMissedInLearn,
  onSyncSrs,
}: TestModeProps) {
  const optionalStore = useOptionalStore();
  const allVisibleCards = useMemo(
    () => deck.cards.filter((c) => !c.hidden),
    [deck.cards],
  );

  // Configuration state
  const [phase, setPhase] = useState<'config' | 'taking' | 'report'>('config');
  const [scope, setScope] = useState<TestScope>('all');
  const [customSubsetIds, setCustomSubsetIds] = useState<string[] | null>(null);
  const [questionCount, setQuestionCount] = useState<number>(() =>
    Math.min(20, Math.max(1, allVisibleCards.length)),
  );
  const [enableMc, setEnableMc] = useState(true);
  const [enableTf, setEnableTf] = useState(true);
  const [enableMatching, setEnableMatching] = useState(true);
  const [enableWritten, setEnableWritten] = useState(true);
  const [direction, setDirection] = useState<PromptDirection>('smart');
  const [testFormat, setTestFormat] = useState<TestFormat>('exam');
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(0);
  const [sectionTimeLimitMinutes, setSectionTimeLimitMinutes] = useState<SectionTimingMinutes>(0);
  const [negativeMarkingPenalty, setNegativeMarkingPenalty] = useState<NegativeMarkingPenalty>(0);
  const [passThreshold, setPassThreshold] = useState<number>(70);

  // Active test state
  const [questions, setQuestions] = useState<TestQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [responses, setResponses] = useState<Record<string, TestQuestionResponse>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [activeMatchingPromptId, setActiveMatchingPromptId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [sectionElapsedByType, setSectionElapsedByType] = useState<
    Partial<Record<ExamSectionType, number>>
  >({});
  const [lockedSections, setLockedSections] = useState<Partial<Record<ExamSectionType, boolean>>>({});
  const [reviewFilter, setReviewFilter] = useState<'all' | 'incorrect' | 'flagged'>('all');
  const [explainCard, setExplainCard] = useState<SRSCard | null>(null);
  const [aiWhyByQuestionId, setAiWhyByQuestionId] = useState<Record<string, string>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyScope, setHistoryScope] = useState<'deck' | 'all'>('deck');
  const [testHistory, setTestHistory] = useState<SavedTestAttempt[]>(() => loadTestHistory());
  const [selectedHistoryAttemptId, setSelectedHistoryAttemptId] = useState<string | null>(null);
  const scoreHeaderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (phase === 'report' && scoreHeaderRef.current) {
      if (typeof scoreHeaderRef.current.scrollIntoView === 'function') {
        scoreHeaderRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [phase]);

  const today = useMemo(() => srsToday(), []);

  const scopedPools = useMemo(() => {
    const due = allVisibleCards.filter(
      (c) => c.state === 'new' || c.state === 'learning' || isReviewDue(c, today),
    );
    const weak = getWeakSpotCards(allVisibleCards);
    const starred = allVisibleCards.filter((c) => c.starred);
    return {
      all: allVisibleCards,
      due: due.length > 0 ? due : allVisibleCards,
      weak: weak.length > 0 ? weak : allVisibleCards,
      starred: starred.length > 0 ? starred : allVisibleCards,
      counts: {
        all: allVisibleCards.length,
        due: due.length,
        weak: weak.length,
        starred: starred.length,
      },
    };
  }, [allVisibleCards, today]);

  const effectivePool = useMemo(() => {
    if (customSubsetIds && customSubsetIds.length > 0) {
      const idSet = new Set(customSubsetIds);
      const sub = allVisibleCards.filter((c) => idSet.has(c.id));
      if (sub.length > 0) return sub;
    }
    return scopedPools[scope];
  }, [allVisibleCards, customSubsetIds, scope, scopedPools]);

  // Keep questionCount clamped when effectivePool changes
  useEffect(() => {
    setQuestionCount((prev) => Math.min(Math.max(1, prev), Math.max(1, effectivePool.length)));
  }, [effectivePool.length]);

  const buildTestQuestions = useCallback(
    (cardsToUse: SRSCard[], maxCount: number): TestQuestion[] => {
      const pool = shuffleQuestions ? shuffle([...cardsToUse]) : [...cardsToUse];
      const enabledTypes: TestQuestionType[] = [];
      if (enableMc) enabledTypes.push('mc');
      if (enableTf) enabledTypes.push('tf');
      if (enableMatching && pool.length >= 3) enabledTypes.push('matching');
      if (enableWritten) enabledTypes.push('written');
      if (enabledTypes.length === 0) enabledTypes.push('mc');

      const generated: TestQuestion[] = [];
      let cardCursor = 0;

      // If matching is enabled and we have at least 4 cards, group up to 4 cards into a matching matrix question
      if (enabledTypes.includes('matching') && pool.length >= 4) {
        const matchSlice = pool.slice(0, Math.min(4, pool.length));
        cardCursor = matchSlice.length;
        const items: MatchingSubItem[] = matchSlice.map((c) => {
          const res = resolvePromptAndAnswer(c, direction, true);
          return {
            cardId: c.id,
            promptText: res.promptText,
            correctAnswer: res.answerText,
          };
        });
        const shuffledAnswers = shuffle(items.map((it) => it.correctAnswer));
        generated.push({
          id: `q-matching-0`,
          type: 'matching',
          card: matchSlice[0],
          marks: items.length,
          promptLabel: 'Term / Question',
          answerLabel: 'Matching Definition / Answer',
          promptText: 'Match each accounting term or question to its corresponding answer.',
          expectedAnswer: items.map((i) => `${i.promptText} -> ${i.correctAnswer}`).join(' | '),
          matchingItems: items,
          matchingShuffledAnswers: shuffledAnswers,
        });
      }

      const singleTypes = enabledTypes.filter((t) => t !== 'matching');
      const fallbackTypes: TestQuestionType[] = singleTypes.length > 0 ? singleTypes : ['mc'];

      while (cardCursor < pool.length && generated.length < maxCount) {
        const card = pool[cardCursor];
        const i = cardCursor;
        cardCursor++;
        let qType = fallbackTypes[i % fallbackTypes.length];
        const res = resolvePromptAndAnswer(card, direction, qType === 'written');

        // Smart Accounting Adaptation: if answer is > 60 chars and Written was chosen, adapt to MC if enabled
        if (qType === 'written' && res.answerText.length > 60 && enableMc) {
          qType = 'mc';
        }

        if (qType === 'mc') {
          const mc = buildMultipleChoiceOptions(
            card,
            allVisibleCards.length >= 4 ? allVisibleCards : pool,
            res.answerSide,
            i + 101,
          );
          generated.push({
            id: `q-${card.id}-${i}`,
            type: 'mc',
            card,
            marks: 1,
            promptLabel: res.promptLabel,
            answerLabel: res.answerLabel,
            promptText: res.promptText,
            expectedAnswer: mc.correctText,
            mcOptions: mc.options,
            mcCorrectIndex: mc.correctIndex,
          });
        } else if (qType === 'tf') {
          const tf = buildTrueFalseQuestion(
            card,
            allVisibleCards.length >= 2 ? allVisibleCards : pool,
            res.answerSide,
            i + 202,
          );
          generated.push({
            id: `q-${card.id}-${i}`,
            type: 'tf',
            card,
            marks: 1,
            promptLabel: res.promptLabel,
            answerLabel: res.answerLabel,
            promptText: res.promptText,
            expectedAnswer: tf.correctText,
            tfDisplayedAnswer: tf.displayedAnswer,
            tfIsTrue: tf.isTrue,
          });
        } else {
          generated.push({
            id: `q-${card.id}-${i}`,
            type: 'written',
            card,
            marks: 1,
            promptLabel: res.promptLabel,
            answerLabel: res.answerLabel,
            promptText: res.promptText,
            expectedAnswer: res.answerText,
          });
        }
      }

      return generated;
    },
    [allVisibleCards, direction, enableMatching, enableMc, enableTf, enableWritten, shuffleQuestions],
  );

  const handleReshuffle = useCallback(() => {
    if (phase !== 'taking') return;
    const rawFresh = buildTestQuestions(effectivePool, questionCount);
    const fresh = sectionTimeLimitMinutes > 0 ? orderQuestionsBySection(rawFresh) : rawFresh;
    setQuestions(fresh);
    setCurrentIdx(0);
    setResponses({});
    setFlagged({});
    setSectionElapsedByType({});
    setLockedSections({});
    setActiveMatchingPromptId(fresh[0]?.matchingItems?.[0]?.cardId ?? null);
  }, [buildTestQuestions, effectivePool, questionCount, phase, sectionTimeLimitMinutes]);

  const startTest = useCallback(
    (overrideCards?: SRSCard[]) => {
      const poolToUse = overrideCards ?? effectivePool;
      const count = overrideCards ? overrideCards.length : questionCount;
      const rawBuilt = buildTestQuestions(poolToUse, count);
      const built = sectionTimeLimitMinutes > 0 ? orderQuestionsBySection(rawBuilt) : rawBuilt;
      setQuestions(built);
      setCurrentIdx(0);
      setResponses({});
      setFlagged({});
      setSectionElapsedByType({});
      setLockedSections({});
      setActiveMatchingPromptId(built[0]?.matchingItems?.[0]?.cardId ?? null);
      setStartedAt(Date.now());
      setElapsedSec(0);
      setReviewFilter('all');
      setPhase('taking');
    },
    [buildTestQuestions, effectivePool, questionCount, sectionTimeLimitMinutes],
  );

  const currentQuestion = questions[currentIdx] ?? null;

  const questionSections = useMemo(() => getQuestionSections(questions), [questions]);

  const activeSectionElapsedSec = currentQuestion
    ? (sectionElapsedByType[currentQuestion.type] ?? 0)
    : 0;

  const activeSectionState = useMemo(
    () =>
      resolveActiveSectionState(
        questionSections,
        currentIdx,
        activeSectionElapsedSec,
        sectionTimeLimitMinutes,
        lockedSections,
      ),
    [questionSections, currentIdx, activeSectionElapsedSec, sectionTimeLimitMinutes, lockedSections],
  );

  const totalCardsCovered = useMemo(() => {
    return questions.reduce((sum, q) => sum + (q.matchingItems ? q.matchingItems.length : 1), 0);
  }, [questions]);

  const gradeQuestionResponse = useCallback(
    (q: TestQuestion, draft: Partial<TestQuestionResponse>): TestQuestionResponse => {
      const qMarks = q.marks ?? 1;
      if (q.type === 'mc') {
        const userAns = draft.userAnswer ?? '';
        const isCorrect = userAns === q.expectedAnswer;
        return {
          answered: Boolean(userAns),
          userAnswer: userAns,
          isCorrect,
          earnedMarks: isCorrect ? qMarks : 0,
          instantChecked: testFormat === 'instant',
        };
      }
      if (q.type === 'tf') {
        const userAns = draft.userAnswer ?? '';
        const expectedBoolStr = q.tfIsTrue ? 'True' : 'False';
        const isCorrect = userAns === expectedBoolStr;
        return {
          answered: Boolean(userAns),
          userAnswer: userAns,
          isCorrect,
          earnedMarks: isCorrect ? qMarks : 0,
          instantChecked: testFormat === 'instant',
        };
      }
      if (q.type === 'matching' && q.matchingItems) {
        const map = draft.matchingAnswers ?? {};
        let correctPairs = 0;
        for (const it of q.matchingItems) {
          if (map[it.cardId] === it.correctAnswer) {
            correctPairs++;
          }
        }
        const allPaired = q.matchingItems.every((it) => Boolean(map[it.cardId]));
        const allRight = correctPairs === q.matchingItems.length;
        const summary = q.matchingItems
          .map((it) => `${it.promptText} -> ${map[it.cardId] ?? '(Unmatched)'}`)
          .join(' | ');
        return {
          answered: allPaired,
          userAnswer: summary,
          matchingAnswers: map,
          isCorrect: allRight,
          earnedMarks: correctPairs,
          instantChecked: testFormat === 'instant' && allPaired,
        };
      }
      // Written
      const userAns = draft.userAnswer ?? '';
      const check = checkWrittenAnswer(userAns, q.expectedAnswer);
      return {
        answered: Boolean(userAns.trim()),
        userAnswer: userAns,
        isCorrect: check.correct,
        earnedMarks: check.correct ? qMarks : 0,
        instantChecked: testFormat === 'instant',
      };
    },
    [testFormat],
  );

  const handleSelectOption = useCallback(
    (q: TestQuestion, answer: string) => {
      const graded = gradeQuestionResponse(q, { userAnswer: answer });
      setResponses((prev) => ({ ...prev, [q.id]: graded }));
    },
    [gradeQuestionResponse],
  );

  const handleSkipQuestion = useCallback(
    (q: TestQuestion) => {
      setResponses((prev) => ({
        ...prev,
        [q.id]: {
          answered: false,
          skipped: true,
          userAnswer: '',
          isCorrect: false,
          earnedMarks: 0,
        },
      }));
      if (currentIdx < questions.length - 1) {
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      }
    },
    [currentIdx, questions.length],
  );



  const handleSubmitTest = useCallback(() => {
    // Finalize grading for all questions
    const finalized: Record<string, TestQuestionResponse> = {};
    const rawMissedCardIds: string[] = [];

    for (const q of questions) {
      const existing = responses[q.id];
      if (existing?.skipped) {
        finalized[q.id] = {
          answered: false,
          skipped: true,
          userAnswer: '',
          isCorrect: false,
          earnedMarks: 0,
        };
      } else if (existing) {
        const graded = gradeQuestionResponse(q, existing);
        finalized[q.id] = {
          ...graded,
          isCorrect: existing.overridden ? true : graded.isCorrect,
          overridden: existing.overridden,
          earnedMarks: existing.overridden
            ? (q.marks ?? (q.matchingItems ? q.matchingItems.length : 1))
            : graded.earnedMarks,
        };
      } else {
        finalized[q.id] = {
          answered: false,
          userAnswer: '',
          isCorrect: false,
          earnedMarks: 0,
        };
      }

      if (q.type === 'matching' && q.matchingItems) {
        if (!finalized[q.id].overridden) {
          for (const sub of q.matchingItems) {
            const userChoice = finalized[q.id].matchingAnswers?.[sub.cardId];
            if (!userChoice || userChoice !== sub.correctAnswer) {
              rawMissedCardIds.push(sub.cardId);
            }
          }
        }
      } else {
        if (!finalized[q.id].isCorrect) {
          rawMissedCardIds.push(q.card.id);
        }
      }
    }

    const finalElapsedSec = Math.max(elapsedSec, Math.floor((Date.now() - startedAt) / 1000));
    const missedCardIds = Array.from(new Set(rawMissedCardIds));
    setResponses(finalized);
    setElapsedSec(finalElapsedSec);
    setPhase('report');

    // Persist attempt in recall.test.history (Item 17)
    if (questions.length > 0) {
      const scores = calculateExamScores(questions, finalized, negativeMarkingPenalty);
      const correctCount = questions.filter((q) => Boolean(finalized[q.id]?.isCorrect)).length;
      const passed = scores.rawPct >= passThreshold;
      const gradeLabel =
        scores.rawPct >= 85
          ? 'Distinction'
          : scores.rawPct >= 70
            ? 'Merit'
            : scores.rawPct >= 50
              ? 'Pass'
              : 'Needs Review';

      const savedAttempt: SavedTestAttempt = {
        id: `test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        deckId: deck.id,
        deckName: deck.name,
        completedAt: Date.now(),
        elapsedSec: finalElapsedSec,
        questionCount: questions.length,
        correctCount,
        skippedCount: scores.skippedCount,
        totalMarks: scores.totalMarks,
        rawMarks: scores.rawMarks,
        rawPct: scores.rawPct,
        netMarks: scores.netMarks,
        netPct: scores.netPct,
        negativeMarkingPenalty,
        sectionTimeLimitMinutes,
        passed,
        gradeLabel,
        questions: questions.map((q) => {
          const r = finalized[q.id];
          const isCorrect = Boolean(r?.isCorrect);
          const qMarks = q.marks ?? (q.matchingItems ? q.matchingItems.length : 1);
          return {
            id: q.id,
            type: q.type,
            promptText: q.promptText,
            expectedAnswer: q.expectedAnswer,
            userAnswer: r?.skipped ? '(Skipped - 0 pts)' : (r?.userAnswer || '(Unanswered)'),
            skipped: Boolean(r?.skipped),
            isCorrect,
            earnedMarks: r?.earnedMarks ?? (isCorrect ? qMarks : 0),
            totalMarks: qMarks,
            whyExplanation: buildDeterministicWhyExplanation({
              type: q.type,
              promptText: q.promptText,
              expectedAnswer: q.expectedAnswer,
              userAnswer: r?.userAnswer,
              isCorrect,
              tfDisplayedAnswer: q.tfDisplayedAnswer,
              tfIsTrue: q.tfIsTrue,
              matchingItems: q.matchingItems,
              matchingAnswers: r?.matchingAnswers,
            }),
          };
        }),
      };
      const updatedHistory = saveTestAttempt(savedAttempt);
      setTestHistory(updatedHistory);
      setSelectedHistoryAttemptId(savedAttempt.id);
    }

    // Feed genuinely missed cards into Weak Spots backend
    if (missedCardIds.length > 0) {
      optionalStore?.recordCardMisses(missedCardIds, 'test');
    }

    if (onSyncSrs) {
      let unansweredCount = 0;
      for (const q of questions) {
        if (q.type === 'matching' && q.matchingItems) {
          for (const sub of q.matchingItems) {
            const userChoice = finalized[q.id]?.matchingAnswers?.[sub.cardId];
            if (userChoice !== undefined && userChoice !== '') {
              const isSubCorrect =
                userChoice === sub.correctAnswer || Boolean(finalized[q.id]?.overridden);
              onSyncSrs(sub.cardId, isSubCorrect ? 3 : 1);
            } else {
              unansweredCount += 1;
            }
          }
        } else {
          const res = finalized[q.id];
          if (res?.answered) {
            onSyncSrs(q.card.id, res.isCorrect ? 3 : 1);
          } else {
            unansweredCount += 1;
          }
        }
      }
      if (unansweredCount > 0) {
        optionalStore?.recordCardsCovered(unansweredCount);
      }
    } else if (questions.length > 0) {
      optionalStore?.recordCardsCovered(questions.length);
    }
  }, [
    deck.id,
    deck.name,
    elapsedSec,
    gradeQuestionResponse,
    negativeMarkingPenalty,
    onSyncSrs,
    optionalStore,
    passThreshold,
    questions,
    responses,
    sectionTimeLimitMinutes,
    startedAt,
  ]);

  

  const handleOverrideQuestion = useCallback(
    (questionId: string) => {
      const q = questions.find((item) => item.id === questionId);
      if (!q) return;
      const fullMarks = q.marks ?? (q.matchingItems ? q.matchingItems.length : 1);
      setResponses((prev) => {
        const existing = prev[questionId] ?? {
          answered: true,
          userAnswer: '(Overridden as correct)',
          isCorrect: true,
        };
        return {
          ...prev,
          [questionId]: {
            ...existing,
            isCorrect: true,
            overridden: true,
            earnedMarks: fullMarks,
          },
        };
      });

      if (onSyncSrs) {
        if (q.type === 'matching' && q.matchingItems) {
          for (const sub of q.matchingItems) {
            onSyncSrs(sub.cardId, 3);
          }
        } else {
          onSyncSrs(q.card.id, 3);
        }
      }
    },
    [onSyncSrs, questions],
  );

  // Live timer while taking test with auto-submit when time limit expires and per-section auto-advance
  useEffect(() => {
    if (phase !== 'taking') return;
    const interval = setInterval(() => {
      const now = Date.now();
      const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
      setElapsedSec(elapsed);

      if (timeLimitMinutes > 0 && elapsed >= timeLimitMinutes * 60) {
        clearInterval(interval);
        handleSubmitTest();
        return;
      }

      if (sectionTimeLimitMinutes > 0 && currentQuestion) {
        const activeType = currentQuestion.type;
        setSectionElapsedByType((prev) => {
          const nextSec = (prev[activeType] ?? 0) + 1;
          const limitSec = sectionTimeLimitMinutes * 60;
          if (nextSec >= limitSec) {
            setLockedSections((lockedPrev) => ({ ...lockedPrev, [activeType]: true }));
            const nextState = resolveActiveSectionState(
              questionSections,
              currentIdx,
              nextSec,
              sectionTimeLimitMinutes,
              lockedSections,
            );
            if (nextState.nextSectionStartIndex !== null) {
              setCurrentIdx(nextState.nextSectionStartIndex);
            } else {
              handleSubmitTest();
            }
          }
          return { ...prev, [activeType]: nextSec };
        });
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [
    currentIdx,
    currentQuestion,
    handleSubmitTest,
    lockedSections,
    phase,
    questionSections,
    sectionTimeLimitMinutes,
    startedAt,
    timeLimitMinutes,
  ]);

  // Keyboard shortcuts during test taking
  useEffect(() => {
    if (phase !== 'taking' || !currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (inInput) return;

      if (currentQuestion.type === 'mc' && currentQuestion.mcOptions) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          const opt = currentQuestion.mcOptions[idx];
          if (opt !== undefined) {
            e.preventDefault();
            handleSelectOption(currentQuestion, opt);
          }
        }
      } else if (currentQuestion.type === 'tf') {
        if (e.key === '1' || e.key.toLowerCase() === 't') {
          e.preventDefault();
          handleSelectOption(currentQuestion, 'True');
        } else if (e.key === '2' || e.key.toLowerCase() === 'f') {
          e.preventDefault();
          handleSelectOption(currentQuestion, 'False');
        }
      }

      if (e.key === 'Enter' && currentIdx < questions.length - 1) {
        e.preventDefault();
        setCurrentIdx((i) => i + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentIdx, currentQuestion, handleSelectOption, phase, questions.length]);

  const reportStats = useMemo(() => {
    const total = questions.length;
    const examScores = calculateExamScores(questions, responses, negativeMarkingPenalty);
    if (total === 0) {
      return {
        total: 0,
        correct: 0,
        totalMarks: 0,
        earnedMarks: 0,
        pct: 0,
        passed: false,
        gradeLabel: 'N/A',
        examScores,
        byType: {} as Record<
          TestQuestionType,
          { total: number; correct: number; totalMarks: number; earnedMarks: number }
        >,
        missedCards: [] as SRSCard[],
      };
    }

    let correct = 0;
    let totalMarks = 0;
    let earnedMarks = 0;
    const byType: Record<
      TestQuestionType,
      { total: number; correct: number; totalMarks: number; earnedMarks: number }
    > = {
      mc: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
      tf: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
      matching: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
      written: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
    };
    const missedMap = new Map<string, SRSCard>();

    for (const q of questions) {
      const r = responses[q.id];
      const qMarks = q.marks ?? (q.type === 'matching' ? (q.matchingItems?.length || 4) : 1);
      totalMarks += qMarks;
      byType[q.type].total += 1;
      byType[q.type].totalMarks += qMarks;

      let qEarned = 0;
      if (r?.overridden) {
        qEarned = qMarks;
      } else if (r?.earnedMarks !== undefined) {
        qEarned = r.earnedMarks;
      } else if (r?.isCorrect) {
        qEarned = qMarks;
      }
      earnedMarks += qEarned;
      byType[q.type].earnedMarks += qEarned;

      const isRight = Boolean(r?.isCorrect);
      if (isRight) {
        correct += 1;
        byType[q.type].correct += 1;
      } else {
        if (q.type === 'matching' && q.matchingItems) {
          for (const sub of q.matchingItems) {
            if (r?.matchingAnswers?.[sub.cardId] !== sub.correctAnswer) {
              const found = allVisibleCards.find((c) => c.id === sub.cardId);
              if (found) missedMap.set(found.id, found);
            }
          }
        } else {
          missedMap.set(q.card.id, q.card);
        }
      }
    }

    const pct = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const passed = pct >= passThreshold;
    const gradeLabel =
      pct >= 85
        ? 'Distinction'
        : pct >= 70
          ? 'Merit'
          : pct >= 50
            ? 'Pass'
            : 'Needs Review';

    return {
      total,
      correct,
      totalMarks,
      earnedMarks,
      pct,
      passed,
      gradeLabel,
      examScores,
      byType,
      missedCards: Array.from(missedMap.values()),
    };
  }, [allVisibleCards, negativeMarkingPenalty, passThreshold, questions, responses]);

  const formatMmSs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  if (allVisibleCards.length === 0) {
    return (
      <div className="relative w-full h-full max-h-dvh overflow-y-auto flex flex-col p-3 sm:p-6 lg:p-8">
        <div className="mx-auto my-auto max-w-2xl py-12 text-center">
          <div className="glass-panel rounded-3xl p-8">
            <p className="text-base font-medium text-[var(--text-primary)]">
              No cards available for Test Mode in this set.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden flex flex-col bg-[var(--bg-base)] box-border">
      <header
        className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-3 sm:px-6 py-2 flex items-center justify-between gap-2 bg-[var(--surface-card)]/80 backdrop-blur-md z-50 box-border min-h-[44px] sm:min-h-[52px]"
        style={{
          paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)',
          paddingBottom: '0.5rem',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="group inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
              <span>Exit</span>
            </button>
          )}
          <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate max-w-[140px] sm:max-w-xs">
            {deck.name}
          </span>
        </div>

        {onSwitchMode && (
          <div className="flex items-center justify-center min-w-0 overflow-x-auto no-scrollbar">
            <StudyModeSwitcher
              currentMode="test"
              onSelectMode={onSwitchMode}
              compact
              includeAllGames
            />
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-3 pt-3 pb-10 sm:px-6 lg:px-8 flex flex-col justify-start md:justify-center">
        <div className="study-stage-aurora mx-auto md:my-auto flex w-full max-w-4xl flex-col gap-4 pb-10">
      {phase === 'config' && (
        <div
          data-testid="test-config-screen"
          className="glass-panel relative z-40 !overflow-visible rounded-3xl p-6 sm:p-8"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-indigo-300 uppercase">
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Customizable Practice Exam
                </span>
                {onSelectSource && (
                  <StudySourceSelector
                    currentDeckId={deck.id}
                    currentDeckName={deck.name}
                    onSelectSource={onSelectSource}
                  />
                )}
              </div>
              <h2 className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">
                Configure Your Test · {deck.name}
              </h2>
            </div>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Exit Test Mode"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Left Column: Question Count & Card Scope */}
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Question Count
                  </label>
                  <span className="text-xs font-bold text-indigo-300 tabular-nums">
                    {questionCount} questions · {effectivePool.length} cards available
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[10, 20, 30, effectivePool.length].map((preset, idx) => {
                    const clamped = Math.min(preset, effectivePool.length);
                    const isMax = idx === 3;
                    return (
                      <button
                        key={`${preset}-${idx}`}
                        type="button"
                        onClick={() => setQuestionCount(clamped)}
                        data-testid={isMax ? 'test-count-max' : `test-count-${preset}`}
                        className={cx(
                          'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all',
                          questionCount === clamped
                            ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {isMax ? `Max (${effectivePool.length})` : preset}
                      </button>
                    );
                  })}
                  <input
                    type="number"
                    min={1}
                    max={effectivePool.length}
                    value={questionCount}
                    data-testid="test-count-input"
                    onChange={(e) =>
                      setQuestionCount(
                        Math.min(
                          effectivePool.length,
                          Math.max(1, Number(e.target.value) || 1),
                        ),
                      )
                    }
                    className="w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1.5 text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums"
                  />
                </div>
                {enableMatching && effectivePool.length >= 4 && (
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    Matching matrix groups 4 cards into 1 question.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Card Scope
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'all', label: 'All Cards', count: scopedPools.counts.all },
                      { id: 'due', label: 'Due & Learning', count: scopedPools.counts.due },
                      { id: 'weak', label: 'Weak Spots', count: scopedPools.counts.weak },
                      { id: 'starred', label: 'Starred Only', count: scopedPools.counts.starred },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setCustomSubsetIds(null);
                        setScope(item.id);
                      }}
                      data-testid={`test-scope-${item.id}`}
                      className={cx(
                        'flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all',
                        scope === item.id && !customSubsetIds
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <span>{item.label}</span>
                      <span className="rounded-md bg-black/20 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                        {item.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Test Format
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTestFormat('exam')}
                    data-testid="test-format-exam"
                    className={cx(
                      'rounded-xl border p-3 text-left transition-all',
                      testFormat === 'exam'
                        ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                    )}
                  >
                    <div className="text-xs font-bold">Exam Mode</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Answer all & submit at the end
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTestFormat('instant')}
                    data-testid="test-format-instant"
                    className={cx(
                      'rounded-xl border p-3 text-left transition-all',
                      testFormat === 'instant'
                        ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                    )}
                  >
                    <div className="text-xs font-bold">Instant Check</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Check each answer immediately
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Time Limit (Optional)
                  </label>
                  <span className="text-xs font-mono text-[var(--text-muted)]">
                    {timeLimitMinutes > 0 ? `${timeLimitMinutes} min limit` : 'No limit'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { m: 0, label: 'Off' },
                    { m: 5, label: '5m' },
                    { m: 10, label: '10m' },
                    { m: 15, label: '15m' },
                    { m: 30, label: '30m' },
                    { m: 60, label: '60m' },
                  ].map((preset) => (
                    <button
                      key={preset.m}
                      type="button"
                      onClick={() => setTimeLimitMinutes(preset.m)}
                      data-testid={`test-timelimit-${preset.m}`}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                        timeLimitMinutes === preset.m
                          ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Pass Threshold
                  </label>
                  <span className="text-xs font-mono text-emerald-400">
                    {passThreshold}% required
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[50, 60, 70, 80, 90].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPassThreshold(t)}
                      data-testid={`test-pass-threshold-${t}`}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                        passThreshold === t
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {t}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Question Types & Prompt Direction */}
            <div className="space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Question Types
                </label>
                <div className="space-y-2">
                  {[
                    {
                      id: 'mc',
                      label: 'Multiple Choice (4 Options)',
                      checked: enableMc,
                      set: setEnableMc,
                    },
                    {
                      id: 'tf',
                      label: 'True / False',
                      checked: enableTf,
                      set: setEnableTf,
                    },
                    {
                      id: 'matching',
                      label: 'Matching Matrix (Pairs of Terms & Definitions)',
                      checked: enableMatching,
                      set: setEnableMatching,
                    },
                    {
                      id: 'written',
                      label: 'Written / Short Answer (Smart Fuzzy Grading)',
                      checked: enableWritten,
                      set: setEnableWritten,
                    },
                  ].map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        data-testid={`test-toggle-${item.id}`}
                        onChange={(e) => item.set(e.target.checked)}
                        className="h-4 w-4 accent-indigo-500"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Prompt Direction
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'smart', label: 'Smart Auto' },
                      { id: 'term', label: 'Question -> Answer' },
                      { id: 'definition', label: 'Answer -> Question' },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDirection(d.id)}
                      className={cx(
                        'rounded-xl border px-2.5 py-2 text-xs font-medium transition-all',
                        direction === d.id
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Question Order
                </label>
                <button
                  type="button"
                  onClick={() => setShuffleQuestions((v) => !v)}
                  data-testid="test-shuffle-toggle"
                  className={cx(
                    'flex w-full cursor-pointer items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3.5 py-2.5 text-xs font-medium transition-all',
                    shuffleQuestions
                      ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Shuffle className="h-4 w-4" />
                    Shuffle Question Order
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider font-mono">
                    {shuffleQuestions ? 'On' : 'Off'}
                  </span>
                </button>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Per-Section Timing (Exam Realism)
                  </label>
                  <span className="text-xs font-mono text-[var(--text-muted)]">
                    {sectionTimeLimitMinutes > 0
                      ? `${sectionTimeLimitMinutes}m / section`
                      : 'Off'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {SECTION_TIMING_OPTIONS.map((opt) => (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() => setSectionTimeLimitMinutes(opt.minutes)}
                      data-testid={`test-section-time-${opt.minutes}`}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                        sectionTimeLimitMinutes === opt.minutes
                          ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Negative Marking (Wrong Penalty)
                  </label>
                  <span className="text-xs font-mono text-amber-300">
                    {negativeMarkingPenalty > 0
                      ? `-${negativeMarkingPenalty} marks · Skip = 0`
                      : 'No penalty'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {NEGATIVE_MARKING_OPTIONS.map((opt) => (
                    <button
                      key={opt.penalty}
                      type="button"
                      onClick={() => setNegativeMarkingPenalty(opt.penalty)}
                      data-testid={`test-negmark-${opt.penalty}`}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                        negativeMarkingPenalty === opt.penalty
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-5">
            <button
              type="button"
              onClick={() => {
                setTestHistory(loadTestHistory());
                setHistoryOpen(true);
              }}
              data-testid="test-open-history"
              className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <History className="h-4 w-4 text-indigo-400" />
              <span>Test History ({testHistory.length})</span>
            </button>
            <button
              type="button"
              onClick={() => startTest()}
              data-testid="test-start-button"
              className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
            >
              Start Practice Test
              <ArrowRight className="h-4 w-4 text-[#0a0c10]" />
            </button>
          </div>
        </div>
      )}

      {phase === 'taking' && currentQuestion && (
        <>
          {/* Exam Header & Question Navigator Bar */}
          <div className="glass-panel relative z-40 !overflow-visible rounded-2xl px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setPhase('config')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  title="Back to Test Setup"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  Question {currentIdx + 1} of {questions.length}
                </span>
                {totalCardsCovered > questions.length ? (
                  <span
                    data-testid="test-cards-covered-note"
                    className="text-[10px] text-[var(--text-muted)] hidden sm:inline"
                    title={`Matching merges cards; ${totalCardsCovered} total cards are covered by these ${questions.length} questions`}
                  >
                    (covers {totalCardsCovered} cards)
                  </span>
                ) : questions.length < questionCount ? (
                  <span
                    data-testid="test-cap-explanation"
                    className="text-[10px] text-[var(--text-muted)] hidden sm:inline"
                    title="Matching groups 4 cards into 1 question"
                  >
                    (capped: matching grouped 4 cards into 1 question)
                  </span>
                ) : null}
                <span
                  data-testid="test-timer"
                  className={cx(
                    'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums transition-colors',
                    timeLimitMinutes > 0 && Math.max(0, timeLimitMinutes * 60 - elapsedSec) <= 60
                      ? 'bg-rose-500/20 text-rose-300 font-bold border border-rose-500/40 animate-pulse'
                      : 'bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                  )}
                >
                  <Clock className="h-3.5 w-3.5 text-indigo-400" />
                  {timeLimitMinutes > 0
                    ? `${formatMmSs(Math.max(0, timeLimitMinutes * 60 - elapsedSec))} left`
                    : formatMmSs(elapsedSec)}
                </span>
                {sectionTimeLimitMinutes > 0 && activeSectionState.activeSection && (
                  <span
                    data-testid="test-section-timer"
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums',
                      activeSectionState.remainingSec <= 30
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 animate-pulse'
                        : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
                    )}
                  >
                    <span>
                      Section: {activeSectionState.activeSection.label} ·{' '}
                      {formatMmSs(activeSectionState.remainingSec)} left
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReshuffle}
                  data-testid="test-reshuffle-button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 sm:px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Reshuffle Question Order"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFlagged((prev) => ({
                      ...prev,
                      [currentQuestion.id]: !prev[currentQuestion.id],
                    }))
                  }
                  data-testid="test-flag-button"
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all',
                    flagged[currentQuestion.id]
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Bookmark
                    className="h-3.5 w-3.5"
                    fill={flagged[currentQuestion.id] ? 'currentColor' : 'none'}
                  />
                  {flagged[currentQuestion.id] ? 'Flagged' : 'Flag for Review'}
                </button>

                <button
                  type="button"
                  onClick={handleSubmitTest}
                  data-testid="test-submit-button"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  Submit Test
                </button>
              </div>
            </div>

            {/* Question Navigator Pills */}
            <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              {questions.map((q, i) => {
                const resp = responses[q.id];
                const isFlagged = flagged[q.id];
                const isSectionLocked =
                  sectionTimeLimitMinutes > 0 && Boolean(lockedSections[q.type]);
                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={isSectionLocked}
                    onClick={() => {
                      if (isSectionLocked) return;
                      setCurrentIdx(i);
                      if (q.matchingItems?.[0]) {
                        setActiveMatchingPromptId(q.matchingItems[0].cardId);
                      }
                    }}
                    className={cx(
                      'relative inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg border px-1.5 text-[11px] font-semibold tabular-nums transition-all',
                      isSectionLocked && 'opacity-40 cursor-not-allowed',
                      i === currentIdx
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[#0a0c10] font-semibold'
                        : resp?.skipped
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                          : resp?.answered
                            ? 'border-indigo-500/35 bg-indigo-500/15 text-indigo-200'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-muted)]',
                    )}
                  >
                    {i + 1}
                    {isFlagged && (
                      <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-400" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Question Card */}
          <div className="glass-card study-card-surface rounded-3xl p-5 sm:p-7">
            <div className="mb-3 flex items-center justify-between gap-2 flex-wrap">
              <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-indigo-300 uppercase">
                {currentQuestion.type === 'mc'
                  ? 'Multiple Choice'
                  : currentQuestion.type === 'tf'
                    ? 'True / False'
                    : currentQuestion.type === 'matching'
                      ? 'Matching Matrix'
                      : 'Written Response'}
              </span>
              {negativeMarkingPenalty > 0 && (
                <span className="text-[11px] font-mono text-amber-300">
                  Wrong answer: -{negativeMarkingPenalty} marks · Skip: 0 marks
                </span>
              )}
            </div>

            {currentQuestion.type !== 'matching' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4 sm:p-5">
                <div className="mb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  {currentQuestion.promptLabel}
                </div>
                <div
                  data-testid="test-question-prompt"
                  className="text-base leading-relaxed font-medium text-[var(--text-primary)] sm:text-lg"
                >
                  <FormattedCardText text={currentQuestion.promptText} />
                </div>
              </div>
            )}

            {/* Multiple Choice Question */}
            {currentQuestion.type === 'mc' && currentQuestion.mcOptions && (
              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {currentQuestion.mcOptions.map((opt, idx) => {
                  const chosen = responses[currentQuestion.id]?.userAnswer === opt;
                  return (
                    <button
                      key={`${currentQuestion.id}-opt-${idx}`}
                      type="button"
                      data-testid={`test-mc-option-${idx}`}
                      onClick={() => handleSelectOption(currentQuestion, opt)}
                      className={cx(
                        'flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all',
                        chosen
                          ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]/60',
                      )}
                    >
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-xs font-semibold tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-xs leading-relaxed sm:text-sm">{opt}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* True / False Question */}
            {currentQuestion.type === 'tf' && (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                  <div className="mb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Proposed {currentQuestion.answerLabel}
                  </div>
                  <div className="text-sm leading-relaxed text-[var(--text-primary)]">
                    <FormattedCardText text={currentQuestion.tfDisplayedAnswer ?? ''} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(['True', 'False'] as const).map((val) => {
                    const chosen = responses[currentQuestion.id]?.userAnswer === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        data-testid={`test-tf-${val.toLowerCase()}`}
                        onClick={() => handleSelectOption(currentQuestion, val)}
                        className={cx(
                          'rounded-2xl border py-3 text-sm font-semibold transition-all',
                          chosen
                            ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Matching Matrix Question */}
            {currentQuestion.type === 'matching' &&
              currentQuestion.matchingItems &&
              currentQuestion.matchingShuffledAnswers && (
                <div className="mt-2 space-y-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Select a prompt on the left, then click its matching definition on the right.
                  </p>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Terms / Questions
                      </div>
                      {currentQuestion.matchingItems.map((item, i) => {
                        const pairedAnswer =
                          responses[currentQuestion.id]?.matchingAnswers?.[item.cardId];
                        const isSelected = activeMatchingPromptId === item.cardId;
                        return (
                          <button
                            key={item.cardId}
                            type="button"
                            onClick={() => setActiveMatchingPromptId(item.cardId)}
                            className={cx(
                              'w-full rounded-2xl border p-3 text-left transition-all',
                              isSelected
                                ? 'border-[var(--accent)] bg-[var(--accent)]/20'
                                : pairedAnswer
                                  ? 'border-emerald-500/35 bg-emerald-500/10'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                {i + 1}. {item.promptText}
                              </span>
                            </div>
                            {pairedAnswer && (
                              <div className="mt-1.5 truncate rounded-lg bg-black/25 px-2 py-1 text-[11px] text-emerald-300">
                                Matched: {pairedAnswer}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Definitions / Answers
                      </div>
                      {currentQuestion.matchingShuffledAnswers.map((ans, i) => (
                        <button
                          key={`${currentQuestion.id}-ans-${i}`}
                          type="button"
                          onClick={() => {
                            const targetCardId =
                              activeMatchingPromptId ??
                              currentQuestion.matchingItems?.[0]?.cardId;
                            if (!targetCardId) return;
                            const prevMap =
                              responses[currentQuestion.id]?.matchingAnswers ?? {};
                            const nextMap = { ...prevMap, [targetCardId]: ans };
                            const graded = gradeQuestionResponse(currentQuestion, {
                              matchingAnswers: nextMap,
                            });
                            setResponses((prev) => ({
                              ...prev,
                              [currentQuestion.id]: graded,
                            }));
                            // Advance activeMatchingPromptId to next unmatched item
                            const nextUnmatched = currentQuestion.matchingItems?.find(
                              (it) => !nextMap[it.cardId],
                            );
                            if (nextUnmatched) {
                              setActiveMatchingPromptId(nextUnmatched.cardId);
                            }
                          }}
                          className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-left text-xs leading-relaxed text-[var(--text-primary)] transition-all hover:border-[var(--accent)]"
                        >
                          {ans}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

            {/* Written Question */}
            {currentQuestion.type === 'written' && (
              <div className="mt-5 space-y-2">
                <label className="block text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Type your answer
                </label>
                <input
                  type="text"
                  data-testid="test-written-input"
                  value={responses[currentQuestion.id]?.userAnswer ?? ''}
                  onChange={(e) => handleSelectOption(currentQuestion, e.target.value)}
                  placeholder="Enter your answer..."
                  className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            )}

            {/* Instant Check Feedback Banner */}
            {testFormat === 'instant' && responses[currentQuestion.id]?.answered && (
              <div
                className={cx(
                  'mt-4 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold',
                  responses[currentQuestion.id]?.isCorrect
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/35 bg-rose-500/10 text-rose-300',
                )}
              >
                <span>
                  {responses[currentQuestion.id]?.isCorrect
                    ? 'Instant Check: Correct!'
                    : `Expected: ${currentQuestion.expectedAnswer}`}
                </span>
              </div>
            )}

            {/* Previous / Skip / Next Question Footer */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
              <button
                type="button"
                disabled={
                  currentIdx === 0 ||
                  (sectionTimeLimitMinutes > 0 &&
                    Boolean(questions[currentIdx - 1] && lockedSections[questions[currentIdx - 1].type]))
                }
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Previous
              </button>

              <div className="flex items-center gap-2">
                {negativeMarkingPenalty > 0 && (
                  <button
                    type="button"
                    data-testid="test-skip-question"
                    onClick={() => handleSkipQuestion(currentQuestion)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Skip (0 pts)
                  </button>
                )}

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    data-testid="test-next-question"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[#0a0c10]"
                  >
                    Next Question
                    <ArrowRight className="h-3.5 w-3.5 text-[#0a0c10]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmitTest}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Submit Test
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {phase === 'report' && (
        <div data-testid="test-diagnostic-report" className="space-y-5">
          {reportStats.pct >= 80 && <Confetti />}

          {/* Diagnostic Summary Hero */}
          <div ref={scoreHeaderRef} className="glass-panel rounded-3xl p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-5">
                {/* Percentage Ring */}
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4 border-emerald-500/40 bg-emerald-500/10">
                  <div className="text-center tabular-nums">
                    <div
                      data-testid="test-score-percentage"
                      className="text-2xl font-extrabold text-[var(--text-primary)]"
                    >
                      {reportStats.pct}%
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-300 uppercase">
                      {reportStats.correct}/{reportStats.total}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      data-testid="test-pass-status"
                      className={cx(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-bold uppercase tracking-wider',
                        reportStats.passed
                          ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                          : 'border border-rose-500/30 bg-rose-500/15 text-rose-300',
                      )}
                    >
                      {reportStats.passed ? 'Passed' : 'Failed'}
                      <span className="text-[10px] opacity-80 font-normal">
                        ({reportStats.pct}% · {passThreshold}% req)
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-3 py-0.5 text-xs font-semibold text-indigo-300">
                      <Trophy className="h-3.5 w-3.5" />
                      {reportStats.gradeLabel}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">
                    Diagnostic Exam Report
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                    <span
                      data-testid="test-raw-score"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1"
                    >
                      <span>Raw Score:</span>
                      <strong className="text-[var(--text-primary)]">
                        {reportStats.examScores.rawMarks} / {reportStats.totalMarks} marks (
                        {reportStats.examScores.rawPct}%)
                      </strong>
                    </span>
                    <span
                      data-testid="test-net-score"
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-200"
                    >
                      <span>Net Exam Score:</span>
                      <strong>
                        {reportStats.examScores.netMarks} / {reportStats.totalMarks} marks (
                        {reportStats.examScores.netPct}%)
                      </strong>
                      {negativeMarkingPenalty > 0 && (
                        <span className="text-[11px] text-amber-300">
                          · -{reportStats.examScores.penaltyDeducted} penalty ·{' '}
                          {reportStats.examScores.skippedCount} skipped
                        </span>
                      )}
                    </span>
                    <span>
                      · Completed in {formatMmSs(elapsedSec)} · {reportStats.missedCards.length}{' '}
                      missed cards
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="test-open-history"
                  onClick={() => {
                    setTestHistory(loadTestHistory());
                    setHistoryOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <History className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Test History ({testHistory.length})</span>
                </button>
                {reportStats.missedCards.length > 0 && (
                  <>
                    <button
                      type="button"
                      data-testid="test-retest-missed"
                      onClick={() => startTest(reportStats.missedCards)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retest Missed ({reportStats.missedCards.length})
                    </button>
                    {onPracticeMissedInLearn && (
                      <button
                        type="button"
                        data-testid="test-practice-missed-learn"
                        onClick={() =>
                          onPracticeMissedInLearn(
                            reportStats.missedCards.map((c) => c.id),
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#0a0c10]" />
                        Practice Missed in Learn Mode
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  data-testid="test-new-test"
                  onClick={() => setPhase('config')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]"
                >
                  New Test
                </button>
              </div>
            </div>

            {/* Breakdown by Question Type */}
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { id: 'mc', label: 'Multiple Choice' },
                  { id: 'tf', label: 'True / False' },
                  { id: 'matching', label: 'Matching' },
                  { id: 'written', label: 'Written' },
                ] as const
              ).map((t) => {
                const stat = reportStats.byType[t.id];
                if (!stat || stat.total === 0) return null;
                return (
                  <div
                    key={t.id}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3"
                  >
                    <div className="text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                      {t.label}
                    </div>
                    <div className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                      {stat.correct} / {stat.total}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Filterable Question Review */}
          <div className="glass-panel rounded-3xl p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-[var(--text-muted)]" />
                <span className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Question-by-Question Review
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${questions.length})` },
                    {
                      id: 'incorrect',
                      label: `Incorrect (${questions.length - reportStats.correct})`,
                    },
                    {
                      id: 'flagged',
                      label: `Flagged (${Object.values(flagged).filter(Boolean).length})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setReviewFilter(f.id)}
                    data-testid={`test-filter-${f.id}`}
                    className={cx(
                      'rounded-xl border px-3 py-1 text-xs font-semibold transition-all',
                      reviewFilter === f.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {questions
                .filter((q) => {
                  const r = responses[q.id];
                  if (reviewFilter === 'incorrect') return !r?.isCorrect;
                  if (reviewFilter === 'flagged') return Boolean(flagged[q.id]);
                  return true;
                })
                .map((q, idx) => {
                  const r = responses[q.id];
                  const isCorrect = Boolean(r?.isCorrect);
                  return (
                    <div
                      key={q.id}
                      className={cx(
                        'rounded-2xl border p-4',
                        isCorrect
                          ? 'border-emerald-500/25 bg-emerald-500/5'
                          : 'border-rose-500/30 bg-rose-500/5',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {isCorrect ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <XCircle className="h-4 w-4 text-rose-400" />
                          )}
                          <span className="text-xs font-bold text-[var(--text-primary)]">
                            Q{idx + 1} · {q.promptText}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            data-testid={`test-question-marks-${q.id}`}
                            className="rounded-lg bg-black/20 px-2 py-0.5 text-[10px] font-mono font-bold text-[var(--text-secondary)] tabular-nums"
                          >
                            {r?.earnedMarks ?? (isCorrect ? (q.marks ?? 1) : 0)} / {q.marks ?? (q.matchingItems ? q.matchingItems.length : 1)} marks
                          </span>
                          <button
                            type="button"
                            data-testid={`test-explain-gemini-${q.id}`}
                            onClick={() => {
                              setExplainCard(q.card);
                              const apiKey = readSetting(GEMINI_API_KEY_STORAGE);
                              if (apiKey && !aiWhyByQuestionId[q.id]) {
                                const prompt = buildOneLineGeminiWhyPrompt(
                                  q.card,
                                  r?.userAnswer,
                                  isCorrect,
                                  deck.name,
                                );
                                fetchGeminiExplanation(prompt, apiKey)
                                  .then((res) => {
                                    const oneLine = sanitizeExplanationText(res.text);
                                    if (oneLine) {
                                      setAiWhyByQuestionId((prev) => ({
                                        ...prev,
                                        [q.id]: oneLine,
                                      }));
                                    }
                                  })
                                  .catch(() => {});
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                            title="Explain with Gemini"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                            <span>Explain with Gemini</span>
                          </button>
                          {!isCorrect && (
                            <button
                              type="button"
                              data-testid={`test-override-${q.id}`}
                              onClick={() => handleOverrideQuestion(q.id)}
                              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Override: Mark as Correct
                            </button>
                          )}
                        </div>
                      </div>

                      {q.type === 'matching' && q.matchingItems ? (
                        <div className="mt-3 space-y-2">
                          <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                            Pair-by-Pair Matching Breakdown ({r?.earnedMarks ?? 0}/{q.matchingItems.length} pairs correct)
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {q.matchingItems.map((item) => {
                              const userChoice = r?.matchingAnswers?.[item.cardId];
                              const isPairRight = userChoice === item.correctAnswer;
                              return (
                                <div
                                  key={item.cardId}
                                  className={cx(
                                    'rounded-xl border p-2.5 text-xs',
                                    isPairRight
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                                      : 'border-rose-500/30 bg-rose-500/10 text-rose-200',
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1.5 font-bold">
                                    <span className="truncate">{item.promptText}</span>
                                    {isPairRight ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                    ) : (
                                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                                    )}
                                  </div>
                                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                                    <span>Matched: </span>
                                    <strong className={isPairRight ? 'text-emerald-300' : 'text-rose-300'}>
                                      {userChoice || '(Unmatched)'}
                                    </strong>
                                  </div>
                                  {!isPairRight && (
                                    <div className="mt-0.5 text-[10px] text-emerald-300/80">
                                      Correct: {item.correctAnswer}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                          <div className="rounded-xl bg-black/20 p-2.5">
                            <span className="block text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                              Your Response
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              {r?.skipped
                                ? '(Skipped - 0 pts)'
                                : r?.userAnswer || '(Unanswered)'}
                            </span>
                          </div>
                          <div className="rounded-xl bg-black/20 p-2.5">
                            <span className="block text-[10px] font-semibold text-emerald-300 uppercase">
                              Expected Answer
                            </span>
                            <div className="mt-0.5 text-[var(--text-primary)]">
                              <FormattedCardText text={q.expectedAnswer} />
                            </div>
                          </div>
                        </div>
                      )}

                      <div
                        data-testid={`test-question-why-${q.id}`}
                        className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-2 text-xs text-[var(--text-secondary)]"
                      >
                        <span className="font-semibold text-[var(--text-primary)]">Why: </span>
                        <FormattedCardText
                          text={
                            aiWhyByQuestionId[q.id] ??
                            buildDeterministicWhyExplanation({
                              type: q.type,
                              promptText: q.promptText,
                              expectedAnswer: q.expectedAnswer,
                              userAnswer: r?.userAnswer,
                              isCorrect,
                              tfDisplayedAnswer: q.tfDisplayedAnswer,
                              tfIsTrue: q.tfIsTrue,
                              matchingItems: q.matchingItems,
                              matchingAnswers: r?.matchingAnswers,
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}
        </div>
      </div>

      {/* Persistent Test History Archive Drawer (Item 17) */}
      {historyOpen && (
        <div
          data-testid="test-history-drawer"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 sm:p-6 backdrop-blur-sm"
        >
          <div className="glass-panel flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
              <div className="flex items-center gap-2.5">
                <History className="h-5 w-5 text-indigo-400" />
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    Test History Archive
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Past practice exams saved locally (up to 50 attempts)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistoryScope('deck')}
                  className={cx(
                    'rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                    historyScope === 'deck'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                  )}
                >
                  This Deck
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryScope('all')}
                  className={cx(
                    'rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                    historyScope === 'all'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                  )}
                >
                  All Decks
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  data-testid="test-close-history"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Close Test History"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {(() => {
              const filteredAttempts =
                historyScope === 'deck'
                  ? testHistory.filter((a) => a.deckId === deck.id)
                  : testHistory;
              const selectedAttempt =
                filteredAttempts.find((a) => a.id === selectedHistoryAttemptId) ??
                filteredAttempts[0] ??
                null;

              if (filteredAttempts.length === 0) {
                return (
                  <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
                    No saved test attempts yet. Complete a practice test to archive its report here.
                  </div>
                );
              }

              return (
                <div className="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden md:grid-cols-12">
                  <div className="space-y-2 overflow-y-auto pr-1 md:col-span-5">
                    {filteredAttempts.map((attempt) => {
                      const isSelected = selectedAttempt?.id === attempt.id;
                      const dateStr = new Date(attempt.completedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      return (
                        <button
                          key={attempt.id}
                          type="button"
                          onClick={() => setSelectedHistoryAttemptId(attempt.id)}
                          data-testid={`test-history-item-${attempt.id}`}
                          className={cx(
                            'w-full rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/15'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--accent)]/50',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                              {attempt.deckName}
                            </span>
                            <span
                              className={cx(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                                attempt.passed
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-300',
                              )}
                            >
                              {attempt.rawPct}% raw · {attempt.netPct}% net
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)] tabular-nums">
                            <span>{dateStr}</span>
                            <span>·</span>
                            <span>
                              Raw: {attempt.rawMarks}/{attempt.totalMarks}
                            </span>
                            <span>·</span>
                            <span>
                              Net: {attempt.netMarks}/{attempt.totalMarks}
                            </span>
                            <span>·</span>
                            <span>{formatMmSs(attempt.elapsedSec)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {selectedAttempt && (
                    <div className="space-y-3 overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4 md:col-span-7">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                        <div>
                          <div className="text-sm font-bold text-[var(--text-primary)]">
                            {selectedAttempt.deckName} · {selectedAttempt.gradeLabel}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                            Raw: {selectedAttempt.rawMarks}/{selectedAttempt.totalMarks} (
                            {selectedAttempt.rawPct}%) · Net: {selectedAttempt.netMarks}/
                            {selectedAttempt.totalMarks} ({selectedAttempt.netPct}%) ·{' '}
                            {selectedAttempt.skippedCount} skipped
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {selectedAttempt.questions.map((hq, qIdx) => (
                          <div
                            key={`${selectedAttempt.id}-${hq.id}-${qIdx}`}
                            className={cx(
                              'rounded-xl border p-3 text-xs',
                              hq.isCorrect
                                ? 'border-emerald-500/25 bg-emerald-500/5'
                                : 'border-rose-500/25 bg-rose-500/5',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--text-primary)]">
                              <span>
                                Q{qIdx + 1} · {hq.promptText}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                                {hq.earnedMarks}/{hq.totalMarks} marks
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                              Your response: <strong>{hq.userAnswer}</strong> · Expected:{' '}
                              <strong className="text-emerald-300">{hq.expectedAnswer}</strong>
                            </div>
                            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                              <strong className="text-[var(--text-secondary)]">Why: </strong>
                              {hq.whyExplanation}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {explainCard && (
        <ToastProvider>
          <GeminiExplainModal
            open={Boolean(explainCard)}
            onClose={() => setExplainCard(null)}
            card={explainCard}
            deck={deck}
          />
        </ToastProvider>
      )}
    </div>
  );
}
