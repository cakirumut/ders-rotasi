import { memo } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Coffee,
  ExternalLink,
  Play,
  Search,
} from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../../types/study';
import type { UsePomodoroTimerResult } from '../../hooks/usePomodoroTimer';
import { countRemainingPomodoros, type PomodoroMode } from '../../utils/pomodoro';
import { formatDurationTurkish } from '../../utils/playlistParser';
import {
  GROUP_BADGE_STYLES,
  type CourseSummary,
  type SelectedVideoSummary,
  type VideoCandidate,
} from './types';

interface PomodoroCourseVideoPickerProps {
  modeTab: PomodoroMode;
  timer: UsePomodoroTimerResult;
  activeCourseId: string | null;
  resumeTarget: { course: CoursePlaylist; video: VideoItem } | null;
  coursesWithRemaining: CourseSummary[];
  filteredCourses: CourseSummary[];
  courseSearch: string;
  onCourseSearchChange: (val: string) => void;
  selectedCourseSummary: CourseSummary | null;
  selectedCourseVideos: VideoCandidate[];
  filteredCourseVideos: VideoCandidate[];
  selectedCandidate: VideoCandidate | null;
  selectedVideoSummary: SelectedVideoSummary | null;
  videoSearch: string;
  onVideoSearchChange: (val: string) => void;
  videoFilter: 'all' | 'planned';
  onVideoFilterChange: (filter: 'all' | 'planned') => void;
  onSwitchMode: (mode: PomodoroMode) => void;
  onSelectCourse: (summary: CourseSummary) => void;
  onBackToCourses: () => void;
  onSelectResumeTarget: () => void;
  onSelectVideoKey: (key: string) => void;
  onOpenVideoInStudio?: (courseId: string, videoId: string) => void;
}

