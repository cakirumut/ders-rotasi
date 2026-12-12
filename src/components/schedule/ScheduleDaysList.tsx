import React from 'react';
import { Check, ChevronLeft, ChevronRight, Pin, Play, X } from 'lucide-react';
import type { CoursePlaylist, ScheduledDay } from '../../types/study';
import { formatDurationClock, formatDurationTurkish } from '../../utils/playlistParser';
import {
  addDaysIso,
  formatTurkishDate,
  getSegmentProgress,
  getSegmentResumeStartSeconds,
} from '../../utils/scheduler';
import type { ScheduleDayFilter } from '../../utils/schedulePlanHelpers';
import type { VideoToggleSegment } from '../../utils/videoProgress';

interface ScheduleDaysListProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  totalScheduleCount: number;
  dayFilter: ScheduleDayFilter;
  dayNumberByDate: Map<string, number>;
  layoutMode: 'list' | 'grid';
  firstUncompletedPartByVideo: Map<string, number>;
  onResetFilter: () => void;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearVideoOverride?: (videoId: string) => void;
  onToggleComplete: (videoId: string, segment?: VideoToggleSegment) => void;
  onOpenInStudio: (videoId: string, startSeconds?: number) => void;
}

export const ScheduleDaysList = React.memo(function ScheduleDaysList({
  course,
  schedule,
  totalScheduleCount,
  dayFilter,
  dayNumberByDate,
  layoutMode,
  firstUncompletedPartByVideo,
  onResetFilter,
  onMoveVideoToDate,
  onClearVideoOverride,
  onToggleComplete,
  onOpenInStudio,
}: ScheduleDaysListProps) {
  if (totalScheduleCount === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface p-10 text-center">
        <p className="text-sm text-ink-body">Bu listede planlanacak video bulunmuyor.</p>
      </div>
    );
  }

  if (schedule.length === 0) {
    const emptyText =
      dayFilter === 'completed'
        ? 'Henüz tamamlanan çalışma günü bulunmuyor.'
        : 'Tüm çalışma günleri tamamlandı.';
    return (
      <div className="rounded-xl border border-line bg-surface p-10 text-center space-y-3">
        <p className="text-sm text-ink-body">{emptyText}</p>
        <button
          type="button"
          onClick={onResetFilter}
          className="inline-flex min-h-[34px] items-center rounded-lg border border-line-strong bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors"
        >
          Tüm Günleri Göster
        </button>
      </div>
    );
  }

  if (layoutMode === 'grid') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {schedule.map((day, idx) => {
          const dayNum = dayNumberByDate.get(day.date) ?? idx + 1;
          const dayWatchedEff = day.watchedEffectiveSeconds ?? 0;
          const dayProgressPct =
            day.progressPercent ??
            (day.isCompletedDay
              ? 100
              : day.effectiveTotalSeconds > 0 && dayWatchedEff > 0
                ? Math.min(99, Math.max(1, Math.round((dayWatchedEff / day.effectiveTotalSeconds) * 100)))
                : 0);

          return (
            <article
              key={day.date}
              data-testid={`schedule-day-${day.date}`}
              className={`rounded-xl border bg-surface p-4 flex flex-col justify-between gap-3 ${
                day.isToday ? 'border-primary' : 'border-line'
              }`}
            >
              <div className="space-y-3">
                <div className="space-y-2 pb-2.5 border-b border-line">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          day.isToday
                            ? 'text-primary dark:text-accent font-semibold'
                            : 'text-ink-muted'
                        }`}
                      >
                        {dayNum}. Gün {day.isToday ? '· Bugün' : ''}
                      </span>
                      <h3 className="font-display text-sm font-semibold text-ink">
                        {formatTurkishDate(day.date)}
                      </h3>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {formatDurationTurkish(day.effectiveTotalSeconds)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1 flex-1 rounded-full bg-line overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          day.isCompletedDay ? 'bg-success' : 'bg-primary'
                        }`}
                        style={{ width: `${dayProgressPct}%` }}
                      />
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      %{dayProgressPct}
                    </span>
                  </div>
                </div>

                <ul className="space-y-1">
                  {day.segments.map((seg) => {
                    const video = seg.video;
                    const segProgress = getSegmentProgress(seg, course.plan);
                    const segCompleted = segProgress.isCompleted;
                    const isSplit = seg.totalParts > 1;
                    const isPartialSingle =
                      !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
                    const resumeStart = getSegmentResumeStartSeconds(seg);

                    return (
                      <li
                        key={`${day.date}:${video.id}:${seg.partIndex}`}
                        className="flex items-start gap-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onToggleComplete(video.id, {
                              startSeconds: seg.startSeconds,
                              endSeconds: seg.endSeconds,
                              partIndex: seg.partIndex,
                              totalParts: seg.totalParts,
                            })
                          }
                          aria-pressed={segCompleted}
                          aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} durumunu değiştir`}
                          className="-ml-1.5 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                              segCompleted
                                ? 'border-success bg-success text-white'
                                : segProgress.isPartiallyWatched
                                  ? 'border-primary bg-primary-soft/60 text-primary dark:text-accent'
                                  : 'border-line-strong group-hover:border-primary'
                            }`}
                          >
                            {segCompleted ? (
                              <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                            ) : segProgress.isPartiallyWatched ? (
                              <span className="h-1.5 w-1.5 rounded-full bg-primary dark:bg-accent" />
                            ) : null}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(video.id, resumeStart)}
                          className={`flex-1 py-1 text-left leading-snug hover:text-primary transition-colors ${
                            segCompleted
                              ? 'line-through text-ink-muted dark:text-ink-muted/70'
                              : 'text-ink'
                          }`}
                        >
                          {video.title}
                          {isSplit && (
                            <span className="font-mono text-[11px] font-semibold text-primary dark:text-accent">
                              {' '}
                              · {seg.partIndex}/{seg.totalParts}
                            </span>
                          )}{' '}
                          <span className="font-mono text-xs text-ink-muted tabular-nums">
                            (
                            {isSplit || isPartialSingle
                              ? `${formatDurationClock(seg.startSeconds)}–${formatDurationClock(seg.endSeconds)}`
                              : formatDurationClock(video.durationSeconds)}
                            )
                          </span>
                          {segProgress.isPartiallyWatched && (
                            <span className="ml-1.5 font-mono text-[11px] font-semibold tabular-nums text-primary dark:text-accent">
                              %{segProgress.percent}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="pt-2 border-t border-line flex items-center justify-between text-xs text-ink-muted font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.segments.length} tamamlandı
                </span>
                <span>
                  {day.isCompletedDay
                    ? 'Bitti'
                    : dayWatchedEff > 0
                      ? `${formatDurationTurkish(dayWatchedEff)} izlendi`
                      : 'Planlandı'}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {schedule.map((day, dayIndex) => {
        const dayNum = dayNumberByDate.get(day.date) ?? dayIndex + 1;
        const dayWatchedEff = day.watchedEffectiveSeconds ?? 0;
        const dayProgressPct =
          day.progressPercent ??
          (day.isCompletedDay
            ? 100
            : day.effectiveTotalSeconds > 0 && dayWatchedEff > 0
              ? Math.min(99, Math.max(1, Math.round((dayWatchedEff / day.effectiveTotalSeconds) * 100)))
              : 0);
        const hasSplitSegments = day.segments.some((s) => s.totalParts > 1);
        const unitLabel = hasSplitSegments ? 'bölüm' : 'video';

        const statusText = day.isCompletedDay
          ? 'Tamamlandı'
          : day.isToday
            ? 'Bugün'
            : day.isPast
              ? 'Gecikmiş'
              : 'Planlandı';
        const statusColor = day.isCompletedDay
          ? 'text-success-ink'
          : day.isToday
            ? 'text-primary dark:text-accent font-semibold'
            : day.isPast
              ? 'text-warning-ink'
              : 'text-ink-muted';

        return (
          <article
            key={day.date}
            data-testid={`schedule-day-${day.date}`}
            className={`rounded-xl border bg-surface overflow-hidden ${
              day.isToday ? 'border-primary' : 'border-line'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-surface-hover/55 dark:bg-page/45 border-b border-line">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {String(dayNum).padStart(2, '0')}. Gün
                </span>
                <h3 className="font-display text-sm font-semibold text-ink">
                  {formatTurkishDate(day.date)}
                </h3>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.segments.length} {unitLabel}
                </span>
                <span>
                  {!day.isCompletedDay && dayWatchedEff > 0 ? (
                    <>
                      <span className="text-primary dark:text-accent font-semibold">
                        {formatDurationTurkish(dayWatchedEff)}
                      </span>{' '}
                      / {formatDurationTurkish(day.effectiveTotalSeconds)}
                    </>
                  ) : (
                    <>
                      {formatDurationTurkish(day.effectiveTotalSeconds)}
                      {course.plan.playbackSpeed !== 1 && (
                        <span className="text-ink-muted/80">
                          {' '}
                          (ham {formatDurationTurkish(day.rawTotalSeconds)})
                        </span>
                      )}
                    </>
                  )}
                </span>
                <div className="hidden sm:flex items-center gap-2">
                  <div className="h-1.5 w-16 rounded-full bg-line overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        day.isCompletedDay ? 'bg-success' : 'bg-primary'
                      }`}
                      style={{ width: `${dayProgressPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] tabular-nums w-8 text-right">
                    %{dayProgressPct}
                  </span>
                </div>
              </div>
            </div>

            <ul className="divide-y divide-line">
              {day.segments.map((seg) => {
                const video = seg.video;
                const segProgress = getSegmentProgress(seg, course.plan);
                const segCompleted = segProgress.isCompleted;
                const isSplit = seg.totalParts > 1;
                const isPartialSingle =
                  !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
                const isCompletedPartialWatch = segCompleted && !video.completed;
                const hasManualOverride = Boolean(course.manualDayOverrides?.[video.id]);
                const firstUncompletedPart = firstUncompletedPartByVideo.get(video.id);
                const canMoveSegment = isSplit
                  ? !segCompleted && firstUncompletedPart === seg.partIndex
                  : !segCompleted;
                const moveDisabledReason = segCompleted
                  ? 'Tamamlanan bölüm taşınamaz'
                  : 'Bölünmüş videoyu taşımak için sıradaki ilk bölümü kullan';
                const resumeStart = getSegmentResumeStartSeconds(seg);

                return (
                  <li
                    key={`${day.date}:${video.id}:${seg.partIndex}`}
                    data-testid={`schedule-segment-${video.id}-${seg.partIndex}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          onToggleComplete(video.id, {
                            startSeconds: seg.startSeconds,
                            endSeconds: seg.endSeconds,
                            partIndex: seg.partIndex,
                            totalParts: seg.totalParts,
                          })
                        }
                        aria-pressed={segCompleted}
                        aria-label={
                          segCompleted
                            ? `"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} tamamlandı işaretini kaldır`
                            : `"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} bölümünü tamamlandı işaretle`
                        }
                        className="inline-flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center rounded-lg group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                            segCompleted
                              ? 'border-success bg-success text-white'
                              : segProgress.isPartiallyWatched
                                ? 'border-primary bg-primary-soft/60 text-primary dark:text-accent'
                                : 'border-line-strong bg-surface dark:bg-surface-hover group-hover:border-primary'
                          }`}
                        >
                          {segCompleted ? (
                            <Check className="h-3 w-3 stroke-[2.5]" />
                          ) : segProgress.isPartiallyWatched ? (
                            <span className="h-2 w-2 rounded-full bg-primary dark:bg-accent" />
                          ) : null}
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <p
                            className={`text-sm font-medium truncate ${
                              segCompleted
                                ? 'line-through text-ink-muted dark:text-ink-muted/70'
                                : 'text-ink'
                            }`}
                          >
                            {video.title}
                          </p>
                          {isSplit && (
                            <span className="inline-flex items-center rounded border border-primary/25 bg-primary-soft/65 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary dark:text-accent shrink-0">
                              Bölüm {seg.partIndex}/{seg.totalParts}
                            </span>
                          )}
                          {isCompletedPartialWatch && (
                            <span className="inline-flex items-center rounded border border-success/30 bg-success-soft px-1.5 py-0.5 text-[11px] font-medium text-success-ink shrink-0">
                              İzlendi
                            </span>
                          )}
                          {hasManualOverride && !segCompleted && (
                            <span className="inline-flex items-center gap-1 rounded border border-line-strong bg-surface-tint px-1.5 py-0.5 text-[11px] font-medium text-ink-muted shrink-0">
                              <Pin className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Sabit</span>
                              {onClearVideoOverride && (
                                <button
                                  type="button"
                                  onClick={() => onClearVideoOverride(video.id)}
                                  aria-label={`"${video.title}" tarih sabitlemesini kaldır`}
                                  title="Tarih sabitlemesini kaldır"
                                  className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-surface-hover hover:text-ink transition-colors"
                                >
                                  <X className="h-2.5 w-2.5" aria-hidden="true" />
                                </button>
                              )}
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-ink-muted font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          {isSplit || isPartialSingle ? (
                            <>
                              <span>
                                {formatDurationClock(seg.startSeconds)} –{' '}
                                {formatDurationClock(seg.endSeconds)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {isCompletedPartialWatch
                                  ? 'İzlenen:'
                                  : isSplit
                                    ? 'Bölüm:'
                                    : 'Kalan:'}{' '}
                                {formatDurationTurkish(seg.effectiveSeconds)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Toplam: {formatDurationClock(video.durationSeconds)}</span>
                            </>
                          ) : (
                            <>
                              <span>{formatDurationClock(video.durationSeconds)}</span>
                              {(course.plan.playbackSpeed !== 1 ||
                                course.plan.bufferMinutesPerVideo > 0) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Plan: {formatDurationTurkish(seg.effectiveSeconds)}</span>
                                </>
                              )}
                            </>
                          )}
                        </div>

                        {segProgress.isPartiallyWatched && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                            <div className="h-1.5 w-24 rounded-full bg-line overflow-hidden shrink-0">
                              <div
                                className="h-full rounded-full bg-primary transition-all duration-300"
                                style={{ width: `${segProgress.percent}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-primary dark:text-accent font-semibold">
                              %{segProgress.percent}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                              {formatDurationTurkish(segProgress.watchedEffectiveSeconds)} izlendi ·{' '}
                              {formatDurationTurkish(segProgress.remainingEffectiveSeconds)} kaldı
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Interactive Rescheduling & Launch Controls */}
                    <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                      <button
                        type="button"
                        disabled={!canMoveSegment}
                        onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, -1))}
                        aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu bir gün öne al`}
                        title={canMoveSegment ? 'Bir gün öne al' : moveDisabledReason}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong transition-colors ${
                          canMoveSegment
                            ? 'text-ink-body hover:bg-surface-hover'
                            : 'text-ink-muted/45 opacity-45 cursor-not-allowed'
                        }`}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!canMoveSegment}
                        onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, 1))}
                        aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu bir gün ertele`}
                        title={canMoveSegment ? 'Bir gün ertele' : moveDisabledReason}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong transition-colors ${
                          canMoveSegment
                            ? 'text-ink-body hover:bg-surface-hover'
                            : 'text-ink-muted/45 opacity-45 cursor-not-allowed'
                        }`}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(video.id, resumeStart)}
                        aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu çalışma ortamında ${segProgress.isPartiallyWatched ? 'kaldığın yerden devam ettir' : 'aç'}`}
                        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                          segProgress.isPartiallyWatched
                            ? 'border-primary/40 bg-primary-soft/60 text-primary dark:text-accent hover:border-primary hover:bg-primary-soft'
                            : 'border-line-strong text-ink hover:border-primary hover:text-primary'
                        }`}
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{segProgress.isPartiallyWatched ? 'Devam Et' : 'Aç'}</span>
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
  );
});
