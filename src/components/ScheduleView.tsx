import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyPlanSettings } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import {
  DAILY_MINUTES_STEP,
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  TURKISH_DAY_SHORT,
  addDaysIso,
  formatTurkishDate,
  getEffectiveVideoSeconds,
} from '../utils/scheduler';

interface ScheduleViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  onUpdatePlan: (patch: Partial<StudyPlanSettings>) => void;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearManualOverrides: () => void;
  onToggleComplete: (videoId: string) => void;
  onOpenInStudio: (videoId: string) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];
// Display week starting Monday (1..6, 0)
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function ScheduleView({
  course,
  schedule,
  onUpdatePlan,
  onMoveVideoToDate,
  onClearManualOverrides,
  onToggleComplete,
  onOpenInStudio,
}: ScheduleViewProps) {
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');

  const summary = useMemo(() => {
    const incompleteDays = schedule.filter((d) => !d.isCompletedDay);
    const finishDate =
      incompleteDays.length > 0
        ? incompleteDays[incompleteDays.length - 1].date
        : schedule.length > 0
          ? schedule[schedule.length - 1].date
          : null;

    const remainingEffectiveSeconds = course.videos
      .filter((v) => !v.completed)
      .reduce((sum, v) => sum + getEffectiveVideoSeconds(v.durationSeconds, course.plan), 0);

    const totalEffectiveSeconds = course.videos.reduce(
      (sum, v) => sum + getEffectiveVideoSeconds(v.durationSeconds, course.plan),
      0
    );

    return {
      finishDate,
      remainingStudyDays: incompleteDays.length,
      totalStudyDays: schedule.length,
      remainingEffectiveSeconds,
      totalEffectiveSeconds,
    };
  }, [course.videos, course.plan, schedule]);

  const hasOverrides = Object.keys(course.manualDayOverrides || {}).length > 0;
  const clampedCurrentDaily = Math.min(
    MAX_DAILY_MINUTES,
    Math.max(MIN_DAILY_MINUTES, course.plan.dailyMinutes)
  );

  const toggleStudyDay = (dayIndex: number) => {
    const exists = course.plan.studyDays.includes(dayIndex);
    if (exists && course.plan.studyDays.length === 1) {
      return; // Always keep at least 1 study day active
    }
    const next = exists
      ? course.plan.studyDays.filter((d) => d !== dayIndex)
      : [...course.plan.studyDays, dayIndex].sort();
    onUpdatePlan({ studyDays: next });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Günlük çalışma sürenizi, aktif günleri veya izleme hızını değiştirin; çizelge anında yeniden hesaplanır.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasOverrides && (
            <button
              type="button"
              onClick={onClearManualOverrides}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Otomatik Sırala</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Çizelge görünümü"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-pressed={layoutMode === 'list'}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Günlük Liste
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-pressed={layoutMode === 'grid'}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Kompakt Izgara
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Planner Controls Surface */}
      <section
        aria-label="Program ayarları"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {/* Daily Minutes Budget */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="daily-minutes-slider"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Günlük Çalışma Süresi
              </label>
              <span
                data-testid="daily-minutes-value"
                className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400"
              >
                {clampedCurrentDaily} dk/gün
              </span>
            </div>
            <input
              id="daily-minutes-slider"
              type="range"
              min={MIN_DAILY_MINUTES}
              max={MAX_DAILY_MINUTES}
              step={DAILY_MINUTES_STEP}
              value={clampedCurrentDaily}
              onChange={(e) => onUpdatePlan({ dailyMinutes: Number(e.target.value) })}
              className="w-full accent-teal-600 dark:accent-teal-500 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400">
              <span>{MIN_DAILY_MINUTES} dk</span>
              <span>240 dk</span>
              <span>{MAX_DAILY_MINUTES} dk</span>
            </div>
          </div>

          {/* Playback Speed */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              İzleme Hızı
            </span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onUpdatePlan({ playbackSpeed: spd })}
                  aria-pressed={course.plan.playbackSpeed === spd}
                  className={`flex-1 rounded-md py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                    course.plan.playbackSpeed === spd
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Study Days */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Çalışma Günleri
            </span>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAY_ORDER.map((dayIdx) => {
                const active = course.plan.studyDays.includes(dayIdx);
                return (
                  <button
                    key={dayIdx}
                    type="button"
                    onClick={() => toggleStudyDay(dayIdx)}
                    aria-pressed={active}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                    }`}
                  >
                    {TURKISH_DAY_SHORT[dayIdx]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Note Buffer + Start Date */}
          <div className="space-y-2">
            <label
              htmlFor="plan-start-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Başlangıç Tarihi
            </label>
            <input
              id="plan-start-date"
              type="date"
              value={course.plan.startDate}
              onChange={(e) => {
                if (e.target.value) onUpdatePlan({ startDate: e.target.value });
              }}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Bottom row: Live Finish Date & Study Duration Summary */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <div className="text-xs text-slate-600 dark:text-slate-400">
              <span>Tahmini Bitiş Tarihi: </span>
              <span
                data-testid="schedule-finish-date"
                className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100"
              >
                {summary.finishDate ? formatTurkishDate(summary.finishDate) : 'Tamamlandı'}
              </span>
              {summary.remainingStudyDays > 0 && (
                <span className="text-slate-400 dark:text-slate-500">
                  {' '}
                  · {summary.remainingStudyDays} çalışma günü
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <div className="text-xs text-slate-600 dark:text-slate-400">
              <span>Çalışma Süresi: </span>
              <span
                data-testid="schedule-study-duration"
                className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100"
              >
                Günde {clampedCurrentDaily} dk
              </span>
              <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                {' '}
                ·{' '}
                {summary.remainingEffectiveSeconds > 0
                  ? `Kalan ${formatDurationTurkish(summary.remainingEffectiveSeconds)}`
                  : `Toplam ${formatDurationTurkish(summary.totalEffectiveSeconds)}`}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Schedule Days Output */}
      {schedule.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Bu listede planlanacak video bulunmuyor.
          </p>
        </div>
      ) : layoutMode === 'list' ? (
        <div className="space-y-4">
          {schedule.map((day, dayIndex) => {
            const plannedMins = Math.round(day.effectiveTotalSeconds / 60);
            const loadPct = Math.min(100, Math.round((plannedMins / Math.max(1, course.plan.dailyMinutes)) * 100));
            const statusText = day.isCompletedDay
              ? 'Tamamlandı'
              : day.isToday
                ? 'Bugün'
                : day.isPast
                  ? 'Gecikmiş'
                  : 'Planlandı';
            const statusColor = day.isCompletedDay
              ? 'text-emerald-700 dark:text-emerald-400'
              : day.isToday
                ? 'text-teal-700 dark:text-teal-400'
                : day.isPast
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400';

            return (
              <article
                key={day.date}
                data-testid={`schedule-day-${day.date}`}
                className={`rounded-xl border bg-white dark:bg-[#111827] overflow-hidden ${
                  day.isToday
                    ? 'border-teal-500/70 dark:border-teal-500/60'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                      {String(dayIndex + 1).padStart(2, '0')}. Gün
                    </span>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {formatTurkishDate(day.date)}
                    </h3>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>
                      {day.completedCount}/{day.videos.length} video
                    </span>
                    <span>
                      {formatDurationTurkish(day.effectiveTotalSeconds)}
                      {course.plan.playbackSpeed !== 1 && (
                        <span className="text-slate-400 dark:text-slate-500">
                          {' '}
                          (ham {formatDurationTurkish(day.rawTotalSeconds)})
                        </span>
                      )}
                    </span>
                    <div className="hidden sm:flex items-center gap-1.5">
                      <div className="h-1.5 w-16 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            day.isCompletedDay ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-teal-600 dark:bg-teal-500'
                          }`}
                          style={{ width: `${loadPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {day.videos.map((video) => {
                    const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                    return (
                      <li
                        key={video.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onToggleComplete(video.id)}
                            aria-pressed={video.completed}
                            aria-label={
                              video.completed
                                ? `"${video.title}" tamamlandı işaretini kaldır`
                                : `"${video.title}" videosunu tamamlandı işaretle`
                            }
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                              video.completed
                                ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-teal-600'
                            }`}
                          >
                            {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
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
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-2 mt-0.5">
                              <span>{formatDurationClock(video.durationSeconds)}</span>
                              {(course.plan.playbackSpeed !== 1 || course.plan.bufferMinutesPerVideo > 0) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Plan: {formatDurationTurkish(effSec)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Interactive Rescheduling Controls */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, -1))}
                            aria-label={`"${video.title}" videosunu bir gün öne al`}
                            title="Bir gün öne al"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, 1))}
                            aria-label={`"${video.title}" videosunu bir gün ertele`}
                            title="Bir gün ertele"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id)}
                            aria-label={`"${video.title}" videosunu stüdyoda aç`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 transition-colors whitespace-nowrap"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Aç</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </article>
            );
          })}
        </div>
      ) : (
        /* Compact Grid Timetable */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {schedule.map((day, idx) => (
            <article
              key={day.date}
              className={`rounded-xl border bg-white dark:bg-[#111827] p-4 flex flex-col justify-between gap-3 ${
                day.isToday
                  ? 'border-teal-500/80 dark:border-teal-500/60'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {idx + 1}. Gün {day.isToday ? '· Bugün' : ''}
                    </span>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {formatTurkishDate(day.date)}
                    </h3>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {formatDurationTurkish(day.effectiveTotalSeconds)}
                  </span>
                </div>

                <ul className="space-y-2">
                  {day.videos.map((video) => (
                    <li key={video.id} className="flex items-start gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onToggleComplete(video.id)}
                        aria-pressed={video.completed}
                        aria-label={`"${video.title}" durumunu değiştir`}
                        className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                          video.completed
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {video.completed && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(video.id)}
                        className={`text-left leading-snug hover:text-teal-700 dark:hover:text-teal-400 transition-colors ${
                          video.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {video.title}{' '}
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          ({formatDurationClock(video.durationSeconds)})
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.videos.length} tamamlandı
                </span>
                <span>{day.isCompletedDay ? 'Bitti' : 'Devam ediyor'}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
