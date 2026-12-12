import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  FolderOpen,
  ListVideo,
  MonitorPlay,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import {
  addDaysIso,
  formatTurkishDate,
  formatTurkishShortDate,
  type CheckedSegmentOverride,
} from '../utils/scheduler';
import { useTodayIso } from '../hooks/useTodayIso';
import type { DailyLogMap } from '../utils/studyStats';
import type { VideoToggleSegment } from '../utils/videoProgress';
import type { RecentWatchedEntry } from '../utils/recentWatched';
import {
  buildTodayDashboardData,
  getScheduledItemStartSeconds,
  getScheduledItemWatchedPercent,
  type WeekDayStatus,
} from '../utils/todaySummary';
import { StudySummaryChart } from './StudySummaryChart';

const WEEK_DAY_STATUS_LABELS: Record<WeekDayStatus, string> = {
  completed: 'Tamamlandı',
  partial: 'Kısmi',
  today: 'Bugün',
  planned: 'Planlı',
  overdue: 'Geciken',
  empty: 'Plan yok',
};

function WeekStatusDot({ status }: { status: WeekDayStatus }) {
  if (status === 'completed') {
    return (
      <span
        className="inline-block h-2 w-2 rounded-full bg-success shrink-0"
        aria-hidden="true"
      />
    );
  }
  if (status === 'partial') {
    return (
      <span
        className="inline-flex h-2 w-2 rounded-full border border-primary bg-surface overflow-hidden shrink-0"
        aria-hidden="true"
      >
        <span className="h-full w-1/2 bg-primary" />
      </span>
    );
  }
  if (status === 'today') {
    return (
      <span
        className="inline-block h-2 w-2 rounded-full bg-primary ring-2 ring-primary/25 shrink-0"
        aria-hidden="true"
      />
    );
  }
  if (status === 'planned') {
    return (
      <span
        className="inline-block h-2 w-2 rounded-full border-[1.5px] border-primary/65 bg-surface shrink-0"
        aria-hidden="true"
      />
    );
  }
  if (status === 'overdue') {
    return (
      <span
        className="inline-block h-2 w-2 rounded-full bg-warning shrink-0"
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      className="inline-block h-2 w-2 rounded-full opacity-0 shrink-0"
      aria-hidden="true"
    />
  );
}

interface HomeDashboardViewProps {
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog: DailyLogMap;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
  recentWatched?: RecentWatchedEntry[];
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string,
    startSeconds?: number
  ) => void;
  onToggleCompleteInCourse: (
    courseId: string,
    videoId: string,
    segment?: VideoToggleSegment
  ) => void;
  onOpenAddPlaylist?: () => void;
  onReplanAllOverdue?: () => void;
  onRebuildSummary?: () => void;
  rebuildingSummary?: boolean;
}

