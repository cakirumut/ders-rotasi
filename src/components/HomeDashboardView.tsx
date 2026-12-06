import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  GraduationCap,
  MonitorPlay,
  Play,
  Sparkles,
} from 'lucide-react';
import type { CoursePlaylist, StudyReminderSettings } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import { collectExamPaceAlerts } from '../utils/examPace';
import { formatTurkishDate, formatTurkishShortDate, getTodayIso } from '../utils/scheduler';
import type { NotificationPermissionState } from '../utils/studyReminder';
import type { DailyLogMap } from '../utils/studyStats';
import { buildTodayDashboardData } from '../utils/todaySummary';
import { StudyReminderCard } from './StudyReminderCard';
import { StudySummaryChart } from './StudySummaryChart';

interface HomeDashboardViewProps {
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog: DailyLogMap;
  reminderSettings: StudyReminderSettings;
  notificationPermission: NotificationPermissionState;
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string
  ) => void;
  onToggleCompleteInCourse: (courseId: string, videoId: string) => void;
  onAdjustCourseToExamDate: (courseId: string, examDate: string) => void;
  onUpdateReminderSettings: (next: StudyReminderSettings) => Promise<void> | void;
  onRequestNotificationPermission: () => Promise<void>;
  onSendTestNotification: () => Promise<void>;
  onLoadSampleCourses?: () => void;
}

