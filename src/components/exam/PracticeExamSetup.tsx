import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  FileSpreadsheet,
  History,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  MAX_EXAM_QUESTIONS,
  formatExamClock,
  formatExamDurationTurkish,
  formatNetScoreTurkish,
  getPenaltyRuleLabel,
  parseAnswerKeyInput,
  type ActivePracticeExamSession,
  type ExamPenaltyRatio,
  type PracticeExamAttempt,
} from '../../utils/practiceExam';

const SUBJECT_SUGGESTIONS = [
  'Türkçe',
  'Matematik',
  'Tarih',
  'Coğrafya',
  'Eğitim Bilimleri',
  'Genel Deneme',
];

const QUESTION_COUNT_PRESETS = [10, 20, 30, 40, 80, 120];
const TARGET_MINUTE_PRESETS = [15, 20, 30, 45, 60, 90, 120];

interface PracticeExamSetupProps {
  attempts: PracticeExamAttempt[];
  activeSession: ActivePracticeExamSession | null;
  loading: boolean;
  onStartNewExam: (session: ActivePracticeExamSession) => void;
  onResumeActiveSession: () => void;
  onDiscardActiveSession: () => void;
  onViewAttempt: (attempt: PracticeExamAttempt) => void;
  onRetakeAttempt: (attempt: PracticeExamAttempt) => void;
  onDeleteAttempt: (examId: string) => void;
}

function formatTurkishAttemptDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const PracticeExamSetup = React.memo(function PracticeExamSetup({
  attempts,
  activeSession,
  loading,
  onStartNewExam,
  onResumeActiveSession,
  onDiscardActiveSession,
  onViewAttempt,
  onRetakeAttempt,
  onDeleteAttempt,
}: PracticeExamSetupProps) {
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [deferredAnswerKey, setDeferredAnswerKey] = useState(false);
  const [answerKeyRaw, setAnswerKeyRaw] = useState('');
  const [manualQuestionCount, setManualQuestionCount] = useState<number>(20);
  const [penaltyRatio, setPenaltyRatio] = useState<ExamPenaltyRatio>(4);
  const [targetMinutes, setTargetMinutes] = useState<number>(30);
  const [formError, setFormError] = useState<string | null>(null);

  const [historySubjectFilter, setHistorySubjectFilter] = useState<string>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false);

  const parsedKey = useMemo(() => parseAnswerKeyInput(answerKeyRaw), [answerKeyRaw]);

  const effectiveQuestionCount = deferredAnswerKey
    ? Math.max(0, Math.min(MAX_EXAM_QUESTIONS, Math.round(manualQuestionCount) || 0))
    : parsedKey.answers.length;

  const canStart =
    subject.trim().length > 0 &&
    effectiveQuestionCount >= 1 &&
    effectiveQuestionCount <= MAX_EXAM_QUESTIONS &&
    targetMinutes >= 1 &&
    targetMinutes <= 600;

  const distinctSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const item of attempts) {
      if (item.subject) set.add(item.subject);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [attempts]);

  const filteredAttempts = useMemo(() => {
    if (historySubjectFilter === 'ALL') return attempts;
    return attempts.filter((a) => a.subject === historySubjectFilter);
  }, [attempts, historySubjectFilter]);

  const averageNetPercent = useMemo(() => {
    if (filteredAttempts.length === 0) return null;
    const sum = filteredAttempts.reduce((acc, a) => {
      const pct = a.questionCount > 0 ? Math.max(0, (a.netScore / a.questionCount) * 100) : 0;
      return acc + pct;
    }, 0);
    return Math.round((sum / filteredAttempts.length) * 10) / 10;
  }, [filteredAttempts]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      setFormError('Lütfen bir ders adı gir.');
      return;
    }

    if (deferredAnswerKey) {
      const count = Math.round(manualQuestionCount);
      if (!Number.isFinite(count) || count < 1 || count > MAX_EXAM_QUESTIONS) {
        setFormError(`Soru sayısı 1 ile ${MAX_EXAM_QUESTIONS} arasında olmalıdır.`);
        return;
      }
    } else if (parsedKey.answers.length < 1) {
      setFormError('Lütfen geçerli bir cevap anahtarı gir (ör. ABCDEDBA veya 1-A 2-B 3-C).');
      return;
    }

    const safeMinutes = Math.max(1, Math.min(600, Math.round(targetMinutes) || 30));
    const questionCount = deferredAnswerKey
      ? Math.round(manualQuestionCount)
      : parsedKey.answers.length;

    const session: ActivePracticeExamSession = {
      subject: trimmedSubject.slice(0, 80),
      topic: topic.trim().slice(0, 120),
      questionCount,
      optionCount: 5,
      penaltyRatio,
      targetMinutes: safeMinutes,
      answerKey: deferredAnswerKey ? '' : parsedKey.answerKeyString,
      deferredAnswerKey,
      answers: Array.from({ length: questionCount }, () => null),
      flagged: [],
      elapsedSeconds: 0,
      paused: false,
      startedAtIso: new Date().toISOString(),
    };

    onStartNewExam(session);
  };

  return (
    <div className="space-y-6" data-testid="practice-exam-setup">
      {/* Resume Draft Banner if an exam is already in progress */}
      {activeSession && (
        <section
          data-testid="practice-exam-resume-banner"
          className="rounded-xl border border-primary/40 bg-primary-soft/60 dark:bg-primary-soft p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary dark:text-accent">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Yarım Kalan Denemen Var</span>
            </div>
            <p className="font-display text-base font-bold text-ink truncate">
              {activeSession.subject}
              {activeSession.topic ? ` · ${activeSession.topic}` : ''}
            </p>
            <p className="font-mono text-xs text-ink-body tabular-nums">
              {activeSession.answers.filter(Boolean).length} / {activeSession.questionCount} soru işaretlendi · Geçen süre:{' '}
              {formatExamClock(activeSession.elapsedSeconds)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResumeActiveSession}
              data-testid="practice-exam-resume-btn"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Optiğe Devam Et</span>
            </button>

            {confirmDiscardDraft ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-danger-line bg-surface px-2.5 py-1.5 text-xs">
                <span className="text-danger-ink font-medium">Taslak silinsin mi?</span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardDraft(false);
                    onDiscardActiveSession();
                  }}
                  className="rounded px-2 py-0.5 font-semibold bg-danger text-white hover:bg-danger-hover"
                >
                  Sil
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDiscardDraft(false)}
                  className="rounded px-2 py-0.5 text-ink-muted hover:text-ink"
                >
                  Vazgeç
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDiscardDraft(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink-body hover:text-danger-ink hover:border-danger-line transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Taslağı İptal Et</span>
              </button>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Create Practice Exam Form */}
        <section className="lg:col-span-7 rounded-xl border border-line bg-surface p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3 pb-3 border-b border-line">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-tint text-primary dark:text-accent">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="space-y-0.5">
              <h2 className="font-display text-lg font-bold text-ink">Yeni Deneme Oluştur</h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                Oynatma listelerinden bağımsız çalışır. Cevap anahtarını yapıştırdığında soru sayısı otomatik hesaplanır.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Subject & Topic */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="exam-subject" className="block text-xs font-semibold text-ink">
                  Ders Adı <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="exam-subject"
                  data-testid="exam-subject-input"
                  type="text"
                  maxLength={80}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Örn: TYT Matematik, AGS Tarih"
                  className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exam-topic" className="block text-xs font-semibold text-ink">
                  Konu / Deneme Adı
                </label>
                <input
                  id="exam-topic"
                  data-testid="exam-topic-input"
                  type="text"
                  maxLength={120}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Örn: Problemler Branş Denemesi #2"
                  className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Quick subject suggestions */}
            <div className="flex flex-wrap items-center gap-1.5 -mt-2">
              <span className="text-[11px] text-ink-muted mr-1">Hızlı seç:</span>
              {SUBJECT_SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setSubject(item)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    subject === item
                      ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                      : 'border-line bg-page/40 text-ink-muted hover:text-ink hover:border-line-strong'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>

            {/* Answer Key Mode Switch */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">Cevap Anahtarı Yöntemi</span>
                <div
                  role="tablist"
                  aria-label="Cevap anahtarı yöntemi"
                  className="inline-flex rounded-lg border border-line bg-page/70 dark:bg-page p-0.5 text-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!deferredAnswerKey}
                    data-testid="exam-key-mode-now"
                    onClick={() => {
                      setDeferredAnswerKey(false);
                      setFormError(null);
                    }}
                    className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
                      !deferredAnswerKey
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Şimdi Yapıştır
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deferredAnswerKey}
                    data-testid="exam-key-mode-deferred"
                    onClick={() => {
                      setDeferredAnswerKey(true);
                      setFormError(null);
                    }}
                    className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
                      deferredAnswerKey
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Bitince Gireceğim
                  </button>
                </div>
              </div>

              {!deferredAnswerKey ? (
                <div className="space-y-2">
                  <textarea
                    id="exam-answer-key"
                    data-testid="exam-answer-key-input"
                    rows={4}
                    value={answerKeyRaw}
                    onChange={(e) => setAnswerKeyRaw(e.target.value)}
                    placeholder={
                      'Örnek formatlar:\nABCDEDBA...\n1-A 2-B 3-C 4-D 5-E\n1. A, 2. C, 3. D'
                    }
                    className="w-full rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3.5 py-2.5 font-mono text-sm tracking-wide text-ink placeholder:text-ink-muted/65 focus:outline-none focus:border-primary resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      data-testid="exam-detected-count"
                      className={`font-mono font-semibold tabular-nums ${
                        parsedKey.answers.length > 0
                          ? 'text-primary dark:text-accent'
                          : 'text-ink-muted'
                      }`}
                    >
                      Algılanan soru sayısı: {parsedKey.answers.length}
                    </span>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
                      {parsedKey.ignoredInvalidCount > 0 && (
                        <span className="text-warning-ink">
                          {parsedKey.ignoredInvalidCount} geçersiz harf yoksayıldı
                        </span>
                      )}
                      {parsedKey.truncated && (
                        <span className="text-warning-ink">
                          En fazla {MAX_EXAM_QUESTIONS} soru desteklenir
                        </span>
                      )}
                    </div>
                  </div>

                  {parsedKey.answers.length > 0 && (
                    <div className="rounded-lg border border-line bg-page/50 dark:bg-page px-3 py-2 flex flex-wrap items-center gap-1.5">
                      {parsedKey.answers.slice(0, 20).map((letter, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-0.5 rounded bg-surface border border-line px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-ink-body"
                        >
                          <span className="text-ink-muted">{idx + 1}:</span>
                          <span className="font-bold text-ink">{letter}</span>
                        </span>
                      ))}
                      {parsedKey.answers.length > 20 && (
                        <span className="font-mono text-[11px] text-ink-muted pl-1">
                          +{parsedKey.answers.length - 20} soru daha
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-page/40 dark:bg-page p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="exam-manual-count"
                      className="text-xs font-semibold text-ink"
                    >
                      Soru Sayısı (1–{MAX_EXAM_QUESTIONS})
                    </label>
                    <input
                      id="exam-manual-count"
                      data-testid="exam-manual-count-input"
                      type="number"
                      min={1}
                      max={MAX_EXAM_QUESTIONS}
                      value={manualQuestionCount}
                      onChange={(e) => setManualQuestionCount(Number(e.target.value))}
                      className="w-24 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-center font-mono text-sm font-bold text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUESTION_COUNT_PRESETS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setManualQuestionCount(n)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition-colors ${
                          manualQuestionCount === n
                            ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        {n} soru
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Önce optikte tüm soruları çözersin; sınavı bitirirken cevap anahtarını yapıştırdığında özet anında hesaplanır.
                  </p>
                </div>
              )}
            </div>

            {/* Settings Grid: Penalty Rule & Target Minutes */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-1">
              {/* Penalty Rule */}
              <div className="sm:col-span-8 space-y-1.5">
                <span className="block text-xs font-semibold text-ink">
                  Net Hesaplama Kuralı
                </span>
                <div
                  role="radiogroup"
                  aria-label="Net hesaplama kuralı"
                  className="grid grid-cols-2 gap-2"
                >
                  {(
                    [
                      { value: 4, label: '4 yanlış 1 doğru' },
                      { value: 0, label: 'Yanlış doğruyu götürmez' },
                    ] as const
                  ).map((rule) => {
                    const active = penaltyRatio === rule.value;
                    return (
                      <button
                        key={rule.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`exam-penalty-rule-${rule.value}`}
                        onClick={() => setPenaltyRatio(rule.value)}
                        className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                            : 'border-line bg-page/40 text-ink-body hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        {rule.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Target Minutes */}
              <div className="sm:col-span-4 space-y-1.5">
                <label htmlFor="exam-target-minutes" className="block text-xs font-semibold text-ink">
                  Hedef Süre (dk)
                </label>
                <input
                  id="exam-target-minutes"
                  data-testid="exam-target-minutes-input"
                  type="number"
                  min={1}
                  max={600}
                  value={targetMinutes}
                  onChange={(e) => setTargetMinutes(Number(e.target.value))}
                  className="w-full min-h-[38px] rounded-lg border border-line-strong bg-page/50 dark:bg-page px-3 py-1.5 font-mono text-sm font-bold text-ink tabular-nums focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Target Minute Presets */}
            <div className="flex flex-wrap items-center gap-1.5 -mt-2">
              <span className="text-[11px] text-ink-muted mr-1">Süre:</span>
              {TARGET_MINUTE_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setTargetMinutes(mins)}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                    targetMinutes === mins
                      ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                      : 'border-line bg-page/40 text-ink-muted hover:text-ink hover:border-line-strong'
                  }`}
                >
                  {mins} dk
                </button>
              ))}
            </div>

            {formError && (
              <p role="alert" className="text-xs font-medium text-danger-ink">
                {formError}
              </p>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-line">
              <p className="text-xs text-ink-muted">
                {effectiveQuestionCount > 0 ? (
                  <>
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {effectiveQuestionCount} soru
                    </span>{' '}
                    · {targetMinutes} dk hedef
                  </>
                ) : (
                  'Başlamak için ders adı ve cevap anahtarı veya soru sayısı gir.'
                )}
              </p>
              <button
                type="submit"
                disabled={!canStart}
                data-testid="exam-start-btn"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Optiği Oluştur ve Başla</span>
              </button>
            </div>
          </form>
        </section>

        {/* Right: Independent Past Practice Exams History */}
        <section
          aria-label="Geçmiş denemeler"
          data-testid="practice-exam-history"
          className="lg:col-span-5 rounded-xl border border-line bg-surface p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
            <div className="flex items-center gap-2.5">
              <History className="h-4.5 w-4.5 text-primary dark:text-accent" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-ink">
                Geçmiş Denemeler ({attempts.length})
              </h2>
            </div>

            {distinctSubjects.length > 1 && (
              <select
                aria-label="Derse göre filtrele"
                value={historySubjectFilter}
                onChange={(e) => setHistorySubjectFilter(e.target.value)}
                className="rounded-lg border border-line bg-page/60 dark:bg-page px-2.5 py-1 text-xs font-medium text-ink focus:outline-none focus:border-primary max-w-[150px]"
              >
                <option value="ALL">Tüm Dersler</option>
                {distinctSubjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          </div>

          {filteredAttempts.length > 0 && averageNetPercent !== null && (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-line bg-page/50 dark:bg-page px-3 py-2">
                <p className="text-[11px] text-ink-muted">Kayıtlı Deneme</p>
                <p className="font-mono text-base font-bold text-ink tabular-nums">
                  {filteredAttempts.length}
                </p>
              </div>
              <div className="rounded-lg border border-line bg-page/50 dark:bg-page px-3 py-2">
                <p className="text-[11px] text-ink-muted">Ortalama Başarı</p>
                <p className="font-mono text-base font-bold text-primary dark:text-accent tabular-nums">
                  %{averageNetPercent.toLocaleString('tr-TR')}
                </p>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              Deneme geçmişi yükleniyor...
            </div>
          ) : filteredAttempts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong px-4 py-10 text-center space-y-2">
              <CheckCircle2
                className="h-7 w-7 mx-auto text-ink-muted/60"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-ink">Henüz tamamlanan deneme yok</p>
              <p className="text-xs text-ink-muted leading-relaxed">
                Soldaki formdan ilk optiğini oluşturup çözdüğünde netlerin ve süre analizlerin burada listelenir.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
              {filteredAttempts.map((attempt) => {
                const isConfirmingDelete = confirmDeleteId === attempt.id;
                return (
                  <article
                    key={attempt.id}
                    data-testid={`exam-history-item-${attempt.id}`}
                    className="rounded-xl border border-line bg-page/40 dark:bg-page/70 p-3.5 space-y-2.5 hover:border-line-strong transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-display text-sm font-bold text-ink truncate">
                          {attempt.subject}
                        </p>
                        {attempt.topic && (
                          <p className="text-xs text-ink-body truncate">{attempt.topic}</p>
                        )}
                        <p className="text-[11px] text-ink-muted">
                          {formatTurkishAttemptDate(attempt.createdAt)} ·{' '}
                          {getPenaltyRuleLabel(attempt.penaltyRatio)}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-mono text-base font-bold text-primary dark:text-accent tabular-nums leading-tight">
                          {formatNetScoreTurkish(attempt.netScore)} Net
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                          {attempt.questionCount} soru
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-0.5">
                      <div className="flex items-center gap-2.5">
                        <span className="text-success-ink font-semibold">
                          {attempt.correctCount} D
                        </span>
                        <span className="text-danger-ink font-semibold">
                          {attempt.wrongCount} Y
                        </span>
                        <span className="text-ink-muted">{attempt.blankCount} B</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-ink-muted">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatExamDurationTurkish(attempt.elapsedSeconds)} / {attempt.targetMinutes} dk
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/80">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewAttempt(attempt)}
                          data-testid={`exam-history-view-${attempt.id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Özeti Gör</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRetakeAttempt(attempt)}
                          data-testid={`exam-history-retake-${attempt.id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-body hover:text-ink hover:border-line-strong transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tekrar Çöz</span>
                        </button>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteAttempt(attempt.id);
                            }}
                            className="rounded bg-danger px-2 py-1 font-semibold text-white hover:bg-danger-hover"
                          >
                            Sil
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded px-1.5 py-1 text-ink-muted hover:text-ink"
                          >
                            İptal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(attempt.id)}
                          aria-label={`${attempt.subject} denemesini sil`}
                          className="inline-flex items-center justify-center h-7 w-7 rounded-md text-ink-muted hover:text-danger-ink hover:bg-danger-soft transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