export const HomeDashboardView = React.memo(function HomeDashboardView({
  courses,
  activeCourseId,
  dailyLog,
  checkedSegmentsToday,
  courseTodayMinutes,
  recentWatched,
  onSelectCourseView,
  onToggleCompleteInCourse,
  onOpenAddPlaylist,
  onReplanAllOverdue,
  onRebuildSummary,
  rebuildingSummary = false,
}: HomeDashboardViewProps) {
  const [overdueOpen, setOverdueOpen] = useState(false);

  const todayIso = useTodayIso();
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [stripOffsetDays, setStripOffsetDays] = useState<number>(0);

  useEffect(() => {
    setSelectedDateIso(todayIso);
    setStripOffsetDays(0);
  }, [todayIso]);

  const stripStartIso = useMemo(
    () => addDaysIso(todayIso, stripOffsetDays),
    [todayIso, stripOffsetDays]
  );

  const handleReturnToToday = () => {
    setSelectedDateIso(todayIso);
    setStripOffsetDays(0);
  };

  const data = useMemo(
    () =>
      buildTodayDashboardData(courses, activeCourseId, todayIso, {
        dailyLog,
        checkedSegmentsToday,
        courseTodayMinutes,
        stripStartIso,
        selectedDateIso,
        recentWatched,
      }),
    [
      courses,
      activeCourseId,
      todayIso,
      dailyLog,
      checkedSegmentsToday,
      courseTodayMinutes,
      stripStartIso,
      selectedDateIso,
      recentWatched,
    ]
  );

  const firstPlannableCourse = useMemo(
    () => courses.find((c) => !c.deletedAt && (c.plan.goalMode ?? 'minutes') !== 'free') ?? null,
    [courses]
  );

  const selectedDay = data.selectedDay;
  const isViewingToday = selectedDay.isToday;
  const displayedItems = selectedDay.items;
  const displayedStats = selectedDay.stats;

  const resumeTargets = data.resumeTargets;
  const [activeResumeIndex, setActiveResumeIndex] = useState<number>(0);
  const [dragOffsetPx, setDragOffsetPx] = useState<number>(0);
  const [isDraggingResume, setIsDraggingResume] = useState<boolean>(false);
  const resumeSwipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startedAt: number;
    locked: 'horizontal' | 'vertical' | null;
  } | null>(null);

  const topResumeKey = resumeTargets[0]
    ? `${resumeTargets[0].course.id}:${resumeTargets[0].video.id}`
    : '';

  useEffect(() => {
    setActiveResumeIndex(0);
  }, [topResumeKey]);

  const safeResumeIndex = Math.min(
    activeResumeIndex,
    Math.max(0, resumeTargets.length - 1)
  );
  const canSwipeResume = resumeTargets.length > 1;

  const handleResumePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canSwipeResume) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button, a')) return;

    resumeSwipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startedAt: Date.now(),
      locked: null,
    };
  };

  const handleResumePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = resumeSwipeRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;

    const dx = e.clientX - gesture.startX;
    const dy = e.clientY - gesture.startY;

    if (gesture.locked === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.locked = 'vertical';
        return;
      }
      gesture.locked = 'horizontal';
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }
      setIsDraggingResume(true);
    }

    if (gesture.locked === 'horizontal') {
      const atStart = safeResumeIndex === 0 && dx > 0;
      const atEnd = safeResumeIndex === resumeTargets.length - 1 && dx < 0;
      const adjusted = atStart || atEnd ? dx * 0.25 : dx;
      setDragOffsetPx(adjusted);
    }
  };

  const finishResumeSwipe = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean
  ) => {
    const gesture = resumeSwipeRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    resumeSwipeRef.current = null;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    setIsDraggingResume(false);
    setDragOffsetPx(0);

    if (gesture.locked !== 'horizontal' || cancelled) return;

    const dx = e.clientX - gesture.startX;
    const elapsedMs = Math.max(1, Date.now() - gesture.startedAt);
    const velocity = Math.abs(dx) / elapsedMs;
    const passedThreshold = Math.abs(dx) >= 34 || (Math.abs(dx) >= 18 && velocity >= 0.22);
    if (!passedThreshold) return;

    if (dx < 0 && safeResumeIndex < resumeTargets.length - 1) {
      setActiveResumeIndex(safeResumeIndex + 1);
    } else if (dx > 0 && safeResumeIndex > 0) {
      setActiveResumeIndex(safeResumeIndex - 1);
    }
  };

  const handleResumeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canSwipeResume) return;
    if (e.key === 'ArrowRight' && safeResumeIndex < resumeTargets.length - 1) {
      e.preventDefault();
      setActiveResumeIndex(safeResumeIndex + 1);
    } else if (e.key === 'ArrowLeft' && safeResumeIndex > 0) {
      e.preventDefault();
      setActiveResumeIndex(safeResumeIndex - 1);
    }
  };

  const { todayStats } = data;
  const allTodayDone = todayStats.totalVideos > 0 && todayStats.remainingVideos === 0;
  const allDisplayedDone = displayedStats.totalVideos > 0 && displayedStats.remainingVideos === 0;

  return (
    <div className="space-y-6">
      {/* Section 1: Single-Line Header + 3 Summary Pills + 7-Day Week Strip + Resume Card */}
      <section className="space-y-4">
        <div className="space-y-3.5 pb-4 border-b border-line">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink shrink-0">
                Bugün
              </h1>
              <span aria-hidden="true" className="text-ink-muted/60 text-base shrink-0">
                ·
              </span>
              <p className="text-xs sm:text-sm font-medium text-ink-muted truncate">
                {data.formattedDate}
              </p>
            </div>

            <div
              aria-label="Bugünün özeti"
              className="flex flex-wrap items-center gap-2 shrink-0"
            >
              <span
                data-testid="today-pill-videos"
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium tabular-nums whitespace-nowrap ${
                  allTodayDone
                    ? 'border-success-line bg-success-soft text-success-ink'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                {allTodayDone ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ListVideo
                    className="h-3.5 w-3.5 shrink-0 text-primary dark:text-accent"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {todayStats.totalVideos > 0
                    ? `${todayStats.completedVideos}/${todayStats.totalVideos} video`
                    : '0 video'}
                </span>
              </span>

              <span
                data-testid="today-pill-remaining"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink tabular-nums whitespace-nowrap"
              >
                <Clock
                  className="h-3.5 w-3.5 shrink-0 text-primary dark:text-accent"
                  aria-hidden="true"
                />
                <span>
                  {todayStats.remainingVideos === 0
                    ? '0 dk kalan'
                    : `${formatDurationTurkish(todayStats.remainingEffectiveSeconds)} kalan`}
                </span>
              </span>

              <span
                data-testid="today-pill-streak"
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium tabular-nums whitespace-nowrap ${
                  data.streakDays > 0
                    ? 'border-warning-line bg-warning-soft/80 text-warning-ink'
                    : 'border-line bg-surface text-ink-muted'
                }`}
              >
                <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{data.streakDays} gün seri</span>
              </span>
            </div>
          </div>

          {/* 7-Day Interactive Week Strip (Today First + Arrow Navigation) */}
          <div className="space-y-2">
            <div className="flex items-stretch gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => setStripOffsetDays((prev) => prev - 7)}
                aria-label="Önceki 7 gün"
                title="Önceki 7 gün"
                data-testid="week-prev-btn"
                className="w-7 sm:w-9 min-h-[46px] sm:min-h-[50px] shrink-0 flex items-center justify-center rounded-xl border border-line bg-surface text-ink-muted hover:border-line-strong hover:bg-surface-hover/65 hover:text-ink transition-colors"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <div
                role="group"
                aria-label="Haftalık çalışma şeridi"
                data-testid="home-week-strip"
                className="flex-1 min-w-0 grid grid-cols-7 gap-1 sm:gap-1.5 md:gap-2"
              >
                {data.weekDays.map((day) => {
                  const isSelected = day.dateIso === selectedDateIso;
                  return (
                    <button
                      key={day.dateIso}
                      type="button"
                      onClick={() => setSelectedDateIso(day.dateIso)}
                      aria-pressed={isSelected}
                      aria-label={`${day.isToday ? 'Bugün, ' : ''}${day.headingLabel} · ${WEEK_DAY_STATUS_LABELS[day.status]}${
                        day.stats.totalVideos > 0
                          ? ` (${day.stats.completedVideos}/${day.stats.totalVideos} video)`
                          : ''
                      }`}
                      data-testid={`week-day-${day.dateIso}`}
                      data-status={day.status}
                      className={`min-h-[46px] sm:min-h-[50px] w-full flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 transition-colors ${
                        isSelected
                          ? 'border-primary ring-1 ring-primary bg-primary-soft text-ink shadow-xs'
                          : day.isToday
                            ? 'border-dashed border-primary/55 bg-surface text-ink hover:bg-surface-hover/65'
                            : 'border-line bg-surface text-ink-body hover:border-line-strong hover:bg-surface-hover/55'
                      }`}
                    >
                      <span
                        className={`text-[11px] leading-none ${
                          isSelected || day.isToday
                            ? 'font-semibold text-primary dark:text-accent'
                            : 'font-medium text-ink-muted'
                        }`}
                      >
                        {day.dayShort}
                      </span>
                      <span
                        className={`font-mono text-xs sm:text-sm font-bold tabular-nums leading-none ${
                          isSelected
                            ? 'text-ink'
                            : day.isToday
                              ? 'text-primary dark:text-accent'
                              : 'text-ink'
                        }`}
                      >
                        {day.dayNumber}
                      </span>
                      <WeekStatusDot status={day.status} />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setStripOffsetDays((prev) => prev + 7)}
                aria-label="Sonraki 7 gün"
                title="Sonraki 7 gün"
                data-testid="week-next-btn"
                className="w-7 sm:w-9 min-h-[46px] sm:min-h-[50px] shrink-0 flex items-center justify-center rounded-xl border border-line bg-surface text-ink-muted hover:border-line-strong hover:bg-surface-hover/65 hover:text-ink transition-colors"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-ink-muted px-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  data-testid="week-strip-range"
                  className="font-medium text-ink-muted tabular-nums whitespace-nowrap"
                >
                  {data.stripRangeLabel}
                </span>
                {stripOffsetDays !== 0 && (
                  <button
                    type="button"
                    onClick={handleReturnToToday}
                    data-testid="week-strip-reset-today"
                    className="inline-flex items-center gap-1 font-semibold text-primary dark:text-accent hover:underline whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Bugüne dön</span>
                  </button>
                )}
              </div>

              <div
                aria-hidden="true"
                className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
              >
                <span className="inline-flex items-center gap-1.5">
                  <WeekStatusDot status="completed" />
                  <span>Tamamlandı</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <WeekStatusDot status="partial" />
                  <span>Kısmi</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <WeekStatusDot status="today" />
                  <span>Bugün</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <WeekStatusDot status="planned" />
                  <span>Planlı</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <WeekStatusDot status="overdue" />
                  <span>Geciken</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Big "Kaldığın yerden devam et" Swipeable Focal Card (up to 3 recent partial videos) */}
        {resumeTargets.length > 0 ? (
          <div
            data-testid="home-resume-card"
            data-active-index={safeResumeIndex}
            data-slide-count={resumeTargets.length}
            role={canSwipeResume ? 'region' : undefined}
            aria-roledescription={canSwipeResume ? 'carousel' : undefined}
            aria-label={canSwipeResume ? 'Kaldığın yerden devam et' : undefined}
            onPointerDown={canSwipeResume ? handleResumePointerDown : undefined}
            onPointerMove={canSwipeResume ? handleResumePointerMove : undefined}
            onPointerUp={canSwipeResume ? (e) => finishResumeSwipe(e, false) : undefined}
            onPointerCancel={canSwipeResume ? (e) => finishResumeSwipe(e, true) : undefined}
            onKeyDown={canSwipeResume ? handleResumeKeyDown : undefined}
            className={`rounded-xl border border-primary/35 dark:border-primary/45 bg-surface overflow-hidden ${
              canSwipeResume
                ? isDraggingResume
                  ? 'touch-pan-y select-none cursor-grabbing'
                  : 'touch-pan-y select-none cursor-grab'
                : ''
            }`}
          >
            <div
              className={`flex will-change-transform ${
                isDraggingResume
                  ? ''
                  : 'transition-transform duration-200 ease-out motion-reduce:transition-none'
              }`}
              style={{
                transform: `translate3d(calc(-${safeResumeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
              }}
            >
              {resumeTargets.map((item, idx) => {
                const isActiveSlide = idx === safeResumeIndex;
                const itemIsSplit = Boolean(item.totalParts && item.totalParts > 1);
                const itemStartSeconds = getScheduledItemStartSeconds({
                  video: item.video,
                  completed: false,
                  startSeconds: item.startSeconds,
                  endSeconds: item.endSeconds,
                  totalParts: item.totalParts,
                });

                return (
                  <div
                    key={`${item.course.id}:${item.video.id}`}
                    data-testid={`home-resume-slide-${idx}`}
                    aria-hidden={!isActiveSlide}
                    className={`w-full shrink-0 flex flex-col justify-between p-5 sm:p-6 ${canSwipeResume ? 'pb-3 sm:pb-3.5' : ''} gap-4`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted min-w-0">
                          <span className="font-semibold text-primary dark:text-accent shrink-0 whitespace-nowrap">
                            Kaldığın yerden devam et
                          </span>
                          <span aria-hidden="true" className="hidden sm:inline shrink-0">
                            ·
                          </span>
                          <p className="truncate min-w-0">
                            <span className="font-medium text-ink-body">
                              {item.course.title}
                            </span>
                            {item.course.plan.playbackSpeed !== 1 && (
                              <span className="font-mono tabular-nums">
                                {' · '}
                                {item.course.plan.playbackSpeed}x hız
                              </span>
                            )}
                          </p>
                        </div>

                        <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink leading-snug [text-wrap:balance]">
                          {item.video.title}
                          {itemIsSplit && (
                            <span className="ml-2 font-mono text-sm font-semibold text-primary dark:text-accent">
                              · Bölüm {item.partIndex}/{item.totalParts}
                            </span>
                          )}
                        </h2>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
                          <span>
                            Kalan: {formatDurationTurkish(item.effectiveRemainingSeconds)}
                          </span>
                          {itemIsSplit &&
                            typeof item.startSeconds === 'number' &&
                            typeof item.endSeconds === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatDurationClock(item.startSeconds)}–
                                  {formatDurationClock(item.endSeconds)}
                                </span>
                              </>
                            )}
                          {(item.video.watchedSeconds || 0) > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {formatDurationClock(item.video.watchedSeconds)} /{' '}
                                {formatDurationClock(item.video.durationSeconds)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-primary dark:text-accent">
                                %{item.watchedPercent}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        tabIndex={isActiveSlide ? 0 : -1}
                        onClick={() =>
                          onSelectCourseView(
                            item.course.id,
                            'studio',
                            item.video.id,
                            itemStartSeconds
                          )
                        }
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-sm font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0"
                      >
                        <MonitorPlay className="h-4 w-4" aria-hidden="true" />
                        <span>Çalışma Ortamında Devam Et</span>
                      </button>
                    </div>

                    {/* Slim Progress Track */}
                    <div className="h-1.5 w-full rounded-full bg-line overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent transition-[width] duration-300"
                        style={{ width: `${item.watchedPercent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {canSwipeResume && (
              <div
                role="tablist"
                aria-label="Yarım kalan videolar"
                data-testid="home-resume-dots"
                className="flex items-center justify-center gap-1 pb-2.5"
              >
                {resumeTargets.map((item, idx) => {
                  const active = idx === safeResumeIndex;
                  return (
                    <button
                      key={`${item.course.id}:${item.video.id}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`${idx + 1}. video: ${item.video.title}`}
                      data-testid={`home-resume-dot-${idx}`}
                      onClick={() => setActiveResumeIndex(idx)}
                      className="inline-flex items-center justify-center px-1 py-1.5"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-all duration-200 motion-reduce:transition-none ${
                          active
                            ? 'w-5 bg-primary dark:bg-accent'
                            : 'w-1.5 bg-line-strong hover:bg-primary/50'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : data.activeCoursesCount > 0 ? (
          <div className="rounded-xl border border-success-line bg-success-soft p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="h-6 w-6 text-success-ink shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-ink">
                  Tüm videoların tamamlandı
                </h2>
                <p className="text-xs sm:text-sm text-ink-body">
                  Aktif oynatma listelerindeki tüm videoları bitirdin.
                </p>
              </div>
            </div>
            {onOpenAddPlaylist && (
              <button
                type="button"
                onClick={onOpenAddPlaylist}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Liste Ekle</span>
              </button>
            )}
          </div>
        ) : null}
      </section>

      {/* Section 2: Selected Day's Unified Video Plan */}
      <section className="space-y-3" aria-labelledby="today-plan-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2
              id="today-plan-heading"
              className="font-display text-base font-bold text-ink"
            >
              {isViewingToday
                ? 'Bugünün Planı'
                : `${selectedDay.headingLabel} Planı`}
            </h2>
            {!isViewingToday && selectedDay.status === 'overdue' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-warning-line bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning-ink">
                Geciken plan
              </span>
            )}
          </div>

          {!isViewingToday && (
            <button
              type="button"
              onClick={handleReturnToToday}
              data-testid="week-return-today-btn"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bugüne Dön</span>
            </button>
          )}
        </div>

        {/* Celebration State when all planned videos for the displayed day are completed */}
        {allDisplayedDone && (
          <div
            role="status"
            className="rounded-xl border border-success-line bg-success-soft p-5 flex items-start gap-3.5"
          >
            <Sparkles
              className="h-5 w-5 text-success-ink shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-display text-base font-bold text-ink">
                {isViewingToday
                  ? 'Tebrikler! Bugünkü tüm derslerini tamamladın.'
                  : `${selectedDay.headingLabel} planındaki tüm dersler tamamlandı.`}
              </p>
              <p className="text-xs sm:text-sm text-ink-body">
                {isViewingToday ? 'Bugün için planlanan' : 'Bu gün için planlanan'}{' '}
                {displayedStats.completedVideos}{' '}
                {displayedItems.some((item) => Boolean(item.totalParts && item.totalParts > 1))
                  ? 'bölümü'
                  : 'videoyu'}{' '}
                ({formatDurationTurkish(displayedStats.totalEffectiveSeconds)}) bitirdin.
              </p>
            </div>
          </div>
        )}

        {/* Empty / Guiding States when Selected Day has no scheduled videos */}
        {displayedItems.length === 0 ? (
          !isViewingToday ? (
            <div className="rounded-xl border border-line bg-surface p-7 text-center space-y-3">
              <CalendarDays
                className="h-8 w-8 text-ink-muted mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-ink">
                  {selectedDay.headingLabel} için planlanmış video yok
                </h3>
                <p className="text-xs sm:text-sm text-ink-muted">
                  {selectedDay.loggedMinutes > 0 && selectedDay.loggedCompletedVideos > 0
                    ? `Bu tarihte ${formatDurationTurkish(selectedDay.loggedMinutes * 60)} çalışıldı (${selectedDay.loggedCompletedVideos} video tamamlandı).`
                    : selectedDay.loggedMinutes > 0
                      ? `Bu tarihte ${formatDurationTurkish(selectedDay.loggedMinutes * 60)} çalışıldı.`
                      : selectedDay.loggedCompletedVideos > 0
                        ? `Bu tarihte ${selectedDay.loggedCompletedVideos} video tamamlandı.`
                        : 'Bu gün çalışma çizelgende dinlenme veya boş gün olarak görünüyor.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleReturnToToday}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-4 py-2 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bugünün Planına Dön</span>
              </button>
            </div>
          ) : data.activeCoursesCount === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-10 text-center space-y-4">
              <FolderOpen
                className="h-9 w-9 text-ink-muted mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="font-display text-base font-bold text-ink">
                  Henüz çalışma planın yok
                </h3>
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  Başlamak için bir YouTube oynatma listesi ekle.
                </p>
              </div>
              {onOpenAddPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAddPlaylist}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs sm:text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
              )}
            </div>
          ) : data.allPlannedFinished ? (
            <div
              role="status"
              className="rounded-xl border border-success-line bg-success-soft p-7 text-center space-y-3"
            >
              <CheckCircle2
                className="h-8 w-8 text-success-ink mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-ink">
                  Harika! Planlı tüm derslerin videolarını bitirdin.
                </h3>
                <p className="text-xs sm:text-sm text-ink-body">
                  Yeni bir oynatma listesi ekleyerek devam edebilirsin.
                </p>
              </div>
              {onOpenAddPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAddPlaylist}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
              )}
            </div>
          ) : data.plannableCoursesCount === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center space-y-3">
              <CalendarDays
                className="h-8 w-8 text-ink-muted mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-ink">
                  Bugün için takvimli bir ders planı yok
                </h3>
                <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
                  Serbest çalışma modundaki derslerine aşağıdan devam edebilir veya günlük programlı bir liste ekleyebilirsin.
                </p>
              </div>
              {onOpenAddPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAddPlaylist}
                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-line bg-surface p-8 text-center space-y-3">
              <CalendarDays
                className="h-8 w-8 text-ink-muted mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-ink">
                  Bugün için planlanmış video bulunmuyor
                </h3>
                <p className="text-xs sm:text-sm text-ink-muted">
                  {data.nextPlannedDate
                    ? `Bir sonraki planlı çalışma günü: ${formatTurkishDate(data.nextPlannedDate)}.`
                    : 'Çalışma günlerini ve günlük hedefini Çizelge sekmesinden düzenleyebilirsin.'}
                </p>
              </div>
              {firstPlannableCourse && (
                <button
                  type="button"
                  onClick={() => onSelectCourseView(firstPlannableCourse.id, 'schedule')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors"
                >
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Çalışma Çizelgesini Aç</span>
                </button>
              )}
            </div>
          )
        ) : (
          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            {/* Slim Day Progress Bar */}
            <div className="h-1.5 w-full bg-line">
              <div
                className="h-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent transition-[width] duration-300"
                style={{ width: `${displayedStats.completionPercent}%` }}
              />
            </div>

            <ul className="divide-y divide-line">
              {displayedItems.map((item) => {
                const {
                  course,
                  video,
                  effectiveSeconds,
                  remainingEffectiveSeconds,
                  completed,
                  startSeconds,
                  endSeconds,
                  partIndex,
                  totalParts,
                } = item;
                const isSplit = Boolean(totalParts && totalParts > 1);
                const itemDone = completed ?? video.completed;
                const watchedPercent = getScheduledItemWatchedPercent(item);
                const isPartial = !itemDone && watchedPercent > 0;
                const segmentPayload: VideoToggleSegment | undefined =
                  isSplit && typeof endSeconds === 'number'
                    ? {
                        startSeconds: startSeconds ?? 0,
                        endSeconds,
                        partIndex,
                        totalParts,
                      }
                    : undefined;
                return (
                  <li
                    key={`${selectedDateIso}:${course.id}:${video.id}:${partIndex ?? 1}`}
                    className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleCompleteInCourse(course.id, video.id, segmentPayload)}
                      aria-pressed={itemDone}
                      aria-label={
                        itemDone
                          ? `"${video.title}"${isSplit ? ` (${partIndex}. bölüm)` : ''} tamamlandı işaretini kaldır`
                          : `"${video.title}"${isSplit ? ` (${partIndex}. bölüm)` : ''} bölümünü tamamlandı olarak işaretle`
                      }
                      className="inline-flex h-8 w-8 -ml-1 shrink-0 items-center justify-center rounded-lg hover:bg-surface-tint dark:hover:bg-line transition-colors"
                    >
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                          itemDone
                            ? 'border-primary bg-primary text-on-primary'
                            : 'border-line-strong bg-surface dark:bg-page'
                        }`}
                      >
                        {itemDone && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectCourseView(
                          course.id,
                          'studio',
                          video.id,
                          getScheduledItemStartSeconds(item)
                        )
                      }
                      className="flex-1 min-w-0 flex items-center justify-between gap-4 py-0.5 text-left"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          className={`text-sm font-medium leading-snug line-clamp-2 sm:truncate ${
                            itemDone
                              ? 'line-through text-ink-muted'
                              : 'text-ink'
                          }`}
                        >
                          {video.title}
                          {isSplit && (
                            <span className="ml-1.5 font-mono text-xs font-semibold text-primary dark:text-accent">
                              · Bölüm {partIndex}/{totalParts}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-muted truncate">
                          <span>{course.title}</span>
                          {isSplit && typeof startSeconds === 'number' && typeof endSeconds === 'number' && (
                            <span className="font-mono tabular-nums text-ink-body">
                              {' · '}
                              {formatDurationClock(startSeconds)}–{formatDurationClock(endSeconds)}
                            </span>
                          )}
                          {course.plan.playbackSpeed !== 1 && (
                            <span className="font-mono tabular-nums">
                              {' · '}
                              {course.plan.playbackSpeed}x
                            </span>
                          )}
                          {isPartial && (
                            <span className="font-mono tabular-nums text-primary dark:text-accent">
                              {' · '}%{watchedPercent} izlendi
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="shrink-0 text-right font-mono text-xs tabular-nums text-ink-body whitespace-nowrap">
                        {formatDurationTurkish(
                          isPartial ? remainingEffectiveSeconds : effectiveSeconds
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {/* Overdue Videos: Collapsed by Default, Expandable Disclosure Section */}
      {data.overdueItems.length > 0 && (
        <section
          aria-labelledby="overdue-videos-toggle"
          className="rounded-xl border border-line bg-surface overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 hover:bg-surface-hover/40 transition-colors">
            <button
              id="overdue-videos-toggle"
              type="button"
              aria-expanded={overdueOpen}
              onClick={() => setOverdueOpen((prev) => !prev)}
              className="flex-1 min-w-0 flex items-center justify-between gap-3 py-1 text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronRight
                  className={`h-4 w-4 text-ink-muted shrink-0 transition-transform ${
                    overdueOpen ? 'rotate-90' : ''
                  }`}
                  aria-hidden="true"
                />
                <CalendarClock
                  className="h-4 w-4 text-warning-ink shrink-0"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-ink truncate">
                  Geciken Videolar
                </span>
                <span className="font-mono text-xs tabular-nums text-warning-ink shrink-0">
                  ({data.overdueItems.length})
                </span>
              </div>

              <span className="hidden sm:inline font-mono text-xs tabular-nums text-ink-muted whitespace-nowrap shrink-0">
                {formatDurationTurkish(data.overdueRemainingEffectiveSeconds)}
              </span>
            </button>

            {onReplanAllOverdue && (
              <button
                type="button"
                onClick={onReplanAllOverdue}
                data-testid="home-replan-overdue-btn"
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning-ink hover:bg-warning-soft/80 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Bugünden Planla</span>
              </button>
            )}
          </div>

          {overdueOpen && (
            <ul className="border-t border-line divide-y divide-line">
              {data.overdueItems.map((item) => {
                const {
                  course,
                  video,
                  scheduledDate,
                  effectiveSeconds,
                  remainingEffectiveSeconds,
                  completed,
                  startSeconds,
                  endSeconds,
                  partIndex,
                  totalParts,
                } = item;
                const isSplit = Boolean(totalParts && totalParts > 1);
                const itemDone = completed ?? video.completed;
                const watchedPercent = getScheduledItemWatchedPercent(item);
                const isPartial = !itemDone && watchedPercent > 0;
                const segmentPayload: VideoToggleSegment | undefined =
                  isSplit && typeof endSeconds === 'number'
                    ? {
                        startSeconds: startSeconds ?? 0,
                        endSeconds,
                        partIndex,
                        totalParts,
                      }
                    : undefined;
                return (
                  <li
                    key={`overdue:${course.id}:${video.id}:${scheduledDate}:${partIndex ?? 1}`}
                    className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleCompleteInCourse(course.id, video.id, segmentPayload)}
                      aria-pressed={itemDone}
                      aria-label={`"${video.title}"${isSplit ? ` (${partIndex}. bölüm)` : ''} gecikmiş bölümünü tamamlandı olarak işaretle`}
                      className="inline-flex h-8 w-8 -ml-1 shrink-0 items-center justify-center rounded-lg hover:bg-surface-tint dark:hover:bg-line transition-colors"
                    >
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-line-strong bg-surface dark:bg-page" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectCourseView(
                          course.id,
                          'studio',
                          video.id,
                          getScheduledItemStartSeconds(item)
                        )
                      }
                      className="flex-1 min-w-0 flex items-center justify-between gap-4 py-0.5 text-left"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-sm font-medium text-ink line-clamp-2 sm:truncate">
                          {video.title}
                          {isSplit && (
                            <span className="ml-1.5 font-mono text-xs font-semibold text-primary dark:text-accent">
                              · Bölüm {partIndex}/{totalParts}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-muted truncate">
                          <span>{course.title}</span>
                          {' · '}
                          <span className="text-warning-ink">
                            Planlanan: {formatTurkishShortDate(scheduledDate)}
                          </span>
                          {isSplit && typeof startSeconds === 'number' && typeof endSeconds === 'number' && (
                            <span className="font-mono tabular-nums">
                              {' · '}
                              {formatDurationClock(startSeconds)}–{formatDurationClock(endSeconds)}
                            </span>
                          )}
                          {course.plan.playbackSpeed !== 1 && (
                            <span className="font-mono tabular-nums">
                              {' · '}
                              {course.plan.playbackSpeed}x
                            </span>
                          )}
                          {isPartial && (
                            <span className="font-mono tabular-nums text-primary dark:text-accent">
                              {' · '}%{watchedPercent} izlendi
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="shrink-0 font-mono text-xs tabular-nums text-ink-body whitespace-nowrap">
                        {formatDurationTurkish(
                          isPartial ? remainingEffectiveSeconds : effectiveSeconds
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Section 3: Free-Mode Courses (Excluded from Daily Plan) */}
      {data.freeCourses.length > 0 && (
        <section className="space-y-3" aria-labelledby="free-courses-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2
              id="free-courses-heading"
              className="font-display text-base font-bold text-ink"
            >
              Serbest Çalışma Dersleri
            </h2>
            <span className="text-xs text-ink-muted">
              Günlük plana dahil edilmez
            </span>
          </div>

          <div className="rounded-xl border border-line bg-surface divide-y divide-line overflow-hidden">
            {data.freeCourses.map(({ course, metrics, nextVideo }) => {
              const targetView = nextVideo ? 'studio' : 'videos';
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onSelectCourseView(course.id, targetView, nextVideo?.id)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-surface-hover/65 dark:hover:bg-surface-hover/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-semibold text-ink truncate">
                      {course.title}
                    </div>
                    <p className="text-xs text-ink-muted truncate">
                      {nextVideo ? `Sıradaki: ${nextVideo.title}` : 'Tüm videolar tamamlandı'}
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {metrics.completedVideos}/{metrics.totalVideos} video
                      </span>
                      {metrics.remainingVideos > 0 && (
                        <>
                          {' · '}
                          <span className="font-mono tabular-nums">
                            Kalan {formatDurationTurkish(metrics.effectiveRemainingSeconds)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent">
                      %{metrics.completionPercent}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary whitespace-nowrap">
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{nextVideo ? 'Devam Et' : 'İncele'}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 4: Weekly/Monthly Study Summary & Breakdown */}
      <StudySummaryChart
        dailyLog={dailyLog}
        courses={courses}
        courseTodayMinutes={courseTodayMinutes}
        onSelectCourseView={onSelectCourseView}
        onRebuildSummary={onRebuildSummary}
        rebuildingSummary={rebuildingSummary}
      />
    </div>
  );
});
