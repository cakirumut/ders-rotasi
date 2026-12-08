import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  MonitorPlay,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import {
  formatTurkishDate,
  formatTurkishShortDate,
  type CheckedSegmentOverride,
} from '../utils/scheduler';
import { useTodayIso } from '../hooks/useTodayIso';
import type { DailyLogMap } from '../utils/studyStats';
import type { VideoToggleSegment } from '../utils/videoProgress';
import { buildTodayDashboardData } from '../utils/todaySummary';
import { StudySummaryChart } from './StudySummaryChart';

interface HomeDashboardViewProps {
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog: DailyLogMap;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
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
  onSelectCourseView,
  onToggleCompleteInCourse,
  onOpenAddPlaylist,
  onReplanAllOverdue,
  onRebuildSummary,
  rebuildingSummary = false,
}: HomeDashboardViewProps) {
  const [overdueOpen, setOverdueOpen] = useState(false);

  const todayIso = useTodayIso();
  const data = useMemo(
    () =>
      buildTodayDashboardData(courses, activeCourseId, todayIso, {
        dailyLog,
        checkedSegmentsToday,
        courseTodayMinutes,
      }),
    [courses, activeCourseId, todayIso, dailyLog, checkedSegmentsToday, courseTodayMinutes]
  );

  const firstPlannableCourse = useMemo(
    () => courses.find((c) => !c.deletedAt && (c.plan.goalMode ?? 'minutes') !== 'free') ?? null,
    [courses]
  );

  const resume = data.resumeTarget;
  const { todayStats } = data;
  const allTodayDone = todayStats.totalVideos > 0 && todayStats.remainingVideos === 0;

  return (
    <div className="space-y-7">
      {/* Section 1: Date Header + Prominent "Kaldığın yerden devam et" Card */}
      <section className="space-y-5">
        <div className="pb-4 border-b border-line">
          <p className="text-xs font-medium text-ink-muted">
            {data.formattedDate}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink mt-1">
            Bugün
          </h1>
        </div>

        {/* Big "Kaldığın yerden devam et" Focal Card */}
        {resume ? (
          <div className="rounded-xl border border-primary/35 dark:border-primary/45 bg-surface p-6 sm:p-7 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                  <span className="font-semibold text-primary dark:text-accent">
                    Kaldığın yerden devam et
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <p className="truncate">
                    <span className="font-medium text-ink-body">
                      {resume.course.title}
                    </span>
                    {resume.course.plan.playbackSpeed !== 1 && (
                      <span className="font-mono tabular-nums">
                        {' · '}
                        {resume.course.plan.playbackSpeed}x hız
                      </span>
                    )}
                  </p>
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink leading-snug">
                  {resume.video.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
                  <span>
                    Kalan: {formatDurationTurkish(resume.effectiveRemainingSeconds)}
                  </span>
                  {(resume.video.watchedSeconds || 0) > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatDurationClock(resume.video.watchedSeconds)} /{' '}
                        {formatDurationClock(resume.video.durationSeconds)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onSelectCourseView(resume.course.id, 'studio', resume.video.id)
                }
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-5 py-2.5 text-sm font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0"
              >
                <MonitorPlay className="h-4 w-4" aria-hidden="true" />
                <span>Çalışma Ortamında Devam Et</span>
              </button>
            </div>

            {/* Slim Progress Track */}
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-line overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent transition-[width] duration-300"
                  style={{ width: `${resume.watchedPercent}%` }}
                />
              </div>
            </div>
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

      {/* Section 2: Today's Unified Video Plan + Completion / Remaining Summary */}
      <section className="space-y-3" aria-labelledby="today-plan-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2
            id="today-plan-heading"
            className="font-display text-base font-bold text-ink"
          >
            Bugünün Planı
          </h2>

          {todayStats.totalVideos > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-ink-muted">
              <span>
                Tamamlanan:{' '}
                <strong className="font-semibold text-ink">
                  {todayStats.completedVideos}/{todayStats.totalVideos}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Toplam kalan süre:{' '}
                <strong className="font-semibold text-ink">
                  {todayStats.remainingVideos === 0
                    ? '0 dk'
                    : formatDurationTurkish(todayStats.remainingEffectiveSeconds)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Celebration State when all today's planned videos are completed */}
        {allTodayDone && (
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
                Tebrikler! Bugünkü tüm derslerini tamamladın.
              </p>
              <p className="text-xs sm:text-sm text-ink-body">
                Bugün için planlanan {todayStats.completedVideos} videoyu (
                {formatDurationTurkish(todayStats.totalEffectiveSeconds)}) bitirdin.
              </p>
            </div>
          </div>
        )}

        {/* Empty / Guiding States when Today has no scheduled videos */}
        {data.todayItems.length === 0 ? (
          data.activeCoursesCount === 0 ? (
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
            {/* Slim Today Progress Bar */}
            <div className="h-1.5 w-full bg-line">
              <div
                className="h-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent transition-[width] duration-300"
                style={{ width: `${todayStats.completionPercent}%` }}
              />
            </div>

            <ul className="divide-y divide-line">
              {data.todayItems.map(
                ({
                  course,
                  video,
                  effectiveSeconds,
                  remainingEffectiveSeconds,
                  completed,
                  startSeconds,
                  endSeconds,
                  partIndex,
                  totalParts,
                }) => {
                  const isSplit = Boolean(totalParts && totalParts > 1);
                  const itemDone = completed ?? video.completed;
                  const isPartial = !isSplit && !itemDone && (video.watchedSeconds || 0) > 0;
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
                      key={`${course.id}:${video.id}:${partIndex ?? 1}`}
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
                            startSeconds && startSeconds > 0 ? startSeconds : undefined
                          )
                        }
                        className="flex-1 min-w-0 flex items-center justify-between gap-4 py-1 text-left"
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
                                {' · '}
                                Kalan {formatDurationTurkish(remainingEffectiveSeconds)}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="shrink-0 text-right font-mono text-xs tabular-nums text-ink-body whitespace-nowrap">
                          {formatDurationTurkish(effectiveSeconds)}
                        </div>
                      </button>
                    </li>
                  );
                }
              )}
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
              {data.overdueItems.map(
                ({
                  course,
                  video,
                  scheduledDate,
                  effectiveSeconds,
                  completed,
                  startSeconds,
                  endSeconds,
                  partIndex,
                  totalParts,
                }) => {
                  const isSplit = Boolean(totalParts && totalParts > 1);
                  const itemDone = completed ?? video.completed;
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
                            startSeconds && startSeconds > 0 ? startSeconds : undefined
                          )
                        }
                        className="flex-1 min-w-0 flex items-center justify-between gap-4 py-1 text-left"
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
                          </p>
                        </div>

                        <div className="shrink-0 font-mono text-xs tabular-nums text-ink-body whitespace-nowrap">
                          {formatDurationTurkish(effectiveSeconds)}
                        </div>
                      </button>
                    </li>
                  );
                }
              )}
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

      {/* Section 4: Weekly/Monthly Study Summary */}
      <StudySummaryChart
        dailyLog={dailyLog}
        onRebuildSummary={onRebuildSummary}
        rebuildingSummary={rebuildingSummary}
      />
    </div>
  );
});
