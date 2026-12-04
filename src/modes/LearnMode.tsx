import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  HelpCircle,
  Pencil,
  RotateCcw,
  Settings2,
  Shuffle,
  Sparkles,
  Star,
  Target,
  Trophy,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { Confetti } from '../components/Confetti';
import { FormattedCardText } from '../components/FormattedCardText';
import { FormattedOptionText } from '../components/FormattedOptionText';
import { GeminiExplainModal } from '../components/GeminiExplainModal';
import { EditCardModal } from '../components/EditCardModal';
import { Modal } from '../components/Modal';
import { StudyStopwatch } from '../components/StudyStopwatch';
import {
  buildMultipleChoiceOptions,
  buildTrueFalseQuestion,
  checkWrittenAnswer,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { speak, ttsSupported } from '../lib/tts';
import { cx } from '../lib/util';
import { readSetting, writeSetting } from '../lib/repo';
import { srsToday } from '../lib/date';
import { isFeatureEnabled, setFeatureEnabled } from '../lib/features/featureSettings';
import {
  buildAdaptiveRoundQueue,
  computeAnswerTransition,
  computeOverrideTransition,
  computeMasteryPercentage,
  computeAccuracyPercentage,
  DEFAULT_LEARN_OPTIONS,
  determineQuestionKind,
  deterministicHash,
  formatCheckpointBannerText,
  formatFeedbackCopy,
  LEARN_DAILY_PROGRESS_KEY,
  readDailyMasteryGoal,
  readStoredLearnOptions,
  writeDailyMasteryGoal,
  writeStoredLearnOptions,
  type LearnOptions,
  type MasteryStage,
  type QueueItem,
  type RoundHistoryEntry,
} from '../lib/learn/learnEngine';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { useOptionalStore } from '../store/StoreContext';

export type { MasteryStage };

export function getCardPositionExplanation(
  card: SRSCard,
  item: QueueItem,
  _misses: number,
  _stage: MasteryStage,
  _pips: number,
): string {
  if (item.interleavedStrike) {
    return 'Interleaved for strike 2 retrieval practice';
  }
  if (item.requeued) {
    return 'Re-queued for spaced recovery practice after miss';
  }
  const lapses = card.lapses ?? 0;
  const ease = Math.round((card.easeFactor ?? 2.5) * 100);
  if (lapses > 0 && ease < 250) {
    return `Positioned early because of ${lapses} previous ${lapses === 1 ? 'lapse' : 'lapses'} and low ease (${ease}%)`;
  }
  if (lapses > 0) {
    return `Positioned early because of ${lapses} previous ${lapses === 1 ? 'lapse' : 'lapses'}`;
  }
  if (ease < 250) {
    return `Positioned early because of low ease (${ease}%)`;
  }
  if (card.testMisses && card.testMisses > 0) {
    return `Positioned early due to ${card.testMisses} previous test ${card.testMisses === 1 ? 'miss' : 'misses'}`;
  }
  if ((card.reps ?? 0) === 0 || card.state === 'new') {
    return 'New card introduced according to session size';
  }
  return 'Scheduled for spaced retrieval practice';
}

export function buildLearnCardExplanation(
  card: SRSCard,
  userAnswer: string,
  isCorrect: boolean,
  isSkipped: boolean,
  kind: 'mc' | 'tf' | 'written' | 'matching',
  pool: SRSCard[],
  tfDisplayedAnswer?: string,
  tfIsTrue?: boolean,
  writtenFeedback?: string,
  promptText?: string,
  expectedAnswer?: string,
): string {
  const promptFact = (promptText ?? card.front).trim();
  const expectedFact = (expectedAnswer ?? card.back).trim();

  // Find a distinct concept in the pool to contrast
  const alternateCard = pool.find((c) => c.id !== card.id);
  const altPrompt = alternateCard ? (alternateCard.front || alternateCard.back).trim() : null;
  const altAnswer = alternateCard ? (alternateCard.back || alternateCard.front).trim() : null;

  if (isSkipped) {
    const contrast = altPrompt
      ? ` · distinct from "${altPrompt}"${altAnswer ? ` ("${altAnswer}")` : ''}`
      : altAnswer
        ? ` · distinct from "${altAnswer}"`
        : '';
    return `Study this answer · for "${promptFact}", the key fact is "${expectedFact}"${contrast}. We will ask again later this round.`;
  }

  if (kind === 'matching') {
    if (isCorrect) {
      return `All matching pairs correctly matched! Key principle for "${promptFact}": "${expectedFact}".`;
    }
    return `Matching exercise completed (${userAnswer}). Key principle for "${promptFact}": "${expectedFact}".`;
  }

  if (kind === 'tf') {
    if (tfIsTrue) {
      return isCorrect
        ? `Correct! "${promptFact}" is accurately defined as "${expectedFact}".`
        : `Statement was actually True: "${promptFact}" is correctly defined as "${expectedFact}".`;
    }
    return isCorrect
      ? `Correct! Statement is False: "${promptFact}" requires "${expectedFact}", not "${tfDisplayedAnswer || 'the distractor shown'}".`
      : `Statement was False: "${promptFact}" requires "${expectedFact}", not "${tfDisplayedAnswer || 'the distractor shown'}".`;
  }

  if (kind === 'written') {
    if (writtenFeedback && (writtenFeedback.startsWith('Partially') || writtenFeedback.startsWith('Close enough'))) {
      return `${writtenFeedback}. Complete target answer: "${expectedFact}".`;
    }
    if (isCorrect) {
      const contrast = altAnswer ? ` · distinguished from related concept "${altAnswer}"` : '';
      return `Correct! For "${promptFact}", the definitive answer is "${expectedFact}"${contrast}.`;
    }
    return `Key distinguishing fact for "${promptFact}": the required answer is "${expectedFact}". Your response "${userAnswer}" does not match.`;
  }

  // Multiple Choice
  if (isCorrect) {
    const contrast = altAnswer && altPrompt
      ? ` · distinguished from "${altAnswer}" which defines "${altPrompt}"`
      : '';
    return `Correct! "${expectedFact}" is the definitive answer for "${promptFact}"${contrast}.`;
  }

  const distractorCard = pool.find(
    (c) => c.id !== card.id && (c.back === userAnswer || c.front === userAnswer),
  );
  if (distractorCard) {
    return `You selected "${userAnswer}", which actually defines "${distractorCard.front}". Key fact for "${promptFact}": "${expectedFact}".`;
  }

  return `Key fact for "${promptFact}": the correct answer is "${expectedFact}", not "${userAnswer}".`;
}

interface LearnCheckpoint {
  deckId: string;
  options?: LearnOptions;
  roundNumber: number;
  mastery: Record<string, MasteryStage>;
  stagePips?: Record<string, number>;
  roundQueue: QueueItem[];
  roundIndex: number;
  roundHistory: RoundHistoryEntry[];
  totalAnswered: number;
  totalCorrect: number;
  cardStreaks: Record<string, number>;
  cardMisses: Record<string, number>;
  timestamp: number;
  firstTryCorrectCount?: number;
  wrongAnswerCount?: number;
  dontKnowCount?: number;
  sessionMissedCardIds?: string[];
}

interface FeedbackState {
  queueItem: QueueItem;
  card: SRSCard;
  correct: boolean;
  skipped: boolean;
  userAnswer: string;
  expectedAnswer: string;
  promptText: string;
  promptLabel: string;
  answerLabel: string;
  newStage: MasteryStage;
  newPips: number;
  advancedStage: boolean;
  streakBeforeAttempt: number;
  missesBeforeAttempt: number;
  builtinExplanation?: string;
  writtenStatus?: 'correct' | 'close' | 'partial' | 'incorrect';
  writtenFeedback?: string;
  overridden?: boolean;
  matchingItems?: { cardId: string; promptText: string; correctAnswer: string }[];
  matchingAnswers?: Record<string, string>;
}

export interface LearnModeProps {
  deck: Deck;
  initialCardIds?: string[];
  initialLimit?: number;
  initialTags?: string[];
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onNavigate?: (mode: string) => void;
  onSelectSource?: (sourceId: string) => void;
  onStartTest?: () => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
  onToggleStar?: (cardId: string, starred: boolean) => void;
}

function readDailyMasteredCount(): number {
  try {
    const raw = readSetting(LEARN_DAILY_PROGRESS_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { date?: string; count?: number };
    const today = srsToday();
    if (parsed && parsed.date === today && typeof parsed.count === 'number') {
      return Math.max(0, Math.round(parsed.count));
    }
  } catch {
    /* ignore */
  }
  return 0;
}

function writeDailyMasteredCount(count: number): void {
  const today = srsToday();
  writeSetting(
    LEARN_DAILY_PROGRESS_KEY,
    JSON.stringify({ date: today, count: Math.max(0, Math.round(count)) }),
  );
}

export function LearnMode({
  deck,
  initialCardIds,
  initialLimit,
  initialTags,
  onExit,
  onSwitchMode,
  onNavigate,
  onSelectSource,
  onStartTest,
  onSyncSrs,
  onToggleStar,
}: LearnModeProps) {
  const optionalStore = useOptionalStore();
  const visibleCards = useMemo(() => deck.cards.filter((c) => !c.hidden), [deck.cards]);
  const visibleIdSet = useMemo(() => new Set(visibleCards.map((c) => c.id)), [visibleCards]);

  const checkpointKey = `recall.learn.session.${deck.id}`;

  const loadCheckpoint = useCallback((): LearnCheckpoint | null => {
    try {
      const raw = readSetting(checkpointKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as LearnCheckpoint;
      if (parsed && parsed.deckId === deck.id && parsed.roundQueue && parsed.roundQueue.length > 0) {
        // Strip any hidden cards from roundQueue, mastery, stagePips, and roundHistory
        const validQueue = parsed.roundQueue.filter((item) => visibleIdSet.has(item.cardId));
        if (validQueue.length === 0) {
          writeSetting(checkpointKey, null);
          return null;
        }
        const validMastery: Record<string, MasteryStage> = {};
        const validPips: Record<string, number> = {};
        const validStreaks: Record<string, number> = {};
        const validMisses: Record<string, number> = {};
        for (const c of visibleCards) {
          if (parsed.mastery && parsed.mastery[c.id] !== undefined) {
            validMastery[c.id] = parsed.mastery[c.id];
          }
          if (parsed.stagePips && parsed.stagePips[c.id] !== undefined) {
            validPips[c.id] = parsed.stagePips[c.id];
          }
          if (parsed.cardStreaks && parsed.cardStreaks[c.id] !== undefined) {
            validStreaks[c.id] = parsed.cardStreaks[c.id];
          }
          if (parsed.cardMisses && parsed.cardMisses[c.id] !== undefined) {
            validMisses[c.id] = parsed.cardMisses[c.id];
          }
        }
        const validHistory = (parsed.roundHistory || []).filter((h) => visibleIdSet.has(h.cardId));
        const validIndex = Math.min(parsed.roundIndex ?? 0, Math.max(0, validQueue.length - 1));

        return {
          ...parsed,
          roundQueue: validQueue,
          roundIndex: validIndex,
          mastery: validMastery,
          stagePips: validPips,
          cardStreaks: validStreaks,
          cardMisses: validMisses,
          roundHistory: validHistory,
          firstTryCorrectCount: parsed.firstTryCorrectCount ?? parsed.totalCorrect ?? 0,
          wrongAnswerCount: parsed.wrongAnswerCount ?? 0,
          dontKnowCount: parsed.dontKnowCount ?? 0,
          sessionMissedCardIds: (parsed.sessionMissedCardIds || []).filter((id) => visibleIdSet.has(id)),
        };
      }
    } catch {
      /* ignore */
    }
    return null;
  }, [checkpointKey, deck.id, visibleCards, visibleIdSet]);

  const initialCheckpoint = useMemo(() => loadCheckpoint(), [loadCheckpoint]);

  const [options, setOptions] = useState<LearnOptions>(() => {
    // 1. If active checkpoint has saved options, maintain exact session scope
    if (initialCheckpoint?.options) {
      return {
        ...DEFAULT_LEARN_OPTIONS,
        ...initialCheckpoint.options,
        cardLimit: initialLimit && initialLimit < visibleCards.length ? initialLimit : initialCheckpoint.options.cardLimit,
        dailyMasteryGoal: readDailyMasteryGoal(readSetting),
      };
    }
    // 2. Otherwise load globally persisted options
    const stored = readStoredLearnOptions(readSetting);
    return {
      ...stored,
      cardLimit: initialLimit && initialLimit < visibleCards.length ? initialLimit : stored.cardLimit,
      dailyMasteryGoal: readDailyMasteryGoal(readSetting),
    };
  });

  const updateOptions = useCallback(
    (patchOrFn: Partial<LearnOptions> | ((prev: LearnOptions) => LearnOptions)) => {
      setOptions((prev) => {
        const next = typeof patchOrFn === 'function' ? patchOrFn(prev) : { ...prev, ...patchOrFn };
        writeStoredLearnOptions(writeSetting, readSetting, next);
        return next;
      });
    },
    [],
  );

  const [linkGameResults, setLinkGameResults] = useState<boolean>(() =>
    isFeatureEnabled('linkGameResults'),
  );
  const [dailyMasteredToday, setDailyMasteredToday] = useState<number>(() =>
    readDailyMasteredCount(),
  );
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [geminiCard, setGeminiCard] = useState<SRSCard | null>(null);
  const [quickEditCard, setQuickEditCard] = useState<SRSCard | null>(null);
  const [cardOverrides, setCardOverrides] = useState<Record<string, Partial<SRSCard>>>({});
  const optionsPanelRef = useRef<HTMLDivElement>(null);
  const gearButtonRef = useRef<HTMLButtonElement>(null);

  // Session stats & exit tracking
  const sessionStartTimeRef = useRef<number>(Date.now());
  const roundStartTimeRef = useRef<number>(Date.now());
  const [showExitModal, setShowExitModal] = useState(false);
  const [confirmingOverride, setConfirmingOverride] = useState(false);
  const [sessionFirstTryCorrectCount, setSessionFirstTryCorrectCount] = useState<number>(
    () => initialCheckpoint?.firstTryCorrectCount ?? 0,
  );
  const [roundFirstTryCorrectCount, setRoundFirstTryCorrectCount] = useState<number>(0);
  const [roundQuestionsAnswered, setRoundQuestionsAnswered] = useState<number>(0);
  const [wrongAnswerCount, setWrongAnswerCount] = useState<number>(
    () => initialCheckpoint?.wrongAnswerCount ?? 0,
  );
  const [dontKnowCount, setDontKnowCount] = useState<number>(
    () => initialCheckpoint?.dontKnowCount ?? 0,
  );
  const [sessionMissedCardIds, setSessionMissedCardIds] = useState<string[]>(
    () => initialCheckpoint?.sessionMissedCardIds ?? [],
  );
  const [roundMissedCardIds, setRoundMissedCardIds] = useState<string[]>([]);
  const maxRoundCompletedRef = useRef<number>(0);

  // Listen for feature setting changes from SettingsModal
  useEffect(() => {
    const handleFeatureChanged = () => {
      setLinkGameResults(isFeatureEnabled('linkGameResults'));
    };
    window.addEventListener('recall:feature-settings-changed', handleFeatureChanged);
    return () => window.removeEventListener('recall:feature-settings-changed', handleFeatureChanged);
  }, []);

  // Dismiss options panel on Escape or outside click/touch
  useEffect(() => {
    if (!optionsOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOptionsOpen(false);
      }
    };
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        optionsPanelRef.current &&
        !optionsPanelRef.current.contains(e.target as Node) &&
        !gearButtonRef.current?.contains(e.target as Node)
      ) {
        setOptionsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [optionsOpen]);

  const prevPoolRef = useRef<SRSCard[]>([]);
  const prevPoolKeyRef = useRef<string>('');

  const poolKey = useMemo(() => {
    return `${deck.id}:${visibleCards.map((c) => `${c.id}_${c.starred ? 1 : 0}`).join(',')}:${initialCardIds?.join(',') || ''}:${initialTags?.join(',') || ''}:${options.starredOnly}:${options.cardLimit}`;
  }, [deck.id, visibleCards, initialCardIds, initialTags, options.starredOnly, options.cardLimit]);

  const activePool = useMemo(() => {
    if (prevPoolKeyRef.current === poolKey && prevPoolRef.current.length > 0) {
      return prevPoolRef.current;
    }
    let list = visibleCards;
    if (initialCardIds && initialCardIds.length > 0) {
      const idSet = new Set(initialCardIds);
      const filtered = list.filter((c) => idSet.has(c.id));
      if (filtered.length > 0) list = filtered;
    }
    if (initialTags && initialTags.length > 0) {
      const tagSet = new Set(initialTags);
      const filtered = list.filter((c) => c.tags && c.tags.some((t) => tagSet.has(t)));
      if (filtered.length > 0) list = filtered;
    }
    if (options.starredOnly) {
      const starred = list.filter((c) => c.starred);
      if (starred.length > 0) list = starred;
    }
    if (options.cardLimit > 0) {
      list = list.slice(0, options.cardLimit);
    }
    prevPoolKeyRef.current = poolKey;
    prevPoolRef.current = list;
    return list;
  }, [visibleCards, initialCardIds, initialTags, options.starredOnly, options.cardLimit, poolKey]);

  const [mastery, setMastery] = useState<Record<string, MasteryStage>>(() => {
    if (initialCheckpoint?.mastery) {
      return initialCheckpoint.mastery;
    }
    const init: Record<string, MasteryStage> = {};
    for (const c of activePool) init[c.id] = 0;
    return init;
  });

  const [stagePips, setStagePips] = useState<Record<string, number>>(() => {
    if (initialCheckpoint?.stagePips) {
      return initialCheckpoint.stagePips;
    }
    const init: Record<string, number> = {};
    for (const c of activePool) init[c.id] = 0;
    return init;
  });

  const [roundNumber, setRoundNumber] = useState<number>(() => initialCheckpoint?.roundNumber ?? 1);
  const [roundQueue, setRoundQueue] = useState<QueueItem[]>(() => initialCheckpoint?.roundQueue ?? []);
  const [roundIndex, setRoundIndex] = useState<number>(() => initialCheckpoint?.roundIndex ?? 0);
  const [roundHistory, setRoundHistory] = useState<RoundHistoryEntry[]>(
    () => initialCheckpoint?.roundHistory ?? [],
  );
  const [showRoundCheckpoint, setShowRoundCheckpoint] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [writtenInput, setWrittenInput] = useState('');
  const [retypeInput, setRetypeInput] = useState('');
  const [totalAnswered, setTotalAnswered] = useState<number>(() => initialCheckpoint?.totalAnswered ?? 0);
  const [totalCorrect, setTotalCorrect] = useState<number>(() => initialCheckpoint?.totalCorrect ?? 0);
  const [cardStreaks, setCardStreaks] = useState<Record<string, number>>(() => initialCheckpoint?.cardStreaks ?? {});
  const [cardMisses, setCardMisses] = useState<Record<string, number>>(() => initialCheckpoint?.cardMisses ?? {});
  const [resumedCheckpoint, setResumedCheckpoint] = useState<boolean>(() => Boolean(initialCheckpoint));
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Auto-close config panel when round or question advances
  useEffect(() => {
    setOptionsOpen(false);
  }, [roundIndex, roundNumber]);

  const writtenInputRef = useRef<HTMLInputElement | null>(null);
  const attemptCounterRef = useRef(1);
  const isFirstMountRef = useRef(true);

  const saveCheckpoint = useCallback(
    (
      newRoundNumber: number,
      newMastery: Record<string, MasteryStage>,
      newPips: Record<string, number>,
      newQueue: QueueItem[],
      newIndex: number,
      newHistory: RoundHistoryEntry[],
      newAnswered: number,
      newCorrect: number,
      newStreaks: Record<string, number>,
      newMisses: Record<string, number>,
      savedFirstTryCorrect?: number,
      savedWrong?: number,
      savedDontKnow?: number,
      savedMissedIds?: string[],
    ) => {
      const data: LearnCheckpoint = {
        deckId: deck.id,
        roundNumber: newRoundNumber,
        mastery: newMastery,
        stagePips: newPips,
        roundQueue: newQueue,
        roundIndex: newIndex,
        roundHistory: newHistory,
        totalAnswered: newAnswered,
        totalCorrect: newCorrect,
        cardStreaks: newStreaks,
        cardMisses: newMisses,
        timestamp: Date.now(),
        firstTryCorrectCount: savedFirstTryCorrect ?? sessionFirstTryCorrectCount,
        wrongAnswerCount: savedWrong ?? wrongAnswerCount,
        dontKnowCount: savedDontKnow ?? dontKnowCount,
        sessionMissedCardIds: savedMissedIds ?? sessionMissedCardIds,
      };
      writeSetting(checkpointKey, JSON.stringify(data));
    },
    [
      checkpointKey,
      deck.id,
      sessionFirstTryCorrectCount,
      wrongAnswerCount,
      dontKnowCount,
      sessionMissedCardIds,
    ],
  );

  const clearCheckpoint = useCallback(() => {
    writeSetting(checkpointKey, null);
    setResumedCheckpoint(false);
  }, [checkpointKey]);

  const buildRoundQueue = useCallback(
    (
      pool: SRSCard[],
      currentMastery: Record<string, MasteryStage>,
      currentPips: Record<string, number>,
      opts: LearnOptions,
      missesMap: Record<string, number> = {},
      rNum = 1,
    ): QueueItem[] => {
      return buildAdaptiveRoundQueue(
        pool,
        currentMastery,
        currentPips,
        opts,
        missesMap,
        linkGameResults,
        rNum,
        () => attemptCounterRef.current++,
      );
    },
    [linkGameResults],
  );

  // Initialize or rebuild when activePool or scope options change
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      if (initialCheckpoint && initialCheckpoint.roundQueue && initialCheckpoint.roundQueue.length > 0) {
        return; // Retain loaded checkpoint
      }
    }
    const nextMastery: Record<string, MasteryStage> = {};
    const nextPips: Record<string, number> = {};
    for (const c of activePool) {
      nextMastery[c.id] = mastery[c.id] ?? 0;
      nextPips[c.id] = stagePips[c.id] ?? 0;
    }
    setMastery(nextMastery);
    setStagePips(nextPips);
    const initialQ = buildRoundQueue(activePool, nextMastery, nextPips, options, cardMisses, roundNumber);
    setRoundQueue(initialQ);
    setRoundIndex(0);
    setRoundHistory([]);
    setShowRoundCheckpoint(false);
    setFeedback(null);
    setWrittenInput('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePool, options.starredOnly, options.shuffleCards, options.cardLimit, options.roundSize, linkGameResults]);

  // Keep unvisited queue items' question kind synchronized when user toggles MC/TF/Written mid-round
  useEffect(() => {
    setRoundQueue((prev) =>
      prev.map((item, idx) => {
        if (idx < roundIndex) return item;
        const card = activePool.find((c) => c.id === item.cardId);
        if (!card) return item;
        const nextKind = determineQuestionKind(
          card,
          item.stageAtAttempt,
          options,
          cardMisses[card.id] ?? 0,
          item.pipsAtAttempt ?? 0,
        );
        return nextKind === item.kind ? item : { ...item, kind: nextKind };
      }),
    );
  }, [options.enableMc, options.enableTf, options.enableWritten, options.direction, activePool, roundIndex, cardMisses]);

  const counts = useMemo(() => {
    let stillLearning = 0;
    let familiar = 0;
    let mastered = 0;
    for (const c of activePool) {
      const st = mastery[c.id] ?? 0;
      if (st === 0) stillLearning++;
      else if (st === 1) familiar++;
      else mastered++;
    }
    return { stillLearning, familiar, mastered, total: activePool.length };
  }, [activePool, mastery]);

  const masteryPct = computeMasteryPercentage(counts.mastered, counts.familiar, counts.total);
  const goalThreshold = options.masteryGoal ?? 100;
  const goalReached = counts.total > 0 && masteryPct >= goalThreshold;
  const allMastered = counts.total > 0 && counts.mastered === counts.total;
  const dailyGoalTarget = options.dailyMasteryGoal ?? 0;
  const dailyGoalMet = dailyGoalTarget > 0 && dailyMasteredToday >= dailyGoalTarget;
  const currentItem = roundQueue[roundIndex] ?? null;
  const rawCurrentCard = useMemo(
    () => activePool.find((c) => c.id === currentItem?.cardId) ?? null,
    [activePool, currentItem],
  );
  const currentCard = useMemo(
    () =>
      rawCurrentCard && cardOverrides[rawCurrentCard.id]
        ? { ...rawCurrentCard, ...cardOverrides[rawCurrentCard.id] }
        : rawCurrentCard,
    [rawCurrentCard, cardOverrides],
  );
  const effectiveVisibleCards = useMemo(
    () => visibleCards.map((c) => (cardOverrides[c.id] ? { ...c, ...cardOverrides[c.id] } : c)),
    [visibleCards, cardOverrides],
  );
  const effectiveActivePool = useMemo(
    () => activePool.map((c) => (cardOverrides[c.id] ? { ...c, ...cardOverrides[c.id] } : c)),
    [activePool, cardOverrides],
  );

  const resolvedPrompt = useMemo(() => {
    if (!currentCard || !currentItem) return null;
    const preferConcise = (mastery[currentCard.id] ?? 0) >= 1;
    return resolvePromptAndAnswer(currentCard, options.direction, preferConcise);
  }, [currentCard, currentItem, mastery, options.direction]);

  const mcData = useMemo(() => {
    if (!currentCard || !currentItem || !resolvedPrompt) return null;
    return buildMultipleChoiceOptions(
      currentCard,
      effectiveVisibleCards.length >= 4 ? effectiveVisibleCards : effectiveActivePool,
      resolvedPrompt.answerSide,
      currentItem.seed,
    );
  }, [currentCard, currentItem, resolvedPrompt, effectiveVisibleCards, effectiveActivePool]);

  const tfData = useMemo(() => {
    if (!currentCard || !currentItem || !resolvedPrompt) return null;
    return buildTrueFalseQuestion(
      currentCard,
      effectiveVisibleCards.length >= 2 ? effectiveVisibleCards : effectiveActivePool,
      resolvedPrompt.answerSide,
      currentItem.seed,
    );
  }, [currentCard, currentItem, resolvedPrompt, effectiveVisibleCards, effectiveActivePool]);

  const matchingData = useMemo(() => {
    if (!currentCard || currentItem?.kind !== 'matching') return null;
    const pool = effectiveActivePool.length >= 3 ? effectiveActivePool : effectiveVisibleCards;
    if (pool.length < 3) return null;

    const otherCards = pool.filter((c) => c.id !== currentCard.id);
    const countNeeded = Math.min(3, otherCards.length);
    const sortedOthers = [...otherCards].sort((a, b) => {
      const hashA = deterministicHash(a.id, currentItem.seed + 11);
      const hashB = deterministicHash(b.id, currentItem.seed + 11);
      return hashA - hashB;
    });
    const chosenOthers = sortedOthers.slice(0, countNeeded);
    const combinedCards = [currentCard, ...chosenOthers];
    const items = combinedCards.map((c) => {
      const res = resolvePromptAndAnswer(c, options.direction, true);
      return {
        cardId: c.id,
        promptText: res.promptText,
        correctAnswer: res.answerText,
      };
    });
    const shuffledAnswers = [...items.map((it) => it.correctAnswer)].sort((a, b) => {
      const hashA = deterministicHash(a, currentItem.seed + 17);
      const hashB = deterministicHash(b, currentItem.seed + 17);
      return hashA - hashB;
    });

    return {
      items,
      shuffledAnswers,
    };
  }, [currentCard, currentItem, effectiveActivePool, effectiveVisibleCards, options.direction]);

  const [matchingAnswers, setMatchingAnswers] = useState<Record<string, string>>({});
  const [activeMatchingPromptId, setActiveMatchingPromptId] = useState<string | null>(null);

  useEffect(() => {
    setMatchingAnswers({});
    setActiveMatchingPromptId(matchingData?.items[0]?.cardId ?? null);
  }, [currentItem?.queueId, matchingData]);

  useEffect(() => {
    if (currentItem?.kind === 'written' && !feedback && !showRoundCheckpoint) {
      const timer = setTimeout(() => writtenInputRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
  }, [currentItem, feedback, showRoundCheckpoint]);

  const advanceToNextInRound = useCallback(
    (
      updatedMastery: Record<string, MasteryStage>,
      updatedPips: Record<string, number>,
      updatedQueue: QueueItem[],
      pendingMissedCardId?: string | null,
    ) => {
      // Deferred Weak Spots miss recording: only commit to store when advancing from a wrong answer without override
      if (pendingMissedCardId) {
        optionalStore?.recordCardMiss(pendingMissedCardId, 'game');
      }

      setFeedback(null);
      setWrittenInput('');
      setRetypeInput('');

      const nextIdx = roundIndex + 1;
      const remainingUnmastered = activePool.some((c) => (updatedMastery[c.id] ?? 0) < 2);

      if (!remainingUnmastered) {
        clearCheckpoint();
        setShowRoundCheckpoint(false);
        return;
      }

      if (nextIdx >= updatedQueue.length) {
        setShowRoundCheckpoint(true);
      } else {
        setRoundIndex(nextIdx);
        saveCheckpoint(
          roundNumber,
          updatedMastery,
          updatedPips,
          updatedQueue,
          nextIdx,
          roundHistory,
          totalAnswered,
          totalCorrect,
          cardStreaks,
          cardMisses,
        );
      }
    },
    [
      roundIndex,
      activePool,
      clearCheckpoint,
      saveCheckpoint,
      roundNumber,
      roundHistory,
      totalAnswered,
      totalCorrect,
      cardStreaks,
      cardMisses,
      optionalStore,
    ],
  );

  const handleStartNextRound = useCallback(() => {
    const nextRound = roundNumber + 1;
    const nextQ = buildRoundQueue(activePool, mastery, stagePips, options, cardMisses, nextRound);
    setRoundNumber(nextRound);
    setRoundQueue(nextQ);
    setRoundIndex(0);
    setRoundHistory([]);
    setRoundMissedCardIds([]);
    setRoundFirstTryCorrectCount(0);
    setRoundQuestionsAnswered(0);
    maxRoundCompletedRef.current = 0;
    roundStartTimeRef.current = Date.now();
    setShowRoundCheckpoint(false);
    setFeedback(null);
    setWrittenInput('');
    saveCheckpoint(
      nextRound,
      mastery,
      stagePips,
      nextQ,
      0,
      [],
      totalAnswered,
      totalCorrect,
      cardStreaks,
      cardMisses,
    );
  }, [
    activePool,
    buildRoundQueue,
    mastery,
    stagePips,
    options,
    cardMisses,
    roundNumber,
    saveCheckpoint,
    totalAnswered,
    totalCorrect,
    cardStreaks,
  ]);

  const submitAnswer = useCallback(
    (isCorrect: boolean, userAnswer: string, skipped = false) => {
      if (!currentItem || !currentCard || !resolvedPrompt || feedback) return;

      setOptionsOpen(false);

      const streakBeforeAttempt = cardStreaks[currentCard.id] ?? 0;
      const missesBeforeAttempt = cardMisses[currentCard.id] ?? 0;
      const prevStage = mastery[currentCard.id] ?? 0;

      const transition = computeAnswerTransition({
        currentItem,
        currentCard,
        isCorrect,
        skipped,
        mastery,
        stagePips,
        cardStreaks,
        cardMisses,
        roundQueue,
        roundIndex,
        roundHistory,
        options,
        nextSeed: attemptCounterRef.current++,
      });

      setCardStreaks(transition.nextStreaks);
      setCardMisses(transition.nextMisses);
      setMastery(transition.updatedMastery);
      setStagePips(transition.updatedPips);
      setRoundQueue(transition.nextRoundQueue);
      setRoundHistory(transition.updatedHistory);

      const nextAnswered = totalAnswered + 1;
      const nextCorrect = isCorrect ? totalCorrect + 1 : totalCorrect;
      setTotalAnswered(nextAnswered);
      if (isCorrect) {
        setTotalCorrect(nextCorrect);
      }

      if (isCorrect && transition.advancedStage && transition.newStage === 2 && prevStage < 2) {
        const nextDaily = dailyMasteredToday + 1;
        setDailyMasteredToday(nextDaily);
        writeDailyMasteredCount(nextDaily);
      }

      if (isCorrect) {
        if (transition.srsRating && options.syncSrs && onSyncSrs) {
          onSyncSrs(currentCard.id, transition.srsRating);
        } else {
          optionalStore?.recordCardsCovered(1);
        }
      } else {
        optionalStore?.recordCardsCovered(1);
      }

      let masteredCount = 0;
      let familiarCount = 0;
      for (const c of activePool) {
        const st = transition.updatedMastery[c.id] ?? 0;
        if (st === 2) masteredCount++;
        else if (st === 1) familiarCount++;
      }
      const pct = computeMasteryPercentage(masteredCount, familiarCount, activePool.length);
      if (pct >= (options.masteryGoal ?? 100)) {
        clearCheckpoint();
      } else {
        saveCheckpoint(
          roundNumber,
          transition.updatedMastery,
          transition.updatedPips,
          transition.nextRoundQueue,
          roundIndex,
          transition.updatedHistory,
          nextAnswered,
          nextCorrect,
          transition.nextStreaks,
          transition.nextMisses,
        );
      }

      let writtenStatus: 'correct' | 'close' | 'partial' | 'incorrect' | undefined;
      let writtenFeedback: string | undefined;

      if (currentItem.kind === 'written' && !skipped && userAnswer) {
        const gradeRes = checkWrittenAnswer(
          userAnswer,
          resolvedPrompt.answerText,
          resolvedPrompt.alternateAnswers,
        );
        writtenStatus = gradeRes.status;
        writtenFeedback = gradeRes.feedbackText;
      }

      const explanation = buildLearnCardExplanation(
        currentCard,
        userAnswer,
        isCorrect,
        skipped,
        currentItem.kind,
        visibleCards,
        tfData?.displayedAnswer,
        tfData?.isTrue,
        writtenFeedback,
        resolvedPrompt.promptText,
        resolvedPrompt.answerText,
      );

      setRoundQuestionsAnswered((n) => n + 1);

      // Track session and round metrics for accuracy
      const isFirstTryForThisQuestion = !currentItem.requeued;
      if (isFirstTryForThisQuestion && isCorrect) {
        setSessionFirstTryCorrectCount((n) => n + 1);
        setRoundFirstTryCorrectCount((n) => n + 1);
      }
      if (!isCorrect) {
        if (skipped) {
          setDontKnowCount((n) => n + 1);
        } else {
          setWrongAnswerCount((n) => n + 1);
        }
        setSessionMissedCardIds((prev) => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
        setRoundMissedCardIds((prev) => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
      }

      setFeedback({
        queueItem: currentItem,
        card: currentCard,
        correct: isCorrect,
        skipped,
        userAnswer,
        expectedAnswer: resolvedPrompt.answerText,
        promptText: resolvedPrompt.promptText,
        promptLabel: resolvedPrompt.promptLabel,
        answerLabel: resolvedPrompt.answerLabel,
        newStage: transition.newStage,
        newPips: transition.newPips,
        advancedStage: transition.advancedStage,
        streakBeforeAttempt,
        missesBeforeAttempt,
        builtinExplanation: explanation,
        writtenStatus,
        writtenFeedback,
        matchingItems: currentItem.kind === 'matching' ? matchingData?.items : undefined,
        matchingAnswers: currentItem.kind === 'matching' ? { ...matchingAnswers } : undefined,
      });
    },
    [
      currentItem,
      currentCard,
      resolvedPrompt,
      feedback,
      mastery,
      stagePips,
      cardStreaks,
      cardMisses,
      totalAnswered,
      totalCorrect,
      roundHistory,
      roundQueue,
      options,
      onSyncSrs,
      optionalStore,
      roundIndex,
      activePool,
      clearCheckpoint,
      saveCheckpoint,
      roundNumber,
      dailyMasteredToday,
      visibleCards,
      tfData?.displayedAnswer,
      tfData?.isTrue,
      matchingData,
      matchingAnswers,
    ],
  );

  const handleOverrideCorrect = useCallback(() => {
    if (!feedback || feedback.correct || feedback.skipped) return;
    const card = feedback.card;
    const prevStage = feedback.queueItem.stageAtAttempt;

    const overrideRes = computeOverrideTransition({
      currentItem: feedback.queueItem,
      currentCard: card,
      masteryAfterWrong: mastery,
      pipsAfterWrong: stagePips,
      streaksAfterWrong: cardStreaks,
      missesAfterWrong: cardMisses,
      streakBeforeAttempt: feedback.streakBeforeAttempt,
      missesBeforeAttempt: feedback.missesBeforeAttempt,
      roundQueueAfterWrong: roundQueue,
      roundIndex,
      roundHistoryAfterWrong: roundHistory,
      options,
      nextSeed: attemptCounterRef.current++,
    });

    setMastery(overrideRes.updatedMastery);
    setStagePips(overrideRes.updatedPips);
    setCardStreaks(overrideRes.nextStreaks);
    setCardMisses(overrideRes.nextMisses);
    setRoundQueue(overrideRes.nextRoundQueue);
    setRoundHistory(overrideRes.updatedHistory);
    setTotalCorrect((n) => n + 1);
    if (!feedback.queueItem.requeued) {
      setSessionFirstTryCorrectCount((n) => n + 1);
      setRoundFirstTryCorrectCount((n) => n + 1);
    }
    setWrongAnswerCount((n) => Math.max(0, n - 1));
    setSessionMissedCardIds((prev) => prev.filter((id) => id !== card.id));
    setRoundMissedCardIds((prev) => prev.filter((id) => id !== card.id));

    if (overrideRes.advancedStage && overrideRes.newStage === 2 && prevStage < 2) {
      const nextDaily = dailyMasteredToday + 1;
      setDailyMasteredToday(nextDaily);
      writeDailyMasteredCount(nextDaily);
    }

    if (overrideRes.srsRating && options.syncSrs && onSyncSrs) {
      onSyncSrs(card.id, overrideRes.srsRating);
    }

    setFeedback((prev) =>
      prev
        ? {
            ...prev,
            correct: true,
            overridden: true,
            newStage: overrideRes.newStage,
            newPips: overrideRes.newPips,
            advancedStage: overrideRes.advancedStage,
          }
        : null,
    );

    saveCheckpoint(
      roundNumber,
      overrideRes.updatedMastery,
      overrideRes.updatedPips,
      overrideRes.nextRoundQueue,
      roundIndex,
      overrideRes.updatedHistory,
      totalAnswered,
      totalCorrect + 1,
      overrideRes.nextStreaks,
      overrideRes.nextMisses,
    );
  }, [
    feedback,
    mastery,
    stagePips,
    cardStreaks,
    cardMisses,
    roundQueue,
    roundIndex,
    roundHistory,
    options,
    dailyMasteredToday,
    onSyncSrs,
    saveCheckpoint,
    roundNumber,
    totalAnswered,
    totalCorrect,
  ]);

  const executeResetSession = useCallback(() => {
    setConfirmResetOpen(false);
    clearCheckpoint();
    setResumedCheckpoint(false);
    const fresh: Record<string, MasteryStage> = {};
    const freshPips: Record<string, number> = {};
    for (const c of activePool) {
      fresh[c.id] = 0;
      freshPips[c.id] = 0;
    }
    setMastery(fresh);
    setStagePips(freshPips);
    setRoundNumber(1);
    setCardStreaks({});
    setCardMisses({});
    const initialQ = buildRoundQueue(activePool, fresh, freshPips, options, {}, 1);
    setRoundQueue(initialQ);
    setRoundIndex(0);
    setRoundHistory([]);
    setShowRoundCheckpoint(false);
    setFeedback(null);
    setWrittenInput('');
    setTotalAnswered(0);
    setTotalCorrect(0);
    setSessionFirstTryCorrectCount(0);
    setRoundFirstTryCorrectCount(0);
    setRoundQuestionsAnswered(0);
    setWrongAnswerCount(0);
    setDontKnowCount(0);
    setSessionMissedCardIds([]);
    setRoundMissedCardIds([]);
    maxRoundCompletedRef.current = 0;
  }, [activePool, buildRoundQueue, clearCheckpoint, options]);

  const handleResetSession = useCallback(() => {
    setConfirmResetOpen(true);
  }, []);

  // Keyboard shortcuts for MC (1-4), TF (1/2 or T/F), and advancing feedback / round checkpoint
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (geminiCard || quickEditCard) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (showRoundCheckpoint) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleStartNextRound();
        }
        return;
      }

      if (feedback) {
        if (!inInput && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          advanceToNextInRound(
            mastery,
            stagePips,
            roundQueue,
            feedback.correct ? null : feedback.card.id,
          );
        }
        return;
      }

      if (inInput || !currentItem) return;

      if (currentItem.kind === 'mc' && mcData) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          const chosen = mcData.options[idx];
          if (chosen !== undefined) {
            e.preventDefault();
            submitAnswer(idx === mcData.correctIndex, chosen, false);
          }
        }
      } else if (currentItem.kind === 'tf' && tfData) {
        if (e.key === '1' || e.key.toLowerCase() === 't') {
          e.preventDefault();
          submitAnswer(tfData.isTrue === true, 'True', false);
        } else if (e.key === '2' || e.key.toLowerCase() === 'f') {
          e.preventDefault();
          submitAnswer(tfData.isTrue === false, 'False', false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    geminiCard,
    quickEditCard,
    showRoundCheckpoint,
    feedback,
    currentItem,
    mcData,
    tfData,
    handleStartNextRound,
    advanceToNextInRound,
    mastery,
    stagePips,
    roundQueue,
    submitAnswer,
  ]);

  if (activePool.length === 0) {
    return (
      <div className="relative w-full h-full max-h-dvh overflow-y-auto flex flex-col p-3 sm:p-6 lg:p-8">
        <div className="mx-auto my-auto max-w-2xl py-12 text-center">
          <div className="glass-panel rounded-3xl p-8">
            <p className="text-base font-medium text-[var(--text-primary)]">
              No cards available for Learn Mode in this set.
            </p>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[var(--accent-foreground)]" />
                Back
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const totalInRound = Math.max(1, roundQueue.length);
  const rawCompletedInRound = showRoundCheckpoint
    ? totalInRound
    : Math.min(totalInRound, roundIndex + (feedback ? 1 : 0));
  const completedInRound = Math.max(maxRoundCompletedRef.current, rawCompletedInRound);
  maxRoundCompletedRef.current = completedInRound;
  const roundProgressPct = totalInRound > 0 ? Math.min(100, Math.round((completedInRound / totalInRound) * 100)) : 0;
  const baseRoundCardsCount = useMemo(() => {
    const ids = new Set(roundQueue.filter((item) => !item.requeued).map((item) => item.cardId));
    return ids.size;
  }, [roundQueue]);
  const requeuedMissesCount = useMemo(() => {
    return roundQueue.filter((item) => item.requeued).length;
  }, [roundQueue]);
  const remainingInRound = Math.max(0, totalInRound - completedInRound);
  const roundMissedSet = useMemo(() => new Set(roundMissedCardIds), [roundMissedCardIds]);
  const cardsAdvancedClean = useMemo(
    () => roundHistory.filter((item) => !roundMissedSet.has(item.cardId)),
    [roundHistory, roundMissedSet],
  );
  const activeScopeTypesSummary = useMemo(() => {
    const types = [options.enableMc && 'MC', options.enableTf && 'TF', options.enableWritten && 'Written'].filter(Boolean);
    return types.length > 0 ? types.join(' + ') : 'MC';
  }, [options.enableMc, options.enableTf, options.enableWritten]);

  const handleExitClick = useCallback(() => {
    if (totalAnswered === 0) {
      onExit?.();
    } else {
      setShowExitModal(true);
    }
  }, [totalAnswered, onExit]);

  const activeCardPips = feedback
    ? feedback.newPips
    : currentCard
      ? (stagePips[currentCard.id] ?? currentItem?.pipsAtAttempt ?? 0)
      : 0;

  const parentFolder = deck.folderId ? optionalStore?.getFolder(deck.folderId) : undefined;

  return (
    <div
      className="relative w-full h-full max-h-dvh overflow-x-hidden overflow-y-hidden flex flex-col bg-[var(--bg-base)] box-border"
      style={{ height: 'var(--visual-viewport-height, 100%)' }}
    >
      {/* Sleek 2px Animated Progress Line spanning top of study stage */}
      <div className="absolute top-0 left-0 right-0 h-[2px] w-full overflow-hidden bg-slate-200 dark:bg-white/[0.08] z-50">
        <motion.div
          className="h-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]"
          initial={false}
          animate={{ width: `${roundProgressPct}%` }}
          transition={{ type: 'spring', stiffness: 140, damping: 22 }}
        />
      </div>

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
              data-testid="learn-exit-button"
              onClick={handleExitClick}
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
              currentMode="learn"
              onSelectMode={onSwitchMode}
              compact
              includeAllGames
            />
          </div>
        )}

        <div className="flex items-center justify-end shrink-0">
          <StudyStopwatch paused={allMastered || goalReached} compact />
        </div>
      </header>

      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-2 pt-2 pb-6 sm:px-6 lg:px-8 flex flex-col justify-start md:justify-center">
        <div className="study-stage-aurora mx-auto md:my-auto flex w-full max-w-4xl flex-col gap-2.5 sm:gap-4 pb-4 sm:pb-8">
          {/* Top Mastery & Round Progress Bar */}
          <div className="glass-panel relative z-40 !overflow-visible rounded-xl sm:rounded-2xl p-2.5 sm:px-5 sm:py-3">
            {/* Row 1: Controls & Stage Badges */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2.5">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                {onExit && (
                  <button
                    type="button"
                    onClick={handleExitClick}
                    className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] shrink-0"
                    title="Exit Learn Mode"
                    aria-label="Exit Learn Mode"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}

                {onSelectSource ? (
                  <div className="hidden sm:inline-flex items-center">
                    <StudySourceSelector
                      currentDeckId={deck.id}
                      currentDeckName={deck.name}
                      onSelectSource={onSelectSource}
                    />
                  </div>
                ) : (
                  <span className="hidden sm:inline text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate max-w-[140px] sm:max-w-xs">
                    {deck.name}
                  </span>
                )}

                {/* Compact Round Badge */}
                <span
                  data-testid="learn-adaptive-badge"
                  title="Weighted by card ease, lapses, and misses with expanding in-session spacing"
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--border-subtle)]/40 text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold tracking-wider uppercase font-mono"
                >
                  <Sparkles className="h-3 w-3 opacity-70" />
                  Round {roundNumber}
                </span>

                {/* Active Session Pill */}
                <span
                  data-testid="learn-active-scope-banner"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] font-mono"
                >
                  <span>{options.cardLimit > 0 ? `${options.cardLimit} cards` : `${activePool.length} cards`}</span>
                  <span>·</span>
                  <span>{activeScopeTypesSummary}</span>
                </span>

                {dailyGoalTarget > 0 && (
                  <span
                    data-testid="learn-daily-goal-badge"
                    className={cx(
                      'inline-flex items-center gap-1 rounded-full border px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold tabular-nums font-mono',
                      dailyGoalMet
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)]',
                    )}
                  >
                    <Target className="h-3 w-3" />
                    {dailyMasteredToday}/{dailyGoalTarget} today
                    {dailyGoalMet ? ' · Goal met!' : ''}
                  </span>
                )}
              </div>

              {/* Stage Counts + Shuffle + Settings */}
              <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 text-[11px] sm:text-xs tabular-nums w-full sm:w-auto flex-wrap sm:flex-nowrap">
                <div className="flex items-center gap-1 sm:gap-2 flex-wrap min-w-0">
                  <span
                    data-testid="learn-count-still-learning"
                    className="inline-flex items-center gap-1 rounded-md sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 sm:px-2.5 py-0.5 sm:py-1 text-[var(--text-secondary)] font-mono text-[10px] sm:text-xs"
                  >
                    <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-[var(--state-learning)]" />
                    <span className="hidden sm:inline">Still </span>Learning:{' '}
                    <strong className="text-[var(--text-primary)]">{counts.stillLearning}</strong>
                  </span>
                  <span
                    data-testid="learn-count-familiar"
                    className="inline-flex items-center gap-1 rounded-md sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 sm:px-2.5 py-0.5 sm:py-1 text-[var(--text-secondary)] font-mono text-[10px] sm:text-xs"
                  >
                    <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-[var(--state-new)]" />
                    Familiar: <strong className="text-[var(--text-primary)]">{counts.familiar}</strong>
                  </span>
                  <span
                    data-testid="learn-count-mastered"
                    className="inline-flex items-center gap-1 rounded-md sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 sm:px-2.5 py-0.5 sm:py-1 text-[var(--text-secondary)] font-mono text-[10px] sm:text-xs"
                  >
                    <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-[var(--state-review)]" />
                    Mastered: <strong className="text-[var(--text-primary)]">{counts.mastered}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-0">
                  <button
                    type="button"
                    onClick={() => {
                      setOptions((o) => ({ ...o, shuffleCards: !o.shuffleCards }));
                    }}
                    data-testid="learn-shuffle-button"
                    className={cx(
                      'inline-flex h-11 w-11 sm:h-8 sm:w-auto sm:px-2.5 items-center justify-center gap-1.5 rounded-lg sm:rounded-xl border text-xs font-semibold transition-colors cursor-pointer shrink-0',
                      options.shuffleCards
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                    title="Toggle Shuffle"
                    aria-label="Toggle Shuffle"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Shuffle</span>
                  </button>

                  <button
                    ref={gearButtonRef}
                    type="button"
                    onClick={() => setOptionsOpen((v) => !v)}
                    data-testid="learn-options-button"
                    className="inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-lg sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                    title="Learn Options"
                    aria-label="Learn Options"
                  >
                    <Settings2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Row 2: Sleek Unified Progress Bar */}
            <div className="mt-1.5 sm:mt-2.5 space-y-1 sm:space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span
                  data-testid="learn-mastery-percentage"
                  title="Mastery = (Mastered + 0.5 × Familiar) / session cards"
                  className="font-semibold text-[var(--text-primary)] tabular-nums"
                >
                  {masteryPct}% Mastery
                </span>
                <span className="text-[11px] font-mono text-[var(--text-tertiary)] tabular-nums">
                  Round {completedInRound}/{totalInRound} ({roundProgressPct}%)
                  <span className="sr-only">
                    {` (${completedInRound} of ${totalInRound} questions · ${baseRoundCardsCount} cards · ${completedInRound} answered · ${requeuedMissesCount} re-queued${remainingInRound > 0 ? ` · ${remainingInRound} remaining` : ' · Questions complete'})`}
                  </span>
                </span>
              </div>
              <div
                data-testid="learn-set-mastery-track"
                role="progressbar"
                aria-valuenow={masteryPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Set mastery"
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-inset)] border border-[var(--border-subtle)]"
                title={`Mastery: ${masteryPct}% (${counts.mastered} Mastered, ${counts.familiar} Familiar of ${counts.total} cards)`}
              >
                <div
                  data-testid="learn-set-mastery-fill"
                  className="flex h-full transition-all duration-300"
                  style={{ width: `${masteryPct}%` }}
                >
                  <div
                    data-testid="learn-mastery-fill-mastered"
                    className="h-full bg-[var(--state-review)] transition-all duration-300"
                    style={{
                      width: `${counts.mastered + 0.5 * counts.familiar > 0 ? (counts.mastered / (counts.mastered + 0.5 * counts.familiar)) * 100 : 0}%`,
                    }}
                  />
                  <div
                    data-testid="learn-mastery-fill-familiar"
                    className="h-full bg-[var(--state-new)] transition-all duration-300"
                    style={{
                      width: `${counts.mastered + 0.5 * counts.familiar > 0 ? ((0.5 * counts.familiar) / (counts.mastered + 0.5 * counts.familiar)) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Celebratory notice when daily mastery goal is met */}
            {dailyGoalMet && (
              <div
                data-testid="learn-daily-goal-celebration"
                className="mt-3 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200"
              >
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>
                    Daily goal reached · {dailyMasteredToday} of {dailyGoalTarget} cards mastered today!
                  </span>
                </div>
              </div>
            )}

            {/* Options Popover: Exactly TWO clean sections per Design System */}
            {optionsOpen && (
              <div ref={optionsPanelRef} className="glass-modal mt-3 rounded-2xl p-4 sm:p-5 border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card max-h-[85vh] overflow-y-auto">
                <div className="mb-4 flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
                  <span className="text-xs font-bold tracking-wider text-[var(--text-primary)] uppercase font-mono">
                    Learn Options
                  </span>
                  <button
                    type="button"
                    onClick={() => setOptionsOpen(false)}
                    className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* SECTION 1: Session Sizing */}
                  <div className="space-y-4">
                    <div className="border-b border-[var(--border-subtle)] pb-1.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] font-mono">
                        1. Session Sizing
                      </h4>
                      <p className="text-[11px] text-[var(--text-muted)]">Cards per round and session volume</p>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Round Size</span>
                        <span className="text-xs font-mono font-bold text-indigo-400">{options.roundSize} cards</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[5, 7, 10, 15].map((rSize) => (
                          <button
                            key={rSize}
                            type="button"
                            data-testid={`learn-round-size-${rSize}`}
                            onClick={() => updateOptions({ roundSize: rSize })}
                            className={cx(
                              'rounded-lg border px-3 py-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs font-semibold tabular-nums transition-all cursor-pointer',
                              options.roundSize === rSize
                                ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            {rSize}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Session Length</span>
                        <span className="text-xs font-mono font-bold text-indigo-400">
                          {options.cardLimit > 0 ? `${options.cardLimit} cards` : `All (${visibleCards.length})`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { val: 5, label: '5' },
                          { val: 10, label: '10' },
                          { val: 20, label: '20' },
                          { val: 50, label: '50' },
                          { val: 0, label: 'All' },
                        ].map((preset) => (
                          <button
                            key={preset.val}
                            type="button"
                            data-testid={`learn-length-${preset.val}`}
                            onClick={() => updateOptions({ cardLimit: preset.val })}
                            className={cx(
                              'rounded-lg border px-3 py-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs font-semibold tabular-nums transition-all cursor-pointer',
                              options.cardLimit === preset.val
                                ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-1 flex flex-wrap gap-4 text-xs text-[var(--text-primary)]">
                      <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                        <input
                          type="checkbox"
                          checked={options.starredOnly}
                          onChange={(e) => updateOptions({ starredOnly: e.target.checked })}
                          className="w-4 h-4"
                        />
                        <span>Starred only</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                        <input
                          type="checkbox"
                          checked={options.shuffleCards}
                          onChange={(e) => updateOptions({ shuffleCards: e.target.checked })}
                          className="w-4 h-4"
                        />
                        <span>Shuffle</span>
                      </label>
                    </div>

                    <div>
                      <div className="text-[11px] text-[var(--text-muted)] mb-1">
                        Question types (Stage 1: recognition · Stage 2: recall)
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
                        <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                          <input
                            type="checkbox"
                            data-testid="learn-toggle-mc"
                            checked={options.enableMc}
                            onChange={(e) => updateOptions({ enableMc: e.target.checked })}
                            className="w-4 h-4"
                          />
                          <span>MC</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                          <input
                            type="checkbox"
                            data-testid="learn-toggle-tf"
                            checked={options.enableTf}
                            onChange={(e) => updateOptions({ enableTf: e.target.checked })}
                            className="w-4 h-4"
                          />
                          <span>TF</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                          <input
                            type="checkbox"
                            data-testid="learn-toggle-matching"
                            checked={options.enableMatching ?? true}
                            onChange={(e) => updateOptions({ enableMatching: e.target.checked })}
                            className="w-4 h-4"
                          />
                          <span>Matching</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer min-h-[44px] py-1 select-none">
                          <input
                            type="checkbox"
                            data-testid="learn-toggle-written"
                            checked={options.enableWritten}
                            onChange={(e) => updateOptions({ enableWritten: e.target.checked })}
                            className="w-4 h-4"
                          />
                          <span>Written</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* SECTION 2: Mastery Targets */}
                  <div className="space-y-4">
                    <div className="border-b border-[var(--border-subtle)] pb-1.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)] font-mono">
                        2. Mastery Targets
                      </h4>
                      <p className="text-[11px] text-[var(--text-muted)]">Graduation thresholds &amp; consecutive strikes</p>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Mastery Goal</span>
                        <span className="text-xs font-mono font-bold text-emerald-400">{options.masteryGoal}%</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[80, 90, 100].map((goal) => (
                          <button
                            key={goal}
                            type="button"
                            data-testid={`learn-goal-${goal}`}
                            onClick={() => updateOptions({ masteryGoal: goal })}
                            className={cx(
                              'rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                              options.masteryGoal === goal
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            {goal}%
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Daily Master Target</span>
                        <span className="text-xs font-mono text-sky-300">
                          {dailyGoalTarget > 0 ? `${dailyGoalTarget} cards` : 'Off'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { val: 0, label: 'Off' },
                          { val: 10, label: '10' },
                          { val: 15, label: '15' },
                          { val: 25, label: '25' },
                        ].map((preset) => (
                          <button
                            key={preset.val}
                            type="button"
                            data-testid={`learn-daily-goal-${preset.val}`}
                            onClick={() => {
                              writeDailyMasteryGoal(writeSetting, preset.val);
                              updateOptions({ dailyMasteryGoal: preset.val });
                            }}
                            className={cx(
                              'rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-all cursor-pointer',
                              dailyGoalTarget === preset.val
                                ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-1 flex flex-col gap-2 text-xs text-[var(--text-primary)]">
                      <div>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={options.syncSrs}
                            onChange={(e) => updateOptions({ syncSrs: e.target.checked })}
                          />
                          <span>Sync mastery to SRS schedule</span>
                        </label>
                        <p className="text-[10px] text-[var(--text-muted)] pl-5 mt-0.5">
                          Familiar cards: no schedule change. Mastered cards: graduate to SRS with interval 4d (Easy).
                        </p>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          data-testid="learn-toggle-game-priority"
                          checked={linkGameResults}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            setLinkGameResults(enabled);
                            setFeatureEnabled('linkGameResults', enabled);
                          }}
                        />
                        <span>Link game results to scheduling</span>
                      </label>
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleResetSession}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset Learn Progress</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Apply & Close Action */}
                <div className="mt-5 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-end">
                  <button
                    type="button"
                    data-testid="learn-options-close"
                    onClick={() => {
                      writeStoredLearnOptions(writeSetting, readSetting, options);
                      setOptionsOpen(false);
                    }}
                    className="btn-primary px-4 py-1.5 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Apply &amp; Close
                  </button>
                </div>
              </div>
            )}

            {/* Resumed Checkpoint Banner */}
            {resumedCheckpoint && (
              <div
                data-testid="learn-resumed-banner"
                className="mt-3 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  <span>
                    Resumed previous session: Round {roundNumber} · {counts.mastered} of {counts.total} mastered ({masteryPct}%)
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="learn-start-fresh-button"
                  onClick={handleResetSession}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--accent)] text-[var(--accent-foreground)] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 cursor-pointer"
                >
                  Start Fresh
                </button>
              </div>
            )}
          </div>

          {/* Session Complete Celebration */}
          {(allMastered || goalReached) && !feedback ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              data-testid="learn-session-complete"
              className="glass-panel relative overflow-hidden rounded-3xl p-8 text-center"
            >
              <Confetti />
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Trophy className="h-8 w-8" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                {counts.mastered === counts.total
                  ? 'Set Mastered in Learn Mode!'
                  : `Mastery Goal Reached (${masteryPct}%)`}
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {counts.mastered === counts.total
                  ? 'Every card in this scope progressed from Still Learning to Familiar to Mastered.'
                  : `You achieved your configured goal of ${options.masteryGoal}% mastery. Keep pushing to 100% or test yourself!`}
              </p>

              <div className="mx-auto mt-6 grid max-w-md grid-cols-3 gap-3">
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                  <div className="text-lg font-bold text-emerald-400 tabular-nums">
                    {counts.mastered}
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] uppercase">
                    Mastered
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                  <div className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                    {computeAccuracyPercentage(
                      sessionFirstTryCorrectCount,
                      totalAnswered,
                      wrongAnswerCount + dontKnowCount > 0,
                    )}%
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] uppercase">
                    Accuracy
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                  <div className="text-lg font-bold text-indigo-300 tabular-nums">
                    {roundNumber}
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)] uppercase">
                    Rounds
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {counts.mastered < counts.total && (
                  <button
                    type="button"
                    data-testid="learn-continue-to-100"
                    onClick={() => setOptions((o) => ({ ...o, masteryGoal: 100 }))}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
                  >
                    <Sparkles className="h-4 w-4" />
                    Continue to 100% Mastery
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetSession}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Practice Again
                </button>
                {onStartTest && (
                  <button
                    type="button"
                    onClick={onStartTest}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95"
                  >
                    <Zap className="h-4 w-4 text-[var(--accent-foreground)]" />
                    Take a Practice Test
                  </button>
                )}
              </div>
            </motion.div>
          ) : showRoundCheckpoint ? (
            /* Round Checkpoint Summary */
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              data-testid="learn-round-checkpoint"
              className="glass-panel rounded-3xl p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <span className="text-[11px] font-semibold tracking-wider text-indigo-400 uppercase">
                    Round {roundNumber} Complete
                  </span>
                  <h2 className="mt-1 text-xl font-bold text-[var(--text-primary)]">
                    Great momentum! Ready for Round {roundNumber + 1}?
                  </h2>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-2xl font-bold text-emerald-400">{masteryPct}%</div>
                  <div className="text-[11px] text-[var(--text-muted)] uppercase">
                    Overall Set Mastery
                  </div>
                </div>
              </div>

              {/* Checkpoint Banner (Item 5) */}
              <div
                data-testid="learn-checkpoint-banner"
                className="mt-4 flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-200 tabular-nums"
              >
                <span>{formatCheckpointBannerText(counts.mastered, counts.total)}</span>
              </div>

              {/* Round Stats Row (Item 8) */}
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                  <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Round Accuracy</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {computeAccuracyPercentage(
                      roundFirstTryCorrectCount,
                      roundQuestionsAnswered,
                      roundMissedCardIds.length > 0,
                    )}%
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                  <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Time Spent</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {(() => {
                      const s = Math.max(1, Math.round((Date.now() - roundStartTimeRef.current) / 1000));
                      const m = Math.floor(s / 60);
                      const sec = s % 60;
                      return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
                    })()}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                  <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Advanced</div>
                  <div className="text-sm font-bold text-emerald-400 tabular-nums">{cardsAdvancedClean.length}</div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                  <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Missed / Retried</div>
                  <div className="text-sm font-bold text-amber-400 tabular-nums">{roundMissedCardIds.length}</div>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                <p className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Cards Advanced This Round ({cardsAdvancedClean.length})
                </p>
                <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                  {cardsAdvancedClean.map((item) => {
                    const c = activePool.find((card) => card.id === item.cardId);
                    if (!c) return null;
                    return (
                      <div
                        key={item.cardId}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {c.front}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-secondary)]">
                            {c.back}
                          </p>
                        </div>
                        <span
                          className={cx(
                            'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                            item.toStage === 2
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-sky-500/15 text-sky-300',
                          )}
                        >
                          {item.toStage === 2 ? 'Mastered' : 'Familiar'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Missed Cards in Round (Item 8) */}
              {roundMissedCardIds.length > 0 && (
                <div className="mt-4 space-y-2">
                  <p className="text-xs font-semibold tracking-wider text-amber-400 uppercase">
                    Cards To Revisit ({roundMissedCardIds.length})
                  </p>
                  <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                    {roundMissedCardIds.map((id) => {
                      const c = activePool.find((card) => card.id === id);
                      if (!c) return null;
                      return (
                        <div
                          key={`missed-${id}`}
                          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {c.front}
                            </p>
                            <p className="truncate text-[11px] text-[var(--text-secondary)]">
                              {c.back}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            Re-queued
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Cross-Mode Guidance after 2+ rounds (Section 6 Item 4) */}
              {roundNumber >= 2 && (
                <div
                  data-testid="learn-next-step-guidance"
                  className="mt-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-semibold text-[var(--text-primary)]">Suggested Next Action</h4>
                    <p className="text-xs text-[var(--text-secondary)]">
                      You have completed Round {roundNumber}. Consolidate your recall in Review (SRS) or evaluate readiness with a Practice Test.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {onSwitchMode && (
                      <button
                        type="button"
                        data-testid="learn-suggest-review"
                        onClick={() => onSwitchMode('review')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                      >
                        <Brain className="h-3.5 w-3.5 text-sky-400" />
                        <span>Review Mode</span>
                      </button>
                    )}
                    {onStartTest && (
                      <button
                        type="button"
                        data-testid="learn-suggest-test"
                        onClick={onStartTest}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 transition-colors cursor-pointer"
                      >
                        <Zap className="h-3.5 w-3.5" />
                        <span>Practice Test</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-6 flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleStartNextRound}
                  data-testid="learn-continue-next-round"
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95"
                >
                  Continue to Round {roundNumber + 1}
                  <ArrowRight className="h-4 w-4 text-[var(--accent-foreground)]" />
                </button>
              </div>
            </motion.div>
          ) : (
            /* Active Question Card */
            currentCard &&
            currentItem &&
            resolvedPrompt && (
              <div className="glass-card study-card-surface rounded-2xl sm:rounded-3xl p-3.5 sm:p-7">
                {/* Card Header Metadata */}
                <div className="mb-2 sm:mb-4 flex items-center justify-between gap-1.5 sm:gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span
                      className={cx(
                        'inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold tracking-wider uppercase',
                        currentItem.stageAtAttempt === 0
                          ? 'bg-amber-500/15 text-amber-900 dark:text-amber-300'
                          : 'bg-sky-500/15 text-sky-900 dark:text-sky-300',
                      )}
                    >
                      <span className="sm:hidden">{currentItem.stageAtAttempt === 0 ? 'Stage 1' : 'Stage 2'}</span>
                      <span className="hidden sm:inline">
                        {currentItem.stageAtAttempt === 0
                          ? 'Stage 1 · New -> Familiar'
                          : 'Stage 2 · Familiar -> Mastered'}
                      </span>
                    </span>

                    {/* Two-strike mastery pips (Item 2) */}
                    <span
                      data-testid="learn-stage-pips"
                      data-pips={activeCardPips}
                      title={`${activeCardPips} of 2 strikes for this stage`}
                      className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-medium text-[var(--text-secondary)] tabular-nums"
                    >
                      <span
                        className={cx(
                          'h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full transition-colors',
                          activeCardPips >= 1 || (feedback?.correct && feedback.advancedStage)
                            ? 'bg-emerald-400'
                            : 'bg-[var(--border-subtle)]',
                        )}
                      />
                      <span
                        className={cx(
                          'h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full transition-colors',
                          feedback?.correct && feedback.advancedStage
                            ? 'bg-emerald-400'
                            : 'bg-[var(--border-subtle)]',
                        )}
                      />
                      <span className="ml-0.5 text-[9px] sm:text-[10px] tracking-wider uppercase">
                        {feedback?.correct && feedback.advancedStage ? '2/2' : `${activeCardPips}/2`}
                      </span>
                    </span>

                    {currentItem.requeued && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold text-rose-300">
                        <span className="hidden sm:inline">Retry in Round</span>
                        <span className="sm:hidden">Retry</span>
                      </span>
                    )}
                    {resolvedPrompt.flippedForLength && (
                      <>
                        <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] font-mono">
                          Smart Accounting Recall · Recall Concise Term
                        </span>
                        <span className="sm:hidden inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] font-mono">
                          Recall Term
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    <span className="text-[11px] sm:text-xs font-medium text-[var(--text-muted)] tabular-nums">
                      <span className="sm:hidden">Q{roundIndex + 1}/{roundQueue.length}</span>
                      <span className="hidden sm:inline">Question {roundIndex + 1} of {roundQueue.length}</span>
                    </span>
                    {ttsSupported() && (
                      <button
                        type="button"
                        onClick={() => speak(feedback ? feedback.promptText : resolvedPrompt.promptText)}
                        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-lg p-2.5 sm:p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Read prompt aloud"
                      >
                        <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="learn-quick-edit-card-btn"
                      onClick={() => setQuickEditCard(currentCard)}
                      className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-lg p-2.5 sm:p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      title="Quick-edit this card"
                      aria-label="Quick-edit card"
                    >
                      <Pencil className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </button>
                    {onToggleStar && (
                      <button
                        type="button"
                        onClick={() => onToggleStar(currentCard.id, !currentCard.starred)}
                        className={cx(
                          'min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-lg p-2.5 sm:p-1 transition-colors cursor-pointer',
                          currentCard.starred
                            ? 'text-amber-400'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                        )}
                        title="Star card"
                      >
                        <Star
                          className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                          fill={currentCard.starred ? 'currentColor' : 'none'}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {/* Visible Adaptivity Rationale (Item 9) */}
                <div data-testid="learn-card-adaptive-rationale" className="mb-2 sm:mb-3 text-[10px] sm:text-[11px] text-[var(--text-muted)] sepia:text-stone-800 font-mono line-clamp-1 sm:line-clamp-none">
                  {getCardPositionExplanation(currentCard, currentItem, cardMisses[currentCard.id] ?? 0, mastery[currentCard.id] ?? 0, stagePips[currentCard.id] ?? 0)}
                </div>

                {/* Prompt Display (Always preserves original question & stage labels during feedback) */}
                <div className="rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3 sm:p-5">
                  <div className="mb-1 sm:mb-1.5 text-[10px] sm:text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    {feedback ? feedback.promptLabel : resolvedPrompt.promptLabel}
                  </div>
                  <div
                    data-testid="learn-prompt-text"
                    className="text-sm leading-snug sm:leading-relaxed font-medium text-[var(--text-primary)] sm:text-lg"
                  >
                    <FormattedCardText text={feedback ? feedback.promptText : resolvedPrompt.promptText} />
                  </div>
                </div>

                {/* Interactive Response Area OR Correction / Feedback Panel */}
                {feedback ? (
                  <div
                    data-testid="learn-feedback-panel"
                    className={cx(
                      'mt-3 sm:mt-5 rounded-xl sm:rounded-2xl border p-3 sm:p-5',
                      feedback.correct
                        ? 'border-emerald-500/35 bg-emerald-500/10'
                        : 'border-rose-500/35 bg-rose-500/10',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        {feedback.correct ? (
                          <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-400" />
                        ) : (
                          <X className="h-4 w-4 sm:h-5 sm:w-5 text-rose-400" />
                        )}
                        <span
                          className={cx(
                            'text-xs sm:text-sm font-bold',
                            feedback.correct ? 'text-emerald-300' : 'text-rose-300',
                          )}
                        >
                          {formatFeedbackCopy(
                            feedback.correct,
                            feedback.skipped,
                            feedback.newStage,
                            feedback.newPips,
                            feedback.advancedStage,
                          )}
                        </span>
                      </div>
                      <div
                        data-testid="learn-card-consequence"
                        className="w-full mt-1 sm:mt-1.5 text-[10px] sm:text-xs font-mono font-medium text-[var(--text-secondary)]"
                      >
                        {(() => {
                          const STAGE_LABELS: Record<MasteryStage, string> = {
                            0: 'Still Learning',
                            1: 'Familiar',
                            2: 'Mastered',
                          };
                          const prevStage = feedback.queueItem.stageAtAttempt;
                          const fromStage = STAGE_LABELS[prevStage];
                          const toStage = STAGE_LABELS[feedback.newStage];
                          const strikesReq = options.strikesPerStage ?? 2;
                          const stageStr = feedback.advancedStage
                            ? `Stage: ${fromStage} → ${toStage} (${feedback.newPips}/${strikesReq} strikes)`
                            : `Stage: ${toStage} (${feedback.newPips}/${strikesReq} strikes)`;

                          const prevEase = Math.round((feedback.card.easeFactor ?? 2.5) * 100);
                          const prevInterval = feedback.card.interval ?? 0;
                          let easeIntervalStr = `Ease: ${prevEase}% · Interval: ${prevInterval}d`;
                          if (feedback.newStage === 2 && options.syncSrs) {
                            const nextEase = Math.min(300, prevEase + 10);
                            const nextInterval = Math.max(1, prevInterval === 0 ? 4 : Math.round(prevInterval * 2.5));
                            easeIntervalStr = `Ease: ${prevEase}% → ${nextEase}% · Interval: ${prevInterval}d → ${nextInterval}d`;
                          }
                          return `${stageStr} · ${easeIntervalStr}`;
                        })()}
                      </div>

                      {feedback.overridden && (
                        <div
                          data-testid="learn-override-audit-marker"
                          className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Overridden by learner
                        </div>
                      )}

                      {!feedback.correct && !feedback.overridden && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setGeminiCard(feedback.card)}
                            data-testid="learn-explain-gemini"
                            className="btn-ai"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Explain with Gemini
                          </button>

                          {/* Override is NEVER offered after 'Don't know' (Item 7) */}
                          {!feedback.skipped && (
                            <button
                              type="button"
                              onClick={() => setConfirmingOverride(true)}
                              data-testid="learn-override-correct"
                              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Override: I was right
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Override Confirmation Prompt (Item 7) */}
                    {confirmingOverride && (
                      <div
                        data-testid="learn-override-confirm-banner"
                        className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/15 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3"
                      >
                        <span>This will count as a correct strike for this stage. Confirm override?</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmingOverride(false)}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmingOverride(false);
                              handleOverrideCorrect();
                            }}
                            data-testid="learn-confirm-override"
                            className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                          >
                            Confirm Override
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Learner's typed/chosen answer */}
                    <div className="mt-2.5 sm:mt-3 rounded-lg sm:rounded-xl border border-[var(--border-subtle)] bg-black/20 p-2 sm:p-3">
                      <div className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Your Answer
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-primary)]">
                        {feedback.userAnswer || (feedback.skipped ? "Don't know" : '(Empty)')}
                      </div>
                      {feedback.writtenFeedback && (
                        <div className="mt-1 text-xs text-amber-300 font-medium">
                          {feedback.writtenFeedback}
                        </div>
                      )}
                    </div>

                    <div className="mt-2 sm:mt-3 rounded-lg sm:rounded-xl border border-emerald-500/25 bg-black/20 p-2.5 sm:p-3.5">
                      <div className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                        Correct Answer
                      </div>
                      <div className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-[var(--text-primary)]">
                        <FormattedCardText text={feedback.expectedAnswer} />
                      </div>
                    </div>

                    {/* Built-in Explanation (Offline, no API key needed, Item 4) */}
                    {feedback.builtinExplanation && (
                      <div
                        data-testid="learn-builtin-explanation"
                        className="mt-2 sm:mt-3 rounded-lg sm:rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-2.5 sm:p-3.5 text-xs text-indigo-200"
                      >
                        <div className="text-[9px] sm:text-[10px] font-bold tracking-wider text-indigo-300 uppercase flex items-center gap-1 mb-0.5 sm:mb-1 font-mono">
                          <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-indigo-400" />
                          Explanation &amp; Key Fact
                        </div>
                        <div className="leading-snug sm:leading-relaxed text-[var(--text-primary)] text-[11px] sm:text-xs">
                          {feedback.builtinExplanation}
                        </div>
                      </div>
                    )}

                    {/* Matching Results Breakdown */}
                    {feedback.matchingItems && (
                      <div className="mt-3 space-y-2">
                        <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                          Matching Breakdown
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {feedback.matchingItems.map((item) => {
                            const userChoice = feedback.matchingAnswers?.[item.cardId];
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
                                <div className="font-semibold text-[var(--text-primary)]">{item.promptText}</div>
                                <div className="mt-1 text-[11px]">
                                  {isPairRight ? (
                                    <span className="text-emerald-300">✓ {userChoice}</span>
                                  ) : (
                                    <span>
                                      <span className="text-rose-300">✗ {userChoice || '(Unmatched)'}</span>
                                      <span className="block text-[var(--text-muted)]">Target: {item.correctAnswer}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {!feedback.correct && feedback.expectedAnswer.length <= 80 && (
                      <div className="mt-3">
                        <input
                          type="text"
                          value={retypeInput}
                          onChange={(e) => setRetypeInput(e.target.value)}
                          placeholder="Optional: Type the correct answer to lock it in..."
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="mt-3 sm:mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          advanceToNextInRound(
                            mastery,
                            stagePips,
                            roundQueue,
                            feedback.correct ? null : feedback.card.id,
                          )
                        }
                        data-testid="learn-continue-button"
                        className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 sm:gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 sm:px-5 sm:py-2.5 text-xs font-bold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 cursor-pointer"
                      >
                        Continue
                        <ArrowRight className="h-3.5 w-3.5 text-[var(--accent-foreground)]" />
                      </button>
                    </div>
                  </div>
                ) : currentItem.kind === 'mc' && mcData ? (
                  <div className="mt-3 sm:mt-5 space-y-2 sm:space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] sm:text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                        <span className="sm:hidden">Select answer</span>
                        <span className="hidden sm:inline">Select the correct {resolvedPrompt.answerLabel}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => submitAnswer(false, '', true)}
                        data-testid="learn-dont-know"
                        className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 px-2.5 py-2 sm:px-0 sm:py-0 text-[11px] sm:text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>Don&apos;t know</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:gap-2.5 sm:grid-cols-2">
                      {mcData.options.map((opt, idx) => (
                        <button
                          key={`${currentItem.queueId}-opt-${idx}`}
                          type="button"
                          data-testid={`learn-mc-option-${idx}`}
                          onClick={() =>
                            submitAnswer(idx === mcData.correctIndex, opt, false)
                          }
                          className="group flex min-h-[44px] items-start gap-2 sm:gap-2.5 rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-2.5 sm:p-3.5 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          <span className="inline-flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-[6px] mt-[1px] border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[11px] sm:text-xs font-semibold text-[var(--text-secondary)] tabular-nums group-hover:border-[var(--accent)] group-hover:text-[var(--text-primary)]">
                            {idx + 1}
                          </span>
                          <div className="flex-1 min-w-0 text-xs leading-snug sm:leading-relaxed text-[var(--text-primary)] sm:text-sm">
                            <FormattedOptionText text={opt} />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : currentItem.kind === 'tf' && tfData ? (
                  <div className="mt-3 sm:mt-5 space-y-2.5 sm:space-y-4">
                    <p className="text-xs text-[var(--text-secondary)] font-medium">
                      Is this the correct definition for the question shown?
                    </p>
                    <div className="rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 sm:p-4">
                      <div className="mb-1 text-[10px] sm:text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Proposed {resolvedPrompt.answerLabel}
                      </div>
                      <div className="text-xs sm:text-sm leading-snug sm:leading-relaxed text-[var(--text-primary)]">
                        <FormattedCardText text={tfData.displayedAnswer} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:gap-3">
                      <button
                        type="button"
                        data-testid="learn-tf-true"
                        onClick={() => submitAnswer(tfData.isTrue === true, 'True', false)}
                        className="min-h-[44px] rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-emerald-300 transition-all hover:border-emerald-500/40 hover:bg-emerald-500/10 cursor-pointer"
                      >
                        1 · True
                      </button>
                      <button
                        type="button"
                        data-testid="learn-tf-false"
                        onClick={() => submitAnswer(tfData.isTrue === false, 'False', false)}
                        className="min-h-[44px] rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-rose-300 transition-all hover:border-rose-500/40 hover:bg-rose-500/10 cursor-pointer"
                      >
                        2 · False
                      </button>
                    </div>

                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => submitAnswer(false, '', true)}
                        data-testid="learn-tf-dont-know"
                        className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 px-2.5 py-2 sm:px-0 sm:py-0 text-[11px] sm:text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Don&apos;t know
                      </button>
                    </div>
                  </div>
                ) : currentItem.kind === 'matching' && matchingData ? (
                  <div className="mt-5 space-y-4">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Select a prompt on the left, then click its matching definition on the right.
                    </p>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                          Prompts / Questions
                        </div>
                        {matchingData.items.map((item, i) => {
                          const pairedAnswer = matchingAnswers[item.cardId];
                          const isSelected = activeMatchingPromptId === item.cardId;
                          return (
                            <button
                              key={item.cardId}
                              type="button"
                              data-testid={`learn-matching-prompt-${item.cardId}`}
                              onClick={() => setActiveMatchingPromptId(item.cardId)}
                              className={cx(
                                'w-full rounded-2xl border p-3 text-left transition-all cursor-pointer',
                                isSelected
                                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 shadow-sm'
                                  : pairedAnswer
                                    ? 'border-emerald-500/35 bg-emerald-500/10'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-subtle)]/80',
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[var(--text-primary)]">
                                  {i + 1}. {item.promptText}
                                </span>
                              </div>
                              {pairedAnswer && (
                                <div className="mt-1.5 truncate rounded-lg bg-black/20 px-2 py-1 text-[11px] text-emerald-300 font-mono">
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
                        {matchingData.shuffledAnswers.map((ans, i) => {
                          const matchedItem = matchingData.items.find((it) => matchingAnswers[it.cardId] === ans);
                          return (
                            <button
                              key={`learn-ans-${i}`}
                              type="button"
                              data-testid={`learn-matching-answer-${i}`}
                              onClick={() => {
                                const targetCardId = activeMatchingPromptId ?? matchingData.items[0]?.cardId;
                                if (!targetCardId) return;
                                const nextMap = { ...matchingAnswers, [targetCardId]: ans };
                                setMatchingAnswers(nextMap);
                                const nextUnmatched = matchingData.items.find((it) => it.cardId !== targetCardId && !nextMap[it.cardId]);
                                if (nextUnmatched) {
                                  setActiveMatchingPromptId(nextUnmatched.cardId);
                                }
                              }}
                              className={cx(
                                'w-full rounded-2xl border p-3 text-left text-xs leading-relaxed transition-all cursor-pointer',
                                matchedItem
                                  ? 'border-emerald-500/30 bg-emerald-500/5 text-[var(--text-secondary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--surface-elevated)]',
                              )}
                            >
                              {ans}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        data-testid="learn-dont-know"
                        onClick={() => submitAnswer(false, "Don't know", true)}
                        className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <HelpCircle className="h-4 w-4" />
                        <span>Don&apos;t know</span>
                      </button>

                      <button
                        type="button"
                        data-testid="learn-check-matching"
                        disabled={Object.keys(matchingAnswers).length < matchingData.items.length}
                        onClick={() => {
                          let correctCount = 0;
                          for (const it of matchingData.items) {
                            if (matchingAnswers[it.cardId] === it.correctAnswer) {
                              correctCount++;
                            }
                          }
                          const isAllCorrect = correctCount === matchingData.items.length;
                          submitAnswer(
                            isAllCorrect,
                            `${correctCount}/${matchingData.items.length} pairs matched`,
                            false,
                          );
                        }}
                        className={cx(
                          'inline-flex min-h-[44px] sm:min-h-0 items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold shadow-sm transition cursor-pointer',
                          Object.keys(matchingAnswers).length < matchingData.items.length
                            ? 'opacity-40 cursor-not-allowed bg-[var(--border-subtle)] text-[var(--text-muted)]'
                            : 'bg-emerald-600 text-white hover:bg-emerald-500',
                        )}
                      >
                        <Check className="h-4 w-4" />
                        <span>Check Matching ({Object.keys(matchingAnswers).length}/{matchingData.items.length})</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Written / Type-In Verification */
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!writtenInput.trim()) {
                        submitAnswer(false, '', true);
                        return;
                      }
                      const res = checkWrittenAnswer(
                        writtenInput,
                        resolvedPrompt.answerText,
                        resolvedPrompt.alternateAnswers,
                      );
                      submitAnswer(res.correct, writtenInput, false);
                    }}
                    className="mt-3 sm:mt-5 space-y-2 sm:space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="learn-written-input"
                        className="text-[11px] sm:text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
                      >
                        Type the {resolvedPrompt.answerLabel}
                      </label>
                      <button
                        type="button"
                        onClick={() => submitAnswer(false, '', true)}
                        data-testid="learn-dont-know"
                        className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 px-2.5 py-2 sm:px-0 sm:py-0 text-[11px] sm:text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Don&apos;t know
                      </button>
                    </div>

                    <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)]">
                      Close matches count: key terms required, synonyms accepted (partial credit for multi-part answers).
                    </p>

                    <div className="flex flex-col gap-2 sm:gap-2.5 sm:flex-row">
                      <input
                        id="learn-written-input"
                        ref={writtenInputRef}
                        type="text"
                        value={writtenInput}
                        onChange={(e) => setWrittenInput(e.target.value)}
                        data-testid="learn-written-input"
                        placeholder="Type your answer..."
                        className="flex-1 min-h-[44px] rounded-xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 sm:px-4 sm:py-3 text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-testid="learn-submit-written"
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl sm:rounded-2xl bg-[var(--accent)] px-4 py-2.5 sm:px-5 sm:py-3 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 cursor-pointer"
                      >
                        Answer
                        <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-[var(--accent-foreground)]" />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {geminiCard && (
        <GeminiExplainModal
          open={Boolean(geminiCard)}
          onClose={() => setGeminiCard(null)}
          card={geminiCard}
          deck={deck}
          folderName={parentFolder?.name}
        />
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
            setCardOverrides((prev) => ({
              ...prev,
              [quickEditCard.id]: patch,
            }));
            setFeedback((prev) => {
              if (!prev || prev.card.id !== quickEditCard.id) return prev;
              const preferConcise = (mastery[quickEditCard.id] ?? 0) >= 1;
              const nextResolved = resolvePromptAndAnswer(
                updatedCard,
                options.direction,
                preferConcise,
              );
              return {
                ...prev,
                card: updatedCard,
                promptText: nextResolved.promptText,
                expectedAnswer: nextResolved.answerText,
                promptLabel: nextResolved.promptLabel,
                answerLabel: nextResolved.answerLabel,
              };
            });
            setQuickEditCard(null);
          }}
        />
      )}

      {confirmResetOpen && (
        <Modal
          open={confirmResetOpen}
          onClose={() => setConfirmResetOpen(false)}
          title="Reset Learn Progress?"
          subtitle="Clear checkpoints, stage pips, and return to Round 1."
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="btn-secondary !h-9 !px-3 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-reset-learn-btn"
                onClick={executeResetSession}
                className="btn-danger !h-9 !px-4 text-xs font-bold cursor-pointer"
              >
                Reset Progress
              </button>
            </div>
          }
        >
          <p className="text-xs text-[var(--text-secondary)]">
            Are you sure you want to start fresh? Any progress gained in the current learn session will be reset to Round 1.
          </p>
        </Modal>
      )}

      {/* Exit Session Summary Modal (Item 8) */}
      {showExitModal && (
        <Modal
          open={showExitModal}
          onClose={() => setShowExitModal(false)}
          title="Learn Session Summary"
          subtitle="Your progress is saved and will resume when you return."
          footer={
            <div className="flex items-center justify-between w-full">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="btn-secondary !h-9 !px-3 text-xs cursor-pointer"
              >
                Keep Learning
              </button>
              <button
                type="button"
                data-testid="learn-confirm-exit-btn"
                onClick={() => {
                  setShowExitModal(false);
                  onExit?.();
                }}
                className="btn-primary !h-9 !px-4 text-xs font-semibold cursor-pointer"
              >
                Exit to Dashboard
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Accuracy</div>
                <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {computeAccuracyPercentage(
                    sessionFirstTryCorrectCount,
                    totalAnswered,
                    wrongAnswerCount + dontKnowCount > 0,
                  )}%
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Time Spent</div>
                <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {(() => {
                    const s = Math.max(1, Math.round((Date.now() - sessionStartTimeRef.current) / 1000));
                    const m = Math.floor(s / 60);
                    const sec = s % 60;
                    return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
                  })()}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Wrong Answers</div>
                <div className="text-sm font-bold text-rose-400 tabular-nums">{wrongAnswerCount}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 text-center">
                <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">Don't Know</div>
                <div className="text-sm font-bold text-amber-400 tabular-nums">{dontKnowCount}</div>
              </div>
            </div>

            {sessionMissedCardIds.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wider text-amber-400 uppercase">
                  Cards to Revisit ({sessionMissedCardIds.length})
                </p>
                <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                  {sessionMissedCardIds.map((id) => {
                    const c = activePool.find((card) => card.id === id);
                    if (!c) return null;
                    return (
                      <div
                        key={`exit-missed-${id}`}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5"
                      >
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">{c.front}</p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">{c.back}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-center text-xs text-emerald-300">
                Pristine run! No cards missed or skipped in this session.
              </div>
            )}

            {(roundNumber >= 2 || roundIndex >= 2) && (
              <div
                data-testid="learn-exit-next-steps"
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                  <span>Next Steps</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Consolidate what you&apos;ve learned in Review (SRS) or test your knowledge with a Practice Test.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(onNavigate || onSwitchMode) && (
                    <button
                      type="button"
                      data-testid="learn-exit-review-btn"
                      onClick={() => {
                        setShowExitModal(false);
                        if (onNavigate) onNavigate('review');
                        else if (onSwitchMode) onSwitchMode('review');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                    >
                      <Brain className="h-3.5 w-3.5 text-sky-400" />
                      <span>Review Mode</span>
                    </button>
                  )}
                  {(onStartTest || onNavigate || onSwitchMode) && (
                    <button
                      type="button"
                      data-testid="learn-exit-test-btn"
                      onClick={() => {
                        setShowExitModal(false);
                        if (onStartTest) onStartTest();
                        else if (onNavigate) onNavigate('test');
                        else if (onSwitchMode) onSwitchMode('test');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 transition cursor-pointer"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      <span>Practice Test</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
