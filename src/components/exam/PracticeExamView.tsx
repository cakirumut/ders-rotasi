import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, X } from 'lucide-react';
import type { UsePracticeExamsResult } from '../../hooks/usePracticeExams';
import type { ActivePracticeExamSession, PracticeExamAttempt } from '../../utils/practiceExam';
import { PracticeExamOpticalSheet } from './PracticeExamOpticalSheet';
import { PracticeExamSetup } from './PracticeExamSetup';
import { PracticeExamSummary } from './PracticeExamSummary';

type ExamSubMode = 'setup' | 'taking' | 'summary';

interface PracticeExamViewProps {
  practiceExams: UsePracticeExamsResult;
  onBackToTools: () => void;
}

export const PracticeExamView = React.memo(function PracticeExamView({
  practiceExams,
  onBackToTools,
}: PracticeExamViewProps) {
  const [mode, setMode] = useState<ExamSubMode>('setup');
  const [selectedAttempt, setSelectedAttempt] = useState<PracticeExamAttempt | null>(null);

  // If activeSession gets cleared externally while on 'taking', fall back cleanly to setup
  useEffect(() => {
    if (mode === 'taking' && !practiceExams.activeSession) {
      setMode('setup');
    }
  }, [mode, practiceExams.activeSession]);

  const handleBackToTools = useCallback(() => {
    if (mode === 'taking' && practiceExams.activeSession && !practiceExams.activeSession.paused) {
      practiceExams.updateSession((prev) => (prev ? { ...prev, paused: true } : prev));
    }
    onBackToTools();
  }, [mode, practiceExams, onBackToTools]);

  const handleStartNewExam = useCallback(
    (session: ActivePracticeExamSession) => {
      practiceExams.startSession(session);
      setSelectedAttempt(null);
      setMode('taking');
    },
    [practiceExams]
  );

  const handleResumeActiveSession = useCallback(() => {
    if (!practiceExams.activeSession) return;
    practiceExams.updateSession((prev) => (prev ? { ...prev, paused: false } : prev));
    setSelectedAttempt(null);
    setMode('taking');
  }, [practiceExams]);

  const handleDiscardActiveSession = useCallback(() => {
    practiceExams.clearSession();
    setMode('setup');
  }, [practiceExams]);

  const handleFinishExam = useCallback(
    (attempt: PracticeExamAttempt) => {
      setSelectedAttempt(attempt);
      setMode('summary');
      void practiceExams.saveCompletedAttempt(attempt);
    },
    [practiceExams]
  );

  const handleViewAttempt = useCallback((attempt: PracticeExamAttempt) => {
    setSelectedAttempt(attempt);
    setMode('summary');
  }, []);

  const handleRetakeAttempt = useCallback(
    (attempt: PracticeExamAttempt) => {
      const freshSession: ActivePracticeExamSession = {
        subject: attempt.subject,
        topic: attempt.topic,
        questionCount: attempt.questionCount,
        optionCount: 5,
        penaltyRatio: attempt.penaltyRatio,
        targetMinutes: attempt.targetMinutes,
        answerKey: attempt.answerKey,
        deferredAnswerKey: false,
        answers: Array.from({ length: attempt.questionCount }, () => null),
        flagged: [],
        elapsedSeconds: 0,
        paused: false,
        startedAtIso: new Date().toISOString(),
      };
      practiceExams.startSession(freshSession);
      setSelectedAttempt(null);
      setMode('taking');
    },
    [practiceExams]
  );

  const handleDeleteAttempt = useCallback(
    (examId: string) => {
      if (selectedAttempt?.id === examId) {
        setSelectedAttempt(null);
        setMode('setup');
      }
      void practiceExams.deleteAttempt(examId);
    },
    [practiceExams, selectedAttempt?.id]
  );

  return (
    <div className="space-y-6" data-testid="practice-exam-view">
      {/* Page Header (Full-page view, no popup) */}
      <section className="pb-3.5 border-b border-line space-y-2">
        <button
          type="button"
          onClick={handleBackToTools}
          data-testid="practice-exam-back-to-tools"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary dark:text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Araçlara Dön</span>
        </button>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-0.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Deneme Optiği
            </h1>
            <p className="text-xs sm:text-sm text-ink-muted">
              {mode === 'taking'
                ? 'Şıkları işaretle, süreyi takip et ve bitirdiğinde anında net özetini gör.'
                : mode === 'summary'
                  ? 'Sınav performansı, süre karşılaştırması ve soru bazlı optik inceleme.'
                  : 'Ders ve cevap anahtarıyla bağımsız optik oluştur; geçmiş denemelerini tek yerden takip et.'}
            </p>
          </div>
        </div>
      </section>

      {practiceExams.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger-ink"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{practiceExams.error}</span>
          </div>
          <button
            type="button"
            onClick={practiceExams.clearError}
            aria-label="Hata mesajını kapat"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-danger-soft"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {mode === 'taking' && practiceExams.activeSession ? (
        <PracticeExamOpticalSheet
          session={practiceExams.activeSession}
          onUpdateSession={practiceExams.updateSession}
          onFinishExam={handleFinishExam}
          onCancelExam={handleDiscardActiveSession}
        />
      ) : mode === 'summary' && selectedAttempt ? (
        <PracticeExamSummary
          attempt={selectedAttempt}
          onBackToList={() => {
            setSelectedAttempt(null);
            setMode('setup');
          }}
          onRetake={handleRetakeAttempt}
          onDelete={handleDeleteAttempt}
        />
      ) : (
        <PracticeExamSetup
          attempts={practiceExams.attempts}
          activeSession={practiceExams.activeSession}
          loading={practiceExams.loading}
          onStartNewExam={handleStartNewExam}
          onResumeActiveSession={handleResumeActiveSession}
          onDiscardActiveSession={handleDiscardActiveSession}
          onViewAttempt={handleViewAttempt}
          onRetakeAttempt={handleRetakeAttempt}
          onDeleteAttempt={handleDeleteAttempt}
        />
      )}
    </div>
  );
});
