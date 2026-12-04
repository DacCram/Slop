import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Filter,
  History,
  Pencil,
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
import { FormattedOptionText } from '../components/FormattedOptionText';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { EditCardModal } from '../components/EditCardModal';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { StudyStopwatch } from '../components/StudyStopwatch';
import { useOptionalStore } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { isReviewDue } from '../lib/sm2';
import { srsToday } from '../lib/date';
import { getWeakSpotCards } from '../lib/features/weak';
import { readSetting, writeSetting } from '../lib/repo';
import { fetchGeminiExplanation, GEMINI_API_KEY_STORAGE } from '../lib/gemini';
import {
  buildDeterministicWhyExplanation,
  buildOneLineGeminiWhyPrompt,
  sanitizeExplanationText,
} from '../lib/test/explanations';
import {
  calculateExamScores,
  computeAttemptTopicBreakdown,
  computeAttemptTypeBreakdown,
  computeTestGrade,
  getQuestionSections,
  loadTestHistory,
  NEGATIVE_MARKING_OPTIONS,
  orderQuestionsBySection,
  resolveActiveSectionState,
  saveTestAttempt,
  SECTION_TIMING_OPTIONS,
  type ExamScoreResponseInput,
  type ExamSectionType,
  type NegativeMarkingPenalty,
  type SavedTestAttempt,
  type SavedTestHistoryQuestion,
  type SavedTopicBreakdownItem,
  type SectionTimingMinutes,
} from '../lib/test/examRealism';
export { computeTestGrade };
import {
  ACTIVE_REPORT_STORAGE_KEY,
  clearActiveTestReportId,
  getActiveTestReportId,
  setActiveTestReportId,
} from '../lib/storage';
export { ACTIVE_REPORT_STORAGE_KEY };
import {
  buildMultipleChoiceOptions,
  buildTrueFalseQuestion,
  checkWrittenAnswer,
  cleanQuestionTerm,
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
  alternateAnswers?: string[];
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
  originalUserAnswer?: string;
  writtenFeedback?: string;
  /** For matching questions: cardId -> chosenAnswer */
  matchingAnswers?: Record<string, string>;
  isCorrect: boolean;
  earnedMarks?: number;
  overridden?: boolean;
  instantChecked?: boolean;
}

export const TEST_CONFIG_STORAGE_KEY = 'recall.test.last_config';

export interface TestStoredConfig {
  questionCount?: number;
  enableMc?: boolean;
  enableTf?: boolean;
  enableMatching?: boolean;
  enableWritten?: boolean;
  direction?: PromptDirection;
  testFormat?: TestFormat;
  format?: TestFormat;
  shuffleQuestions?: boolean;
  timeLimitMinutes?: number;
  sectionTimeLimitMinutes?: SectionTimingMinutes;
  negativeMarkingPenalty?: NegativeMarkingPenalty;
  passThreshold?: number;
  scope?: TestScope;
}