export const PomodoroCourseVideoPicker = memo(function PomodoroCourseVideoPicker({
  modeTab,
  timer,
  activeCourseId,
  resumeTarget,
  coursesWithRemaining,
  filteredCourses,
  courseSearch,
  onCourseSearchChange,
  selectedCourseSummary,
  selectedCourseVideos,
  filteredCourseVideos,
  selectedCandidate,
  selectedVideoSummary,
  videoSearch,
  onVideoSearchChange,
  videoFilter,
  onVideoFilterChange,
  onSwitchMode,
  onSelectCourse,
  onBackToCourses,
  onSelectResumeTarget,
  onSelectVideoKey,
  onOpenVideoInStudio,
}: PomodoroCourseVideoPickerProps) {
  if (modeTab !== 'video') {
    return (
      <section
        aria-label="Serbest odak başlatma"
        className="rounded-2xl border border-line bg-surface p-5 space-y-4"
      >
        <div className="space-y-1">
          <h3 className="font-display text-base font-bold text-ink">
            Serbest Odak Oturumu
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            Belirli bir videoya bağlı olmadan {timer.settings.focusMinutes} dakikalık
            odak blokları başlat. Tamamlanan her odak bloğu günlük çalışma sürene eklenir.
          </p>
        </div>

        <button
          type="button"
          onClick={timer.startFree}
          className="h-11 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>
            {timer.phase !== 'idle' && timer.mode === 'video'
              ? `Serbest Odak Başlat (${timer.settings.focusMinutes} dk)`
              : `Serbest Odak (${timer.settings.focusMinutes} dk)`}
          </span>
        </button>
      </section>
    );
  }

  const isRunningOtherModeOrVideo =
    timer.phase !== 'idle' &&
    selectedCandidate !== null &&
    (timer.mode !== 'video' ||
      timer.target?.courseId !== selectedCandidate.course.id ||
      timer.target?.videoId !== selectedCandidate.video.id);

  return (
    <section
      aria-label="Ders ve video seçimi"
      className="rounded-2xl border border-line bg-surface p-5 space-y-4"
    >
      {coursesWithRemaining.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface-hover/50 p-5 text-center space-y-3">
          <p className="text-sm font-medium text-ink">Bekleyen video bulunamadı</p>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            Derslerinde tamamlanmamış video yok. Dilersen Serbest odak modunda sayaç başlatabilirsin.
          </p>
          <button
            type="button"
            onClick={() => onSwitchMode('free')}
            className="min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
          >
            <Coffee className="h-4 w-4" aria-hidden="true" />
            <span>Serbest Odak Moduna Geç</span>
          </button>
        </div>
      ) : !selectedCourseSummary ? (
        /* Step 1: Course Selection */
        <div className="space-y-4" data-testid="pomodoro-course-picker">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-ink">1. Ders Seç</h3>
              <p className="text-xs text-ink-muted">
                Bir ders seçtiğinde o dersin video listesi açılır
              </p>
            </div>
            <span className="text-xs font-medium text-ink-muted tabular-nums shrink-0">
              {coursesWithRemaining.length} ders
            </span>
          </div>

          {/* Quick Resume Shortcut */}
          {resumeTarget && (
            <button
              type="button"
              onClick={onSelectResumeTarget}
              className="min-h-[40px] w-full flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-surface-tint/70 px-4 py-2.5 text-left hover:bg-surface-tint transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-primary dark:text-accent">
                  Son kalınan videodan devam et
                </p>
                <p className="text-sm font-bold text-ink truncate">
                  {resumeTarget.course.title} · {resumeTarget.video.title}
                </p>
              </div>
              <ChevronRight
                className="h-5 w-5 shrink-0 text-primary dark:text-accent"
                aria-hidden="true"
              />
            </button>
          )}

          {coursesWithRemaining.length > 4 && (
            <div className="relative">
              <Search
                className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={courseSearch}
                onChange={(e) => onCourseSearchChange(e.target.value)}
                placeholder="Ders veya kategori ara..."
                aria-label="Dersler içinde ara"
                className="min-h-[40px] w-full rounded-xl border border-line-strong bg-surface-hover/50 dark:bg-surface-hover pl-10 pr-4 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
              />
            </div>
          )}

          {filteredCourses.length === 0 ? (
            <p className="rounded-xl border border-line px-4 py-6 text-center text-xs text-ink-muted">
              Aramanla eşleşen ders bulunamadı.
            </p>
          ) : (
            <ul
              aria-label="Ders listesi"
              className="max-h-96 overflow-y-auto space-y-2.5 pr-0.5"
            >
              {filteredCourses.map((summary) => {
                const isRunningCourse =
                  timer.phase !== 'idle' &&
                  timer.mode === 'video' &&
                  timer.target?.courseId === summary.course.id;
                const isActiveAppCourse = summary.course.id === activeCourseId;

                return (
                  <li key={summary.course.id}>
                    <button
                      type="button"
                      onClick={() => onSelectCourse(summary)}
                      className={`min-h-[40px] w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                        isRunningCourse
                          ? 'border-primary bg-surface-tint text-ink'
                          : 'border-line bg-surface hover:bg-surface-hover text-ink'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
                            <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{summary.course.category}</span>
                          </span>
                          {isRunningCourse && (
                            <span className="inline-block rounded-md border border-primary/30 bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary dark:text-accent">
                              Aktif sayaç
                            </span>
                          )}
                          {!isRunningCourse && isActiveAppCourse && (
                            <span className="inline-block rounded-md border border-line-strong bg-surface-tint px-2 py-0.5 text-xs font-semibold text-ink-body">
                              Seçili ders
                            </span>
                          )}
                          {summary.overdueCount > 0 && (
                            <span className="inline-block rounded-md border border-warning-line bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink tabular-nums">
                              {summary.overdueCount} gecikmiş
                            </span>
                          )}
                          {summary.todayCount > 0 && (
                            <span className="inline-block rounded-md border border-line-strong bg-surface-hover px-2 py-0.5 text-xs font-semibold text-ink-body tabular-nums">
                              Bugün {summary.todayCount}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-bold text-ink truncate">
                          {summary.course.title}
                        </p>

                        <p className="text-xs text-ink-muted tabular-nums">
                          {summary.incompleteCount} video kaldı ·{' '}
                          {formatDurationTurkish(summary.totalRemainingEffectiveSeconds)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono text-xs font-semibold text-primary dark:text-accent tabular-nums">
                          ≈ {summary.remainingPomodoros} pom.
                        </span>
                        <ChevronRight className="h-5 w-5 text-ink-muted" aria-hidden="true" />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        /* Step 2: Selected Course's Video List */
        <div className="space-y-4" data-testid="pomodoro-video-picker">
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-line">
            <button
              type="button"
              onClick={onBackToCourses}
              className="min-h-[38px] inline-flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Derslere Dön</span>
            </button>

            <div className="min-w-0 flex-1 text-right">
              <h3 className="font-display text-sm sm:text-base font-bold text-ink truncate">
                {selectedCourseSummary.course.title}
              </h3>
              <p className="text-xs text-ink-muted tabular-nums">
                {selectedCourseVideos.length} video kaldı
              </p>
            </div>
          </div>

          {/* Selected Video Summary & Quick Actions */}
          {selectedCandidate && selectedVideoSummary && (
            <div className="rounded-xl border border-line-strong bg-surface-tint/65 p-4 space-y-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-ink-muted truncate">Seçili video</p>
                <p className="text-sm font-bold text-ink leading-snug">
                  {selectedCandidate.video.title}
                </p>
              </div>

              <div className="space-y-1 text-xs text-ink-body">
                <p className="font-semibold text-ink tabular-nums">
                  Bu video ≈ {selectedVideoSummary.pomodoroCount} pomodoro:{' '}
                  {selectedVideoSummary.speed}x ile {selectedVideoSummary.watchMins} dk
                  {selectedVideoSummary.bufferMins > 0
                    ? ` + ${selectedVideoSummary.bufferMins} dk ek süre`
                    : ''}
                </p>
                <p className="font-mono text-xs text-ink-muted tabular-nums">
                  {selectedVideoSummary.blocks.join(' + ')} dk
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    timer.startVideo(
                      {
                        courseId: selectedCandidate.course.id,
                        videoId: selectedCandidate.video.id,
                      },
                      selectedCandidate.effectiveRemainingSeconds
                    )
                  }
                  className="min-h-[38px] flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>{isRunningOtherModeOrVideo ? 'Bu Videoyla Başlat' : 'Başlat'}</span>
                </button>

                {onOpenVideoInStudio && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenVideoInStudio(
                        selectedCandidate.course.id,
                        selectedCandidate.video.id
                      )
                    }
                    className="min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span>Çalışma Ortamında Aç</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Filter / Search within Selected Course */}
          {(selectedCourseSummary.todayCount + selectedCourseSummary.overdueCount > 0 ||
            selectedCourseVideos.length > 6) && (
            <div className="flex flex-col xl:flex-row gap-2.5">
              {selectedCourseSummary.todayCount + selectedCourseSummary.overdueCount > 0 && (
                <div
                  role="group"
                  aria-label="Video filtresi"
                  className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface-hover/50 p-1 shrink-0"
                >
                  <button
                    type="button"
                    aria-pressed={videoFilter === 'all'}
                    onClick={() => onVideoFilterChange('all')}
                    className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      videoFilter === 'all'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Tümü ({selectedCourseVideos.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={videoFilter === 'planned'}
                    onClick={() => onVideoFilterChange('planned')}
                    className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      videoFilter === 'planned'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Bugün & Geciken (
                    {selectedCourseSummary.todayCount + selectedCourseSummary.overdueCount})
                  </button>
                </div>
              )}

              {selectedCourseVideos.length > 6 && (
                <div className="relative flex-1">
                  <Search
                    className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={videoSearch}
                    onChange={(e) => onVideoSearchChange(e.target.value)}
                    placeholder="Videolarda ara..."
                    aria-label="Ders videolarında ara"
                    className="min-h-[40px] w-full rounded-xl border border-line-strong bg-surface-hover/50 dark:bg-surface-hover pl-10 pr-4 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Course Video List */}
          {filteredCourseVideos.length === 0 ? (
            <p className="rounded-xl border border-line px-4 py-6 text-center text-xs text-ink-muted">
              Filtreyle eşleşen video bulunamadı.
            </p>
          ) : (
            <ul
              aria-label={`${selectedCourseSummary.course.title} videoları`}
              className="max-h-72 overflow-y-auto divide-y divide-line rounded-xl border border-line"
            >
              {filteredCourseVideos.map((item) => {
                const isSelected = selectedCandidate?.key === item.key;
                const itemPomodoros = countRemainingPomodoros(
                  item.effectiveRemainingSeconds,
                  timer.settings.focusMinutes
                );
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => onSelectVideoKey(item.key)}
                      aria-pressed={isSelected}
                      className={`min-h-[40px] w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-surface-tint text-ink'
                          : 'bg-surface hover:bg-surface-hover text-ink-body'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-ink-muted tabular-nums">
                            {String(item.orderNumber).padStart(2, '0')}
                          </span>
                          {item.group !== 'course' && (
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${GROUP_BADGE_STYLES[item.group]}`}
                            >
                              {item.groupLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm font-semibold text-ink truncate">
                          {item.video.title}
                        </p>
                      </div>

                      <div className="shrink-0 text-right space-y-0.5">
                        <p className="font-mono text-xs font-semibold text-primary dark:text-accent tabular-nums">
                          ≈ {itemPomodoros} pom.
                        </p>
                        <p className="text-xs text-ink-muted tabular-nums">
                          {formatDurationTurkish(item.effectiveRemainingSeconds)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
});