export const HomeDashboardView = React.memo(function HomeDashboardView({
  courses,
  activeCourseId,
  dailyLog,
  reminderSettings,
  notificationPermission,
  onSelectCourseView,
  onToggleCompleteInCourse,
  onAdjustCourseToExamDate,
  onUpdateReminderSettings,
  onRequestNotificationPermission,
  onSendTestNotification,
  onLoadSampleCourses,
}: HomeDashboardViewProps) {
  const [overdueOpen, setOverdueOpen] = useState(false);

  const todayIso = getTodayIso();
  const data = useMemo(
    () => buildTodayDashboardData(courses, activeCourseId, todayIso),
    [courses, activeCourseId, todayIso]
  );

  const examAlerts = useMemo(
    () => collectExamPaceAlerts(courses, todayIso),
    [courses, todayIso]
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
        <div className="pb-4 border-b border-[#E2E6B8] dark:border-[#243766]">
          <p className="text-xs font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            {data.formattedDate}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] mt-1">
            Bugün
          </h1>
        </div>

        {/* Big "Kaldığın yerden devam et" Focal Card */}
        {resume ? (
          <div className="rounded-xl border border-[#324E90]/35 dark:border-[#53A2C7]/45 bg-white dark:bg-[#131E3A] p-6 sm:p-7 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5 text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                  <span className="font-semibold text-[#324E90] dark:text-[#CFD661]">
                    Kaldığın yerden devam et
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <p className="truncate">
                    <span className="font-medium text-[#3B4C75] dark:text-[#CBD5EB]">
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

                <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] leading-snug">
                  {resume.video.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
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
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-5 py-3 text-sm font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0"
              >
                <MonitorPlay className="h-4 w-4" aria-hidden="true" />
                <span>Çalışma Ortamında Devam Et</span>
              </button>
            </div>

            {/* Slim Progress Track */}
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-[#E6E9BE] dark:bg-[#1E2E54] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#324E90] to-[#53A2C7] dark:from-[#53A2C7] dark:to-[#CFD661] transition-[width] duration-300"
                  style={{ width: `${resume.watchedPercent}%` }}
                />
              </div>
            </div>
          </div>
        ) : data.activeCoursesCount > 0 ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[#162342] dark:text-[#FBFDD8]">
                  Tüm videoların tamamlandı
                </h2>
                <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
                  Aktif oynatma listelerindeki tüm videoları bitirdin. Sol panelden yeni bir liste ekleyebilirsin.
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Today's Unified Video Plan + Completion / Remaining Summary */}
      <section className="space-y-3" aria-labelledby="today-plan-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2
            id="today-plan-heading"
            className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]"
          >
            Bugünün Planı
          </h2>

          {todayStats.totalVideos > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
              <span>
                Tamamlanan:{' '}
                <strong className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
                  {todayStats.completedVideos}/{todayStats.totalVideos}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Toplam kalan süre:{' '}
                <strong className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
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
            className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/75 dark:bg-emerald-950/30 p-5 flex items-start gap-3.5"
          >
            <Sparkles
              className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]">
                Tebrikler! Bugünkü tüm derslerini tamamladın.
              </p>
              <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
                Bugün için planlanan {todayStats.completedVideos} videoyu (
                {formatDurationTurkish(todayStats.totalEffectiveSeconds)}) bitirdin.
              </p>
            </div>
          </div>
        )}

        {/* Empty / Guiding States when Today has no scheduled videos */}
        {data.todayItems.length === 0 ? (
          data.activeCoursesCount === 0 ? (
            <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-10 text-center space-y-4">
              <FolderOpen
                className="h-9 w-9 text-[#5A6B91] dark:text-[#96A9CA] mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]">
                  Henüz çalışma planın yok
                </h3>
                <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] leading-relaxed">
                  Başlamak için sol paneldeki <strong className="font-semibold text-[#162342] dark:text-[#FBFDD8]">Liste Ekle</strong> butonundan bir YouTube oynatma listesi ekleyin.
                </p>
              </div>
              {onLoadSampleCourses && (
                <button
                  type="button"
                  onClick={onLoadSampleCourses}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-4 py-2 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] transition-colors"
                >
                  <span>Örnek Dersleri Yükle</span>
                </button>
              )}
            </div>
          ) : data.allPlannedFinished ? (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/75 dark:bg-emerald-950/30 p-7 text-center space-y-2"
            >
              <CheckCircle2
                className="h-8 w-8 text-emerald-600 dark:text-emerald-400 mx-auto"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]">
                Harika! Planlı tüm derslerin videolarını bitirdin.
              </h3>
              <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
                Yeni bir oynatma listesi eklemek için sol paneldeki Liste Ekle butonunu kullanabilirsin.
              </p>
            </div>
          ) : data.plannableCoursesCount === 0 ? (
            <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-8 text-center space-y-2">
              <CalendarDays
                className="h-8 w-8 text-[#5A6B91] dark:text-[#96A9CA] mx-auto"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]">
                Bugün için takvimli bir ders planı yok
              </h3>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] max-w-md mx-auto leading-relaxed">
                Serbest çalışma modundaki derslerine aşağıdan devam edebilir veya sol paneldeki <strong className="font-semibold text-[#162342] dark:text-[#FBFDD8]">Liste Ekle</strong> butonundan günlük programlı bir liste ekleyebilirsin.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-8 text-center space-y-3">
              <CalendarDays
                className="h-8 w-8 text-[#5A6B91] dark:text-[#96A9CA] mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]">
                  Bugün için planlanmış video bulunmuyor
                </h3>
                <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                  {data.nextPlannedDate
                    ? `Bir sonraki planlı çalışma günü: ${formatTurkishDate(data.nextPlannedDate)}.`
                    : 'Çalışma günlerini ve günlük hedefini Çizelge sekmesinden düzenleyebilirsin.'}
                </p>
              </div>
              {firstPlannableCourse && (
                <button
                  type="button"
                  onClick={() => onSelectCourseView(firstPlannableCourse.id, 'schedule')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-4 py-2 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] transition-colors"
                >
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Çalışma Çizelgesini Aç</span>
                </button>
              )}
            </div>
          )
        ) : (
          <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] overflow-hidden">
            {/* Slim Today Progress Bar */}
            <div className="h-1.5 w-full bg-[#E6E9BE] dark:bg-[#1E2E54]">
              <div
                className="h-full bg-gradient-to-r from-[#324E90] to-[#53A2C7] dark:from-[#53A2C7] dark:to-[#CFD661] transition-[width] duration-300"
                style={{ width: `${todayStats.completionPercent}%` }}
              />
            </div>

            <ul className="divide-y divide-[#E2E6B8] dark:divide-[#243766]">
              {data.todayItems.map(({ course, video, effectiveSeconds, remainingEffectiveSeconds }) => {
                const isPartial = !video.completed && (video.watchedSeconds || 0) > 0;
                return (
                  <li
                    key={`${course.id}:${video.id}`}
                    className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 hover:bg-[#F9FAD8]/60 dark:hover:bg-[#1A284C]/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleCompleteInCourse(course.id, video.id)}
                      aria-pressed={video.completed}
                      aria-label={
                        video.completed
                          ? `"${video.title}" tamamlandı işaretini kaldır`
                          : `"${video.title}" videosunu tamamlandı olarak işaretle`
                      }
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-[#EFF2C8] dark:hover:bg-[#223361] transition-colors"
                    >
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                          video.completed
                            ? 'border-[#324E90] bg-[#324E90] text-[#FBFDD8] dark:border-[#53A2C7] dark:bg-[#53A2C7] dark:text-[#0D1529]'
                            : 'border-[#B8BF82] dark:border-[#3A5699] bg-white dark:bg-[#0D1529]'
                        }`}
                      >
                        {video.completed && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectCourseView(course.id, 'studio', video.id)}
                      className="flex-1 min-w-0 flex items-center justify-between gap-4 py-1 text-left"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          className={`text-sm font-medium leading-snug line-clamp-2 sm:truncate ${
                            video.completed
                              ? 'line-through text-[#5A6B91] dark:text-[#96A9CA]'
                              : 'text-[#162342] dark:text-[#FBFDD8]'
                          }`}
                        >
                          {video.title}
                        </div>
                        <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] truncate">
                          <span>{course.title}</span>
                          {course.plan.playbackSpeed !== 1 && (
                            <span className="font-mono tabular-nums">
                              {' · '}
                              {course.plan.playbackSpeed}x
                            </span>
                          )}
                          {isPartial && (
                            <span className="font-mono tabular-nums text-[#324E90] dark:text-[#CFD661]">
                              {' · '}
                              Kalan {formatDurationTurkish(remainingEffectiveSeconds)}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="shrink-0 text-right font-mono text-xs tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] whitespace-nowrap">
                        {formatDurationTurkish(effectiveSeconds)}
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
          className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] overflow-hidden"
        >
          <button
            id="overdue-videos-toggle"
            type="button"
            aria-expanded={overdueOpen}
            onClick={() => setOverdueOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#F9FAD8]/70 dark:hover:bg-[#1A284C]/70 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ChevronRight
                className={`h-4 w-4 text-[#5A6B91] dark:text-[#96A9CA] shrink-0 transition-transform ${
                  overdueOpen ? 'rotate-90' : ''
                }`}
                aria-hidden="true"
              />
              <CalendarClock
                className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0"
                aria-hidden="true"
              />
              <span className="text-sm font-semibold text-[#162342] dark:text-[#FBFDD8] truncate">
                Geciken Videolar
              </span>
              <span className="font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400 shrink-0">
                ({data.overdueItems.length})
              </span>
            </div>

            <span className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA] whitespace-nowrap shrink-0">
              {formatDurationTurkish(data.overdueRemainingEffectiveSeconds)}
            </span>
          </button>

          {overdueOpen && (
            <ul className="border-t border-[#E2E6B8] dark:border-[#243766] divide-y divide-[#E2E6B8] dark:divide-[#243766]">
              {data.overdueItems.map(({ course, video, scheduledDate, effectiveSeconds }) => (
                <li
                  key={`overdue:${course.id}:${video.id}`}
                  className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 hover:bg-[#F9FAD8]/60 dark:hover:bg-[#1A284C]/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onToggleCompleteInCourse(course.id, video.id)}
                    aria-pressed={video.completed}
                    aria-label={`"${video.title}" gecikmiş videosunu tamamlandı olarak işaretle`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-[#EFF2C8] dark:hover:bg-[#223361] transition-colors"
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#B8BF82] dark:border-[#3A5699] bg-white dark:bg-[#0D1529]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectCourseView(course.id, 'studio', video.id)}
                    className="flex-1 min-w-0 flex items-center justify-between gap-4 py-1 text-left"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-sm font-medium text-[#162342] dark:text-[#FBFDD8] line-clamp-2 sm:truncate">
                        {video.title}
                      </div>
                      <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] truncate">
                        <span>{course.title}</span>
                        {' · '}
                        <span className="text-amber-700 dark:text-amber-400">
                          Planlanan: {formatTurkishShortDate(scheduledDate)}
                        </span>
                        {course.plan.playbackSpeed !== 1 && (
                          <span className="font-mono tabular-nums">
                            {' · '}
                            {course.plan.playbackSpeed}x
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="shrink-0 font-mono text-xs tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] whitespace-nowrap">
                      {formatDurationTurkish(effectiveSeconds)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Section 3: Free-Mode Courses (Excluded from Daily Plan) */}
      {data.freeCourses.length > 0 && (
        <section className="space-y-3" aria-labelledby="free-courses-heading">
          <div className="flex items-baseline justify-between gap-3">
            <h2
              id="free-courses-heading"
              className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]"
            >
              Serbest Çalışma Dersleri
            </h2>
            <span className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
              Günlük plana dahil edilmez
            </span>
          </div>

          <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] divide-y divide-[#E2E6B8] dark:divide-[#243766] overflow-hidden">
            {data.freeCourses.map(({ course, metrics, nextVideo }) => {
              const targetView = nextVideo ? 'studio' : 'videos';
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onSelectCourseView(course.id, targetView, nextVideo?.id)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-[#F9FAD8]/70 dark:hover:bg-[#1A284C]/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-semibold text-[#162342] dark:text-[#FBFDD8] truncate">
                      {course.title}
                    </div>
                    <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] truncate">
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
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#324E90] dark:text-[#CFD661]">
                      %{metrics.completionPercent}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#324E90] dark:text-[#53A2C7] whitespace-nowrap">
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

      {/* Section 4: Exam Date Countdowns & Pace Alerts */}
      {examAlerts.length > 0 && (
        <section className="space-y-3" aria-labelledby="exam-alerts-heading" data-testid="home-exam-alerts">
          <div className="flex items-center gap-2">
            <GraduationCap
              className="h-4 w-4 text-[#324E90] dark:text-[#53A2C7]"
              aria-hidden="true"
            />
            <h2
              id="exam-alerts-heading"
              className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]"
            >
              Sınav Takibi ve Tempo Uyarıları
            </h2>
          </div>

          <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] divide-y divide-[#E2E6B8] dark:divide-[#243766] overflow-hidden">
            {examAlerts.map(({ course, evaluation }) => {
              const isDanger = evaluation.status === 'past' || evaluation.status === 'today';
              const isWarn = evaluation.status === 'at_risk';
              return (
                <div
                  key={`exam:${course.id}`}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectCourseView(course.id, 'schedule')}
                    className="flex items-start gap-2.5 min-w-0 flex-1 text-left group"
                  >
                    {isWarn ? (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400"
                        aria-hidden="true"
                      />
                    ) : isDanger ? (
                      <GraduationCap
                        className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-[#162342] dark:text-[#FBFDD8] group-hover:text-[#324E90] dark:group-hover:text-[#53A2C7] transition-colors">
                        <span className="truncate">{course.title}</span>
                        <span className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA] font-medium">
                          · {formatTurkishShortDate(evaluation.examDate)}
                        </span>
                      </div>
                      <p
                        className={`text-xs leading-relaxed ${
                          isDanger
                            ? 'text-red-700 dark:text-red-300'
                            : isWarn
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-[#5A6B91] dark:text-[#96A9CA]'
                        }`}
                      >
                        <strong className="font-semibold">{evaluation.headline}:</strong>{' '}
                        {evaluation.message}
                      </p>
                    </div>
                  </button>

                  {evaluation.canAdjustPlanToExam && (
                    <button
                      type="button"
                      onClick={() => onAdjustCourseToExamDate(course.id, evaluation.examDate)}
                      className="inline-flex items-center justify-center rounded-lg border border-[#324E90] dark:border-[#53A2C7] bg-[#F9FAD8] dark:bg-[#1A284C] hover:bg-[#324E90] hover:text-[#FBFDD8] dark:hover:bg-[#53A2C7] dark:hover:text-[#0D1529] px-3 py-1.5 text-xs font-semibold text-[#324E90] dark:text-[#CFD661] transition-colors whitespace-nowrap shrink-0"
                    >
                      Sınava Göre Ayarla
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 5: Weekly/Monthly Study Summary & PWA Study Reminder */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8">
          <StudySummaryChart dailyLog={dailyLog} />
        </div>
        <div className="xl:col-span-4">
          <StudyReminderCard
            settings={reminderSettings}
            permissionStatus={notificationPermission}
            onUpdateSettings={onUpdateReminderSettings}
            onRequestPermission={onRequestNotificationPermission}
            onSendTestNotification={onSendTestNotification}
          />
        </div>
      </div>
    </div>
  );
});
