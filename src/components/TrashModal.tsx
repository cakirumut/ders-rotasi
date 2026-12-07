import { useEffect } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { formatCloudTimeTurkish } from '../utils/firestoreSyncHelpers';

interface TrashModalProps {
  open: boolean;
  trashedCourses: CoursePlaylist[];
  onClose: () => void;
  onRestoreCourse: (courseId: string) => void;
  onRequestPermanentDelete: (course: CoursePlaylist) => void;
  onRequestEmptyTrash: () => void;
}

export function TrashModal({
  open,
  trashedCourses,
  onClose,
  onRestoreCourse,
  onRequestPermanentDelete,
  onRequestEmptyTrash,
}: TrashModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 dark:bg-page/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trash-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-xl border border-line-strong dark:border-line bg-surface shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trash2 className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
            <div>
              <h2
                id="trash-modal-title"
                className="font-display text-base font-semibold text-ink"
              >
                Çöp Kutusu
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted">
                Silinen oynatma listelerini buradan geri yükleyebilir veya kalıcı olarak silebilirsin.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Çöp kutusunu kapat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {trashedCourses.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-ink">
                Çöp kutun boş.
              </p>
              <p className="text-xs sm:text-sm text-ink-muted">
                Sildiğin oynatma listeleri kalıcı silmeden önce burada güvenle bekler.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line overflow-hidden">
              {trashedCourses.map((course) => {
                const completedCount = course.videos.filter((v) => v.completed).length;
                return (
                  <li
                    key={course.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-surface hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink truncate">
                        {course.title}
                      </p>
                      <p className="text-xs text-ink-muted font-mono tabular-nums mt-0.5">
                        {completedCount}/{course.videos.length} video · Silindi:{' '}
                        {formatCloudTimeTurkish(course.deletedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => onRestoreCourse(course.id)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-brand-sky/40 bg-accent/30 dark:bg-surface-hover px-3 py-1.5 text-xs font-semibold text-primary hover:bg-accent/45 dark:hover:bg-line transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Geri Yükle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestPermanentDelete(course)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line-strong px-3 py-1.5 text-xs font-medium text-danger-ink hover:border-danger-line hover:bg-danger-soft transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Kalıcı Sil</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-line bg-surface-hover/55 dark:bg-page/45 shrink-0">
          {trashedCourses.length > 0 ? (
            <button
              type="button"
              onClick={onRequestEmptyTrash}
              className="inline-flex min-h-[36px] items-center px-2 text-xs font-semibold text-danger-ink hover:underline whitespace-nowrap"
            >
              Çöp Kutusunu Boşalt ({trashedCourses.length})
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-lg border border-line-strong bg-surface px-4 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}
