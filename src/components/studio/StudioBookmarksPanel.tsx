import React, { useEffect, useRef } from 'react';
import { Bookmark, Pencil, Play, Trash2, X } from 'lucide-react';
import type { VideoItem } from '../../types/study';
import { formatDurationClock } from '../../utils/playlistParser';
import {
  MAX_BOOKMARK_NOTE_LENGTH,
  MAX_BOOKMARKS_PER_VIDEO,
  isVideoBookmarked,
} from '../../utils/videoBookmarks';

export interface BookmarkComposerState {
  videoId: string;
  timeSeconds: number;
  note: string;
}

export interface EditingBookmarkState {
  id: string;
  note: string;
}

interface StudioBookmarksPanelProps {
  video: VideoItem;
  bookmarkComposer: BookmarkComposerState | null;
  editingBookmark: EditingBookmarkState | null;
  onChangeComposer: React.Dispatch<React.SetStateAction<BookmarkComposerState | null>>;
  onChangeEditing: React.Dispatch<React.SetStateAction<EditingBookmarkState | null>>;
  onAddBookmark?: (videoId: string, timeSeconds: number, note: string) => void;
  onUpdateBookmarkNote?: (videoId: string, bookmarkId: string, note: string) => void;
  onDeleteBookmark?: (videoId: string, bookmarkId: string) => void;
  onToggleBookmark: (videoId: string) => void;
  onJumpToBookmark: (seconds: number) => void;
}

