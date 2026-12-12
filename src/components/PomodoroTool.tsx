import { memo, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Coffee, Video } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import type { UsePomodoroTimerResult } from '../hooks/usePomodoroTimer';
import { usePomodoroCourseSelection } from '../hooks/usePomodoroCourseSelection';
import { countRemainingPomodoros } from '../utils/pomodoro';
import type { CheckedSegmentOverride, ScheduleDailyLog } from '../utils/scheduler';
import { ConfirmActionModal } from './ConfirmActionModal';
import { PomodoroTimerCard } from './pomodoro/PomodoroTimerCard';
import { PomodoroCourseVideoPicker } from './pomodoro/PomodoroCourseVideoPicker';
import { PomodoroSettingsAccordion } from './pomodoro/PomodoroSettingsAccordion';

interface PomodoroToolProps {
  onBackToTools: () => void;
  timer: UsePomodoroTimerResult;
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
  onOpenVideoInStudio?: (courseId: string, videoId: string) => void;
}

export const PomodoroTool = memo(function PomodoroTool({
  onBackToTools,
  timer,
  courses,
  activeCourseId,
  dailyLog,
  checkedSegmentsToday,
  courseTodayMinutes,
  onOpenVideoInStudio,
}: PomodoroToolProps) {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const {
    todayData,
    coursesWithRemaining,
    modeTab,
    setModeTab,
    setSelectedCourseId,
    setSelectedVideoKey,
    courseSearch,
    setCourseSearch,
    videoSearch,
    setVideoSearch,
    videoFilter,
    setVideoFilter,
    selectedCourseSummary,
    selectedCourseVideos,
    selectedCandidate,
    filteredCourses,
    filteredCourseVideos,
    activeTimerTargetInfo,
    selectedVideoSummary,
    handleSelectCourse,
    handleSelectResumeTarget,
  } = usePomodoroCourseSelection({
    open: true,
    timer,
    courses,
    activeCourseId,
    dailyLog,
    checkedSegmentsToday,
    courseTodayMinutes,
  });

  // Screen reader announcement strictly on phase/status transitions (never per-second)
  const prevStateSigRef = useRef<string>('');
  useEffect(() => {
    const sig = `${timer.phase}|${timer.running}|${timer.phaseEnded}|${timer.endedReason}|${timer.blockIndex}`;
    if (!prevStateSigRef.current) {
      prevStateSigRef.current = sig;
      return;
    }
    if (prevStateSigRef.current === sig) return;
    prevStateSigRef.current = sig;

    if (timer.phaseEnded) {
      if (timer.endedReason === 'stale') {
        setAnnouncement('Süre dolmuştu');
      } else if (timer.phase === 'focus') {
        setAnnouncement('Odak bitti');
      } else {
        setAnnouncement('Mola bitti');
      }
      return;
    }

    if (timer.phase === 'idle') {
      setAnnouncement('Sayaç hazır');
      return;
    }

    const phaseText =
      timer.phase === 'focus'
        ? 'Odak'
        : timer.breakKind === 'long'
          ? 'Uzun mola'
          : 'Kısa mola';
    setAnnouncement(timer.running ? `${phaseText} başladı` : `${phaseText} duraklatıldı`);
  }, [
    timer.phase,
    timer.running,
    timer.phaseEnded,
    timer.endedReason,
    timer.blockIndex,
    timer.breakKind,
  ]);

  const todayRemainingPomodoros = countRemainingPomodoros(
    todayData.todayStats.remainingEffectiveSeconds,
    timer.settings.focusMinutes
  );
  const overdueRemainingPomodoros = countRemainingPomodoros(
    todayData.overdueRemainingEffectiveSeconds,
    timer.settings.focusMinutes
  );

  const cycleTotal = timer.settings.longBreakEvery;
  const cycleFilled =
    timer.completedBlocks === 0
      ? 0
      : timer.completedBlocks % cycleTotal === 0
        ? cycleTotal
        : timer.completedBlocks % cycleTotal;

  const handlePrimaryStart = () => {
    if (modeTab === 'video' && selectedCandidate) {
      timer.startVideo(
        {
          courseId: selectedCandidate.course.id,
          videoId: selectedCandidate.video.id,
        },
        selectedCandidate.effectiveRemainingSeconds
      );
      return;
    }
    timer.startFree();
  };

  return (
    <div className="space-y-6" data-testid="pomodoro-tool-panel">
      {/* Screen-reader live region updated strictly on phase/status transitions */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Full-page Header matching other tools */}
      <section className="pb-3.5 border-b border-line space-y-2">
        <button
          type="button"
          onClick={onBackToTools}
          data-testid="pomodoro-back-to-tools"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary dark:text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Araçlara Dön</span>
        </button>

        <h1
          id="pomodoro-tool-title"
          className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink"
        >
          Pomodoro
        </h1>
      </section>

      {/* Daily Summary Strip */}
      <section
        aria-label="Günlük pomodoro özeti"
        className="rounded-xl border border-line bg-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="space-y-1">
          <p className="text-sm sm:text-base font-semibold text-ink tabular-nums">
            Bugün ≈ {todayRemainingPomodoros} pomodoro kaldı
          </p>
          {todayData.overdueRemainingEffectiveSeconds > 0 && (
            <p className="text-xs font-medium text-warning-ink tabular-nums">
              +{overdueRemainingPomodoros} pomodoro gecikmiş
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-2"
            aria-label={`Uzun mola döngüsü: ${cycleFilled} / ${cycleTotal} blok`}
          >
            {Array.from({ length: cycleTotal }).map((_, idx) => {
              const filled = idx < cycleFilled;
              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={`h-3.5 w-3.5 rounded-full border transition-colors motion-reduce:transition-none ${
                    filled
                      ? 'bg-primary border-primary dark:bg-accent dark:border-accent'
                      : 'bg-surface-hover border-line-strong'
                  }`}
                />
              );
            })}
          </div>
          <span className="text-xs font-medium text-ink-muted tabular-nums">
            {timer.completedBlocks} odak tamamlandı
          </span>
        </div>
      </section>

      {/* Mode Switcher */}
      <div
        role="group"
        aria-label="Pomodoro modu"
        className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-1.5"
      >
        <button
          type="button"
          aria-pressed={modeTab === 'video'}
          onClick={() => setModeTab('video')}
          className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors motion-reduce:transition-none ${
            modeTab === 'video'
              ? 'bg-primary text-on-primary shadow-xs'
              : 'text-ink-body hover:bg-surface-hover hover:text-ink'
          }`}
        >
          <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Video modu</span>
        </button>

        <button
          type="button"
          aria-pressed={modeTab === 'free'}
          onClick={() => setModeTab('free')}
          className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors motion-reduce:transition-none ${
            modeTab === 'free'
              ? 'bg-primary text-on-primary shadow-xs'
              : 'text-ink-body hover:bg-surface-hover hover:text-ink'
          }`}
        >
          <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Serbest odak</span>
        </button>
      </div>

      {/* Main Grid: Timer Card + Mode / Video Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <PomodoroTimerCard
          timer={timer}
          modeTab={modeTab}
          selectedCandidate={selectedCandidate}
          selectedVideoSummary={selectedVideoSummary}
          activeTimerTargetInfo={activeTimerTargetInfo}
          onPrimaryStart={handlePrimaryStart}
          onRequestReset={() => setConfirmResetOpen(true)}
        />

        <div className="lg:col-span-6 space-y-5">
          <PomodoroCourseVideoPicker
            modeTab={modeTab}
            timer={timer}
            activeCourseId={activeCourseId}
            resumeTarget={todayData.resumeTarget}
            coursesWithRemaining={coursesWithRemaining}
            filteredCourses={filteredCourses}
            courseSearch={courseSearch}
            onCourseSearchChange={setCourseSearch}
            selectedCourseSummary={selectedCourseSummary}
            selectedCourseVideos={selectedCourseVideos}
            filteredCourseVideos={filteredCourseVideos}
            selectedCandidate={selectedCandidate}
            selectedVideoSummary={selectedVideoSummary}
            videoSearch={videoSearch}
            onVideoSearchChange={setVideoSearch}
            videoFilter={videoFilter}
            onVideoFilterChange={setVideoFilter}
            onSwitchMode={setModeTab}
            onSelectCourse={handleSelectCourse}
            onBackToCourses={() => setSelectedCourseId(null)}
            onSelectResumeTarget={handleSelectResumeTarget}
            onSelectVideoKey={setSelectedVideoKey}
            onOpenVideoInStudio={onOpenVideoInStudio}
          />

          <PomodoroSettingsAccordion
            expanded={settingsExpanded}
            onToggleExpanded={() => setSettingsExpanded((prev) => !prev)}
            settings={timer.settings}
            onUpdateSettings={timer.updateSettings}
          />
        </div>
      </div>

      <ConfirmActionModal
        open={confirmResetOpen}
        title="Pomodoro Sayacını Sıfırla"
        description="Mevcut odak veya mola oturumu sıfırlanacak ve sayaç başlangıç durumuna dönecek. Devam etmek istiyor musun?"
        confirmLabel="Sıfırla"
        tone="warning"
        onConfirm={() => {
          timer.reset();
          setConfirmResetOpen(false);
        }}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
});