export function loadStoredTestConfig(): TestStoredConfig {
  try {
    const raw = readSetting(TEST_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function saveStoredTestConfig(patch: Partial<TestStoredConfig>) {
  try {
    const existing = loadStoredTestConfig();
    const updated = { ...existing, ...patch };
    writeSetting(TEST_CONFIG_STORAGE_KEY, JSON.stringify(updated));
  } catch {}
}


export interface TestModeProps {
  deck: Deck;
  initialQuestionCount?: number;
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onSelectSource?: (sourceId: string) => void;
  onPracticeMissedInLearn?: (missedCardIds: string[]) => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
}

export function TestMode({
  deck,
  initialQuestionCount,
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

  const storedConfig = useMemo(() => loadStoredTestConfig(), []);

  // Configuration state
  const [phase, setPhase] = useState<'config' | 'taking' | 'report'>(() => {
    try {
      const stored = getActiveTestReportId();
      if (stored) {
        const history = loadTestHistory(deck.id);
        const match = history.find((a) => a.id === stored && a.deckId === deck.id);
        if (match) {
          return 'report';
        }
      }
    } catch {}
    return 'config';
  });
  const [scope, setScope] = useState<TestScope>(() => storedConfig.scope ?? 'all');
  const [customSubsetIds, setCustomSubsetIds] = useState<string[] | null>(null);
  const [questionCount, setQuestionCount] = useState<number>(() => {
    if (initialQuestionCount && initialQuestionCount > 0) {
      return Math.min(initialQuestionCount, Math.max(1, allVisibleCards.length));
    }
    if (storedConfig.questionCount && storedConfig.questionCount > 0) {
      return Math.min(storedConfig.questionCount, Math.max(1, allVisibleCards.length));
    }
    return Math.min(20, Math.max(1, allVisibleCards.length));
  });
  const [enableMc, setEnableMc] = useState(() => storedConfig.enableMc ?? true);
  const [enableTf, setEnableTf] = useState(() => storedConfig.enableTf ?? true);
  const [enableMatching, setEnableMatching] = useState(() => storedConfig.enableMatching ?? true);
  const [enableWritten, setEnableWritten] = useState(() => storedConfig.enableWritten ?? true);
  const [direction, setDirection] = useState<PromptDirection>(() => storedConfig.direction ?? 'smart');
  const [testFormat, setTestFormat] = useState<TestFormat>(() => storedConfig.testFormat ?? storedConfig.format ?? 'exam');
  const [shuffleQuestions, setShuffleQuestions] = useState(() => storedConfig.shuffleQuestions ?? true);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(() => storedConfig.timeLimitMinutes ?? 0);
  const [sectionTimeLimitMinutes, setSectionTimeLimitMinutes] = useState<SectionTimingMinutes>(
    () => storedConfig.sectionTimeLimitMinutes ?? 0,
  );
  const [negativeMarkingPenalty, setNegativeMarkingPenalty] = useState<NegativeMarkingPenalty>(
    () => storedConfig.negativeMarkingPenalty ?? 0,
  );
  const [passThreshold, setPassThreshold] = useState<number>(() => storedConfig.passThreshold ?? 50);

  // Synchronize initialQuestionCount when passed from props
  useEffect(() => {
    if (initialQuestionCount && initialQuestionCount > 0) {
      setQuestionCount(Math.min(initialQuestionCount, Math.max(1, allVisibleCards.length)));
    }
  }, [initialQuestionCount, allVisibleCards.length]);

  // Persist config choices
  useEffect(() => {
    saveStoredTestConfig({
      questionCount,
      enableMc,
      enableTf,
      enableMatching,
      enableWritten,
      direction,
      testFormat,
      shuffleQuestions,
      timeLimitMinutes,
      sectionTimeLimitMinutes,
      negativeMarkingPenalty,
      passThreshold,
      scope,
    });
  }, [
    questionCount,
    enableMc,
    enableTf,
    enableMatching,
    enableWritten,
    direction,
    testFormat,
    shuffleQuestions,
    timeLimitMinutes,
    sectionTimeLimitMinutes,
    negativeMarkingPenalty,
    passThreshold,
    scope,
  ]);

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
  const [quickEditCard, setQuickEditCard] = useState<SRSCard | null>(null);
  const [aiWhyByQuestionId, setAiWhyByQuestionId] = useState<Record<string, string>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyScope, setHistoryScope] = useState<'deck' | 'all'>('deck');
  const [testHistory, setTestHistory] = useState<SavedTestAttempt[]>(() => loadTestHistory());
  const [selectedHistoryAttemptId, setSelectedHistoryAttemptId] = useState<string | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<SavedTestAttempt | null>(() => {
    try {
      const stored = getActiveTestReportId();
      if (stored) {
        const history = loadTestHistory(deck.id);
        return history.find((a) => a.id === stored && a.deckId === deck.id) ?? null;
      }
    } catch {}
    return null;
  });
  const [showUnansweredModal, setShowUnansweredModal] = useState(false);
  const [unansweredIndices, setUnansweredIndices] = useState<number[]>([]);
  const [showAbandonModal, setShowAbandonModal] = useState(false);
  const [pendingOverride, setPendingOverride] = useState<{
    id: string;
    index: number;
    currentMarks: number;
    fullMarks: number;
  } | null>(null);
  const scoreHeaderRef = useRef<HTMLDivElement>(null);
  const reportHeaderRef = scoreHeaderRef;
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const safeScrollToReportTop = useCallback((smooth = false) => {
    try {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
        if (typeof scrollContainerRef.current.scrollTo === 'function') {
          scrollContainerRef.current.scrollTo({
            top: 0,
            left: 0,
            behavior: smooth ? 'smooth' : 'instant',
          });
        }
      }
    } catch {}
    try {
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
        if (!isJsdom) {
          window.scrollTo({
            top: 0,
            left: 0,
            behavior: smooth ? 'smooth' : 'instant',
          });
        }
      }
    } catch {}
    try {
      if (reportHeaderRef.current && typeof reportHeaderRef.current.scrollIntoView === 'function') {
        reportHeaderRef.current.scrollIntoView({
          behavior: smooth ? 'smooth' : 'instant',
          block: 'start',
        });
      }
    } catch {}
  }, [reportHeaderRef]);

  // Restore report state on reload if storage holds an active attempt
  useEffect(() => {
    try {
      const stored = getActiveTestReportId();
      if (stored && phase === 'report') {
        const history = loadTestHistory(deck.id);
        const match = history.find((a) => a.id === stored && a.deckId === deck.id);
        if (match) {
          setActiveAttempt(match);
          setSelectedHistoryAttemptId(match.id);
          setElapsedSec(match.elapsedSec);
          safeScrollToReportTop(false);
        }
      }
    } catch {}
  }, [deck.id, phase, safeScrollToReportTop]);

  useEffect(() => {
    if (phase === 'report') {
      safeScrollToReportTop(false);
      const raf = requestAnimationFrame(() => safeScrollToReportTop(true));
      const timer1 = setTimeout(() => safeScrollToReportTop(true), 50);
      const timer2 = setTimeout(() => safeScrollToReportTop(true), 150);

      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer1);
        clearTimeout(timer2);
      };
    }
  }, [phase, safeScrollToReportTop]);

  const today = useMemo(() => srsToday(), []);

  const scopedPools = useMemo(() => {
    const due = allVisibleCards.filter(
      (c) => c.state === 'learning' || isReviewDue(c, today),
    );
    const weak = getWeakSpotCards(allVisibleCards);
    const starred = allVisibleCards.filter((c) => c.starred);
    return {
      all: allVisibleCards,
      due,
      weak,
      starred,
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
          return {
            cardId: c.id,
            promptText: direction === 'definition' ? c.back.trim() : c.front.trim(),
            correctAnswer: direction === 'definition' ? cleanQuestionTerm(c.front.trim()) : c.back.trim(),
          };
        });
        const shuffledAnswers = shuffle(items.map((it) => it.correctAnswer));
        generated.push({
          id: `q-matching-0`,
          type: 'matching',
          card: matchSlice[0],
          marks: items.length,
          promptLabel: direction === 'definition' ? 'Definition / Answer' : 'Term / Question',
          answerLabel: direction === 'definition' ? 'Matching Term' : 'Matching Definition',
          promptText:
            direction === 'definition'
              ? 'Match each definition on the left to its corresponding term on the right.'
              : 'Match each term on the left to its corresponding definition on the right.',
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
            alternateAnswers: res.alternateAnswers,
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
      setActiveAttempt(null);
      clearActiveTestReportId();
      if (overrideCards) {
        setCustomSubsetIds(overrideCards.map((c) => c.id));
        setQuestionCount(overrideCards.length);
      }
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
      const check = checkWrittenAnswer(userAns, q.expectedAnswer, q.alternateAnswers);
      const earnedMarks = check.correct
        ? qMarks
        : check.earnedRatio > 0
        ? Math.round(qMarks * check.earnedRatio * 10) / 10
        : 0;
      return {
        answered: Boolean(userAns.trim()),
        userAnswer: userAns,
        isCorrect: check.correct,
        earnedMarks,
        writtenFeedback: check.feedbackText,
        instantChecked: testFormat === 'instant',
      };
    },
    [testFormat],
  );

  const handleSelectOption = useCallback(
    (q: TestQuestion, answer: string) => {
      if (testFormat === 'instant' && responses[q.id]?.instantChecked) return;
      const graded = gradeQuestionResponse(q, { userAnswer: answer });
      setResponses((prev) => ({
        ...prev,
        [q.id]: {
          ...graded,
          instantChecked: testFormat === 'instant',
        },
      }));
    },
    [gradeQuestionResponse, testFormat, responses],
  );

  const handleWrittenChange = useCallback((q: TestQuestion, val: string) => {
    setResponses((prev) => ({
      ...prev,
      [q.id]: {
        answered: Boolean(val.trim()),
        userAnswer: val,
        isCorrect: false,
        earnedMarks: 0,
        instantChecked: false,
      },
    }));
  }, []);

  const handleCheckWrittenInstant = useCallback(
    (q: TestQuestion) => {
      const currentResp = responses[q.id];
      const userAns = currentResp?.userAnswer ?? '';
      const graded = gradeQuestionResponse(q, { userAnswer: userAns });
      setResponses((prev) => ({
        ...prev,
        [q.id]: {
          ...graded,
          instantChecked: true,
        },
      }));
    },
    [gradeQuestionResponse, responses],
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
          instantChecked: testFormat === 'instant',
        },
      }));
      if (currentIdx < questions.length - 1) {
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      }
    },
    [currentIdx, questions.length, testFormat],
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
    safeScrollToReportTop(false);
    setTimeout(() => safeScrollToReportTop(true), 40);

    // Persist attempt in recall.test.history
    if (questions.length > 0) {
      const scores = calculateExamScores(questions, finalized, negativeMarkingPenalty);
      const correctCount = questions.filter((q) => Boolean(finalized[q.id]?.isCorrect)).length;
      const { passed, gradeLabel } = computeTestGrade(scores.rawPct, passThreshold);

      const savedQuestions: SavedTestHistoryQuestion[] = questions.map((q) => {
        const r = finalized[q.id];
        const isCorrect = Boolean(r?.isCorrect);
        const qMarks = q.marks ?? (q.matchingItems ? q.matchingItems.length : 1);
        const userAns = r?.skipped ? '(Skipped)' : (r?.answered ? r.userAnswer : '(Unanswered)');
        const isFlagged = Boolean(flagged[q.id]);
        const whyExplanation = r?.overridden
          ? 'Overridden as correct by user.'
          : buildDeterministicWhyExplanation({
              type: q.type,
              promptText: q.promptText,
              expectedAnswer: q.expectedAnswer,
              userAnswer: userAns,
              isCorrect,
              tfDisplayedAnswer: q.tfDisplayedAnswer,
              tfIsTrue: q.tfIsTrue,
              matchingItems: q.matchingItems,
              matchingAnswers: r?.matchingAnswers,
            });

        return {
          id: q.id,
          cardId: q.card.id,
          type: q.type,
          promptText: q.promptText,
          expectedAnswer: q.expectedAnswer,
          userAnswer: userAns,
          originalUserAnswer: r?.originalUserAnswer,
          skipped: Boolean(r?.skipped || (!r?.answered && !r?.overridden)),
          isCorrect,
          earnedMarks: r?.earnedMarks ?? (isCorrect ? qMarks : 0),
          totalMarks: qMarks,
          whyExplanation,
          overridden: Boolean(r?.overridden),
          flagged: isFlagged,
          mcOptions: q.mcOptions,
          tfDisplayedAnswer: q.tfDisplayedAnswer,
          tfIsTrue: q.tfIsTrue,
          matchingItems: q.matchingItems,
          matchingAnswers: r?.matchingAnswers,
          cardTags: q.card.tags && q.card.tags.length > 0 ? q.card.tags : ['General'],
        };
      });

      const byTag = computeAttemptTopicBreakdown(savedQuestions);
      const byType = computeAttemptTypeBreakdown(savedQuestions);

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
        passThreshold,
        passed,
        gradeLabel,
        byType,
        byTag,
        missedCardIds,
        questions: savedQuestions,
      };
      const updatedHistory = saveTestAttempt(savedAttempt);
      setTestHistory(updatedHistory);
      setSelectedHistoryAttemptId(savedAttempt.id);
      setActiveTestReportId(savedAttempt.id);
      setActiveAttempt(savedAttempt);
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
    safeScrollToReportTop,
    sectionTimeLimitMinutes,
    startedAt,
  ]);

  const handleRequestSubmit = useCallback(() => {
    const unanswered = questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const r = responses[q.id];
        if (!r) return true;
        if (r.skipped) return false;
        if (!r.answered) return true;
        return false;
      });

    if (unanswered.length > 0) {
      setUnansweredIndices(unanswered.map((u) => u.idx + 1));
      setShowUnansweredModal(true);
    } else {
      handleSubmitTest();
    }
  }, [handleSubmitTest, questions, responses]);

  const handleOverrideQuestion = useCallback(
    (questionId: string) => {
      const targetAttempt =
        activeAttempt ??
        (selectedHistoryAttemptId
          ? testHistory.find((a) => a.id === selectedHistoryAttemptId)
          : null);

      if (!targetAttempt) return;

      const targetQ = targetAttempt.questions.find((item) => item.id === questionId);
      if (!targetQ) return;

      const fullMarks = targetQ.totalMarks || 1;
      const origAnswer = targetQ.originalUserAnswer || targetQ.userAnswer || '';

      const updatedQuestions: SavedTestHistoryQuestion[] = targetAttempt.questions.map((hq) => {
        if (hq.id !== questionId) return hq;
        return {
          ...hq,
          isCorrect: true,
          skipped: false,
          overridden: true,
          originalUserAnswer: origAnswer,
          earnedMarks: fullMarks,
          whyExplanation: 'Overridden as correct by user.',
        };
      });

      const scoreQuestions = updatedQuestions.map((q) => ({
        id: q.id,
        type: q.type,
        marks: q.totalMarks,
        matchingItems: q.matchingItems,
      }));
      const scoreResponses: Record<string, ExamScoreResponseInput> = {};
      for (const q of updatedQuestions) {
        const isSkipped = Boolean(q.skipped && !q.overridden);
        scoreResponses[q.id] = {
          answered: !isSkipped,
          skipped: isSkipped,
          userAnswer: q.userAnswer,
          matchingAnswers: q.matchingAnswers,
          isCorrect: q.isCorrect,
          earnedMarks: q.earnedMarks,
          overridden: q.overridden,
        };
      }
      const nextScores = calculateExamScores(
        scoreQuestions,
        scoreResponses,
        targetAttempt.negativeMarkingPenalty,
      );
      const { passed, gradeLabel } = computeTestGrade(
        nextScores.rawPct,
        targetAttempt.passThreshold ?? passThreshold,
      );

      const nextByTag = computeAttemptTopicBreakdown(updatedQuestions);
      const nextByType = computeAttemptTypeBreakdown(updatedQuestions);
      const nextMissedCardIds = (targetAttempt.missedCardIds ?? []).filter((id) => {
        if (targetQ.type === 'matching' && targetQ.matchingItems) {
          return !targetQ.matchingItems.some((m) => m.cardId === id);
        }
        return id !== targetQ.id;
      });

      const updatedAttempt: SavedTestAttempt = {
        ...targetAttempt,
        rawMarks: nextScores.rawMarks,
        rawPct: nextScores.rawPct,
        netMarks: nextScores.netMarks,
        netPct: nextScores.netPct,
        skippedCount: nextScores.skippedCount,
        correctCount: updatedQuestions.filter((item) => item.isCorrect).length,
        passed,
        gradeLabel,
        byTag: nextByTag,
        byType: nextByType,
        missedCardIds: nextMissedCardIds,
        questions: updatedQuestions,
      };

      const updatedHistory = saveTestAttempt(updatedAttempt);
      setTestHistory(updatedHistory);
      setActiveAttempt(updatedAttempt);

      // Keep in-memory responses in sync if populated
      setResponses((prev) => ({
        ...prev,
        [questionId]: {
          ...(prev[questionId] ?? {
            answered: true,
            userAnswer: '(Overridden as correct)',
            isCorrect: true,
          }),
          answered: true,
          skipped: false,
          originalUserAnswer: origAnswer,
          isCorrect: true,
          overridden: true,
          earnedMarks: fullMarks,
        },
      }));

      // Remove from Weak Spots
      if (targetQ.type === 'matching' && targetQ.matchingItems) {
        optionalStore?.removeCardMisses(
          targetQ.matchingItems.map((m) => m.cardId),
          'test',
        );
      } else {
        const cId = targetQ.cardId ?? allVisibleCards.find((c) => targetQ.id.includes(c.id))?.id ?? targetQ.id;
        optionalStore?.removeCardMisses([cId], 'test');
      }

      if (onSyncSrs) {
        if (targetQ.type === 'matching' && targetQ.matchingItems) {
          for (const sub of targetQ.matchingItems) {
            onSyncSrs(sub.cardId, 3);
          }
        } else {
          const cId = targetQ.cardId ?? allVisibleCards.find((c) => targetQ.id.includes(c.id))?.id ?? targetQ.id;
          onSyncSrs(cId, 3);
        }
      }
    },
    [
      activeAttempt,
      onSyncSrs,
      optionalStore,
      passThreshold,
      selectedHistoryAttemptId,
      testHistory,
    ],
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

  const currentAttempt = useMemo<SavedTestAttempt | null>(() => {
    if (activeAttempt) return activeAttempt;
    if (phase !== 'report' || questions.length === 0) return null;
    const scores = calculateExamScores(questions, responses, negativeMarkingPenalty);
    const correctCount = questions.filter((q) => Boolean(responses[q.id]?.isCorrect)).length;
    const { passed, gradeLabel } = computeTestGrade(scores.rawPct, passThreshold);
    const savedQuestions: SavedTestHistoryQuestion[] = questions.map((q) => {
      const r = responses[q.id];
      const isCorrect = Boolean(r?.isCorrect);
      const qMarks = q.marks ?? (q.matchingItems ? q.matchingItems.length : 1);
      const userAns = r?.skipped ? '(Skipped)' : (r?.answered ? r.userAnswer : '(Unanswered)');
      return {
        id: q.id,
        type: q.type,
        promptText: q.promptText,
        expectedAnswer: q.expectedAnswer,
        userAnswer: userAns,
        originalUserAnswer: r?.originalUserAnswer,
        skipped: Boolean(r?.skipped || (!r?.answered && !r?.overridden)),
        isCorrect,
        earnedMarks: r?.earnedMarks ?? (isCorrect ? qMarks : 0),
        totalMarks: qMarks,
        whyExplanation: r?.overridden
          ? 'Overridden as correct by user.'
          : buildDeterministicWhyExplanation({
              type: q.type,
              promptText: q.promptText,
              expectedAnswer: q.expectedAnswer,
              userAnswer: userAns,
              isCorrect,
              tfDisplayedAnswer: q.tfDisplayedAnswer,
              tfIsTrue: q.tfIsTrue,
              matchingItems: q.matchingItems,
              matchingAnswers: r?.matchingAnswers,
            }),
        overridden: Boolean(r?.overridden),
        flagged: Boolean(flagged[q.id]),
        mcOptions: q.mcOptions,
        tfDisplayedAnswer: q.tfDisplayedAnswer,
        tfIsTrue: q.tfIsTrue,
        matchingItems: q.matchingItems,
        matchingAnswers: r?.matchingAnswers,
        cardTags: q.card.tags && q.card.tags.length > 0 ? q.card.tags : ['General'],
      };
    });
    return {
      id: 'fallback-attempt',
      deckId: deck.id,
      deckName: deck.name,
      completedAt: Date.now(),
      elapsedSec,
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
      passThreshold,
      passed,
      gradeLabel,
      byType: computeAttemptTypeBreakdown(savedQuestions),
      byTag: computeAttemptTopicBreakdown(savedQuestions),
      questions: savedQuestions,
    };
  }, [
    activeAttempt,
    deck.id,
    deck.name,
    elapsedSec,
    flagged,
    negativeMarkingPenalty,
    passThreshold,
    phase,
    questions,
    responses,
    safeScrollToReportTop,
    sectionTimeLimitMinutes,
  ]);

  const reportStats = useMemo(() => {
    if (!currentAttempt) {
      return {
        total: 0,
        correct: 0,
        unansweredCount: 0,
        totalMarks: 0,
        earnedMarks: 0,
        pct: 0,
        passed: false,
        gradeLabel: 'N/A',
        examScores: {
          totalMarks: 0,
          rawMarks: 0,
          rawPct: 0,
          penaltyDeducted: 0,
          netMarks: 0,
          netPct: 0,
          skippedCount: 0,
          wrongAnsweredCount: 0,
        },
        byType: {
          mc: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
          tf: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
          matching: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
          written: { total: 0, correct: 0, totalMarks: 0, earnedMarks: 0 },
        },
        byTag: {} as Record<string, SavedTopicBreakdownItem>,
        missedCards: [] as SRSCard[],
      };
    }

    const total = currentAttempt.questionCount;
    const correct = currentAttempt.correctCount;
    const unansweredCount = currentAttempt.skippedCount;
    const totalMarks = currentAttempt.totalMarks;
    const earnedMarks = currentAttempt.rawMarks;
    const pct = currentAttempt.rawPct;
    const passed = currentAttempt.passed;
    const gradeLabel = currentAttempt.gradeLabel;
    const penaltyDeducted =
      Math.round((currentAttempt.rawMarks - currentAttempt.netMarks) * 100) / 100;
    const examScores = {
      totalMarks,
      rawMarks: currentAttempt.rawMarks,
      rawPct: currentAttempt.rawPct,
      penaltyDeducted,
      netMarks: currentAttempt.netMarks,
      netPct: currentAttempt.netPct,
      skippedCount: currentAttempt.skippedCount,
      wrongAnsweredCount: Math.max(
        0,
        currentAttempt.questionCount - currentAttempt.correctCount - currentAttempt.skippedCount,
      ),
    };
    const byType =
      currentAttempt.byType ?? computeAttemptTypeBreakdown(currentAttempt.questions);
    const byTag =
      currentAttempt.byTag ?? computeAttemptTopicBreakdown(currentAttempt.questions);

    const missedIds = new Set(
      currentAttempt.missedCardIds ??
        currentAttempt.questions
          .filter((q) => !q.isCorrect)
          .flatMap((q: SavedTestHistoryQuestion & { card?: { id?: string } }) => {
            if (q.type === 'matching' && q.matchingItems) {
              const wrongMap = q.matchingAnswers ?? {};
              return q.matchingItems
                .filter((m) => wrongMap[m.cardId] !== m.correctAnswer)
                .map((m) => m.cardId);
            }
            return [q.cardId ?? q.card?.id ?? q.id.replace(/^q-/, '').replace(/-\d+$/, '')];
          }),
    );
    const missedCards = allVisibleCards.filter((c) => missedIds.has(c.id));

    return {
      total,
      correct,
      unansweredCount,
      totalMarks,
      earnedMarks,
      pct,
      passed,
      gradeLabel,
      examScores,
      byType,
      byTag,
      missedCards,
    };
  }, [allVisibleCards, currentAttempt]);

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
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden flex flex-col bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)' }}
    >
      <header
        className="relative w-full shrink-0 border-b border-[var(--border-subtle)] px-3 sm:px-6 py-2 flex items-center justify-between gap-2 bg-[var(--surface-card)]/80 backdrop-blur-md z-50 box-border min-h-[48px] md:h-[56px] md:min-h-[56px]"
        style={{
          paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))',
          paddingBottom: '0.5rem',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="group inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
              <span>Exit</span>
            </button>
          )}
          <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate min-w-0 sm:max-w-xs">
            {deck.name}
          </span>
        </div>

        {onSwitchMode && (
          <div className="flex items-center [justify-content:safe_center] min-w-0 overflow-x-auto no-scrollbar">
            <StudyModeSwitcher
              currentMode="test"
              onSelectMode={onSwitchMode}
              compact
              includeAllGames
            />
          </div>
        )}

        <div className="flex items-center justify-end shrink-0">
          <StudyStopwatch paused={phase === 'report'} compact />
        </div>
      </header>

      <div ref={scrollContainerRef} className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-3 pt-3 pb-10 sm:px-6 lg:px-8 flex flex-col justify-start md:justify-center">
        <div className="study-stage-aurora mx-auto md:my-auto flex w-full max-w-4xl flex-col gap-4 pb-10">
      {phase === 'config' && (
        <div
          data-testid="test-config-screen"
          className="glass-panel relative z-40 w-full max-h-[85vh] overflow-y-auto rounded-3xl p-4 sm:p-8"
        >
          <div className="flex items-start sm:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-indigo-900 dark:text-indigo-300 uppercase">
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
              <h2 className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--text-primary)] break-words">
                Configure Your Test · {deck.name}
              </h2>
            </div>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="shrink-0 inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                          'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all min-h-[44px] min-w-[44px] inline-flex items-center justify-center cursor-pointer',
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
                    className="w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1.5 text-center text-xs font-semibold text-[var(--text-primary)] tabular-nums min-h-[44px]"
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
                      disabled={item.count === 0}
                      onClick={() => {
                        if (item.count === 0) return;
                        setCustomSubsetIds(null);
                        setScope(item.id);
                      }}
                      data-testid={`test-scope-${item.id}`}
                      className={cx(
                        'flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all min-h-[44px]',
                        item.count === 0 && 'opacity-40 cursor-not-allowed',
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
                      'rounded-xl border p-3 text-left transition-all min-h-[44px]',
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
                      'rounded-xl border p-3 text-left transition-all min-h-[44px]',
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
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer min-h-[44px] inline-flex items-center justify-center',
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
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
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
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer min-h-[44px] inline-flex items-center justify-center',
                        passThreshold === t
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-900 dark:text-emerald-300'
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
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-1.5 sm:py-2.5 text-xs font-medium text-[var(--text-primary)] min-h-[44px]"
                    >
                      <span className="min-w-0 flex-1">{item.label}</span>
                      <span className="inline-flex h-11 w-11 sm:h-auto sm:w-auto items-center justify-center shrink-0">
                        <input
                          type="checkbox"
                          checked={item.checked}
                          data-testid={`test-toggle-${item.id}`}
                          onChange={(e) => item.set(e.target.checked)}
                          className="h-5 w-5 sm:h-4 sm:w-4 accent-indigo-500 cursor-pointer"
                        />
                      </span>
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
                        'rounded-xl border px-2 sm:px-2.5 py-2 text-xs font-medium transition-all min-h-[44px] inline-flex items-center justify-center text-center leading-tight cursor-pointer',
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
                    'flex w-full cursor-pointer items-center justify-between rounded-xl border border-[var(--border-subtle)] px-3.5 py-2.5 text-xs font-medium transition-all min-h-[44px]',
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
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer min-h-[44px] inline-flex items-center justify-center',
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
                  <span className="text-xs font-mono text-amber-800 dark:text-amber-300 font-semibold">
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
                        'rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums transition-all cursor-pointer min-h-[44px] inline-flex items-center justify-center',
                        negativeMarkingPenalty === opt.penalty
                          ? 'border-amber-500 bg-amber-500/20 text-amber-900 dark:text-amber-200'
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
              className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer min-h-[44px]"
            >
              <History className="h-4 w-4 text-indigo-400" />
              <span>Test History ({testHistory.length})</span>
            </button>
            <button
              type="button"
              onClick={() => startTest()}
              data-testid="test-start-button"
              className="btn-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-sm font-semibold shadow-sm hover:opacity-95 min-h-[44px]"
            >
              Start Practice Test
              <ArrowRight className="h-4 w-4" />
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
                  onClick={() => setShowAbandonModal(true)}
                  className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                    title={`Matching merges cards; ${totalCardsCovered} total cards are tested by these ${questions.length} questions`}
                  >
                    ({totalCardsCovered} cards tested)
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
                  className="inline-flex h-11 min-w-[44px] sm:min-w-0 sm:h-8 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 sm:px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                    'inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all',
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
                  onClick={handleRequestSubmit}
                  data-testid="test-submit-button"
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 cursor-pointer"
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
                      'relative inline-flex h-11 min-w-[44px] sm:h-7 sm:min-w-[28px] items-center justify-center rounded-lg border px-1.5 text-xs sm:text-[11px] font-semibold tabular-nums transition-all',
                      isSectionLocked && 'opacity-40 cursor-not-allowed',
                      i === currentIdx
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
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
              <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-indigo-900 dark:text-indigo-300 uppercase">
                {currentQuestion.type === 'mc'
                  ? 'Multiple Choice'
                  : currentQuestion.type === 'tf'
                    ? 'True / False'
                    : currentQuestion.type === 'matching'
                      ? 'Matching Matrix'
                      : 'Written Response'}
              </span>
              <div className="flex items-center gap-2">
                {negativeMarkingPenalty > 0 && (
                  <span className="text-[11px] font-mono text-amber-800 dark:text-amber-300 font-semibold">
                    Wrong answer: -{negativeMarkingPenalty} marks · Skip: 0 marks
                  </span>
                )}
                <button
                  type="button"
                  data-testid="test-quick-edit-card-btn"
                  onClick={() => setQuickEditCard(currentQuestion.card)}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-lg p-2.5 sm:p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  title="Quick-edit this card"
                  aria-label="Quick-edit card"
                >
                  <Pencil className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
              </div>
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
              <div className="mt-5 grid grid-cols-1 gap-2 sm:gap-2.5 sm:grid-cols-2">
                {currentQuestion.mcOptions.map((opt, idx) => {
                  const chosen = responses[currentQuestion.id]?.userAnswer === opt;
                  const isLocked = testFormat === 'instant' && Boolean(responses[currentQuestion.id]?.instantChecked);
                  return (
                    <button
                      key={`${currentQuestion.id}-opt-${idx}`}
                      type="button"
                      disabled={isLocked}
                      data-testid={`test-mc-option-${idx}`}
                      onClick={() => handleSelectOption(currentQuestion, opt)}
                      className={cx(
                        'group flex min-h-[44px] items-start gap-2 sm:gap-2.5 rounded-xl sm:rounded-2xl border p-2.5 sm:p-3.5 text-left transition-all',
                        isLocked ? 'cursor-default opacity-90' : 'cursor-pointer',
                        chosen
                          ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                          : cx(
                              'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)]',
                              !isLocked && 'hover:border-[var(--accent)]/60 hover:bg-[var(--surface-subtle)]',
                            ),
                      )}
                    >
                      <span
                        className={cx(
                          'inline-flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-[6px] mt-[1px] border bg-[var(--surface-inset)] text-[11px] sm:text-xs font-semibold tabular-nums',
                          chosen
                            ? 'border-[var(--accent)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)]',
                          !isLocked && 'group-hover:border-[var(--accent)] group-hover:text-[var(--text-primary)]',
                        )}
                      >
                        {idx + 1}
                      </span>
                      <div className="flex-1 min-w-0 text-xs leading-snug sm:leading-relaxed sm:text-sm">
                        <FormattedOptionText text={opt} />
                      </div>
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
                    const isLocked = testFormat === 'instant' && Boolean(responses[currentQuestion.id]?.instantChecked);
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={isLocked}
                        data-testid={`test-tf-${val.toLowerCase()}`}
                        onClick={() => handleSelectOption(currentQuestion, val)}
                        className={cx(
                          'rounded-2xl border py-3 text-sm font-semibold transition-all',
                          isLocked && 'cursor-default opacity-90',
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
                <div className="flex gap-2">
                  <input
                    type="text"
                    data-testid="test-written-input"
                    value={responses[currentQuestion.id]?.userAnswer ?? ''}
                    disabled={testFormat === 'instant' && Boolean(responses[currentQuestion.id]?.instantChecked)}
                    onChange={(e) => handleWrittenChange(currentQuestion, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (testFormat === 'instant') {
                          if (!responses[currentQuestion.id]?.instantChecked) {
                            handleCheckWrittenInstant(currentQuestion);
                          } else if (currentIdx < questions.length - 1) {
                            setCurrentIdx((i) => i + 1);
                          }
                        } else if (currentIdx < questions.length - 1) {
                          setCurrentIdx((i) => i + 1);
                        }
                      }
                    }}
                    placeholder="Enter your answer..."
                    className="flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-80"
                  />
                  {testFormat === 'instant' && !responses[currentQuestion.id]?.instantChecked && (
                    <button
                      type="button"
                      data-testid="test-check-answer-btn"
                      onClick={() => handleCheckWrittenInstant(currentQuestion)}
                      className="rounded-2xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                    >
                      Check
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Instant Check Feedback Banner */}
            {testFormat === 'instant' &&
              (currentQuestion.type === 'written'
                ? responses[currentQuestion.id]?.instantChecked
                : responses[currentQuestion.id]?.answered) && (
                <div
                  data-testid="test-instant-feedback"
                  className={cx(
                    'mt-4 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold',
                    responses[currentQuestion.id]?.isCorrect
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-300',
                  )}
                >
                  <div className="flex items-center gap-2">
                    {responses[currentQuestion.id]?.isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <span>
                      {responses[currentQuestion.id]?.isCorrect
                        ? 'Instant Check: Correct!'
                        : `Expected: ${currentQuestion.expectedAnswer}`}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] opacity-80">
                    {responses[currentQuestion.id]?.isCorrect
                      ? `+${currentQuestion.marks ?? 1} mark`
                      : '0 marks'}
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
                className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] disabled:opacity-40"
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
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Skip (0 pts)
                  </button>
                )}

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        testFormat === 'instant' &&
                        currentQuestion.type === 'written' &&
                        !responses[currentQuestion.id]?.instantChecked
                      ) {
                        handleCheckWrittenInstant(currentQuestion);
                        return;
                      }
                      setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
                    }}
                    data-testid="test-next-question"
                    className="btn-primary inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Next Question
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestSubmit}
                    data-testid="test-submit-bottom-btn"
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 cursor-pointer"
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
                <div
                  className={cx(
                    'relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4',
                    reportStats.passed
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-rose-500/40 bg-rose-500/10',
                  )}
                >
                  <div className="text-center tabular-nums">
                    <div
                      data-testid="test-score-percentage"
                      className="text-2xl font-extrabold text-[var(--text-primary)]"
                    >
                      {reportStats.pct}%
                    </div>
                    <div
                      className={cx(
                        'text-[10px] font-bold uppercase',
                        reportStats.passed
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-rose-800 dark:text-rose-300',
                      )}
                    >
                      {reportStats.passed ? reportStats.gradeLabel : 'Failed'}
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
                          ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                          : 'border border-rose-500/30 bg-rose-500/15 text-rose-800 dark:text-rose-300',
                      )}
                    >
                      {reportStats.passed ? 'Passed' : 'Failed'}
                      <span className="text-[10px] opacity-80 font-normal">
                        ({reportStats.pct}% · {passThreshold}% req)
                      </span>
                    </span>
                    {reportStats.passed ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        <Trophy className="h-3.5 w-3.5" />
                        {reportStats.gradeLabel}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 px-3 py-0.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
                        Needs Review
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">
                    Diagnostic Exam Report
                  </h2>
                  <div className="mt-2 space-y-0.5 text-xs tabular-nums">
                    <div data-testid="test-headline-marks" className="font-semibold text-[var(--text-primary)]">
                      Marks: {reportStats.earnedMarks}/{reportStats.totalMarks} ({reportStats.pct}%)
                    </div>
                    <div data-testid="test-headline-questions" className="text-[var(--text-secondary)]">
                      Questions correct: {reportStats.correct}/{reportStats.total} · {reportStats.total - reportStats.correct - reportStats.unansweredCount} incorrect · {reportStats.unansweredCount} unanswered
                    </div>
                  </div>
                  <div className="mt-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    <div className="font-semibold text-[var(--text-primary)]">
                      Marks Model &amp; Grade Thresholds
                    </div>
                    <div className="mt-1">
                      MC = 1 mark · True/False = 1 mark · Written = 1 mark (smart grading) · Matching = 1 mark per pair.
                    </div>
                    <div className="mt-0.5">
                      Distinction ≥ 85% · Merit ≥ 70% · Pass ≥ 50% · Needs Review &lt; 50%.
                    </div>
                    {currentAttempt && currentAttempt.negativeMarkingPenalty > 0 ? (
                      <div className="mt-0.5 text-amber-800 dark:text-amber-300 font-medium">
                        Negative Marking: -{currentAttempt.negativeMarkingPenalty} marks per wrong answer · Skipped/unanswered: 0 marks.
                      </div>
                    ) : null}
                  </div>
                  {negativeMarkingPenalty > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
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
                        <span className="text-[11px] text-amber-300">
                          · -{reportStats.examScores.penaltyDeducted} penalty ·{' '}
                          {reportStats.examScores.skippedCount} skipped
                        </span>
                      </span>
                      <span>
                        · Completed in {formatMmSs(elapsedSec)} · {reportStats.missedCards.length}{' '}
                        missed {reportStats.missedCards.length === 1 ? 'card' : 'cards'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2 text-xs text-[var(--text-secondary)] tabular-nums">
                      Completed in {formatMmSs(elapsedSec)} · {reportStats.missedCards.length}{' '}
                      missed {reportStats.missedCards.length === 1 ? 'card' : 'cards'}
                    </div>
                  )}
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
                        className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-sm hover:opacity-95"
                      >
                        <Sparkles className="h-3.5 w-3.5 fill-current" />
                        Practice Missed in Learn Mode
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  data-testid="test-new-test"
                  onClick={() => {
                    clearActiveTestReportId();
                    setPhase('config');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] cursor-pointer"
                >
                  New Test
                </button>
              </div>
            </div>

            {/* Suggested Remediation Guidance for Failed Test or Missed Cards */}
            {(!reportStats.passed || reportStats.missedCards.length > 0) && (
              <div
                data-testid="test-remediation-guidance"
                className="mt-6 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {reportStats.passed ? 'Targeted Revision Recommended' : 'Test Not Passed · Remediation Path'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      You missed {reportStats.missedCards.length} {reportStats.missedCards.length === 1 ? 'concept' : 'concepts'}. Reinforce them in Learn Mode before re-attempting the full test.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {onPracticeMissedInLearn && (
                    <button
                      type="button"
                      data-testid="test-guidance-practice-learn"
                      onClick={() =>
                        onPracticeMissedInLearn(
                          reportStats.missedCards.map((c) => c.id),
                        )
                      }
                      className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm hover:opacity-95 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5 fill-current" />
                      <span>Practice {reportStats.missedCards.length} Missed in Learn Mode</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="test-guidance-retest"
                    onClick={() => startTest(reportStats.missedCards)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retest {reportStats.missedCards.length} Missed Questions</span>
                  </button>
                </div>
              </div>
            )}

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

            {/* Breakdown by Topic */}
            {Object.keys(reportStats.byTag).length > 0 && (
              <div data-testid="test-topic-breakdown" className="mt-5 border-t border-[var(--border-subtle)] pt-4">
                <div className="mb-2.5 text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                  Performance by Topic
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {Object.entries(reportStats.byTag).map(([tag, stat]) => {
                    const pct = stat.totalMarks > 0 ? Math.round((stat.earnedMarks / stat.totalMarks) * 100) : 0;
                    const isPassed = pct >= (currentAttempt?.passThreshold ?? 50);
                    return (
                      <div key={tag} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 text-xs">
                        <div className="flex items-center justify-between gap-1 font-semibold text-[var(--text-primary)]">
                          <span className="truncate">{tag}</span>
                          <span className={cx('text-[10px] font-bold uppercase shrink-0', isPassed ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold')}>
                            {isPassed ? 'Pass' : 'Review'}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
                          <span>{stat.correct}/{stat.total} questions · {stat.earnedMarks}/{stat.totalMarks} marks ({pct}%)</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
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
                    { id: 'all', label: `All (${currentAttempt ? currentAttempt.questions.length : questions.length})` },
                    {
                      id: 'incorrect',
                      label: `Incorrect (${currentAttempt ? currentAttempt.questions.filter((q) => !q.isCorrect).length : questions.length - reportStats.correct})`,
                    },
                    {
                      id: 'flagged',
                      label: `Flagged (${currentAttempt ? currentAttempt.questions.filter((q) => q.flagged).length : Object.values(flagged).filter(Boolean).length})`,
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
              {(currentAttempt ? currentAttempt.questions : questions)
                .filter((q) => {
                  const isCorrect = 'isCorrect' in q ? q.isCorrect : Boolean(responses[q.id]?.isCorrect);
                  const isFlagged = 'flagged' in q ? Boolean(q.flagged) : Boolean(flagged[q.id]);
                  if (reviewFilter === 'incorrect') return !isCorrect;
                  if (reviewFilter === 'flagged') return isFlagged;
                  return true;
                })
                .map((q, idx) => {
                  const hq = currentAttempt?.questions.find((item) => item.id === q.id);
                  const r = responses[q.id];
                  const isCorrect = hq ? hq.isCorrect : Boolean(r?.isCorrect);
                  const isOverridden = hq ? Boolean(hq.overridden) : Boolean(r?.overridden);
                  const isFlagged = hq ? Boolean(hq.flagged) : Boolean(flagged[q.id]);
                  const earnedMarks = hq ? hq.earnedMarks : (r?.earnedMarks ?? (isCorrect ? (('marks' in q ? (q as any).marks : undefined) ?? 1) : 0));
                  const totalMarks = hq ? hq.totalMarks : (('marks' in q ? (q as any).marks : undefined) ?? (('matchingItems' in q && q.matchingItems) ? q.matchingItems.length : 1));
                  const userAns = hq ? hq.userAnswer : (r?.skipped ? '(Skipped)' : (r?.answered ? r.userAnswer : '(Unanswered)'));
                  const origAns = hq?.originalUserAnswer || r?.originalUserAnswer || userAns;
                  const matchingItems = hq?.matchingItems ?? ('matchingItems' in q ? q.matchingItems : undefined);
                  const matchingAnswers = hq?.matchingAnswers ?? r?.matchingAnswers;
                  const whyText = hq ? hq.whyExplanation : (aiWhyByQuestionId[q.id] ?? (r?.overridden ? 'Overridden as correct by user.' : buildDeterministicWhyExplanation({
                    type: q.type,
                    promptText: q.promptText,
                    expectedAnswer: q.expectedAnswer,
                    userAnswer: userAns,
                    isCorrect,
                    tfDisplayedAnswer: 'tfDisplayedAnswer' in q ? q.tfDisplayedAnswer : undefined,
                    tfIsTrue: 'tfIsTrue' in q ? q.tfIsTrue : undefined,
                    matchingItems,
                    matchingAnswers,
                  })));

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
                          {isFlagged && (
                            <span
                              data-testid={`test-flagged-indicator-${q.id}`}
                              className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
                            >
                              Flagged
                            </span>
                          )}
                          <span
                            data-testid={`test-question-marks-${q.id}`}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-mono font-bold text-[var(--text-secondary)] tabular-nums"
                          >
                            {earnedMarks} / {totalMarks} marks
                          </span>
                          <button
                            type="button"
                            data-testid={`test-explain-gemini-${q.id}`}
                            onClick={() => {
                              const card = allVisibleCards.find((c) => c.id === q.id) || {
                                id: q.id,
                                front: q.promptText,
                                back: q.expectedAnswer,
                                deckId: deck.id,
                                reps: 0,
                                interval: 0,
                                easeFactor: 2.5,
                                dueDate: '2026-10-16',
                                state: 'new' as const,
                                createdAt: Date.now(),
                                tags: hq?.cardTags ?? ('card' in q ? q.card.tags : undefined),
                              };
                              setExplainCard(card);
                              const apiKey = readSetting(GEMINI_API_KEY_STORAGE);
                              if (apiKey && !aiWhyByQuestionId[q.id]) {
                                const prompt = buildOneLineGeminiWhyPrompt(
                                  card,
                                  userAns,
                                  isCorrect,
                                  deck.name,
                                  q.promptText,
                                  q.expectedAnswer,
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
                            className="btn-ai"
                            title="Explain with Gemini"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Explain with Gemini</span>
                          </button>
                          {isOverridden && (
                            <span
                              data-testid="test-override-audit-marker"
                              className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300 uppercase"
                            >
                              Overridden by learner · originally: {origAns}
                            </span>
                          )}
                          {!isCorrect && Boolean(userAns && userAns !== '(Unanswered)' && userAns !== '(Skipped)' && userAns !== 'Unanswered' && userAns !== 'Skipped' && !userAns.startsWith('(Skipped') && userAns.trim()) && !isOverridden && (
                            <button
                              type="button"
                              data-testid={`test-override-${q.id}`}
                              onClick={() => {
                                setPendingOverride({
                                  id: q.id,
                                  index: idx,
                                  currentMarks: earnedMarks,
                                  fullMarks: totalMarks,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Override: Mark as Correct
                            </button>
                          )}
                        </div>
                      </div>

                      {q.type === 'matching' && matchingItems ? (
                        <div className="mt-3 space-y-2">
                          <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                            Pair-by-Pair Matching Breakdown ({earnedMarks}/{matchingItems.length} pairs correct)
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {matchingItems.map((item) => {
                              const userChoice = matchingAnswers?.[item.cardId];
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
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                            <span className="block text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                              Your Response
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              {userAns && (userAns.startsWith('(Skipped') || userAns === 'Skipped' || userAns === '(Skipped - 0 marks)')
                                ? 'Unanswered (Skipped - 0 marks)'
                                : !userAns || userAns === '(Unanswered)' || userAns === 'Unanswered'
                                  ? 'Unanswered (0 marks)'
                                  : userAns}
                            </span>
                          </div>
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                            <span className="block text-[10px] font-bold text-emerald-800 dark:text-emerald-300 uppercase">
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
                        className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-2 text-xs text-[var(--text-secondary)] leading-relaxed"
                      >
                        <span className="font-semibold text-[var(--text-primary)]">Why: </span>
                        <span>
                          {whyText}
                        </span>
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
                  className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                                'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shrink-0',
                                attempt.passed
                                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-800 dark:text-rose-300',
                              )}
                            >
                              {attempt.passed ? attempt.gradeLabel : 'Needs Review'}
                            </span>
                          </div>
                          <div className="mt-1.5 space-y-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                            <div>{dateStr} · {formatMmSs(attempt.elapsedSec)} duration</div>
                            <div className="font-medium text-[var(--text-primary)]">
                              Marks: {attempt.rawMarks}/{attempt.totalMarks} ({attempt.rawPct}%) · Net: {attempt.netMarks}/{attempt.totalMarks} ({attempt.netPct}%)
                            </div>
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
                            {selectedAttempt.deckName} · {selectedAttempt.passed ? selectedAttempt.gradeLabel : 'Failed (Needs Review)'}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                            Raw: {selectedAttempt.rawMarks}/{selectedAttempt.totalMarks} (
                            {selectedAttempt.rawPct}%) · Net: {selectedAttempt.netMarks}/
                            {selectedAttempt.totalMarks} ({selectedAttempt.netPct}%)
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                            Questions correct: {selectedAttempt.correctCount}/{selectedAttempt.questionCount} · {selectedAttempt.questionCount - selectedAttempt.correctCount - selectedAttempt.skippedCount} incorrect · {selectedAttempt.skippedCount} unanswered
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        <div className="font-semibold text-[var(--text-primary)]">
                          Marks Model &amp; Grade Thresholds
                        </div>
                        <div className="mt-0.5">
                          Distinction ≥ 85% · Merit ≥ 70% · Pass ≥ 50% · Needs Review &lt; 50%.
                        </div>
                        {selectedAttempt.negativeMarkingPenalty > 0 && (
                          <div className="mt-0.5 text-amber-800 dark:text-amber-300 font-medium">
                            Negative Marking: -{selectedAttempt.negativeMarkingPenalty} marks per wrong answer · Skipped/unanswered: 0 marks.
                          </div>
                        )}
                      </div>

                      {(() => {
                        const historyTopics = selectedAttempt.byTag ?? computeAttemptTopicBreakdown(selectedAttempt.questions);
                        if (!historyTopics || Object.keys(historyTopics).length === 0) return null;
                        return (
                          <div data-testid="test-history-topic-breakdown" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5 space-y-2">
                            <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                              Performance by Topic
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {Object.entries(historyTopics).map(([tag, stat]) => {
                                const marksPct = stat.totalMarks > 0 ? Math.round((stat.earnedMarks / stat.totalMarks) * 100) : 0;
                                const isPassed = marksPct >= (selectedAttempt.passThreshold ?? 50);
                                return (
                                  <div key={tag} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2 text-xs">
                                    <div className="flex items-center justify-between gap-1 font-semibold text-[var(--text-primary)]">
                                      <span className="truncate">{tag}</span>
                                      <span className={cx('text-[10px] font-bold uppercase shrink-0', isPassed ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold')}>
                                        {isPassed ? 'Pass' : 'Review'}
                                      </span>
                                    </div>
                                    <div className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                                      {stat.correct}/{stat.total} questions · {stat.earnedMarks}/{stat.totalMarks} marks ({marksPct}%)
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}

                      <div className="space-y-2.5">
                        {selectedAttempt.questions.map((hq, qIdx) => (
                          <div
                            key={`${selectedAttempt.id}-${hq.id}-${qIdx}`}
                            className={cx(
                              'rounded-xl border p-3 text-xs space-y-1.5',
                              hq.isCorrect
                                ? 'border-emerald-500/25 bg-emerald-500/5'
                                : 'border-rose-500/25 bg-rose-500/5',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--text-primary)]">
                              <span>
                                Q{qIdx + 1} · {hq.promptText}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {hq.flagged && (
                                  <span
                                    data-testid={`test-history-flagged-${hq.id}`}
                                    className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
                                  >
                                    <Bookmark className="h-3 w-3 fill-current" />
                                    Flagged
                                  </span>
                                )}
                                {hq.overridden && (
                                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300 uppercase">
                                    Overridden
                                  </span>
                                )}
                                <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                                  {hq.earnedMarks}/{hq.totalMarks} marks
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              <span className="font-medium text-[var(--text-primary)]">Your response: </span>
                              <span>{hq.userAnswer}</span>
                            </div>
                            {!hq.isCorrect && (
                              <div className="text-[11px] text-emerald-400">
                                <span className="font-medium text-[var(--text-primary)]">Expected: </span>
                                <span>{hq.expectedAnswer}</span>
                              </div>
                            )}
                            <div className="text-[11px] text-[var(--text-muted)]">
                              <strong className="text-[var(--text-secondary)]">Why: </strong>
                              <span>{hq.whyExplanation}</span>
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

      {showAbandonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-base font-bold text-[var(--text-primary)]">Abandon Practice Test?</h3>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Your test progress and answers will be lost. Are you sure you want to return to test setup?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAbandonModal(false)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-card)] cursor-pointer"
              >
                Continue Test
              </button>
              <button
                type="button"
                data-testid="test-confirm-abandon"
                onClick={() => {
                  setShowAbandonModal(false);
                  setPhase('config');
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                Abandon Test
              </button>
            </div>
          </div>
        </div>
      )}

      {showUnansweredModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-base font-bold text-[var(--text-primary)]">Unanswered Questions</h3>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              You have <strong className="text-[var(--text-primary)]">{unansweredIndices.length}</strong> unanswered {unansweredIndices.length === 1 ? 'question' : 'questions'} (Q{unansweredIndices.join(', Q')}).
              {negativeMarkingPenalty > 0
                ? ' Unanswered questions score 0 marks, avoiding wrong-answer penalties.'
                : ' Unanswered questions will receive 0 marks.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowUnansweredModal(false);
                  if (unansweredIndices[0] !== undefined) {
                    setCurrentIdx(unansweredIndices[0] - 1);
                  }
                }}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-card)] cursor-pointer"
              >
                Review Questions
              </button>
              <button
                type="button"
                data-testid="test-confirm-submit-unanswered"
                onClick={() => {
                  setShowUnansweredModal(false);
                  handleSubmitTest();
                }}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Submit Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingOverride && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-[var(--text-primary)]">Confirm Override</h3>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              This will mark Question {pendingOverride.index + 1} as correct and add{' '}
              <strong className="text-emerald-400 font-semibold">
                +{pendingOverride.fullMarks - pendingOverride.currentMarks} mark{pendingOverride.fullMarks - pendingOverride.currentMarks === 1 ? '' : 's'}
              </strong>{' '}
              to your score. The original answer will be audited in your report and test history.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingOverride(null)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-card)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="test-confirm-override"
                onClick={() => {
                  handleOverrideQuestion(pendingOverride.id);
                  setPendingOverride(null);
                }}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
              >
                Confirm Override
              </button>
            </div>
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

      {quickEditCard && (
        <EditCardModal
          open={Boolean(quickEditCard)}
          card={quickEditCard}
          deckName={deck.name}
          onClose={() => setQuickEditCard(null)}
          onSave={(patch) => {
            const targetDeckId =
              (quickEditCard as SRSCard & { sourceDeckId?: string }).sourceDeckId ?? deck.id;
            optionalStore?.updateCard(targetDeckId, quickEditCard.id, patch);
            const updatedCard: SRSCard = {
              ...quickEditCard,
              ...patch,
            };
            setQuestions((prev) =>
              prev.map((q) => {
                if (q.card.id !== updatedCard.id) return q;
                if (q.type === 'matching') {
                  return { ...q, card: updatedCard };
                }
                const resolved = resolvePromptAndAnswer(updatedCard, direction, true);
                const nextMcOptions =
                  q.type === 'mc' && q.mcOptions && q.mcCorrectIndex !== undefined
                    ? q.mcOptions.map((opt, idx) =>
                        idx === q.mcCorrectIndex ? resolved.answerText : opt,
                      )
                    : q.mcOptions;
                const nextTfDisplayed =
                  q.type === 'tf' && q.tfIsTrue ? resolved.answerText : q.tfDisplayedAnswer;
                return {
                  ...q,
                  card: updatedCard,
                  promptText: resolved.promptText,
                  expectedAnswer: resolved.answerText,
                  promptLabel: resolved.promptLabel,
                  answerLabel: resolved.answerLabel,
                  alternateAnswers: resolved.alternateAnswers,
                  mcOptions: nextMcOptions,
                  tfDisplayedAnswer: nextTfDisplayed,
                };
              }),
            );
            setQuickEditCard(null);
          }}
        />
      )}
    </div>
  );
}
