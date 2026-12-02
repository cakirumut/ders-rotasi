import React, { memo } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { CourseMetrics, CoursePlaylist, ScheduledDay, VideoItem } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import {
  formatTurkishDate,
  formatTurkishShortDate,
  getEffectiveVideoSeconds,
} from '../utils/scheduler';

interface OverviewViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  metrics: CourseMetrics;
  onToggleComplete: (videoId: string) => void;
  onOpenInStudio: (videoId: string) => void;
  onPullOverdueToToday: () => void;
  onNavigateSchedule: () => void;
  onNavigateVideos: () => void;
}

export const OverviewView = memo(function OverviewView({
  course,
  schedule,
  metrics,
  onToggleComplete,
  onOpenInStudio,
  onPullOverdueToToday,
  onNavigateSchedule,
  onNavigateVideos,
}: OverviewViewProps) {
  const todayDay = schedule.find((d) => d.isToday);
  const nextUpcomingDay = !todayDay ? schedule.find((d) => !d.isCompletedDay) : undefined;
  const focusDay = todayDay ?? nextUpcomingDay;
  const focusVideos: VideoItem[] = focusDay ? focusDay.videos : [];

  // Next 7 scheduled days for workload bar chart
  const chartDays = schedule.slice(0, 7);
  const dailyBudgetMins = Math.max(15, course.plan.dailyMinutes);
  const maxMinutes = Math.max(
    dailyBudgetMins * 1.25,
    ...chartDays.map((d) => Math.ceil(d.effectiveTotalSeconds / 60)),
    30
  );

  return (
    <div className="space-y-8">
      {/* Course Title & Unboxed Inline Metadata */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>{course.category}</span>
          {course.channel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{course.channel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{metrics.totalVideos} video</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Toplam {formatDurationTurkish(metrics.totalSeconds)}
          </span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
          {course.title}
        </h1>
      </section>

      {/* Full-width 4-column Metric Strip (single elevation, hairline dividers) */}
      <section
        aria-label="İlerleme özeti"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-5 space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Genel İlerleme
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {metrics.completedVideos} / {metrics.totalVideos} video
            </span>
          </div>
          <div
            data-testid="completion-percent"
            className="font-display text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-100"
          >
            %{metrics.completionPercent}
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-[width] duration-300"
              style={{ width: `${metrics.completionPercent}%` }}
            />
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Kalan Süre ({course.plan.playbackSpeed}x hızda)
          </span>
          <div
            data-testid="remaining-duration"
            className="font-display text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-100"
          >
            {formatDurationTurkish(metrics.effectiveRemainingSeconds)}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Ham süre: {formatDurationTurkish(metrics.remainingSeconds)}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tahmini Bitiş
          </span>
          <div
            data-testid="estimated-finish"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums"
          >
            {metrics.remainingVideos === 0
              ? 'Tamamlandı'
              : metrics.estimatedFinishDate
                ? formatTurkishDate(metrics.estimatedFinishDate)
                : '—'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Günde {course.plan.dailyMinutes} dk · {metrics.totalStudyDays} çalışma günü
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Çalışma Serisi
          </span>
          <div className="font-display text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.streakDays} gün
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Tamamlanan: {formatDurationTurkish(metrics.completedSeconds)}
          </p>
        </div>
      </section>

      {/* Overdue Alert Banner (clean hairline border, text + icon, no thick left bar) */}
      {metrics.overdueVideos.length > 0 && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-5 py-4">
          <div className="flex items-start gap-3">
            <CalendarClock
              className="h-5 w-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                Önceki günlerden kalan {metrics.overdueVideos.length} tamamlanmamış video var
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300/90 mt-0.5">
                Çizelgeyi güncel tutmak için bu videoları bugüne çekebilir veya program ayarlarını esnetebilirsiniz.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onPullOverdueToToday}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Bugüne Aktar</span>
          </button>
        </section>
      )}

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Today's Study Queue */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {todayDay ? 'Bugünün Programı' : focusDay ? `Sıradaki Çalışma Günü (${formatTurkishDate(focusDay.date)})` : 'Program Tamamlandı'}
              </h2>
              {focusDay && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {focusDay.completedCount} / {focusDay.videos.length} tamamlandı · Planlanan süre{' '}
                  {formatDurationTurkish(focusDay.effectiveTotalSeconds)}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onNavigateSchedule}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:text-teal-900 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Tüm çizelge</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {focusVideos.length === 0 ? (
            <div className="px-5 py-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Bu listedeki tüm videolar tamamlandı.
              </p>
              <button
                type="button"
                onClick={onNavigateVideos}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <span>Video listesini incele</span>
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {focusVideos.map((video) => {
                const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                const partialPct =
                  !video.completed && video.watchedSeconds > 0
                    ? Math.round((video.watchedSeconds / video.durationSeconds) * 100)
                    : 0;

                return (
                  <li
                    key={video.id}
                    className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleComplete(video.id)}
                      aria-pressed={video.completed}
                      aria-label={
                        video.completed
                          ? `"${video.title}" tamamlandı işaretini kaldır`
                          : `"${video.title}" videosunu tamamlandı işaretle`
                      }
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        video.completed
                          ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-teal-600 dark:hover:border-teal-400'
                      }`}
                    >
                      {video.completed && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </button>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium truncate ${
                          video.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {video.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>Süre {formatDurationClock(video.durationSeconds)}</span>
                        {course.plan.playbackSpeed !== 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {course.plan.playbackSpeed}x ile {formatDurationTurkish(effSec)}
                            </span>
                          </>
                        )}
                        {partialPct > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-teal-700 dark:text-teal-400 font-sans font-medium">
                              %{partialPct} izlendi
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenInStudio(video.id)}
                      aria-label={`"${video.title}" videosunu Odak Stüdyosunda aç`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Çalış</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right 5 Cols: 7-Day Schedule Load Chart & Plan Snapshot */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Çizelge Yoğunluğu
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                İlk {chartDays.length} çalışma gününün dakika dağılımı
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Hedef: {dailyBudgetMins} dk/gün
            </span>
          </div>

          {chartDays.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Çizelge verisi bulunamadı.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="relative h-44 pt-4">
                {/* Target dashed line */}
                <div
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-teal-600/40 dark:border-teal-400/40"
                  style={{ bottom: `${Math.min(92, (dailyBudgetMins / maxMinutes) * 100)}%` }}
                  aria-hidden="true"
                />

                <div className="flex h-full items-end gap-2.5">
                  {chartDays.map((day) => {
                    const plannedMins = Math.round(day.effectiveTotalSeconds / 60);
                    const doneMins = Math.round(
                      day.videos
                        .filter((v) => v.completed)
                        .reduce((s, v) => s + getEffectiveVideoSeconds(v.durationSeconds, course.plan), 0) /
                        60
                    );
                    const barHeightPct = Math.max(8, Math.min(100, (plannedMins / maxMinutes) * 100));
                    const doneHeightPct =
                      plannedMins > 0 ? Math.min(100, Math.round((doneMins / plannedMins) * 100)) : 0;

                    return (
                      <div key={day.date} className="flex flex-1 flex-col items-center h-full justify-end gap-1.5">
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {plannedMins}d
                        </span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`relative w-full rounded-t-md overflow-hidden transition-all ${
                              day.isToday
                                ? 'bg-teal-100 dark:bg-teal-950/80 ring-1 ring-teal-600/40 dark:ring-teal-500/40'
                                : 'bg-slate-100 dark:bg-slate-800'
                            }`}
                            style={{ height: `${barHeightPct}%` }}
                            title={`${formatTurkishDate(day.date)}: ${plannedMins} dk (${doneMins} dk tamamlandı)`}
                          >
                            <div
                              className="absolute inset-x-0 bottom-0 bg-teal-600 dark:bg-teal-500 transition-[height] duration-300"
                              style={{ height: `${doneHeightPct}%` }}
                            />
                          </div>
                        </div>
                        <span
                          className={`text-[11px] whitespace-nowrap tabular-nums ${
                            day.isToday
                              ? 'font-semibold text-teal-700 dark:text-teal-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {day.isToday ? 'Bugün' : formatTurkishShortDate(day.date)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-500" aria-hidden="true" />
                    <span>Tamamlanan</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                    <span>Planlanan</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onNavigateSchedule}
                  className="font-medium text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
                >
                  Hızı ayarla
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
