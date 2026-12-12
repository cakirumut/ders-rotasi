import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { buildCourseTitleCleanupPreview } from '../utils/courseTitleCleanup';

interface CleanTitlesModalProps {
  open: boolean;
  courses: CoursePlaylist[];
  scopedCourseId: string | null;
  onClose: () => void;
  onApply: (courseIds: string[]) => void;
}

const DEFAULT_VISIBLE_CHANGES_PER_COURSE = 6;

export function CleanTitlesModal({
  open,
  courses,
  scopedCourseId,
  onClose,
  onApply,
}: CleanTitlesModalProps) {
  const targetCourseIds = useMemo(
    () => (scopedCourseId ? [scopedCourseId] : undefined),
    [scopedCourseId]
  );

  const preview = useMemo(
    () => (open ? buildCourseTitleCleanupPreview(courses, targetCourseIds) : null),
    [open, courses, targetCourseIds]
  );

  const scopedCourse = useMemo(
    () => (scopedCourseId ? courses.find((c) => c.id === scopedCourseId) ?? null : null),
    [courses, scopedCourseId]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedCourseIds, setExpandedCourseIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open || !preview) return;
    setSelectedIds(preview.plans.map((p) => p.courseId));
    setExpandedCourseIds({});
  }, [open, preview]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || !preview) return null;

  const selectedSet = new Set(selectedIds);
  const selectedVideoCount = preview.plans.reduce(
    (sum, plan) => sum + (selectedSet.has(plan.courseId) ? plan.changes.length : 0),
    0
  );
  const isMultiCourse = preview.plans.length > 1;
  const allSelected = preview.plans.length > 0 && selectedIds.length === preview.plans.length;

  const toggleCourse = (courseId: string) => {
    setSelectedIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  };

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(preview.plans.map((p) => p.courseId));
    }
  };

  const handleConfirm = () => {
    if (selectedIds.length === 0 || selectedVideoCount === 0) return;
    onApply(selectedIds);
    onClose();
  };

  return (
    <div
      data-testid="clean-titles-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clean-titles-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 dark:bg-page/60 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-line-strong dark:border-line bg-surface shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-line shrink-0">
          <div className="min-w-0">
            <h2
              id="clean-titles-modal-title"
              className="font-display text-lg font-bold text-ink flex items-center gap-2"
            >
              <Sparkles className="h-4.5 w-4.5 text-primary shrink-0" aria-hidden="true" />
              <span>Konu Başlıklarını Temizle</span>
            </h2>
            {scopedCourse && (
              <p className="text-xs text-ink-muted truncate mt-0.5">{scopedCourse.title}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Pencereyi kapat"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Safety guarantee strip */}
          <div className="flex items-start gap-2.5 rounded-lg border border-success-line bg-success-soft px-4 py-3 text-xs text-success-ink">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">İstatistikler ve ilerlemeler tamamen korunur</p>
              <p className="opacity-90">
                İzlenme süreleri, tamamlanma tarihleri, günlük çalışma kayıtları, notlar, yer imleri ve çizelge planın değişmez; yalnızca video başlıkları sadeleştirilir.
              </p>
            </div>
          </div>

          {preview.totalChangedVideos === 0 ? (
            <div className="rounded-xl border border-line bg-surface-hover/45 px-6 py-10 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-success-ink mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink">
                {scopedCourse
                  ? 'Bu listedeki başlıklar zaten temiz'
                  : 'Tüm oynatma listelerindeki başlıklar zaten temiz'}
              </p>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                Sıra numarası, gün etiketi veya tekrar eden kanal/kurs eki içeren video başlığı bulunamadı.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>
                  <strong className="font-semibold text-ink">{preview.affectedCoursesCount}</strong>{' '}
                  listede{' '}
                  <strong className="font-semibold text-ink">{preview.totalChangedVideos}</strong>{' '}
                  video başlığı sadeleştirilebilir
                </span>
                {isMultiCourse && (
                  <button
                    type="button"
                    onClick={handleToggleAll}
                    className="font-medium text-primary hover:underline"
                  >
                    {allSelected ? 'Seçimi Kaldır' : 'Tümünü Seç'}
                  </button>
                )}
              </div>

              <div className="space-y-3" data-testid="clean-titles-preview-list">
                {preview.plans.map((plan) => {
                  const isChecked = selectedSet.has(plan.courseId);
                  const isExpanded = Boolean(expandedCourseIds[plan.courseId]);
                  const visibleChanges = isExpanded
                    ? plan.changes
                    : plan.changes.slice(0, DEFAULT_VISIBLE_CHANGES_PER_COURSE);
                  const hiddenCount = plan.changes.length - visibleChanges.length;

                  return (
                    <div
                      key={plan.courseId}
                      data-testid={`clean-titles-course-${plan.courseId}`}
                      className={`rounded-lg border transition-colors ${
                        isChecked
                          ? 'border-line-strong bg-surface'
                          : 'border-line bg-surface-hover/35 opacity-65'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
                        {isMultiCourse ? (
                          <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCourse(plan.courseId)}
                              className="h-4 w-4 rounded border-line-strong text-primary accent-primary shrink-0"
                            />
                            <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                              {plan.courseTitle}
                            </span>
                          </label>
                        ) : (
                          <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {plan.courseTitle}
                          </span>
                        )}
                        <span className="font-mono text-xs tabular-nums text-ink-muted shrink-0">
                          {plan.changes.length} video
                        </span>
                      </div>

                      <ul className="divide-y divide-line/60 px-4 py-1.5">
                        {visibleChanges.map((change) => (
                          <li
                            key={change.videoId}
                            className="py-2 text-xs flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2"
                          >
                            <span className="line-through text-ink-muted sm:max-w-[46%] truncate">
                              {change.before}
                            </span>
                            <span
                              aria-hidden="true"
                              className="hidden sm:inline text-ink-muted shrink-0"
                            >
                              →
                            </span>
                            <span className="font-semibold text-ink sm:flex-1">
                              {change.after}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {hiddenCount > 0 && (
                        <div className="px-4 py-2 border-t border-line/60">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCourseIds((prev) => ({
                                ...prev,
                                [plan.courseId]: true,
                              }))
                            }
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            +{hiddenCount} video başlığını daha göster
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-line bg-surface-hover/55 dark:bg-page/45 shrink-0">
          <span className="text-xs text-ink-muted font-mono tabular-nums">
            {preview.totalChangedVideos > 0
              ? `Seçili: ${selectedVideoCount} video`
              : 'Değişiklik gerekmiyor'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              {preview.totalChangedVideos > 0 ? 'Vazgeç' : 'Kapat'}
            </button>
            {preview.totalChangedVideos > 0 && (
              <button
                type="button"
                disabled={selectedVideoCount === 0}
                onClick={handleConfirm}
                data-testid="clean-titles-confirm-btn"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs font-semibold disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Başlıkları Temizle ({selectedVideoCount})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
