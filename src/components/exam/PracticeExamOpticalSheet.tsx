import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Flag,
  Pause,
  Play,
  Send,
  Trash2,
} from 'lucide-react';
import {
  EXAM_OPTIONS_5,
  buildCompletedExamAttempt,
  formatExamClock,
  getPenaltyRuleLabel,
  parseAnswerKeyInput,
  type ActivePracticeExamSession,
  type ExamOptionLetter,
  type PracticeExamAttempt,
} from '../../utils/practiceExam';

type SheetFilter = 'all' | 'blank' | 'flagged';

interface PracticeExamOpticalSheetProps {
  session: ActivePracticeExamSession;
  onUpdateSession: (
    updater: (prev: ActivePracticeExamSession | null) => ActivePracticeExamSession | null
  ) => void;
  onFinishExam: (attempt: PracticeExamAttempt) => void;
  onCancelExam: () => void;
}

export const PracticeExamOpticalSheet = React.memo(function PracticeExamOpticalSheet({
  session,
  onUpdateSession,
  onFinishExam,
  onCancelExam,
}: PracticeExamOpticalSheetProps) {
  const [filter, setFilter] = useState<SheetFilter>('all');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [finishPanelMode, setFinishPanelMode] = useState<
    'none' | 'confirm-blanks' | 'deferred-key'
  >('none');
  const [deferredKeyRaw, setDeferredKeyRaw] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const finishPanelRef = useRef<HTMLDivElement | null>(null);

  const options = EXAM_OPTIONS_5;
  const targetSeconds = session.targetMinutes * 60;
  const isOvertime = session.elapsedSeconds > targetSeconds;
  const remainingSeconds = Math.max(0, targetSeconds - session.elapsedSeconds);
  const overtimeSeconds = Math.max(0, session.elapsedSeconds - targetSeconds);

  const answeredCount = useMemo(
    () => session.answers.filter((a) => a !== null).length,
    [session.answers]
  );
  const blankCount = session.questionCount - answeredCount;
  const flaggedSet = useMemo(() => new Set(session.flagged), [session.flagged]);

  const parsedDeferredKey = useMemo(
    () => parseAnswerKeyInput(deferredKeyRaw),
    [deferredKeyRaw]
  );

  // Wall-clock accurate timer (prevents drift when switching browser tabs)
  const timerActive = !session.paused && finishPanelMode !== 'deferred-key';
  useEffect(() => {
    if (!timerActive) return;
    let lastMs = Date.now();
    const syncElapsed = () => {
      const now = Date.now();
      const deltaSec = Math.floor((now - lastMs) / 1000);
      if (deltaSec <= 0) return;
      lastMs += deltaSec * 1000;
      onUpdateSession((prev) =>
        prev && !prev.paused
          ? { ...prev, elapsedSeconds: Math.min(86400, prev.elapsedSeconds + deltaSec) }
          : prev
      );
    };
    const id = window.setInterval(syncElapsed, 1000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncElapsed();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [timerActive, onUpdateSession]);

  const visibleIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < session.questionCount; i++) {
      if (filter === 'blank' && session.answers[i] !== null) continue;
      if (filter === 'flagged' && !flaggedSet.has(i)) continue;
      indices.push(i);
    }
    return indices;
  }, [session.questionCount, session.answers, filter, flaggedSet]);

  const toggleAnswer = useCallback(
    (index: number, letter: ExamOptionLetter) => {
      setActiveIndex(index);
      onUpdateSession((prev) => {
        if (!prev) return prev;
        const nextAnswers = [...prev.answers];
        nextAnswers[index] = nextAnswers[index] === letter ? null : letter;
        return { ...prev, answers: nextAnswers };
      });
    },
    [onUpdateSession]
  );

  const clearAnswer = useCallback(
    (index: number) => {
      onUpdateSession((prev) => {
        if (!prev || prev.answers[index] === null) return prev;
        const nextAnswers = [...prev.answers];
        nextAnswers[index] = null;
        return { ...prev, answers: nextAnswers };
      });
    },
    [onUpdateSession]
  );

  const toggleFlag = useCallback(
    (index: number) => {
      setActiveIndex(index);
      onUpdateSession((prev) => {
        if (!prev) return prev;
        const exists = prev.flagged.includes(index);
        const nextFlagged = exists
          ? prev.flagged.filter((idx) => idx !== index)
          : [...prev.flagged, index].sort((a, b) => a - b);
        return { ...prev, flagged: nextFlagged };
      });
    },
    [onUpdateSession]
  );

  const togglePause = useCallback(() => {
    onUpdateSession((prev) => (prev ? { ...prev, paused: !prev.paused } : prev));
  }, [onUpdateSession]);

  // Keep latest values in refs so keydown listener binds once without churn
  const keyNavRef = useRef({
    activeIndex,
    visibleIndices,
    finishPanelMode,
    questionCount: session.questionCount,
  });
  keyNavRef.current = {
    activeIndex,
    visibleIndices,
    finishPanelMode,
    questionCount: session.questionCount,
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const {
        activeIndex: curIdx,
        visibleIndices: vis,
        finishPanelMode: panelMode,
        questionCount: totalQ,
      } = keyNavRef.current;
      if (panelMode === 'deferred-key' || vis.length === 0) return;

      const curPos = vis.indexOf(curIdx);
      const effectiveIdx = curPos >= 0 ? curIdx : vis[0];
      const effectivePos = curPos >= 0 ? curPos : 0;

      const key = e.key.toUpperCase();
      if (key === 'A' || key === 'B' || key === 'C' || key === 'D' || key === 'E') {
        e.preventDefault();
        const letter = key as ExamOptionLetter;
        const clampedIdx = Math.min(Math.max(0, effectiveIdx), totalQ - 1);
        onUpdateSession((prev) => {
          if (!prev) return prev;
          const nextAnswers = [...prev.answers];
          nextAnswers[clampedIdx] = nextAnswers[clampedIdx] === letter ? null : letter;
          return { ...prev, answers: nextAnswers };
        });
        if (effectivePos + 1 < vis.length) {
          setActiveIndex(vis[effectivePos + 1]);
        }
        return;
      }

      if (key === 'F') {
        e.preventDefault();
        toggleFlag(effectiveIdx);
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        clearAnswer(effectiveIdx);
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex(vis[Math.min(vis.length - 1, effectivePos + 1)]);
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(vis[Math.max(0, effectivePos - 1)]);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveIndex(vis[Math.min(vis.length - 1, effectivePos + 10)]);
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex(vis[Math.max(0, effectivePos - 10)]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [clearAnswer, onUpdateSession, toggleFlag]);

  const completeWithAnswerKey = useCallback(
    (finalAnswerKey: string) => {
      const id = `exam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const attempt = buildCompletedExamAttempt({
        id,
        subject: session.subject,
        topic: session.topic,
        answerKey: finalAnswerKey,
        answers: session.answers,
        optionCount: 5,
        penaltyRatio: session.penaltyRatio,
        targetMinutes: session.targetMinutes,
        elapsedSeconds: session.elapsedSeconds,
        flaggedIndices: session.flagged,
      });
      onFinishExam(attempt);
    },
    [session, onFinishExam]
  );

  const handleRequestFinish = () => {
    if (session.deferredAnswerKey) {
      setFinishPanelMode('deferred-key');
      window.setTimeout(() => {
        finishPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
      return;
    }

    if (blankCount > 0) {
      setFinishPanelMode('confirm-blanks');
      window.setTimeout(() => {
        finishPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
      return;
    }

    completeWithAnswerKey(session.answerKey);
  };

  const questionColumns = useMemo(() => {
    const cols: number[][] = [];
    for (let i = 0; i < visibleIndices.length; i += 10) {
      cols.push(visibleIndices.slice(i, i + 10));
    }
    return cols;
  }, [visibleIndices]);

  const progressRatio = Math.min(100, Math.round((answeredCount / session.questionCount) * 100));
  const timeProgressRatio = Math.min(100, Math.round((session.elapsedSeconds / targetSeconds) * 100));

  return (
    <div className="space-y-5" data-testid="practice-exam-optical-sheet">
      {/* Sticky Exam HUD */}
      <section className="sticky top-16 z-20 rounded-xl border border-line-strong bg-surface/95 backdrop-blur-md p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Exam identity */}
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-ink truncate">
                {session.subject}
              </h2>
              <span className="rounded-md bg-page dark:bg-surface-hover px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-muted">
                {session.questionCount} soru · {getPenaltyRuleLabel(session.penaltyRatio)}
              </span>
            </div>
            {session.topic && (
              <p className="text-xs text-ink-body truncate">{session.topic}</p>
            )}
          </div>

          {/* Live Timer & Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              data-testid="exam-live-clock"
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${
                isOvertime
                  ? 'border-warning-line bg-warning-soft text-warning-ink'
                  : session.paused
                    ? 'border-line-strong bg-page text-ink-muted'
                    : 'border-primary/35 bg-primary-soft/60 text-primary dark:text-accent'
              }`}
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isOvertime
                  ? `+${formatExamClock(overtimeSeconds)} aşım`
                  : formatExamClock(remainingSeconds)}
              </span>
              <span className="text-[11px] font-normal opacity-80 hidden sm:inline">
                (Geçen {formatExamClock(session.elapsedSeconds)})
              </span>
            </div>

            <button
              type="button"
              onClick={togglePause}
              data-testid="exam-pause-toggle-btn"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
            >
              {session.paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Devam Et</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Duraklat</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleRequestFinish}
              data-testid="exam-finish-btn"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sınavı Bitir</span>
            </button>
          </div>
        </div>

        {/* Compact progress + counts strip */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className="text-ink-body">
              İşaretlenen:{' '}
              <strong className="text-ink" data-testid="exam-answered-count">
                {answeredCount} / {session.questionCount}
              </strong>{' '}
              <span className="text-ink-muted">(%{progressRatio})</span>
            </span>
            <div className="flex items-center gap-3 text-[11px] text-ink-muted">
              <span>Boş: {blankCount}</span>
              <span>Bayraklı: {session.flagged.length}</span>
              <span>Hedef: {session.targetMinutes} dk</span>
            </div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-page dark:bg-surface-hover overflow-hidden flex">
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${progressRatio}%` }}
            />
          </div>
          <div className="h-0.5 w-full rounded-full bg-page/60 dark:bg-surface-hover/50 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isOvertime ? 'bg-warning' : 'bg-accent/70'
              }`}
              style={{ width: `${timeProgressRatio}%` }}
            />
          </div>
        </div>
      </section>

      {/* Paused Notice */}
      {session.paused && (
        <div
          role="status"
          className="rounded-xl border border-warning-line bg-warning-soft px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-warning-ink"
        >
          <span className="font-medium">Sınav duraklatıldı.</span>
          <button
            type="button"
            onClick={togglePause}
            className="inline-flex items-center gap-1.5 rounded-lg bg-warning px-3 py-1.5 font-semibold text-white hover:bg-warning-hover"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Devam Et</span>
          </button>
        </div>
      )}

      {/* Inline Finish / Deferred Answer Key Panel (NO POPUP) */}
      {finishPanelMode === 'confirm-blanks' && (
        <div
          ref={finishPanelRef}
          data-testid="exam-confirm-blanks-panel"
          className="rounded-xl border border-warning-line bg-warning-soft p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-start gap-2.5 text-warning-ink">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-display text-sm font-bold">
                {blankCount} soru boş bırakıldı
              </p>
              <p className="text-xs">Sınavı bu şekilde bitirmek istiyor musun?</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => completeWithAnswerKey(session.answerKey)}
              data-testid="exam-confirm-finish-btn"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Evet, Bitir</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilter('blank');
                setFinishPanelMode('none');
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-warning-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-hover"
            >
              <span>Boşları Göster ({blankCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFinishPanelMode('none')}
              className="inline-flex min-h-[38px] items-center rounded-lg px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink"
            >
              Vazgeç
            </button>
          </div>
        </div>
      )}

      {finishPanelMode === 'deferred-key' && (
        <div
          ref={finishPanelRef}
          data-testid="exam-deferred-key-panel"
          className="rounded-xl border border-primary/45 bg-surface p-5 space-y-3.5 shadow-sm"
        >
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-ink">
              Cevap Anahtarını Gir
            </h3>
            <p className="text-xs text-ink-muted">
              <strong className="text-ink font-mono">{session.questionCount}</strong> soruluk cevap anahtarını yapıştır.
            </p>
          </div>

          <textarea
            data-testid="exam-deferred-key-input"
            rows={3}
            value={deferredKeyRaw}
            onChange={(e) => setDeferredKeyRaw(e.target.value)}
            placeholder="Cevap anahtarını buraya yapıştır..."
            className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3.5 py-2.5 font-mono text-sm text-ink focus:outline-none focus:border-primary"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              data-testid="exam-deferred-key-count"
              className={`font-mono font-semibold tabular-nums ${
                parsedDeferredKey.answers.length === session.questionCount
                  ? 'text-success-ink'
                  : 'text-warning-ink'
              }`}
            >
              Algılanan: {parsedDeferredKey.answers.length} / {session.questionCount} soru
            </span>
            {parsedDeferredKey.answers.length !== session.questionCount &&
              parsedDeferredKey.answers.length > 0 && (
                <span className="text-warning-ink">
                  Tam olarak {session.questionCount} cevap girmelisin.
                </span>
              )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={parsedDeferredKey.answers.length !== session.questionCount}
              data-testid="exam-deferred-grade-btn"
              onClick={() => completeWithAnswerKey(parsedDeferredKey.answerKeyString)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Puanla ve Özeti Göster</span>
            </button>
            <button
              type="button"
              onClick={() => setFinishPanelMode('none')}
              className="inline-flex min-h-[40px] items-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink-body hover:text-ink"
            >
              Optiğe Geri Dön
            </button>
          </div>
        </div>
      )}

      {/* Filter Strip + Keyboard Hint + Inline Cancel */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Soru filtresi"
          className="inline-flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { id: 'all', label: `Tümü (${session.questionCount})` },
              { id: 'blank', label: `Boş (${blankCount})` },
              { id: 'flagged', label: `İşaretli (${session.flagged.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              data-testid={`exam-filter-${tab.id}`}
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.id
                  ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                  : 'border-line bg-surface text-ink-body hover:border-line-strong hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
          {confirmCancel ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-danger-line bg-surface px-2.5 py-1 text-xs">
              <span className="text-danger-ink font-medium">Sınav iptal edilsin mi?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmCancel(false);
                  onCancelExam();
                }}
                className="rounded bg-danger px-2 py-0.5 font-semibold text-white hover:bg-danger-hover"
              >
                Evet
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="rounded px-1.5 py-0.5 text-ink-muted hover:text-ink"
              >
                Hayır
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-danger-ink transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>İptal Et</span>
            </button>
          )}
        </div>
      </div>

      {/* Optical Form Bubble Grid */}
      {visibleIndices.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-surface px-6 py-12 text-center space-y-2">
          <p className="text-sm font-semibold text-ink">
            {filter === 'blank'
              ? 'Boş soru kalmadı!'
              : 'Bayrakla işaretlenmiş soru bulunmuyor.'}
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="inline-flex items-center rounded-lg border border-line-strong bg-page px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary"
          >
            Tüm Soruları Göster
          </button>
        </div>
      ) : (
        <section
          aria-label="Optik cevap formu"
          data-testid="optical-columns-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start"
        >
          {questionColumns.map((colIndices, colIdx) => {
            const firstNum = colIndices[0] + 1;
            const lastNum = colIndices[colIndices.length - 1] + 1;
            const rangeLabel =
              firstNum === lastNum
                ? `Soru ${String(firstNum).padStart(2, '0')}`
                : `${String(firstNum).padStart(2, '0')} – ${String(lastNum).padStart(2, '0')}`;
            return (
              <div
                key={colIdx}
                data-testid={`optical-column-${colIdx + 1}`}
                className="flex flex-col gap-2 rounded-xl border border-line/80 bg-surface/55 dark:bg-surface/40 p-2.5"
              >
                <div className="flex items-center justify-between px-1.5 pb-1 border-b border-line/70">
                  <span className="font-mono text-[11px] font-semibold text-ink-muted tabular-nums">
                    {rangeLabel}
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {colIndices.filter((i) => session.answers[i] !== null).length}/{colIndices.length}
                  </span>
                </div>

                {colIndices.map((idx) => {
                  const selected = session.answers[idx];
                  const isFlagged = flaggedSet.has(idx);
                  const isFocused = activeIndex === idx;
                  const qNum = String(idx + 1).padStart(2, '0');

                  return (
                    <div
                      key={idx}
                      data-testid={`optical-row-${idx + 1}`}
                      onClick={() => setActiveIndex(idx)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                        isFocused
                          ? 'border-primary bg-surface ring-1 ring-primary/25'
                          : isFlagged
                            ? 'border-warning-line bg-warning-soft/35'
                            : 'border-line bg-surface hover:border-line-strong'
                      }`}
                    >
                      <span
                        className={`font-mono text-xs font-bold tabular-nums w-7 shrink-0 text-right ${
                          selected ? 'text-primary dark:text-accent' : 'text-ink-muted'
                        }`}
                      >
                        {qNum}.
                      </span>

                      <div className="flex items-center gap-1.5 sm:gap-2">
                        {options.map((letter) => {
                          const isSelected = selected === letter;
                          return (
                            <button
                              key={letter}
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`Soru ${idx + 1} şık ${letter}`}
                              data-testid={`optical-q${idx + 1}-${letter}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleAnswer(idx, letter);
                              }}
                              className={`h-9 w-9 rounded-full border font-mono text-xs font-bold transition-all select-none ${
                                isSelected
                                  ? 'border-primary bg-primary text-on-primary shadow-xs scale-[1.03]'
                                  : 'border-line-strong bg-page/55 dark:bg-page text-ink-body hover:border-primary hover:text-primary'
                              }`}
                            >
                              {letter}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        aria-pressed={isFlagged}
                        aria-label={`Soru ${idx + 1} tekrar bak`}
                        title="Tekrar bakmak için işaretle"
                        data-testid={`optical-flag-${idx + 1}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFlag(idx);
                        }}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                          isFlagged
                            ? 'border-warning-line bg-warning-soft text-warning-ink'
                            : 'border-transparent text-ink-muted/70 hover:text-warning-ink hover:bg-warning-soft/50'
                        }`}
                      >
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
});
