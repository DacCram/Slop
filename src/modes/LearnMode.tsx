import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  HelpCircle,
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
import { GeminiExplainModal } from '../components/GeminiExplainModal';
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
  DEFAULT_LEARN_OPTIONS,
  determineQuestionKind,
  formatCheckpointBannerText,
  formatFeedbackCopy,
  LEARN_DAILY_PROGRESS_KEY,
  readDailyMasteryGoal,
  writeDailyMasteryGoal,
  type LearnOptions,
  type MasteryStage,
  type QueueItem,
  type RoundHistoryEntry,
} from '../lib/learn/learnEngine';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { useOptionalStore } from '../store/StoreContext';

export type { MasteryStage };

interface LearnCheckpoint {
  deckId: string;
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
}

interface FeedbackState {
  queueItem: QueueItem;
  card: SRSCard;
  correct: boolean;
  skipped: boolean;
  userAnswer: string;
  expectedAnswer: string;
  promptText: string;
  newStage: MasteryStage;
  newPips: number;
  advancedStage: boolean;
  streakBeforeAttempt: number;
  missesBeforeAttempt: number;
}

export interface LearnModeProps {
  deck: Deck;
  initialCardIds?: string[];
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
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
  onExit,
  onSwitchMode,
  onSelectSource,
  onStartTest,
  onSyncSrs,
  onToggleStar,
}: LearnModeProps) {
  const optionalStore = useOptionalStore();
  const [options, setOptions] = useState<LearnOptions>(() => ({
    ...DEFAULT_LEARN_OPTIONS,
    dailyMasteryGoal: readDailyMasteryGoal(readSetting),
  }));
  const [linkGameResults, setLinkGameResults] = useState<boolean>(() =>
    isFeatureEnabled('linkGameResults'),
  );
  const [dailyMasteredToday, setDailyMasteredToday] = useState<number>(() =>
    readDailyMasteredCount(),
  );
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [geminiCard, setGeminiCard] = useState<SRSCard | null>(null);
  const optionsPanelRef = useRef<HTMLDivElement>(null);
  const gearButtonRef = useRef<HTMLButtonElement>(null);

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
    const list = deck.cards.filter((c) => !c.hidden);
    return `${deck.id}:${list.map((c) => `${c.id}_${c.starred ? 1 : 0}`).join(',')}:${initialCardIds?.join(',') || ''}:${options.starredOnly}:${options.cardLimit}`;
  }, [deck.id, deck.cards, initialCardIds, options.starredOnly, options.cardLimit]);

  const activePool = useMemo(() => {
    if (prevPoolKeyRef.current === poolKey && prevPoolRef.current.length > 0) {
      return prevPoolRef.current;
    }
    let list = deck.cards.filter((c) => !c.hidden);
    if (initialCardIds && initialCardIds.length > 0) {
      const idSet = new Set(initialCardIds);
      const filtered = list.filter((c) => idSet.has(c.id));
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
  }, [deck.cards, initialCardIds, options.starredOnly, options.cardLimit, poolKey]);

  const checkpointKey = `recall.learn.session.${deck.id}`;

  const loadCheckpoint = useCallback((): LearnCheckpoint | null => {
    try {
      const raw = readSetting(checkpointKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as LearnCheckpoint;
      if (parsed && parsed.deckId === deck.id && parsed.roundQueue && parsed.roundQueue.length > 0) {
        return parsed;
      }
    } catch {
      /* ignore */
    }
    return null;
  }, [checkpointKey, deck.id]);

  const initialCheckpoint = useMemo(() => loadCheckpoint(), [loadCheckpoint]);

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
      };
      writeSetting(checkpointKey, JSON.stringify(data));
    },
    [checkpointKey, deck.id],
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

  const masteryPct = counts.total > 0 ? Math.round((counts.mastered / counts.total) * 100) : 0;
  const goalThreshold = options.masteryGoal ?? 100;
  const goalReached = counts.total > 0 && masteryPct >= goalThreshold;
  const allMastered = counts.total > 0 && counts.mastered === counts.total;
  const dailyGoalTarget = options.dailyMasteryGoal ?? 0;
  const dailyGoalMet = dailyGoalTarget > 0 && dailyMasteredToday >= dailyGoalTarget;
  const currentItem = roundQueue[roundIndex] ?? null;
  const currentCard = useMemo(
    () => activePool.find((c) => c.id === currentItem?.cardId) ?? null,
    [activePool, currentItem],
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
      deck.cards.length >= 4 ? deck.cards : activePool,
      resolvedPrompt.answerSide,
      currentItem.seed,
    );
  }, [currentCard, currentItem, resolvedPrompt, deck.cards, activePool]);

  const tfData = useMemo(() => {
    if (!currentCard || !currentItem || !resolvedPrompt) return null;
    return buildTrueFalseQuestion(
      currentCard,
      deck.cards.length >= 2 ? deck.cards : activePool,
      resolvedPrompt.answerSide,
      currentItem.seed,
    );
  }, [currentCard, currentItem, resolvedPrompt, deck.cards, activePool]);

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
      for (const c of activePool) {
        if ((transition.updatedMastery[c.id] ?? 0) === 2) masteredCount++;
      }
      const pct = activePool.length > 0 ? (masteredCount / activePool.length) * 100 : 0;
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

      setFeedback({
        queueItem: currentItem,
        card: currentCard,
        correct: isCorrect,
        skipped,
        userAnswer,
        expectedAnswer: resolvedPrompt.answerText,
        promptText: resolvedPrompt.promptText,
        newStage: transition.newStage,
        newPips: transition.newPips,
        advancedStage: transition.advancedStage,
        streakBeforeAttempt,
        missesBeforeAttempt,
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
    ],
  );

  const handleOverrideCorrect = useCallback(() => {
    if (!feedback || feedback.correct) return;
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

    if (overrideRes.advancedStage && overrideRes.newStage === 2 && prevStage < 2) {
      const nextDaily = dailyMasteredToday + 1;
      setDailyMasteredToday(nextDaily);
      writeDailyMasteredCount(nextDaily);
    }

    if (overrideRes.srsRating && options.syncSrs && onSyncSrs) {
      onSyncSrs(card.id, overrideRes.srsRating);
    }

    // Advance without recording the deferred Weak Spots miss!
    advanceToNextInRound(
      overrideRes.updatedMastery,
      overrideRes.updatedPips,
      overrideRes.nextRoundQueue,
      null,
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
    onSyncSrs,
    advanceToNextInRound,
    dailyMasteredToday,
  ]);

  const handleResetSession = useCallback(() => {
    clearCheckpoint();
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
  }, [activePool, buildRoundQueue, clearCheckpoint, options]);

  // Keyboard shortcuts for MC (1-4), TF (1/2 or T/F), and advancing feedback / round checkpoint
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (geminiCard) return;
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
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[#0a0c10]"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#0a0c10]" />
                Back
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const progressPct =
    counts.total > 0
      ? Math.round(((counts.familiar * 0.5 + counts.mastered) / counts.total) * 100)
      : 0;

  const activeCardPips = feedback
    ? feedback.newPips
    : currentCard
      ? (stagePips[currentCard.id] ?? currentItem?.pipsAtAttempt ?? 0)
      : 0;

  const parentFolder = deck.folderId ? optionalStore?.getFolder(deck.folderId) : undefined;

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
              currentMode="learn"
              onSelectMode={onSwitchMode}
              compact
              includeAllGames
            />
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-3 pt-3 pb-10 sm:px-6 lg:px-8 flex flex-col justify-start md:justify-center">
        <div className="study-stage-aurora mx-auto md:my-auto flex w-full max-w-4xl flex-col gap-4 pb-8">
          {/* Top Mastery & Round Progress Bar */}
          <div className="glass-panel relative z-40 !overflow-visible rounded-2xl px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {onExit && (
                  <button
                    type="button"
                    onClick={onExit}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    title="Exit Learn Mode"
                    aria-label="Exit Learn Mode"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      data-testid="learn-adaptive-badge"
                      title="Weighted by card ease, lapses, and misses with expanding in-session spacing"
                      className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-indigo-300 uppercase"
                    >
                      <Sparkles className="h-3 w-3" />
                      Learn · Round {roundNumber} · Adaptive
                    </span>
                    <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                      {progressPct}% Mastery
                    </span>
                    <span className="hidden md:inline text-[11px] text-[var(--text-muted)]">
                      Weighted by ease &amp; lapses · 2-strike spacing
                    </span>
                    {dailyGoalTarget > 0 && (
                      <span
                        data-testid="learn-daily-goal-badge"
                        className={cx(
                          'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums',
                          dailyGoalMet
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]',
                        )}
                      >
                        <Target className="h-3 w-3" />
                        {dailyMasteredToday}/{dailyGoalTarget} today
                        {dailyGoalMet ? ' · Goal met!' : ''}
                      </span>
                    )}
                    {onSelectSource && (
                      <StudySourceSelector
                        currentDeckId={deck.id}
                        currentDeckName={deck.name}
                        onSelectSource={onSelectSource}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Live Mastery Stage Pills */}
              <div className="flex items-center gap-2 text-xs tabular-nums">
                <span
                  data-testid="learn-count-still-learning"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 text-[var(--text-secondary)]"
                >
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  Still Learning: <strong className="text-[var(--text-primary)]">{counts.stillLearning}</strong>
                </span>
                <span
                  data-testid="learn-count-familiar"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-sky-300"
                >
                  <span className="h-2 w-2 rounded-full bg-sky-400" />
                  Familiar: <strong>{counts.familiar}</strong>
                </span>
                <span
                  data-testid="learn-count-mastered"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-emerald-300"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Mastered: <strong>{counts.mastered}</strong>
                </span>

                <button
                  type="button"
                  onClick={() => {
                    setOptions((o) => ({ ...o, shuffleCards: !o.shuffleCards }));
                  }}
                  data-testid="learn-shuffle-button"
                  className={cx(
                    'inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-colors cursor-pointer',
                    options.shuffleCards
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                  title="Toggle Shuffle"
                  aria-label="Toggle Shuffle"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Shuffle</span>
                </button>

                <button
                  ref={gearButtonRef}
                  type="button"
                  onClick={() => setOptionsOpen((v) => !v)}
                  data-testid="learn-options-button"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
                  title="Learn Options"
                  aria-label="Learn Options"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Segmented Mastery Progress Bar */}
            <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${(counts.mastered / Math.max(1, counts.total)) * 100}%` }}
              />
              <div
                className="h-full bg-sky-400 transition-all duration-300"
                style={{ width: `${(counts.familiar / Math.max(1, counts.total)) * 100}%` }}
              />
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

            {/* Options Popover */}
            {optionsOpen && (
              <div ref={optionsPanelRef} className="glass-modal mt-3 rounded-2xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                    Learn Mode Configuration
                  </span>
                  <button
                    type="button"
                    onClick={() => setOptionsOpen(false)}
                    className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      Question Types
                    </p>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        data-testid="learn-toggle-mc"
                        checked={options.enableMc}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, enableMc: e.target.checked }))
                        }
                      />
                      Multiple Choice
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        data-testid="learn-toggle-tf"
                        checked={options.enableTf}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, enableTf: e.target.checked }))
                        }
                      />
                      True / False
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        data-testid="learn-toggle-written"
                        checked={options.enableWritten}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, enableWritten: e.target.checked }))
                        }
                      />
                      Written / Type-In
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      Prompt Direction
                    </p>
                    {(['smart', 'term', 'definition'] as const).map((dir) => (
                      <label
                        key={dir}
                        className="flex items-center gap-2 text-xs text-[var(--text-primary)]"
                      >
                        <input
                          type="radio"
                          name="learn-direction"
                          checked={options.direction === dir}
                          onChange={() => setOptions((o) => ({ ...o, direction: dir }))}
                        />
                        {dir === 'smart'
                          ? 'Smart Auto (Adapts >60 chars)'
                          : dir === 'term'
                            ? 'Question -> Answer'
                            : 'Answer -> Question'}
                      </label>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      Scope &amp; Scheduling
                    </p>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={options.starredOnly}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, starredOnly: e.target.checked }))
                        }
                      />
                      Study Starred Only
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={options.shuffleCards}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, shuffleCards: e.target.checked }))
                        }
                      />
                      Shuffle Order
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={options.syncSrs}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, syncSrs: e.target.checked }))
                        }
                      />
                      Sync Mastery to SRS Schedule
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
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
                      Link Game Results to Scheduling
                    </label>
                    <button
                      type="button"
                      onClick={handleResetSession}
                      className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Learn Progress
                    </button>
                  </div>
                </div>

                {/* Round Size, Session Length, Mastery Goal & Daily Mastery Target Controls */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Round Size
                      </span>
                      <span className="text-xs font-mono text-indigo-300">
                        {options.roundSize} cards / round
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[5, 7, 10, 15].map((rSize) => (
                        <button
                          key={rSize}
                          type="button"
                          data-testid={`learn-round-size-${rSize}`}
                          onClick={() => {
                            setOptions((o) => ({ ...o, roundSize: rSize }));
                          }}
                          className={cx(
                            'rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-all cursor-pointer',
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
                      <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Session Length (Cards)
                      </span>
                      <span className="text-xs font-mono text-indigo-300">
                        {options.cardLimit > 0 ? `${options.cardLimit} cards` : `All (${deck.cards.length})`}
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
                          onClick={() => {
                            setOptions((o) => ({ ...o, cardLimit: preset.val }));
                          }}
                          className={cx(
                            'rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-all cursor-pointer',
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

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Mastery Goal
                      </span>
                      <span className="text-xs font-mono text-emerald-400">
                        {options.masteryGoal}% to complete
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[80, 90, 100].map((goal) => (
                        <button
                          key={goal}
                          type="button"
                          data-testid={`learn-goal-${goal}`}
                          onClick={() => {
                            setOptions((o) => ({ ...o, masteryGoal: goal }));
                          }}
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
                      <span className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Master Today Goal
                      </span>
                      <span className="text-xs font-mono text-sky-300">
                        {dailyGoalTarget > 0 ? `Master ${dailyGoalTarget} cards today` : 'Off'}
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
                            setOptions((o) => ({ ...o, dailyMasteryGoal: preset.val }));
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
                </div>

                {/* Apply & Close Action */}
                <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-end">
                  <button
                    type="button"
                    data-testid="learn-options-close"
                    onClick={() => setOptionsOpen(false)}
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
                className="mt-3 flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs text-indigo-200"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-400 shrink-0" />
                  <span>
                    Resumed previous session: Round {roundNumber} · {counts.mastered} of {counts.total} mastered ({masteryPct}%)
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="learn-start-fresh-button"
                  onClick={handleResetSession}
                  className="rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500/30 cursor-pointer"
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
                    {totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 100}%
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
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                  >
                    <Zap className="h-4 w-4 text-[#0a0c10]" />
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

              <div className="mt-4 space-y-2">
                <p className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Cards Advanced This Round ({roundHistory.length})
                </p>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {roundHistory.map((item) => {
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

              <div className="mt-6 flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleStartNextRound}
                  data-testid="learn-continue-next-round"
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                >
                  Continue to Round {roundNumber + 1}
                  <ArrowRight className="h-4 w-4 text-[#0a0c10]" />
                </button>
              </div>
            </motion.div>
          ) : (
            /* Active Question Card */
            currentCard &&
            currentItem &&
            resolvedPrompt && (
              <div className="glass-card study-card-surface rounded-3xl p-5 sm:p-7">
                {/* Card Header Metadata */}
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cx(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase',
                        currentItem.stageAtAttempt === 0
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-sky-500/15 text-sky-300',
                      )}
                    >
                      {currentItem.stageAtAttempt === 0
                        ? 'Stage 1 · New -> Familiar'
                        : 'Stage 2 · Familiar -> Mastered'}
                    </span>

                    {/* Two-strike mastery pips (Item 2) */}
                    <span
                      data-testid="learn-stage-pips"
                      data-pips={activeCardPips}
                      title={`${activeCardPips} of 2 strikes for this stage`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums"
                    >
                      <span
                        className={cx(
                          'h-2 w-2 rounded-full transition-colors',
                          activeCardPips >= 1 || (feedback?.correct && feedback.advancedStage)
                            ? 'bg-emerald-400'
                            : 'bg-[var(--border-subtle)]',
                        )}
                      />
                      <span
                        className={cx(
                          'h-2 w-2 rounded-full transition-colors',
                          feedback?.correct && feedback.advancedStage
                            ? 'bg-emerald-400'
                            : 'bg-[var(--border-subtle)]',
                        )}
                      />
                      <span className="ml-0.5 text-[10px] tracking-wider uppercase">
                        {feedback?.correct && feedback.advancedStage ? '2/2' : `${activeCardPips}/2`}
                      </span>
                    </span>

                    {currentItem.requeued && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                        Retry in Round
                      </span>
                    )}
                    {resolvedPrompt.flippedForLength && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                        Smart Accounting Recall · Recall Concise Term
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
                      {roundIndex + 1} / {roundQueue.length}
                    </span>
                    {ttsSupported() && (
                      <button
                        type="button"
                        onClick={() => speak(resolvedPrompt.promptText)}
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        title="Read prompt aloud"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    )}
                    {onToggleStar && (
                      <button
                        type="button"
                        onClick={() => onToggleStar(currentCard.id, !currentCard.starred)}
                        className={cx(
                          'rounded-lg p-1.5 transition-colors',
                          currentCard.starred
                            ? 'text-amber-400'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                        )}
                        title="Star card"
                      >
                        <Star
                          className="h-4 w-4"
                          fill={currentCard.starred ? 'currentColor' : 'none'}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {/* Prompt Display */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4 sm:p-5">
                  <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    {resolvedPrompt.promptLabel}
                  </div>
                  <div
                    data-testid="learn-prompt-text"
                    className="text-base leading-relaxed font-medium text-[var(--text-primary)] sm:text-lg"
                  >
                    <FormattedCardText text={resolvedPrompt.promptText} />
                  </div>
                </div>

                {/* Interactive Response Area OR Correction / Feedback Panel */}
                {feedback ? (
                  <div
                    data-testid="learn-feedback-panel"
                    className={cx(
                      'mt-5 rounded-2xl border p-4 sm:p-5',
                      feedback.correct
                        ? 'border-emerald-500/35 bg-emerald-500/10'
                        : 'border-rose-500/35 bg-rose-500/10',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {feedback.correct ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                        ) : (
                          <X className="h-5 w-5 text-rose-400" />
                        )}
                        <span
                          className={cx(
                            'text-sm font-bold',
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

                      {!feedback.correct && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setGeminiCard(feedback.card)}
                            data-testid="learn-explain-gemini"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
                            Explain with Gemini
                          </button>

                          <button
                            type="button"
                            onClick={handleOverrideCorrect}
                            data-testid="learn-override-correct"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Override: I was right
                          </button>
                        </div>
                      )}
                    </div>

                    {!feedback.correct && !feedback.skipped && (
                      <div className="mt-3 rounded-xl border border-rose-500/20 bg-black/20 p-3">
                        <div className="text-[10px] font-semibold tracking-wider text-rose-300 uppercase">
                          Your Answer
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {feedback.userAnswer || '(Empty)'}
                        </div>
                      </div>
                    )}

                    <div className="mt-3 rounded-xl border border-emerald-500/25 bg-black/20 p-3.5">
                      <div className="text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                        Correct Answer
                      </div>
                      <div className="mt-1 text-sm text-[var(--text-primary)]">
                        <FormattedCardText text={feedback.expectedAnswer} />
                      </div>
                    </div>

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

                    <div className="mt-4 flex justify-end">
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
                        className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                      >
                        Continue
                        <ArrowRight className="h-3.5 w-3.5 text-[#0a0c10]" />
                      </button>
                    </div>
                  </div>
                ) : currentItem.kind === 'mc' && mcData ? (
                  <div className="mt-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                        Choose the matching {resolvedPrompt.answerLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => submitAnswer(false, '', true)}
                        data-testid="learn-dont-know"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Don&apos;t know
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {mcData.options.map((opt, idx) => (
                        <button
                          key={`${currentItem.queueId}-opt-${idx}`}
                          type="button"
                          data-testid={`learn-mc-option-${idx}`}
                          onClick={() =>
                            submitAnswer(idx === mcData.correctIndex, opt, false)
                          }
                          className="group flex items-start gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--bg-card-hover)]"
                        >
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-xs font-semibold text-[var(--text-secondary)] tabular-nums group-hover:border-[var(--accent)] group-hover:text-[var(--text-primary)]">
                            {idx + 1}
                          </span>
                          <span className="text-xs leading-relaxed text-[var(--text-primary)] sm:text-sm">
                            {opt}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : currentItem.kind === 'tf' && tfData ? (
                  <div className="mt-5 space-y-4">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                      <div className="mb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        Proposed {resolvedPrompt.answerLabel}
                      </div>
                      <div className="text-sm leading-relaxed text-[var(--text-primary)]">
                        <FormattedCardText text={tfData.displayedAnswer} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        data-testid="learn-tf-true"
                        onClick={() => submitAnswer(tfData.isTrue === true, 'True', false)}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-3 text-sm font-semibold text-emerald-300 transition-all hover:border-emerald-500/40 hover:bg-emerald-500/10"
                      >
                        1 · True
                      </button>
                      <button
                        type="button"
                        data-testid="learn-tf-false"
                        onClick={() => submitAnswer(tfData.isTrue === false, 'False', false)}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-3 text-sm font-semibold text-rose-300 transition-all hover:border-rose-500/40 hover:bg-rose-500/10"
                      >
                        2 · False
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
                      const res = checkWrittenAnswer(writtenInput, resolvedPrompt.answerText);
                      submitAnswer(res.correct, writtenInput, false);
                    }}
                    className="mt-5 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="learn-written-input"
                        className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
                      >
                        Type the {resolvedPrompt.answerLabel}
                      </label>
                      <button
                        type="button"
                        onClick={() => submitAnswer(false, '', true)}
                        data-testid="learn-dont-know"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Don&apos;t know
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <input
                        id="learn-written-input"
                        ref={writtenInputRef}
                        type="text"
                        value={writtenInput}
                        onChange={(e) => setWrittenInput(e.target.value)}
                        data-testid="learn-written-input"
                        placeholder="Type your answer..."
                        className="flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-testid="learn-submit-written"
                        className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-5 py-3 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                      >
                        Answer
                        <ArrowRight className="h-4 w-4 text-[#0a0c10]" />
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
    </div>
  );
}
