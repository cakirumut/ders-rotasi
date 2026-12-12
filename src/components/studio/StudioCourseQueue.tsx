import React, { useMemo } from 'react';
import { Bookmark, CalendarDays, Check, Search } from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../../types/study';
import { formatDurationClock } from '../../utils/playlistParser';
import type { StudioVideoScheduleInfo } from '../../utils/studioSchedule';
import { getPrimaryBookmarkSeconds, isVideoBookmarked } from '../../utils/videoBookmarks';

export type StudioQueueFilter = 'all' | 'remaining' | 'bookmarked';

interface StudioCourseQueueProps {
  course: CoursePlaylist;
  activeVideoId: string;
  theaterMode: boolean;
  queueFilter: StudioQueueFilter;
  queueSearch: string;
  completedTotalCount: number;
  remainingTotalCount: number;
  bookmarkedTotalCount: number;
  videoScheduleMap: Map<string, StudioVideoScheduleInfo>;
  onChangeQueueFilter: (filter: StudioQueueFilter) => void;
  onChangeQueueSearch: (query: string) => void;
  onSelectQueueVideo: (video: VideoItem) => void;
}

export const StudioCourseQueue = React.memo(function StudioCourseQueue({
  course,
  activeVideoId,
  theaterMode,
  queueFilter,
  queueSearch,
  completedTotalCount,
  remainingTotalCount,
  bookmarkedTotalCount,
  videoScheduleMap,
  onChangeQueueFilter,
  onChangeQueueSearch,
  onSelectQueueVideo,
}: StudioCourseQueueProps) {
  const filteredQueueVideos = useMemo(() => {
    const query = queueSearch.trim().toLocaleLowerCase('tr-TR');
    return course.videos
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (queueFilter === 'remaining' && item.completed) return false;
        if (queueFilter === 'bookmarked' && !isVideoBookmarked(item)) return false;
        if (query && !item.title.toLocaleLowerCase('tr-TR').includes(query)) return false;
        return true;
      });
  }, [course.videos, queueFilter, queueSearch]);

  const queueColClass = theaterMode ? 'lg:col-span-12' : 'lg:col-span-5';

  return (
    <section
      aria-label="Ders akışı"
      className={`${queueColClass} rounded-xl border border-line bg-surface overflow-hidden`}
    >
      <div className="flex flex-col gap-3 px-5 py-3.5 border-b border-line">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-ink">Ders Akışı</h2>
          <span className="font-mono text-xs tabular-nums text-ink-muted">
            {completedTotalCount} / {course.videos.length} tamamlandı
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {course.videos.length > 6 && (
            <div className="relative flex-1 min-w-[160px]">
              <Search
                className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={queueSearch}
                onChange={(e) => onChangeQueueSearch(e.target.value)}
                placeholder="Derste ara..."
                aria-label="Ders akışında ara"
                className="min-h-[36px] w-full rounded-md border border-line-strong bg-surface-hover/55 dark:bg-surface-hover pl-8 pr-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1 rounded-md bg-surface-tint p-1 text-xs">
            <button
              type="button"
              onClick={() => onChangeQueueFilter('all')}
              aria-pressed={queueFilter === 'all'}
              className={`min-h-[30px] rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                queueFilter === 'all'
                  ? 'bg-surface text-ink font-semibold shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Tümü ({course.videos.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeQueueFilter('remaining')}
              aria-pressed={queueFilter === 'remaining'}
              className={`min-h-[30px] rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                queueFilter === 'remaining'
                  ? 'bg-surface text-ink font-semibold shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Kalan ({remainingTotalCount})
            </button>
            <button
              type="button"
              onClick={() => onChangeQueueFilter('bookmarked')}
              aria-pressed={queueFilter === 'bookmarked'}
              className={`min-h-[30px] rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                queueFilter === 'bookmarked'
                  ? 'bg-surface text-ink font-semibold shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              İşaretli ({bookmarkedTotalCount})
            </button>
          </div>
        </div>
      </div>

      {filteredQueueVideos.length === 0 ? (
        <p className="px-5 py-8 text-center text-xs sm:text-sm text-ink-muted">
          Seçili filtreyle eşleşen ders videosu bulunamadı.
        </p>
      ) : (
        <ul
          className={`divide-y divide-line overflow-y-auto ${
            theaterMode ? 'max-h-72' : 'max-h-[460px]'
          }`}
        >
          {filteredQueueVideos.map(({ item, idx }) => {
            const isCurrent = item.id === activeVideoId;
            const partialPct =
              !item.completed && item.watchedSeconds > 5
                ? Math.min(99, Math.round((item.watchedSeconds / item.durationSeconds) * 100))
                : 0;
            const primaryBookmarkSec = getPrimaryBookmarkSeconds(item);
            const bookmarkCount = item.bookmarks?.length ?? 0;
            const scheduledInfo = videoScheduleMap.get(item.id) ?? null;

            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectQueueVideo(item)}
                  aria-current={isCurrent ? 'true' : undefined}
                  className={`flex min-h-[42px] w-full items-center justify-between gap-3 px-5 py-2 text-left text-xs transition-colors ${
                    isCurrent
                      ? 'bg-accent/30 dark:bg-surface-hover text-ink dark:text-accent font-semibold'
                      : 'text-ink-body hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {item.completed ? (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-success-soft text-success-ink">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                    ) : (
                      <span className="font-mono text-xs tabular-nums text-ink-muted w-6 text-center shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block truncate ${
                          item.completed && !isCurrent
                            ? 'line-through text-ink-muted dark:text-ink-muted/70'
                            : ''
                        }`}
                      >
                        {item.title}
                      </span>
                      {scheduledInfo && (
                        <span
                          data-testid={`studio-queue-date-${item.id}`}
                          title={scheduledInfo.tooltip}
                          className={`mt-0.5 inline-flex max-w-full items-center gap-1 text-[11px] font-normal tabular-nums ${
                            scheduledInfo.tone === 'today'
                              ? 'text-primary dark:text-accent font-medium'
                              : scheduledInfo.tone === 'overdue'
                                ? 'text-warning-ink font-medium'
                                : 'text-ink-muted'
                          }`}
                        >
                          <CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{scheduledInfo.label}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {typeof primaryBookmarkSec === 'number' ? (
                      <span
                        className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-warning-ink"
                        title={
                          bookmarkCount > 1
                            ? `${bookmarkCount} işaretli an (ilki ${formatDurationClock(primaryBookmarkSec)})`
                            : `${formatDurationClock(primaryBookmarkSec)} anı işaretli`
                        }
                      >
                        <Bookmark className="h-3 w-3" aria-hidden="true" />
                        <span>{formatDurationClock(primaryBookmarkSec)}</span>
                        {bookmarkCount > 1 && <span>+{bookmarkCount - 1}</span>}
                      </span>
                    ) : (
                      item.bookmarked && (
                        <Bookmark
                          className="h-3.5 w-3.5 text-warning-ink"
                          aria-label="İşaretli"
                        />
                      )
                    )}
                    {partialPct > 0 && (
                      <span className="font-mono text-xs tabular-nums text-primary">
                        %{partialPct}
                      </span>
                    )}
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {formatDurationClock(item.durationSeconds)}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});
