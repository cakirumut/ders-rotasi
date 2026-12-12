import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Gauge,
  MinusCircle,
  RotateCcw,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  EXAM_OPTIONS_5,
  formatExamDurationTurkish,
  formatNetScoreTurkish,
  getPenaltyRuleLabel,
  gradePracticeExam,
  type PracticeExamAttempt,
} from '../../utils/practiceExam';

type ReviewFilter = 'all' | 'wrong' | 'blank' | 'correct' | 'flagged';

interface PracticeExamSummaryProps {
  attempt: PracticeExamAttempt;
  onBackToList: () => void;
  onRetake: (attempt: PracticeExamAttempt) => void;
  onDelete: (examId: string) => void;
}

function formatSummaryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const PracticeExamSummary = React.memo(function PracticeExamSummary({
  attempt,
  onBackToList,
  onRetake,
  onDelete,
}: PracticeExamSummaryProps) {
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const metrics = useMemo(
    () =>
      gradePracticeExam({
        answerKey: attempt.answerKey,
        answers: attempt.userAnswers,
        penaltyRatio: attempt.penaltyRatio,
        targetMinutes: attempt.targetMinutes,
        elapsedSeconds: attempt.elapsedSeconds,
        flaggedIndices: attempt.flaggedIndices,
      }),
    [attempt]
  );

  const options = EXAM_OPTIONS_5;
  const flaggedCount = attempt.flaggedIndices.length;

  const filteredQuestions = useMemo(() => {
    switch (filter) {
      case 'wrong':
        return metrics.questions.filter((q) => q.status === 'wrong');
      case 'blank':
        return metrics.questions.filter((q) => q.status === 'blank');
      case 'correct':
        return metrics.questions.filter((q) => q.status === 'correct');
      case 'flagged':
        return metrics.questions.filter((q) => q.flagged);
      default:
        return metrics.questions;
    }
  }, [metrics.questions, filter]);

  const questionColumns = useMemo(() => {
    const cols: (typeof filteredQuestions)[] = [];
    for (let i = 0; i < filteredQuestions.length; i += 10) {
      cols.push(filteredQuestions.slice(i, i + 10));
    }
    return cols;
  }, [filteredQuestions]);

  const correctBarPct =
    metrics.questionCount > 0 ? (metrics.correctCount / metrics.questionCount) * 100 : 0;
  const wrongBarPct =
    metrics.questionCount > 0 ? (metrics.wrongCount / metrics.questionCount) * 100 : 0;

  return (
    <div className="space-y-6" data-testid="practice-exam-summary">
      {/* Header Bar */}
      <section className="rounded-xl border border-line bg-surface p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <button
            type="button"
            onClick={onBackToList}
            data-testid="exam-summary-back-btn"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary dark:text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Denemelere Dön</span>
          </button>

          <h2 className="font-display text-xl sm:text-2xl font-bold text-ink leading-tight">
            {attempt.subject}
          </h2>
          {attempt.topic && <p className="text-sm text-ink-body">{attempt.topic}</p>}
          <p className="text-xs text-ink-muted">
            {formatSummaryDate(attempt.createdAt)} · {attempt.questionCount} soru ·{' '}
            {getPenaltyRuleLabel(attempt.penaltyRatio)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onRetake(attempt)}
            data-testid="exam-summary-retake-btn"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tekrar Çöz</span>
          </button>

          {confirmDelete ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-danger-line bg-danger-soft px-3 py-1.5 text-xs">
              <span className="font-medium text-danger-ink">Silinsin mi?</span>
              <button
                type="button"
                onClick={() => onDelete(attempt.id)}
                className="rounded bg-danger px-2 py-0.5 font-semibold text-white hover:bg-danger-hover"
              >
                Evet
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded px-1.5 py-0.5 text-ink-muted hover:text-ink"
              >
                Vazgeç
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink-body hover:text-danger-ink hover:border-danger-line transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sil</span>
            </button>
          )}
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section aria-label="Sınav özeti metrikleri" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Net Score */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Net Skor</span>
            <Target className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          </div>
          <p
            data-testid="exam-summary-net"
            className="font-mono text-2xl sm:text-3xl font-bold text-primary dark:text-accent tabular-nums leading-none pt-0.5"
          >
            {formatNetScoreTurkish(metrics.netScore)}
            <span className="text-sm font-semibold text-ink-muted ml-1">
              / {metrics.questionCount}
            </span>
          </p>
          <p className="text-xs font-mono text-ink-body tabular-nums">
            Başarı: %{metrics.scorePercent.toLocaleString('tr-TR')}
          </p>
        </div>

        {/* Correct / Wrong / Blank */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Doğru / Yanlış / Boş</span>
            <span className="font-mono text-[11px] tabular-nums">
              İsabet %{metrics.answeredAccuracyPercent.toLocaleString('tr-TR')}
            </span>
          </div>
          <div
            data-testid="exam-summary-dyb"
            className="flex items-baseline gap-3 font-mono text-base font-bold tabular-nums"
          >
            <span className="text-success-ink">{metrics.correctCount} Doğru</span>
            <span className="text-danger-ink">{metrics.wrongCount} Yanlış</span>
            <span className="text-ink-muted">{metrics.blankCount} Boş</span>
          </div>
          <div className="h-2 w-full rounded-full bg-page dark:bg-surface-hover overflow-hidden flex">
            <div className="h-full bg-success" style={{ width: `${correctBarPct}%` }} />
            <div className="h-full bg-danger" style={{ width: `${wrongBarPct}%` }} />
          </div>
        </div>

        {/* Timing vs Target */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Süre Performansı</span>
            <Clock className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          </div>
          <p
            data-testid="exam-summary-duration"
            className="font-mono text-xl font-bold text-ink tabular-nums pt-0.5"
          >
            {formatExamDurationTurkish(metrics.elapsedSeconds)}
          </p>
          <p
            className={`text-xs font-medium ${
              metrics.overtimeSeconds > 0
                ? 'text-warning-ink'
                : 'text-success-ink'
            }`}
          >
            {metrics.overtimeSeconds > 0
              ? `Hedef (${attempt.targetMinutes} dk) +${formatExamDurationTurkish(metrics.overtimeSeconds)} aşıldı`
              : metrics.savedSeconds > 0
                ? `Hedeften ${formatExamDurationTurkish(metrics.savedSeconds)} erken bitti`
                : `Tam hedef sürede (${attempt.targetMinutes} dk)`}
          </p>
        </div>

        {/* Pace */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Soru Başına Ortalama</span>
            <Gauge className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          </div>
          <p className="font-mono text-xl font-bold text-ink tabular-nums pt-0.5">
            {formatExamDurationTurkish(metrics.avgSecondsPerQuestion)}
            <span className="text-xs font-normal text-ink-muted ml-1">/ soru</span>
          </p>
          <p className="text-xs text-ink-muted font-mono tabular-nums">
            İşaretlenenlerde:{' '}
            {metrics.answeredCount > 0
              ? `${formatExamDurationTurkish(metrics.avgSecondsPerAnswered)} / soru`
              : '—'}
          </p>
        </div>
      </section>

      {/* Per-Question Optical Comparison */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
          <h3 className="font-display text-base font-bold text-ink">
            Soru Bazlı Optik Karşılaştırma
          </h3>

          <div
            role="tablist"
            aria-label="Soru sonucu filtresi"
            className="inline-flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: 'all', label: `Tümü (${metrics.questionCount})` },
                { id: 'wrong', label: `Yanlışlar (${metrics.wrongCount})` },
                { id: 'blank', label: `Boşlar (${metrics.blankCount})` },
                { id: 'correct', label: `Doğrular (${metrics.correctCount})` },
                { id: 'flagged', label: `Bayraklılar (${flaggedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                data-testid={`exam-summary-filter-${tab.id}`}
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  filter === tab.id
                    ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                    : 'border-line bg-page/50 text-ink-body hover:border-line-strong hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <div className="py-10 text-center text-xs text-ink-muted">
            Bu filtrede soru bulunmuyor.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
            {questionColumns.map((colRows, colIdx) => {
              const firstNum = colRows[0].number;
              const lastNum = colRows[colRows.length - 1].number;
              const rangeLabel =
                firstNum === lastNum
                  ? `Soru ${String(firstNum).padStart(2, '0')}`
                  : `${String(firstNum).padStart(2, '0')} – ${String(lastNum).padStart(2, '0')}`;
              return (
                <div
                  key={colIdx}
                  className="flex flex-col gap-2 rounded-xl border border-line/80 bg-page/30 dark:bg-page/40 p-2.5"
                >
                  <div className="flex items-center justify-between px-1.5 pb-1 border-b border-line/70">
                    <span className="font-mono text-[11px] font-semibold text-ink-muted tabular-nums">
                      {rangeLabel}
                    </span>
                    <span className="font-mono text-[11px] text-success-ink tabular-nums">
                      {colRows.filter((r) => r.status === 'correct').length}/{colRows.length} D
                    </span>
                  </div>

                  {colRows.map((row) => {
                    const qNum = String(row.number).padStart(2, '0');
                    return (
                      <div
                        key={row.index}
                        data-testid={`summary-row-${row.number}`}
                        className={`rounded-xl border px-3 py-2 space-y-2 ${
                          row.status === 'correct'
                            ? 'border-success-line/80 bg-success-soft/35'
                            : row.status === 'wrong'
                              ? 'border-danger-line/80 bg-danger-soft/35'
                              : 'border-line bg-surface'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-bold tabular-nums text-ink">
                              Soru {qNum}
                            </span>
                            {row.flagged && (
                              <span
                                title="Tekrar bakmak için işaretlendi"
                                className="inline-flex items-center gap-0.5 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning-ink"
                              >
                                <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                                Bayraklı
                              </span>
                            )}
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                              row.status === 'correct'
                                ? 'text-success-ink'
                                : row.status === 'wrong'
                                  ? 'text-danger-ink'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {row.status === 'correct' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Doğru
                              </>
                            ) : row.status === 'wrong' ? (
                              <>
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                Yanlış
                              </>
                            ) : (
                              <>
                                <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                Boş
                              </>
                            )}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {options.map((letter) => {
                              const isCorrectLetter = row.correctAnswer === letter;
                              const isUserLetter = row.userAnswer === letter;
                              let bubbleClass =
                                'border-line bg-surface text-ink-muted/75';
                              if (isUserLetter && isCorrectLetter) {
                                bubbleClass = 'border-success bg-success text-white';
                              } else if (isUserLetter && !isCorrectLetter) {
                                bubbleClass = 'border-danger bg-danger text-white';
                              } else if (isCorrectLetter) {
                                bubbleClass =
                                  'border-success bg-success-soft text-success-ink ring-1 ring-success/50';
                              }
                              return (
                                <span
                                  key={letter}
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-bold ${bubbleClass}`}
                                >
                                  {letter}
                                </span>
                              );
                            })}
                          </div>

                          <span className="font-mono text-[11px] text-ink-body shrink-0">
                            {row.userAnswer ? `Sen: ${row.userAnswer}` : 'Boş'} ·{' '}
                            <strong className="text-success-ink">Doğru: {row.correctAnswer}</strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
});
