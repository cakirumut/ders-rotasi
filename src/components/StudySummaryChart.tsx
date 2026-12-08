import React, { useMemo, useState } from 'react';
import { BarChart3, Flame, RefreshCw } from 'lucide-react';
import { formatDurationTurkish } from '../utils/playlistParser';
import { useTodayIso } from '../hooks/useTodayIso';
import { buildStudySummary, type DailyLogMap } from '../utils/studyStats';

interface StudySummaryChartProps {
  dailyLog: DailyLogMap;
  onRebuildSummary?: () => void;
  rebuildingSummary?: boolean;
}

export const StudySummaryChart = React.memo(function StudySummaryChart({
  dailyLog,
  onRebuildSummary,
  rebuildingSummary = false,
}: StudySummaryChartProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const todayIso = useTodayIso();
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
              {rangeDays === 7 ? 'Son 7 günlük' : 'Son 30 günlük'} çalışma süresi ve tamamlanan videolar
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

      {/* Interactive Bar Chart */}
      {!hasAnyData ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface-hover/40 dark:bg-page/45 px-4 py-8 text-center space-y-1">
          <p className="text-xs sm:text-sm font-semibold text-ink">
            Bu dönem için henüz çalışma kaydı yok
          </p>
          <p className="text-xs sm:text-sm text-ink-muted">
            Çalışma Ortamında video izledikçe veya ders tamamladıkça günlük grafiğin burada oluşur.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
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
      )}
    </section>
  );
});
