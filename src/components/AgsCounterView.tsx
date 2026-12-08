import { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Plus,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import {
  AGS_2027_MILESTONES,
  AGS_EXAM_DATE_ISO,
  AGS_EXAM_SESSION,
  buildAgsCourseReadinessSummary,
  computeCountdownParts,
  formatRemainingSummaryTurkish,
  getMilestoneCountdownInfo,
  padCountdownValue,
} from '../utils/agsCountdown';
import { formatDurationTurkish } from '../utils/playlistParser';
import { formatTurkishShortDate } from '../utils/scheduler';
import { useTodayIso } from '../hooks/useTodayIso';

interface AgsCounterViewProps {
  courses: CoursePlaylist[];
  onBack: () => void;
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string
  ) => void;
  onOpenAddPlaylist?: () => void;
}

interface CountdownDialProps {
  value: string;
  label: string;
  ratio: number;
  strokeClass: string;
}

const DIAL_RADIUS = 44;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

const CountdownDial = memo(function CountdownDial({
  value,
  label,
  ratio,
  strokeClass,
}: CountdownDialProps) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = DIAL_CIRCUMFERENCE * (1 - clamped);

  return (
    <div className="flex flex-col items-center justify-center py-0.5">
      <div className="relative h-24 w-24 sm:h-28 sm:w-28">
        <svg
          viewBox="0 0 104 104"
          className="h-full w-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            className="stroke-line"
          />
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={DIAL_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-2xl sm:text-3xl font-bold tracking-tight text-ink tabular-nums leading-none">
            {value}
          </span>
          <span className="mt-1.5 text-xs font-medium text-ink-muted">
            {label}
          </span>
        </div>
      </div>
    </div>
  );
});

