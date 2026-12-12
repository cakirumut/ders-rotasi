import React from 'react';
import { ListVideo } from 'lucide-react';
import type { CoursePlaylist, StudyGoalMode } from '../../types/study';
import { formatDurationTurkish } from '../../utils/playlistParser';
import { HeaderCourseSwitcher } from '../HeaderCourseSwitcher';

interface ScheduleFreeModePanelProps {
  course: CoursePlaylist;
  courses: CoursePlaylist[];
  remainingEffectiveSeconds: number;
  onSelectCourse: (courseId: string) => void;
  onOpenVideos: () => void;
  onSelectPlannedMode: (mode: Exclude<StudyGoalMode, 'free'>) => void;
}

export const ScheduleFreeModePanel = React.memo(function ScheduleFreeModePanel({
  course,
  courses,
  remainingEffectiveSeconds,
  onSelectCourse,
  onOpenVideos,
  onSelectPlannedMode,
}: ScheduleFreeModePanelProps) {
  const completedCount = course.videos.filter((v) => v.completed).length;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Çalışma Çizelgesi
          </h1>
          <HeaderCourseSwitcher
            courses={courses}
            activeCourse={course}
            onSelectCourse={onSelectCourse}
          />
        </div>
        <p className="text-sm text-ink-muted mt-1">
          Bu oynatma listesi şu anda Serbest Çalışma modunda takip ediliyor.
        </p>
      </div>

      <section
        data-testid="schedule-free-mode-panel"
        className="rounded-xl border border-line bg-surface p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <h2 className="font-display text-lg font-bold text-ink">
              Serbest Çalışma Modu Aktif
            </h2>
            <p className="text-sm text-ink-body leading-relaxed">
              Bu derste günlük çalışma takvimi, tahmini bitiş tarihi veya gecikme uyarısı uygulanmaz. İlerlemeni doğrudan video listesi üzerinden dilediğin tempoda takip edebilirsin.
            </p>
            <p className="font-mono text-xs tabular-nums text-ink-muted">
              {completedCount}/{course.videos.length} video tamamlandı · Kalan{' '}
              {formatDurationTurkish(remainingEffectiveSeconds)} ({course.plan.playbackSpeed}x)
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenVideos}
            className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ListVideo className="h-4 w-4" aria-hidden="true" />
            <span>Video Listesine Git</span>
          </button>
        </div>

        <div className="pt-5 border-t border-line flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-xs font-medium text-ink-muted">
            Takvimli programa çevir:
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectPlannedMode('days')}
              className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
            >
              Gün Sayısına Bağla
            </button>
            <button
              type="button"
              onClick={() => onSelectPlannedMode('date')}
              className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
            >
              Hedef Tarih Belirle
            </button>
            <button
              type="button"
              onClick={() => onSelectPlannedMode('minutes')}
              className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
            >
              Günlük Süre Seç
            </button>
          </div>
        </div>
      </section>
    </div>
  );
});
