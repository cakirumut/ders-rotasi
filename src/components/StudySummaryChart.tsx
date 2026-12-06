import React, { useMemo, useState } from 'react';
import { BarChart3, Flame } from 'lucide-react';
import { formatDurationTurkish } from '../utils/playlistParser';
import { getTodayIso } from '../utils/scheduler';
import { buildStudySummary, type DailyLogMap } from '../utils/studyStats';

interface StudySummaryChartProps {
  dailyLog: DailyLogMap;
}

export const StudySummaryChart = React.memo(function StudySummaryChart({
  dailyLog,
}: StudySummaryChartProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const todayIso = getTodayIso();
  const summary = useMemo(
    () => buildStudySummary(dailyLog, rangeDays, todayIso),
    [dailyLog, rangeDays, todayIso]
  );

  const activePoint = useMemo(() => {
    if (selectedDate) {
      const found = summary.days.find((d) => d.date === selectedDate);
      if (found) return found;
    }
    return summary.peakDay ?? summary.days[summary.days.length - 1] ?? null;
  }, [selectedDate, summary]);

  const yAxisMax = Math.max(30, Math.ceil(summary.maxMinutes / 15) * 15);
  const midAxis = Math.round(yAxisMax / 2);
  const hasAnyData = summary.totalMinutes > 0 || summary.totalCompletedVideos > 0;

  return (
    <section
      aria-labelledby="study-summary-heading"
      data-testid="study-summary-chart"
      className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-5 sm:p-6 space-y-5"
    >
      {/* Header + Segmented Range Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3
            className="h-4 w-4 text-[#324E90] dark:text-[#53A2C7] shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2
              id="study-summary-heading"
              className="font-display text-base font-bold text-[#162342] dark:text-[#FBFDD8]"
            >
              Çalışma Özeti
            </h2>
            <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
              {rangeDays === 7 ? 'Son 7 günlük' : 'Son 30 günlük'} çalışma süresi ve tamamlanan videolar
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {summary.streakDays > 0 && (
            <div className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#324E90] dark:text-[#CFD661]">
              <Flame className="h-3.5 w-3.5 text-amber-600 dark:text-[#CFD661]" aria-hidden="true" />
              <span>{summary.streakDays} gün seri</span>
            </div>
          )}

          <div
            role="group"
            aria-label="Özet zaman aralığı"
            className="inline-flex items-center gap-0.5 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-0.5"
          >
            <button
              type="button"
              onClick={() => {
                setRangeDays(7);
                setSelectedDate(null);
              }}
              aria-pressed={rangeDays === 7}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                rangeDays === 7
                  ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                  : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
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
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                rangeDays === 30
                  ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                  : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
              }`}
            >
              Aylık
            </button>
          </div>
        </div>
      </div>

      {/* Compact Tabular KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 pb-4 border-b border-[#E2E6B8] dark:border-[#243766]">
        <div className="space-y-0.5">
          <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            Toplam Süre
          </span>
          <span
            data-testid="summary-total-minutes"
            className="block font-mono text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]"
          >
            {summary.totalMinutes > 0 ? formatDurationTurkish(summary.totalMinutes * 60) : '0 dk'}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            Tamamlanan
          </span>
          <span
            data-testid="summary-total-videos"
            className="block font-mono text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]"
          >
            {summary.totalCompletedVideos} video
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            Günlük Ortalama
          </span>
          <span className="block font-mono text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
            {summary.avgMinutesPerDay} dk/gün
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            Aktif Çalışma Günü
          </span>
          <span className="block font-mono text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
            {summary.activeDays}/{rangeDays} gün
          </span>
        </div>
      </div>

      {/* Interactive Bar Chart */}
      {!hasAnyData ? (
        <div className="rounded-lg border border-dashed border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8]/60 dark:bg-[#0F1830] px-4 py-8 text-center space-y-1">
          <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
            Bu dönem için henüz çalışma kaydı yok
          </p>
          <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
            Çalışma Ortamında video izledikçe veya ders tamamladıkça günlük grafiğiniz burada oluşur.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Selected / Peak Day Readout */}
          {activePoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#3B4C75] dark:text-[#CBD5EB]">
              <span className="font-sans font-medium text-[#162342] dark:text-[#FBFDD8]">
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
            <div className="w-8 sm:w-9 shrink-0 flex flex-col justify-between text-right font-mono text-[10px] tabular-nums text-[#5A6B91] dark:text-[#96A9CA] pb-5">
              <span>{yAxisMax}dk</span>
              <span>{midAxis}dk</span>
              <span>0</span>
            </div>

            {/* Bars Grid */}
            <div className="flex-1 min-w-0 flex flex-col">
              <div
                className={`relative h-36 border-b border-[#DCE0AC] dark:border-[#243766] flex items-end ${
                  rangeDays === 30 ? 'gap-[2px] sm:gap-1' : 'gap-1 sm:gap-1.5'
                }`}
              >
                {/* Horizontal Reference Hairlines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[#E2E6B8] dark:border-[#243766]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#E2E6B8] dark:border-[#243766]"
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
                      {day.minutes > 0 ? (
                        <span
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-sm transition-colors ${
                            day.isToday
                              ? 'bg-[#324E90] dark:bg-[#CFD661]'
                              : isSelected
                                ? 'bg-[#53A2C7] dark:bg-[#66B2D5]'
                                : 'bg-[#324E90]/75 group-hover:bg-[#324E90] dark:bg-[#53A2C7]/75 dark:group-hover:bg-[#53A2C7]'
                          }`}
                        />
                      ) : (
                        <span
                          className={`w-full h-[2px] rounded-full transition-colors ${
                            day.isToday
                              ? 'bg-[#324E90]/50 dark:bg-[#CFD661]/50'
                              : 'bg-[#DCE0AC]/70 dark:bg-[#243766]'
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
                      className={`flex-1 text-center font-mono text-[9px] sm:text-[10px] tabular-nums whitespace-nowrap tracking-tight ${
                        day.isToday
                          ? 'font-semibold text-[#324E90] dark:text-[#CFD661]'
                          : 'text-[#5A6B91] dark:text-[#96A9CA]'
                      }`}
                    >
                      {day.shortLabel}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between pt-1.5 font-mono text-[10px] tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                  {[0, 7, 14, 21, summary.days.length - 1]
                    .filter((idx, pos, arr) => summary.days[idx] && arr.indexOf(idx) === pos)
                    .map((idx) => {
                      const day = summary.days[idx];
                      return (
                        <span
                          key={day.date}
                          className={`whitespace-nowrap ${
                            day.isToday
                              ? 'font-semibold text-[#324E90] dark:text-[#CFD661]'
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
      )}
    </section>
  );
});
