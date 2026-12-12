import React, { useMemo, useState } from 'react';
import { BarChart3, Flame, PieChart, RefreshCw, Scale } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { formatDurationTurkish } from '../utils/playlistParser';
import { useTodayIso } from '../hooks/useTodayIso';
import {
  buildStudyBreakdown,
  buildStudySummary,
  type DailyLogMap,
  type StudyBreakdownItem,
} from '../utils/studyStats';

interface StudySummaryChartProps {
  dailyLog: DailyLogMap;
  courses?: CoursePlaylist[];
  courseTodayMinutes?: Record<string, number>;
  onSelectCourseView?: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio'
  ) => void;
  onRebuildSummary?: () => void;
  rebuildingSummary?: boolean;
}

const BREAKDOWN_BAR_COLORS = [
  'bg-primary dark:bg-accent',
  'bg-brand-sky dark:bg-sky-400',
  'bg-emerald-600 dark:bg-emerald-400',
  'bg-amber-500 dark:bg-amber-400',
  'bg-indigo-500 dark:bg-indigo-400',
  'bg-slate-400 dark:bg-slate-500',
] as const;

const MAX_VISIBLE_BREAKDOWN_ROWS = 5;

function collapseOverflowItems(items: StudyBreakdownItem[]): StudyBreakdownItem[] {
  if (items.length <= MAX_VISIBLE_BREAKDOWN_ROWS) return items;
  const top = items.slice(0, MAX_VISIBLE_BREAKDOWN_ROWS - 1);
  const rest = items.slice(MAX_VISIBLE_BREAKDOWN_ROWS - 1);
  const restMinutes = rest.reduce((sum, item) => sum + item.minutes, 0);
  const restPercent = Math.max(
    0,
    100 - top.reduce((sum, item) => sum + item.percent, 0)
  );
  return [
    ...top,
    {
      id: '__other_overflow__',
      label: `Diğer (${rest.length})`,
      minutes: restMinutes,
      percent: restPercent,
      colorIndex: BREAKDOWN_BAR_COLORS.length - 1,
    },
  ];
}

