import React from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  RotateCcw,
  SkipForward,
  Timer,
} from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../../types/study';
import type { StudioSeekRequest } from '../../hooks/useStudioPlayback';
import { formatDurationClock, formatDurationTurkish } from '../../utils/playlistParser';
import { isVideoBookmarked } from '../../utils/videoBookmarks';
import {
  YouTubeSyncPlayer,
  type PlayerSyncStatus,
  type YouTubeSyncPlayerHandle,
} from '../YouTubeSyncPlayer';
import {
  StudioBookmarksPanel,
  type BookmarkComposerState,
  type EditingBookmarkState,
} from './StudioBookmarksPanel';

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;

const SYNC_STATUS_LABELS: Record<PlayerSyncStatus, string> = {
  loading: 'Oynatıcı hazırlanıyor',
  ready: 'Anlık senkronize · Hazır',
  playing: 'Anlık senkronize · Oynatılıyor',
  paused: 'Anlık senkronize · Duraklatıldı',
  ended: 'Video tamamlandı',
  error: 'Manuel ilerleme modu',
};

export interface StudioPomodoroStatus {
  phase: 'idle' | 'focus' | 'break';
  running: boolean;
  targetCourseId: string | null;
  targetVideoId: string | null;
}

interface StudioPlayerPaneProps {
  course: CoursePlaylist;
  video: VideoItem;
  nextVideo: VideoItem | null;
  theaterMode: boolean;
  hasYouTubePlayer: boolean;
  playerRef: React.RefObject<YouTubeSyncPlayerHandle | null>;
  isScrubbingRef: React.MutableRefObject<boolean>;
  initialResumeSeconds: number;
  activeSeekForVideo: StudioSeekRequest | null;
  watchedSec: number;
  displayDuration: number;
  effSec: number;
  syncStatus: PlayerSyncStatus;
  bookmarkComposer: BookmarkComposerState | null;
  editingBookmark: EditingBookmarkState | null;
  pomodoroStatus?: StudioPomodoroStatus;
  onLiveTime: (
    currentSec: number,
    durationSec: number,
    status: PlayerSyncStatus,
    ytVideoId?: string
  ) => void;
  onVideoEnded: (durationSec: number, ytVideoId?: string) => void;
  onPreviewScrubSeconds: (seconds: number) => void;
  onCommitSeek: (targetSeconds: number) => void;
  onStepWatched: (deltaSeconds: number) => void;
  onGoToNextVideo: () => void;
  onCompleteAndNext: () => void;
  onReplayCurrentVideo: () => void;
  onToggleComplete: (videoId: string) => void;
  onToggleBookmark: (videoId: string) => void;
  onOpenBookmarkComposer: () => void;
  onChangeComposer: React.Dispatch<React.SetStateAction<BookmarkComposerState | null>>;
  onChangeEditing: React.Dispatch<React.SetStateAction<EditingBookmarkState | null>>;
  onAddBookmark?: (videoId: string, timeSeconds: number, note: string) => void;
  onUpdateBookmarkNote?: (videoId: string, bookmarkId: string, note: string) => void;
  onDeleteBookmark?: (videoId: string, bookmarkId: string) => void;
  onJumpToBookmark: (seconds: number) => void;
  onUpdatePlaybackSpeed?: (speed: number) => void;
  onStartPomodoroForVideo?: (video: VideoItem) => void;
  onOpenPomodoro?: () => void;
}