export const StudioBookmarksPanel = React.memo(function StudioBookmarksPanel({
  video,
  bookmarkComposer,
  editingBookmark,
  onChangeComposer,
  onChangeEditing,
  onAddBookmark,
  onUpdateBookmarkNote,
  onDeleteBookmark,
  onToggleBookmark,
  onJumpToBookmark,
}: StudioBookmarksPanelProps) {
  const bookmarkNoteInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (bookmarkComposer) {
      bookmarkNoteInputRef.current?.focus();
    }
  }, [bookmarkComposer?.videoId, bookmarkComposer?.timeSeconds]);

  const videoBookmarks = video.bookmarks ?? [];
  const hasAnyBookmark = isVideoBookmarked(video);

  const isAtBookmarkLimit =
    bookmarkComposer !== null &&
    videoBookmarks.length >= MAX_BOOKMARKS_PER_VIDEO &&
    !videoBookmarks.some((b) => b.timeSeconds === bookmarkComposer.timeSeconds);

  const handleSaveBookmarkComposer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookmarkComposer || !onAddBookmark || isAtBookmarkLimit) return;
    onAddBookmark(bookmarkComposer.videoId, bookmarkComposer.timeSeconds, bookmarkComposer.note);
    onChangeComposer(null);
  };

  const handleSaveBookmarkEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBookmark || !onUpdateBookmarkNote) return;
    onUpdateBookmarkNote(video.id, editingBookmark.id, editingBookmark.note);
    onChangeEditing(null);
  };

  return (
    <>
      {/* Inline Timestamp Bookmark Composer */}
      {bookmarkComposer && bookmarkComposer.videoId === video.id && (
        <form
          onSubmit={handleSaveBookmarkComposer}
          data-testid="bookmark-composer"
          className="rounded-lg border border-warning-line bg-warning-soft/50 dark:bg-surface-tint p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 rounded bg-warning-soft px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-warning-ink">
                <Bookmark className="h-3 w-3" aria-hidden="true" />
                {formatDurationClock(bookmarkComposer.timeSeconds)}
              </span>
              <span className="text-xs font-medium text-ink truncate">
                {videoBookmarks.some((b) => b.timeSeconds === bookmarkComposer.timeSeconds)
                  ? 'Bu anın açıklamasını güncelle'
                  : 'Bu an için açıklama ekle'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onChangeComposer(null)}
              aria-label="İşaret eklemeyi kapat"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {isAtBookmarkLimit ? (
            <p role="status" className="text-xs font-medium text-warning-ink">
              Bu videoda en fazla {MAX_BOOKMARKS_PER_VIDEO} an işaretlenebilir. Yeni bir an eklemek için mevcut işaretlerden birini kaldır.
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={bookmarkNoteInputRef}
                type="text"
                value={bookmarkComposer.note}
                maxLength={MAX_BOOKMARK_NOTE_LENGTH}
                onChange={(e) =>
                  onChangeComposer((prev) => (prev ? { ...prev, note: e.target.value } : prev))
                }
                placeholder="Açıklama yaz (isteğe bağlı, örn: Önemli formül)..."
                aria-label="İşaretli an açıklaması"
                className="min-h-[36px] flex-1 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="submit"
                  className="inline-flex min-h-[36px] items-center justify-center rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
                >
                  Kaydet
                </button>
                <button
                  type="button"
                  onClick={() => onChangeComposer(null)}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
                >
                  Vazgeç
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Saved Timestamped Bookmarks List */}
      {hasAnyBookmark && (
        <div
          data-testid="studio-bookmarks-list"
          className="rounded-lg border border-line bg-surface-hover/35 dark:bg-page/40 p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Bookmark className="h-3.5 w-3.5 text-warning-ink" aria-hidden="true" />
              <span>
                {videoBookmarks.length > 0
                  ? `İşaretli Anlar (${videoBookmarks.length})`
                  : 'Video İşaretli'}
              </span>
            </div>
          </div>

          {videoBookmarks.length > 0 ? (
            <ul className="divide-y divide-line">
              {videoBookmarks.map((bm) => {
                const isEditing = editingBookmark?.id === bm.id;
                return (
                  <li
                    key={bm.id}
                    className="py-2 first:pt-1 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                  >
                    {isEditing ? (
                      <form
                        onSubmit={handleSaveBookmarkEdit}
                        className="flex flex-1 flex-wrap sm:flex-nowrap items-center gap-2"
                      >
                        <span className="inline-flex items-center rounded bg-warning-soft px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-warning-ink shrink-0">
                          {formatDurationClock(bm.timeSeconds)}
                        </span>
                        <input
                          type="text"
                          autoFocus
                          value={editingBookmark.note}
                          maxLength={MAX_BOOKMARK_NOTE_LENGTH}
                          onChange={(e) =>
                            onChangeEditing({ id: bm.id, note: e.target.value })
                          }
                          placeholder="Açıklama yaz..."
                          aria-label="İşaretli an açıklamasını düzenle"
                          className="min-h-[32px] flex-1 min-w-[140px] rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs text-ink focus:border-primary focus:outline-none"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="submit"
                            className="min-h-[30px] rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                          >
                            Kaydet
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangeEditing(null)}
                            className="min-h-[30px] rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors"
                          >
                            İptal
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onJumpToBookmark(bm.timeSeconds)}
                            aria-label={`${formatDurationClock(bm.timeSeconds)} anından oynat`}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-warning-line bg-warning-soft px-2 py-1 font-mono text-xs font-semibold tabular-nums text-warning-ink hover:bg-warning-line/40 transition-colors shrink-0"
                          >
                            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                            <span>{formatDurationClock(bm.timeSeconds)}</span>
                          </button>
                          <span
                            className={`text-xs truncate ${
                              bm.note ? 'text-ink-body' : 'text-ink-muted italic'
                            }`}
                            title={bm.note || undefined}
                          >
                            {bm.note || 'Açıklama eklenmedi'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {onUpdateBookmarkNote && (
                            <button
                              type="button"
                              onClick={() => onChangeEditing({ id: bm.id, note: bm.note })}
                              aria-label={`${formatDurationClock(bm.timeSeconds)} açıklamasını düzenle`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {onDeleteBookmark && (
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(video.id, bm.id)}
                              aria-label={`${formatDurationClock(bm.timeSeconds)} işaretini kaldır`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-danger-ink hover:bg-danger-soft transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>İzlerken belirli bir anı zaman damgasıyla işaretleyebilirsin.</span>
              <button
                type="button"
                onClick={() => onToggleBookmark(video.id)}
                className="text-xs font-medium text-ink-body hover:text-danger-ink transition-colors"
              >
                İşareti Kaldır
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
});