export const StudySummaryChart = React.memo(function StudySummaryChart({
  dailyLog,
  courses = [],
  courseTodayMinutes,
  onSelectCourseView,
  onRebuildSummary,
  rebuildingSummary = false,
}: StudySummaryChartProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [breakdownMode, setBreakdownMode] = useState<'category' | 'course'>('category');

  const todayIso = useTodayIso();
  const summary = useMemo(
    () => buildStudySummary(dailyLog, rangeDays, todayIso),
    [dailyLog, rangeDays, todayIso]
  );

  const breakdown = useMemo(
    () => buildStudyBreakdown(courses, dailyLog, rangeDays, todayIso, courseTodayMinutes),
    [courses, dailyLog, rangeDays, todayIso, courseTodayMinutes]
  );

  const activePoint = useMemo(() => {
    if (selectedDate) {
      const found = summary.days.find((d) => d.date === selectedDate);
      if (found) return found;
    }
    return summary.peakDay ?? summary.days[summary.days.length - 1] ?? null;
  }, [selectedDate, summary]);

  const rawBreakdownItems =
    breakdownMode === 'category' ? breakdown.byCategory : breakdown.byCourse;
  const visibleBreakdownItems = useMemo(
    () => collapseOverflowItems(rawBreakdownItems),
    [rawBreakdownItems]
  );
  const dominantNotice =
    breakdownMode === 'category'
      ? breakdown.dominantCategoryNotice
      : breakdown.dominantCourseNotice;

  const yAxisMax = Math.max(30, Math.ceil(summary.maxMinutes / 15) * 15);
  const midAxis = Math.round(yAxisMax / 2);
  const hasAnyData = summary.totalMinutes > 0 || summary.totalCompletedVideos > 0;

  return (
    <section
      aria-labelledby="study-summary-heading"
      data-testid="study-summary-chart"
      className="rounded-xl border border-line bg-surface p-5 sm:p-6 space-y-5"
    >
      {/* Header + Segmented Range Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3
            className="h-4 w-4 text-primary shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2
              id="study-summary-heading"
              className="font-display text-base font-bold text-ink"
            >
              Çalışma Özeti
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted">
              {rangeDays === 7 ? 'Son 7 günlük' : 'Son 30 günlük'} çalışma süresi ve ders/kategori dağılımı
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {summary.streakDays > 0 && (
            <div className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent">
              <Flame className="h-3.5 w-3.5 text-warning-ink dark:text-accent" aria-hidden="true" />
              <span>{summary.streakDays} gün seri</span>
            </div>
          )}

          {onRebuildSummary && (
            <button
              type="button"
              onClick={onRebuildSummary}
              disabled={rebuildingSummary}
              aria-label="Çalışma özetini güncel derslerinden yeniden oluştur"
              title="Çalışma özetini güncel ders verilerinden yeniden hesapla ve güncelle"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${rebuildingSummary ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{rebuildingSummary ? 'Yenileniyor...' : 'Yeniden Oluştur'}</span>
            </button>
          )}

          <div
            role="group"
            aria-label="Özet zaman aralığı"
            className="inline-flex items-center gap-0.5 rounded-lg bg-surface-tint p-1"
          >
            <button
              type="button"
              onClick={() => {
                setRangeDays(7);
                setSelectedDate(null);
              }}
              aria-pressed={rangeDays === 7}
              data-testid="summary-range-7d"
              className={`min-h-[30px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                rangeDays === 7
                  ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                  : 'text-ink-body dark:text-ink-muted hover:text-ink'
              }`}
            >
              Haftalık
            </button>
            <button
              type="button"
              onClick={() => {
                setRangeDays(30);
                setSelectedDate(null);
              }}
              aria-pressed={rangeDays === 30}
              data-testid="summary-range-30d"
              className={`min-h-[30px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                rangeDays === 30
                  ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                  : 'text-ink-body dark:text-ink-muted hover:text-ink'
              }`}
            >
              Aylık
            </button>
          </div>
        </div>
      </div>

      {/* Compact Tabular KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 pb-4 border-b border-line">
        <div className="space-y-0.5">
          <span className="block text-xs font-medium text-ink-muted">
            Toplam Süre
          </span>
          <span
            data-testid="summary-total-minutes"
            className="block font-mono text-base font-bold tabular-nums text-ink"
          >
            {summary.totalMinutes > 0 ? formatDurationTurkish(summary.totalMinutes * 60) : '0 dk'}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-xs font-medium text-ink-muted">
            Tamamlanan
          </span>
          <span
            data-testid="summary-total-videos"
            className="block font-mono text-base font-bold tabular-nums text-ink"
          >
            {summary.totalCompletedVideos} video
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-xs font-medium text-ink-muted">
            Günlük Ortalama
          </span>
          <span className="block font-mono text-base font-bold tabular-nums text-ink">
            {summary.avgMinutesPerDay} dk/gün
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-xs font-medium text-ink-muted">
            Aktif Çalışma Günü
          </span>
          <span className="block font-mono text-base font-bold tabular-nums text-ink">
            {summary.activeDays}/{rangeDays} gün
          </span>
        </div>
      </div>

      {/* Main Visualization Area: Daily Bar Chart + Course/Category Breakdown */}
      {!hasAnyData ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface-hover/40 dark:bg-page/45 px-4 py-8 text-center space-y-1">
          <p className="text-xs sm:text-sm font-semibold text-ink">
            Bu dönem için henüz çalışma kaydı yok
          </p>
          <p className="text-xs sm:text-sm text-ink-muted">
            Çalışma Ortamında video izledikçe veya ders tamamladıkça günlük grafiğin ve ders dağılımın burada oluşur.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Daily Study Bar Chart */}
          <div className="lg:col-span-7 space-y-3 min-w-0">
            {/* Selected / Peak Day Readout */}
            {activePoint && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-ink-body">
                <span className="font-sans font-medium text-ink">
                  {activePoint.tooltipDate}
                  {activePoint.isToday ? ' (Bugün)' : ''}
                </span>
                <span>
                  {activePoint.minutes} dk · {activePoint.completedVideos} video
                </span>
              </div>
            )}

            {/* Chart Canvas */}
            <div className="flex gap-2 sm:gap-2.5 items-stretch">
              {/* Y-Axis Labels */}
              <div className="w-11 sm:w-12 shrink-0 flex flex-col justify-between text-right font-mono text-xs tabular-nums text-ink-muted pb-5">
                <span>{yAxisMax}dk</span>
                <span>{midAxis}dk</span>
                <span>0</span>
              </div>

              {/* Bars Grid */}
              <div className="flex-1 min-w-0 flex flex-col">
                <div
                  className={`relative h-36 border-b border-line-strong dark:border-line flex items-end ${
                    rangeDays === 30 ? 'gap-[2px] sm:gap-1' : 'gap-1 sm:gap-1.5'
                  }`}
                >
                  {/* Horizontal Reference Hairlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line"
                  />

                  {summary.days.map((day) => {
                    const pct =
                      day.minutes > 0
                        ? Math.max(6, Math.min(100, Math.round((day.minutes / yAxisMax) * 100)))
                        : 0;
                    const isSelected = activePoint?.date === day.date;

                    return (
                      <button
                        key={day.date}
                        type="button"
                        onMouseEnter={() => setSelectedDate(day.date)}
                        onFocus={() => setSelectedDate(day.date)}
                        onClick={() => setSelectedDate(day.date)}
                        aria-label={`${day.tooltipDate}: ${day.minutes} dakika, ${day.completedVideos} video`}
                        title={`${day.tooltipDate}: ${day.minutes} dk · ${day.completedVideos} video`}
                        className="group relative flex-1 h-full flex items-end justify-center focus:outline-none"
                      >
                        {day.minutes > 0 || day.completedVideos > 0 ? (
                          <span
                            style={{ height: `${day.minutes > 0 ? pct : 14}%` }}
                            className={`w-full rounded-t-sm transition-colors ${
                              day.isToday
                                ? 'bg-primary dark:bg-accent'
                                : isSelected
                                  ? 'bg-brand-sky dark:bg-primary-hover'
                                  : 'bg-primary/75 group-hover:bg-primary'
                            }`}
                          />
                        ) : (
                          <span
                            className={`w-full h-[2px] rounded-full transition-colors ${
                              day.isToday
                                ? 'bg-primary/50 dark:bg-accent/50'
                                : 'bg-line-strong/70 dark:bg-line'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* X-Axis Labels */}
                {rangeDays === 7 ? (
                  <div className="flex items-center gap-1 sm:gap-1.5 pt-1.5">
                    {summary.days.map((day) => (
                      <div
                        key={day.date}
                        className={`flex-1 min-w-0 truncate text-center font-mono text-xs tabular-nums whitespace-nowrap tracking-tight ${
                          day.isToday
                            ? 'font-semibold text-primary dark:text-accent'
                            : 'text-ink-muted'
                        }`}
                      >
                        {day.shortLabel}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between pt-1.5 font-mono text-xs tabular-nums text-ink-muted">
                    {[0, 7, 14, 21, summary.days.length - 1]
                      .filter((idx, pos, arr) => summary.days[idx] && arr.indexOf(idx) === pos)
                      .map((idx) => {
                        const day = summary.days[idx];
                        return (
                          <span
                            key={day.date}
                            className={`whitespace-nowrap ${
                              day.isToday
                                ? 'font-semibold text-primary dark:text-accent'
                                : ''
                            }`}
                          >
                            {day.shortLabel}
                          </span>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Course & Category Study Time Breakdown */}
          <div
            data-testid="study-breakdown-panel"
            className="lg:col-span-5 lg:border-l lg:border-line lg:pl-6 pt-5 lg:pt-0 border-t lg:border-t-0 border-line space-y-3.5 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <PieChart
                  className="h-3.5 w-3.5 text-primary dark:text-accent shrink-0"
                  aria-hidden="true"
                />
                <h3 className="text-xs sm:text-sm font-semibold text-ink truncate">
                  Süre Dağılımı
                </h3>
              </div>

              <div
                role="group"
                aria-label="Dağılım kırılımı"
                className="inline-flex items-center gap-0.5 rounded-lg bg-surface-tint p-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setBreakdownMode('category')}
                  aria-pressed={breakdownMode === 'category'}
                  data-testid="breakdown-mode-category"
                  className={`min-h-[26px] rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    breakdownMode === 'category'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Kategori
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownMode('course')}
                  aria-pressed={breakdownMode === 'course'}
                  data-testid="breakdown-mode-course"
                  className={`min-h-[26px] rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    breakdownMode === 'course'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Ders
                </button>
              </div>
            </div>

            {visibleBreakdownItems.length === 0 ? (
              <p className="text-xs text-ink-muted leading-relaxed py-2">
                Bu dönemde kategori veya ders bazlı dağılım verisi henüz oluşmadı.
              </p>
            ) : (
              <>
                {/* Stacked Proportional Bar */}
                <div
                  role="img"
                  aria-label={visibleBreakdownItems
                    .map((i) => `${i.label} yüzde ${i.percent}`)
                    .join(', ')}
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-tint dark:bg-page gap-[2px]"
                >
                  {visibleBreakdownItems.map((item) => {
                    const colorClass =
                      BREAKDOWN_BAR_COLORS[
                        item.colorIndex % BREAKDOWN_BAR_COLORS.length
                      ];
                    return (
                      <div
                        key={item.id}
                        style={{ width: `${Math.max(item.percent, 2)}%` }}
                        title={`${item.label}: ${formatDurationTurkish(item.minutes * 60)} (%${item.percent})`}
                        className={`h-full first:rounded-l-full last:rounded-r-full transition-all duration-300 ${colorClass}`}
                      />
                    );
                  })}
                </div>

                {/* Ranked Breakdown Rows */}
                <ul className="space-y-2.5" data-testid="study-breakdown-list">
                  {visibleBreakdownItems.map((item) => {
                    const colorClass =
                      BREAKDOWN_BAR_COLORS[
                        item.colorIndex % BREAKDOWN_BAR_COLORS.length
                      ];
                    const isClickable =
                      breakdownMode === 'course' &&
                      Boolean(item.courseId) &&
                      Boolean(onSelectCourseView);

                    const rowInner = (
                      <div className="space-y-1 w-full">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${colorClass}`}
                              aria-hidden="true"
                            />
                            <span className="font-medium text-ink truncate">
                              {item.label}
                            </span>
                            {item.subtitle && (
                              <span className="hidden sm:inline text-[11px] text-ink-muted truncate">
                                · {item.subtitle}
                              </span>
                            )}
                          </div>
                          <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums whitespace-nowrap">
                            <span className="text-[11px] text-ink-muted">
                              {formatDurationTurkish(item.minutes * 60)}
                            </span>
                            <span className="font-semibold text-ink w-8 text-right">
                              %{item.percent}
                            </span>
                          </div>
                        </div>
                        <div className="h-1 w-full rounded-full bg-surface-tint dark:bg-page overflow-hidden">
                          <div
                            style={{ width: `${Math.max(item.percent, 2)}%` }}
                            className={`h-full rounded-full transition-[width] duration-300 ${colorClass}`}
                          />
                        </div>
                      </div>
                    );

                    return (
                      <li key={item.id}>
                        {isClickable && item.courseId ? (
                          <button
                            type="button"
                            onClick={() => onSelectCourseView?.(item.courseId!, 'schedule')}
                            className="w-full rounded-md px-1 py-0.5 -mx-1 text-left hover:bg-surface-hover/65 transition-colors"
                          >
                            {rowInner}
                          </button>
                        ) : (
                          rowInner
                        )}
                      </li>
                    );
                  })}
                </ul>

                {/* Quiet Factual Balance Note */}
                {dominantNotice && (
                  <p
                    data-testid="study-breakdown-notice"
                    className="flex items-start gap-1.5 pt-1 text-[11px] leading-relaxed text-ink-muted"
                  >
                    <Scale className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary/80 dark:text-accent/80" aria-hidden="true" />
                    <span>{dominantNotice}</span>
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
