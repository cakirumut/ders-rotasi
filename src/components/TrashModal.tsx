import React, { useEffect } from 'react';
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1529]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trash-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E2E6B8] dark:border-[#243766] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trash2 className="h-4 w-4 text-[#5A6B91] dark:text-[#96A9CA] shrink-0" aria-hidden="true" />
            <div>
              <h2
                id="trash-modal-title"
                className="font-display text-base font-semibold text-[#162342] dark:text-[#FBFDD8]"
              >
                Çöp Kutusu
              </h2>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                Silinen oynatma listelerini buradan geri yükleyebilir veya kalıcı olarak silebilirsiniz.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Çöp kutusunu kapat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#5A6B91] dark:text-[#96A9CA] hover:bg-[#F4F6D2] hover:text-[#162342] dark:hover:bg-[#1A284C] dark:hover:text-[#FBFDD8] transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {trashedCourses.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-[#162342] dark:text-[#FBFDD8]">
                Çöp kutunuz boş.
              </p>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                Sildiğiniz oynatma listeleri kalıcı silmeden önce burada güvenle bekler.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E6B8] dark:divide-[#243766] rounded-lg border border-[#E2E6B8] dark:border-[#243766] overflow-hidden">
              {trashedCourses.map((course) => {
                const completedCount = course.videos.filter((v) => v.completed).length;
                return (
                  <li
                    key={course.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-[#131E3A] hover:bg-[#F9FAD8] dark:hover:bg-[#1A284C]/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#162342] dark:text-[#FBFDD8] truncate">
                        {course.title}
                      </p>
                      <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums mt-0.5">
                        {completedCount}/{course.videos.length} video · Silindi:{' '}
                        {formatCloudTimeTurkish(course.deletedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => onRestoreCourse(course.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#53A2C7]/40 dark:border-[#53A2C7]/40 bg-[#CFD661]/30 dark:bg-[#1A284C] px-3 py-1.5 text-xs font-semibold text-[#223668] dark:text-[#53A2C7] hover:bg-[#CFD661]/45 dark:hover:bg-[#223361] transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Geri Yükle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestPermanentDelete(course)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:border-red-300 hover:bg-red-50 dark:hover:border-red-900/70 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap"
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

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] shrink-0">
          {trashedCourses.length > 0 ? (
            <button
              type="button"
              onClick={onRequestEmptyTrash}
              className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
            >
              Çöp Kutusunu Boşalt ({trashedCourses.length})
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-4 py-1.5 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}