export const AgsCounterView = memo(function AgsCounterView({
  courses,
  onBack,
  onSelectCourseView,
  onOpenAddPlaylist,
}: AgsCounterViewProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  const session = AGS_EXAM_SESSION;
  const parts = useMemo(
    () => computeCountdownParts(session.targetIso, nowMs, session.cycleStartIso),
    [session.targetIso, session.cycleStartIso, nowMs]
  );

  const todayIso = useTodayIso();
  const readiness = useMemo(
    () => buildAgsCourseReadinessSummary(courses, AGS_EXAM_DATE_ISO, todayIso),
    [courses, todayIso]
  );

  const summaryText = formatRemainingSummaryTurkish(session, parts);
  const daysRatio = parts.isPassed
    ? 0
    : Math.max(0.03, Math.min(1, parts.days / 290));

  const readinessOverviewParts: string[] = [];
  if (readiness.totalPlannedCount > 0) {
    readinessOverviewParts.push(`${readiness.totalPlannedCount} planlı ders`);
    if (readiness.onTrackCount > 0) {
      readinessOverviewParts.push(`${readiness.onTrackCount} yetişiyor`);
    }
    if (readiness.tightCount > 0) {
      readinessOverviewParts.push(`${readiness.tightCount} sınırda`);
    }
    if (readiness.lateCount > 0) {
      readinessOverviewParts.push(`${readiness.lateCount} aşıyor`);
    }
    if (readiness.completedPlannedCount > 0) {
      readinessOverviewParts.push(`${readiness.completedPlannedCount} tamamlandı`);
    }
  }

  return (
    <div className="space-y-8" data-testid="ags-counter-view">
      {/* Top Workspace Header */}
      <section className="pb-4 border-b border-line space-y-3">
        <button
          type="button"
          onClick={onBack}
          data-testid="ags-back-to-tools"
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Araçlara Dön</span>
        </button>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink [text-wrap:balance]">
              {session.title} Sınav Sayacı
            </h1>
            <p className="text-sm text-ink-body">{session.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium text-primary dark:text-accent">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{session.dateLabel}</span>
            </span>
            <span aria-hidden="true" className="text-line-strong dark:text-brand-navy">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{session.dayTimeLabel}</span>
            </span>
          </div>
        </div>
      </section>

      {/* Primary Hero Countdown Surface */}
      <section
        aria-label="MEB-AGS 2027 canlı geri sayım sayacı"
        className="rounded-xl border border-line bg-surface p-5 sm:p-7 space-y-6"
      >
        <div
          role="timer"
          aria-live="off"
          className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-6 py-1"
        >
          <CountdownDial
            value={String(parts.days)}
            label="Gün"
            ratio={daysRatio}
            strokeClass="stroke-primary"
          />
          <CountdownDial
            value={padCountdownValue(parts.hours)}
            label="Saat"
            ratio={parts.isPassed ? 0 : parts.hours / 24}
            strokeClass="stroke-brand-sky dark:stroke-accent"
          />
          <CountdownDial
            value={padCountdownValue(parts.minutes)}
            label="Dakika"
            ratio={parts.isPassed ? 0 : parts.minutes / 60}
            strokeClass="stroke-primary"
          />
          <CountdownDial
            value={padCountdownValue(parts.seconds)}
            label="Saniye"
            ratio={parts.isPassed ? 0 : parts.seconds / 60}
            strokeClass="stroke-ink"
          />
        </div>

        {/* Cycle Timeline Progress */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <p className="font-medium text-ink tabular-nums">{summaryText}</p>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              Dönem ilerlemesi %{parts.progressPercent}
            </span>
          </div>
          <div
            className="h-2 w-full rounded-full bg-surface-tint dark:bg-page overflow-hidden"
            role="progressbar"
            aria-valuenow={parts.progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="MEB-AGS hazırlık dönemi ilerlemesi"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand-navy via-brand-sky to-accent transition-[width] duration-300"
              style={{ width: `${parts.progressPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-ink-muted tabular-nums">
            <span>26 Temmuz 2026 (Önceki AGS)</span>
            <span>{session.dateLabel}</span>
          </div>
        </div>

        {/* Quiet Quantitative Footer Strip */}
        <div className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {readiness.totalRemainingEffectiveSeconds > 0 ? (
              <>
                <span>
                  Planlı kalan yük:{' '}
                  <strong className="font-mono tabular-nums text-ink font-semibold">
                    {formatDurationTurkish(readiness.totalRemainingEffectiveSeconds)}
                  </strong>
                </span>
                {readiness.requiredDailyMinutes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Sınava yetişmek için ort.{' '}
                      <strong className="font-mono tabular-nums text-ink font-semibold">
                        {readiness.requiredDailyMinutes} dk/gün
                      </strong>
                    </span>
                  </>
                )}
              </>
            ) : (
              <span>{session.examDurationNote}</span>
            )}
          </div>
          <span>Saat dilimi: Türkiye (UTC+03:00)</span>
        </div>
      </section>

      {/* Two-Column Hairline Reference & Exam Readiness Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Active Courses Exam Readiness vs MEB-AGS */}
        <section
          aria-labelledby="ags-readiness-heading"
          className="lg:col-span-7 space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="ags-readiness-heading"
              className="font-display text-base font-bold text-ink"
            >
              Derslerin Sınava Yetişme Özeti
            </h2>
            {readinessOverviewParts.length > 0 && (
              <span className="text-xs text-ink-muted tabular-nums">
                {readinessOverviewParts.join(' · ')}
              </span>
            )}
          </div>

          {readiness.items.length > 0 ? (
            <>
              <ul className="divide-y divide-line border-y border-line">
                {readiness.items.map((item) => {
                  const finishLabel = item.estimatedFinishDate
                    ? formatTurkishShortDate(item.estimatedFinishDate)
                    : 'Plan yok';

                  let statusText = 'Planlanmamış';
                  let statusTone = 'text-ink-muted';
                  let StatusIcon = Clock;

                  if (item.status === 'completed') {
                    statusText = 'Tamamlandı';
                    statusTone = 'text-success-ink';
                    StatusIcon = CheckCircle2;
                  } else if (item.status === 'on-track' && item.daysBeforeExam !== null) {
                    statusText = `Sınavdan ${item.daysBeforeExam} gün önce bitiyor`;
                    statusTone = 'text-success-ink';
                    StatusIcon = CheckCircle2;
                  } else if (item.status === 'tight' && item.daysBeforeExam !== null) {
                    statusText =
                      item.daysBeforeExam === 0
                        ? 'Tam sınav günü bitiyor'
                        : `Sınavdan ${item.daysBeforeExam} gün önce · tekrar payı dar`;
                    statusTone = 'text-warning-ink';
                    StatusIcon = AlertTriangle;
                  } else if (item.status === 'late' && item.daysBeforeExam !== null) {
                    statusText = `Sınavı ${Math.abs(item.daysBeforeExam)} gün aşıyor`;
                    statusTone = 'text-danger-ink';
                    StatusIcon = AlertTriangle;
                  }

                  return (
                    <li key={item.course.id}>
                      <button
                        type="button"
                        onClick={() => onSelectCourseView(item.course.id, 'schedule')}
                        className="w-full py-3 px-1 flex items-center justify-between gap-4 text-left hover:bg-surface-hover/55 transition-colors rounded-md"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-ink truncate">
                              {item.course.title}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-ink-muted shrink-0">
                              %{item.completionPercent}
                            </span>
                          </div>
                          <p className="text-xs text-ink-muted truncate">
                            {item.status === 'completed' ? (
                              <span>{item.totalVideos} video tamamlandı</span>
                            ) : (
                              <span>
                                {item.remainingVideos} video ({formatDurationTurkish(item.remainingEffectiveSeconds)})
                                {' · '}
                                {item.paceLabel}
                              </span>
                            )}
                          </p>
                          <p className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusTone}`}>
                            <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{statusText}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-right">
                          <div>
                            <p className="font-mono text-xs font-semibold tabular-nums text-ink">
                              {item.status === 'completed' ? 'Bitti' : finishLabel}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {item.status === 'completed' ? 'Hazır' : 'Tahmini bitiş'}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {readiness.freeCourseCount > 0 && (
                <p className="text-xs text-ink-muted">
                  {readiness.freeCourseCount} serbest çalışma dersi takvimli olmadığı için tarih kıyaslamasına dahil edilmedi.
                </p>
              )}
            </>
          ) : (
            <div className="py-6 border-y border-line space-y-3">
              <p className="text-sm text-ink-body leading-relaxed">
                {readiness.freeCourseCount > 0
                  ? 'Aktif derslerin şu anda serbest çalışma modunda. Herhangi bir dersine çalışma çizelgesi tanımladığında, tahmini bitiş tarihinin 8 Mayıs MEB-AGS gününe yetişip yetişmediğini burada görebilirsin.'
                  : 'Bir ders oynatma listesi eklediğinde, tahmini bitiş tarihinin MEB-AGS gününden kaç gün önce veya sonra tamamlanacağını burada karşılaştırabilirsin.'}
              </p>
              {onOpenAddPlaylist && readiness.freeCourseCount === 0 && (
                <button
                  type="button"
                  onClick={onOpenAddPlaylist}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right: Official 2027 ÖSYM Milestones (MEB-AGS Only) */}
        <section
          aria-labelledby="ags-milestones-heading"
          className="lg:col-span-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <GraduationCap
              className="h-4 w-4 text-primary shrink-0"
              aria-hidden="true"
            />
            <h2
              id="ags-milestones-heading"
              className="font-display text-base font-bold text-ink"
            >
              MEB-AGS 2027 Resmî Takvim
            </h2>
          </div>

          <ul className="divide-y divide-line border-y border-line">
            {AGS_2027_MILESTONES.map((milestone) => {
              const info = getMilestoneCountdownInfo(milestone, nowMs);
              const isExamRow = milestone.id === 'ags-exam';
              const statusTone =
                info.status === 'active'
                  ? 'text-warning-ink font-semibold'
                  : info.status === 'completed'
                    ? 'text-ink-muted'
                    : isExamRow
                      ? 'text-primary dark:text-accent font-semibold'
                      : 'text-ink-body';

              return (
                <li
                  key={milestone.id}
                  className={`py-2.5 flex items-baseline justify-between gap-3 ${
                    isExamRow ? 'text-primary dark:text-accent' : 'text-ink'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold truncate">
                      {milestone.label}
                    </p>
                    <p className="text-xs text-ink-muted truncate">
                      {milestone.detail}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-xs font-medium tabular-nums">
                      {milestone.dateText}
                    </p>
                    <p className={`font-mono text-xs tabular-nums ${statusTone}`}>
                      {info.labelText}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="pt-1 space-y-1.5 text-xs leading-relaxed text-ink-muted">
            <p className="text-ink-body">{session.scopeSummary}</p>
            <p>Kaynak: ÖSYM 2027 Sınav Takvimi</p>
          </div>
        </section>
      </div>
    </div>
  );
});