export const StudioPlayerPane = React.memo(function StudioPlayerPane({
  course,
  video,
  nextVideo,
  theaterMode,
  hasYouTubePlayer,
  playerRef,
  isScrubbingRef,
  initialResumeSeconds,
  activeSeekForVideo,
  watchedSec,
  displayDuration,
  effSec,
  syncStatus,
  bookmarkComposer,
  editingBookmark,
  pomodoroStatus,
  onLiveTime,
  onVideoEnded,
  onPreviewScrubSeconds,
  onCommitSeek,
  onStepWatched,
  onGoToNextVideo,
  onCompleteAndNext,
  onReplayCurrentVideo,
  onToggleComplete,
  onToggleBookmark,
  onOpenBookmarkComposer,
  onChangeComposer,
  onChangeEditing,
  onAddBookmark,
  onUpdateBookmarkNote,
  onDeleteBookmark,
  onJumpToBookmark,
  onUpdatePlaybackSpeed,
  onStartPomodoroForVideo,
  onOpenPomodoro,
}: StudioPlayerPaneProps) {
  const pct = Math.min(100, Math.round((watchedSec / displayDuration) * 100));
  const videoBookmarks = video.bookmarks ?? [];
  const hasAnyBookmark = isVideoBookmarked(video);
  const playerColClass = theaterMode ? 'lg:col-span-12' : 'lg:col-span-7';

  return (
    <section
      className={`${playerColClass} rounded-xl border border-line bg-surface overflow-hidden`}
    >
      {hasYouTubePlayer && video.youtubeId ? (
        <div className="relative">
          <YouTubeSyncPlayer
            ref={playerRef}
            videoId={video.youtubeId}
            title={video.title}
            initialStartSeconds={initialResumeSeconds}
            seekRequest={activeSeekForVideo}
            playbackSpeed={course.plan.playbackSpeed}
            onLiveTime={onLiveTime}
            onVideoEnded={onVideoEnded}
          />
          {syncStatus === 'ended' && nextVideo && (
            <div
              data-testid="studio-ended-overlay"
              className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-[#061A1F]/92 p-6 text-center text-[#E6F3F1] backdrop-blur-xs"
            >
              <div className="inline-flex items-center gap-1.5 rounded-full bg-success/20 px-3 py-1 text-xs font-semibold text-[#7CE5B5]">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Video tamamlandı</span>
              </div>
              <div className="max-w-md space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-[#8EB0B4]">
                  Sıradaki Video
                </p>
                <p className="font-display text-base sm:text-lg font-semibold text-[#E6F3F1] line-clamp-2">
                  {nextVideo.title}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onGoToNextVideo}
                  data-testid="studio-ended-next-video-btn"
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#4CC3D1] hover:bg-[#6FD3DE] px-4 py-2 text-xs sm:text-sm font-semibold text-[#061A1F] transition-colors whitespace-nowrap"
                >
                  <span>Sıradaki Videoya Geç</span>
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onReplayCurrentVideo}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#2A5965] bg-[#0B2B33] hover:bg-[#143B45] px-3.5 py-2 text-xs font-medium text-[#E6F3F1] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tekrar İzle</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-6 sm:p-8 bg-[#0B2B33] dark:bg-[#061A1F] text-[#E6F3F1] space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-[#8EB0B4]">Etkileşimli Video İlerleme Takibi</p>
              <p className="font-display text-lg font-semibold text-[#E6F3F1]">{video.title}</p>
            </div>
            <span className="font-mono text-lg font-semibold tabular-nums text-[#7CC8EA] shrink-0">
              %{pct}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#C2DAD8]">
              <span>İzlenen: {formatDurationClock(watchedSec)}</span>
              <span>Toplam: {formatDurationClock(displayDuration)}</span>
            </div>
            <input
              type="range"
              aria-label="İzlenen video süresi"
              min={0}
              max={displayDuration}
              step={1}
              value={watchedSec}
              onChange={(e) => onCommitSeek(Number(e.target.value))}
              className="w-full accent-[#4CC3D1] cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={watchedSec <= 0}
              onClick={() => onStepWatched(-5 * 60)}
              className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
            >
              -5 dk geri
            </button>
            <button
              type="button"
              onClick={() => onStepWatched(5 * 60)}
              className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
            >
              +5 dk ilerle
            </button>
            <button
              type="button"
              onClick={() => onStepWatched(15 * 60)}
              className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
            >
              +15 dk ilerle
            </button>
            {watchedSec > 0 && !video.completed && (
              <button
                type="button"
                onClick={() => onCommitSeek(0)}
                className="min-h-[36px] rounded-lg border border-[#2A5965] px-3 py-1.5 text-xs text-[#C2DAD8] hover:text-[#E6F3F1] hover:border-[#4CC3D1] transition-colors whitespace-nowrap"
              >
                Sıfırla
              </button>
            )}
          </div>
        </div>
      )}

      {/* Action Bar & Live-Synced Progress Slider */}
      <div className="p-5 space-y-4">
        {!hasYouTubePlayer && onUpdatePlaybackSpeed && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-line">
            <span className="text-xs font-medium text-ink-muted">
              İzleme hızı ({course.plan.playbackSpeed}x · {formatDurationTurkish(effSec)})
            </span>
            <div
              role="group"
              aria-label="Oynatma hızı"
              className="flex flex-wrap items-center gap-1 rounded-md bg-surface-tint p-1"
            >
              {SPEED_OPTIONS.map((speed) => {
                const active = course.plan.playbackSpeed === speed;
                return (
                  <button
                    key={speed}
                    type="button"
                    onClick={() => onUpdatePlaybackSpeed(speed)}
                    aria-pressed={active}
                    className={`min-h-[30px] min-w-[34px] rounded-sm px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
                      active
                        ? 'bg-surface text-ink dark:text-accent font-semibold shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {speed}x
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasYouTubePlayer && (
          <div className="space-y-2.5 pb-4 border-b border-line">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {formatDurationClock(watchedSec)}
                </span>
                <span className="text-ink-muted" aria-hidden="true">
                  /
                </span>
                <span className="font-mono tabular-nums text-ink-muted">
                  {formatDurationClock(displayDuration)}
                </span>
                <span className="text-line-strong" aria-hidden="true">
                  ·
                </span>
                <span data-testid="player-sync-status" className="text-primary font-medium">
                  {SYNC_STATUS_LABELS[syncStatus]}
                </span>
              </div>
              <span className="font-mono font-semibold tabular-nums text-ink dark:text-accent">
                %{pct}
              </span>
            </div>

            <input
              type="range"
              aria-label="İzlenen video süresi"
              min={0}
              max={displayDuration}
              step={1}
              value={watchedSec}
              onPointerDown={(e) => {
                isScrubbingRef.current = true;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore unsupported pointer capture environments
                }
              }}
              onChange={(e) => {
                onPreviewScrubSeconds(Number(e.target.value));
              }}
              onPointerUp={(e) => {
                if (!isScrubbingRef.current) return;
                isScrubbingRef.current = false;
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore unsupported pointer capture environments
                }
                onCommitSeek(Number(e.currentTarget.value));
              }}
              onPointerCancel={(e) => {
                if (!isScrubbingRef.current) return;
                isScrubbingRef.current = false;
                onCommitSeek(Number(e.currentTarget.value));
              }}
              onLostPointerCapture={(e) => {
                if (!isScrubbingRef.current) return;
                isScrubbingRef.current = false;
                onCommitSeek(Number(e.currentTarget.value));
              }}
              onBlur={() => {
                isScrubbingRef.current = false;
              }}
              onKeyUp={(e) => {
                onCommitSeek(Number(e.currentTarget.value));
              }}
              className="w-full accent-primary cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onStepWatched(-15)}
                  className="min-h-[30px] min-w-[34px] rounded-md border border-line-strong px-2 py-1 font-mono text-xs tabular-nums text-ink-body hover:bg-surface-hover transition-colors"
                >
                  -15 sn
                </button>
                <button
                  type="button"
                  onClick={() => onStepWatched(15)}
                  className="min-h-[30px] min-w-[34px] rounded-md border border-line-strong px-2 py-1 font-mono text-xs tabular-nums text-ink-body hover:bg-surface-hover transition-colors"
                >
                  +15 sn
                </button>
              </div>

              {onUpdatePlaybackSpeed && (
                <div
                  role="group"
                  aria-label="Oynatma hızı"
                  className="flex flex-wrap items-center gap-1 rounded-md bg-surface-tint p-1"
                >
                  {SPEED_OPTIONS.map((speed) => {
                    const active = course.plan.playbackSpeed === speed;
                    return (
                      <button
                        key={speed}
                        type="button"
                        onClick={() => onUpdatePlaybackSpeed(speed)}
                        aria-pressed={active}
                        className={`min-h-[30px] min-w-[34px] rounded-sm px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
                          active
                            ? 'bg-surface text-ink dark:text-accent font-semibold shadow-xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {speed}x
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleComplete(video.id)}
              aria-pressed={video.completed}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                video.completed
                  ? 'bg-success text-white hover:bg-success-hover'
                  : 'bg-primary hover:bg-primary-hover text-on-primary'
              }`}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{video.completed ? 'Tamamlandı' : 'Videoyu Tamamla'}</span>
            </button>

            {nextVideo &&
              (video.completed ? (
                <button
                  type="button"
                  onClick={onGoToNextVideo}
                  title={nextVideo.title}
                  data-testid="studio-next-video-btn"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Sıradaki Videoya Geç</span>
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCompleteAndNext}
                  title={nextVideo.title}
                  data-testid="studio-complete-and-next-btn"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/30 dark:border-primary/40 bg-surface-tint px-3.5 py-2 text-xs font-semibold text-ink dark:text-accent hover:bg-accent/40 dark:hover:bg-line transition-colors whitespace-nowrap"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tamamla ve Sonraki</span>
                </button>
              ))}

            <button
              type="button"
              onClick={onOpenBookmarkComposer}
              aria-expanded={Boolean(bookmarkComposer)}
              data-testid="studio-bookmark-btn"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                hasAnyBookmark
                  ? 'border-warning-line bg-warning-soft text-warning-ink'
                  : 'border-line-strong bg-surface dark:bg-surface-hover text-ink-body hover:bg-surface-hover dark:hover:bg-line'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {videoBookmarks.length > 0 ? `İşaretle (${videoBookmarks.length})` : 'İşaretle'}
              </span>
            </button>

            {pomodoroStatus &&
            pomodoroStatus.phase !== 'idle' &&
            pomodoroStatus.targetCourseId === course.id &&
            pomodoroStatus.targetVideoId === video.id &&
            onOpenPomodoro ? (
              <button
                type="button"
                onClick={onOpenPomodoro}
                data-testid="studio-pomodoro-btn"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary dark:text-accent hover:bg-primary/15 transition-colors whitespace-nowrap"
              >
                <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {pomodoroStatus.phase === 'break'
                    ? 'Mola · Odak Sayacı'
                    : pomodoroStatus.running
                      ? 'Odak Aktif'
                      : 'Odak Duraklatıldı'}
                </span>
              </button>
            ) : (
              !video.completed &&
              onStartPomodoroForVideo && (
                <button
                  type="button"
                  onClick={() => onStartPomodoroForVideo(video)}
                  data-testid="studio-pomodoro-btn"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-2 text-xs font-medium text-ink-body hover:border-primary/40 hover:bg-surface-hover dark:hover:bg-line hover:text-ink transition-colors whitespace-nowrap"
                >
                  <Timer
                    className="h-3.5 w-3.5 shrink-0 text-primary dark:text-accent"
                    aria-hidden="true"
                  />
                  <span>Odak Başlat</span>
                </button>
              )
            )}
          </div>

          {video.youtubeId && (
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeId)}&t=${Math.floor(watchedSec)}s`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] items-center gap-1 px-2 py-1.5 text-xs font-medium text-ink-muted hover:text-primary transition-colors whitespace-nowrap"
            >
              <span>YouTube&apos;da aç</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        <StudioBookmarksPanel
          video={video}
          bookmarkComposer={bookmarkComposer}
          editingBookmark={editingBookmark}
          onChangeComposer={onChangeComposer}
          onChangeEditing={onChangeEditing}
          onAddBookmark={onAddBookmark}
          onUpdateBookmarkNote={onUpdateBookmarkNote}
          onDeleteBookmark={onDeleteBookmark}
          onToggleBookmark={onToggleBookmark}
          onJumpToBookmark={onJumpToBookmark}
        />
      </div>
    </section>
  );
});
