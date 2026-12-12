import React from 'react';
import { Check, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { CoursePlaylist, ScheduledDay } from '../../types/study';
import { formatDurationClock, formatDurationTurkish } from '../../utils/playlistParser';
import {
  addDaysIso,
  formatTurkishDate,
  isScheduledSegmentCompleted,
} from '../../utils/scheduler';
import type { VideoToggleSegment } from '../../utils/videoProgress';

interface ScheduleDaysListProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  layoutMode: 'list' | 'grid';
  avgMinutesPerDay: number;
  firstUncompletedPartByVideo: Map<string, number>;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onToggleComplete: (videoId: string, segment?: VideoToggleSegment) => void;
  onOpenInStudio: (videoId: string, startSeconds?: number) => void;
}

export const ScheduleDaysList = React.memo(function ScheduleDaysList({
  course,
  schedule,
  layoutMode,
  avgMinutesPerDay,
  firstUncompletedPartByVideo,
  onMoveVideoToDate,
  onToggleComplete,
  onOpenInStudio,
}: ScheduleDaysListProps) {
  if (schedule.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface p-10 text-center">
        <p className="text-sm text-ink-body">Bu listede planlanacak video bulunmuyor.</p>
      </div>
    );
  }

  if (layoutMode === 'grid') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {schedule.map((day, idx) => (
          <article
            key={day.date}
            className={`rounded-xl border bg-surface p-4 flex flex-col justify-between gap-3 ${
              day.isToday ? 'border-primary' : 'border-line'
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-line">
                <div>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      day.isToday
                        ? 'text-primary dark:text-accent font-semibold'
                        : 'text-ink-muted'
                    }`}
                  >
                    {idx + 1}. Gün {day.isToday ? '· Bugün' : ''}
                  </span>
                  <h3 className="font-display text-sm font-semibold text-ink">
                    {formatTurkishDate(day.date)}
                  </h3>
                </div>
                <span className="font-mono text-xs tabular-nums text-ink-muted">
                  {formatDurationTurkish(day.effectiveTotalSeconds)}
                </span>
              </div>

              <ul className="space-y-1">
                {day.segments.map((seg) => {
                  const video = seg.video;
                  const segCompleted = isScheduledSegmentCompleted(seg);
                  const isSplit = seg.totalParts > 1;
                  const isPartialSingle =
                    !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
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
                              : 'border-line-strong group-hover:border-primary'
                          }`}
                        >
                          {segCompleted && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenInStudio(
                            video.id,
                            isSplit
                              ? seg.startSeconds
                              : seg.startSeconds > 0
                                ? seg.startSeconds
                                : undefined
                          )
                        }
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
              <span>{day.isCompletedDay ? 'Bitti' : 'Devam ediyor'}</span>
            </div>
          </article>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {schedule.map((day, dayIndex) => {
        const plannedMins = Math.round(day.effectiveTotalSeconds / 60);
        const targetRefMins = Math.max(1, avgMinutesPerDay || course.plan.dailyMinutes);
        const loadPct = Math.min(100, Math.round((plannedMins / targetRefMins) * 100));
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
                  {String(dayIndex + 1).padStart(2, '0')}. Gün
                </span>
                <h3 className="font-display text-sm font-semibold text-ink">
                  {formatTurkishDate(day.date)}
                </h3>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
              </div>

              <div className="flex items-center gap-4 text-xs text-ink-muted font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.segments.length} {unitLabel}
                </span>
                <span>
                  {formatDurationTurkish(day.effectiveTotalSeconds)}
                  {course.plan.playbackSpeed !== 1 && (
                    <span className="text-ink-muted/80">
                      {' '}
                      (ham {formatDurationTurkish(day.rawTotalSeconds)})
                    </span>
                  )}
                </span>
                <div className="hidden sm:flex items-center gap-1.5">
                  <div className="h-1.5 w-16 rounded-full bg-line overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        day.isCompletedDay ? 'bg-success' : 'bg-primary'
                      }`}
                      style={{ width: `${loadPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <ul className="divide-y divide-line">
              {day.segments.map((seg) => {
                const video = seg.video;
                const segCompleted = isScheduledSegmentCompleted(seg);
                const isSplit = seg.totalParts > 1;
                const isPartialSingle =
                  !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
                const firstUncompletedPart = firstUncompletedPartByVideo.get(video.id);
                const canMoveSegment = isSplit
                  ? !segCompleted && firstUncompletedPart === seg.partIndex
                  : !segCompleted;
                const moveDisabledReason = segCompleted
                  ? 'Tamamlanan bölüm taşınamaz'
                  : 'Bölünmüş videoyu taşımak için sıradaki ilk bölümü kullan';

                return (
                  <li
                    key={`${day.date}:${video.id}:${seg.partIndex}`}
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
                              : 'border-line-strong bg-surface dark:bg-surface-hover group-hover:border-primary'
                          }`}
                        >
                          {segCompleted && <Check className="h-3 w-3 stroke-[2.5]" />}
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
                                {isSplit ? 'Bölüm:' : 'Kalan:'}{' '}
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
                        onClick={() =>
                          onOpenInStudio(
                            video.id,
                            isSplit
                              ? seg.startSeconds
                              : seg.startSeconds > 0
                                ? seg.startSeconds
                                : undefined
                          )
                        }
                        aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu çalışma ortamında aç`}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line-strong px-3 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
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
  );
});
