import React, { useCallback, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, VideoItem } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import { getEffectiveVideoSeconds, getTodayIso } from '../utils/scheduler';
import {
  buildStudioVideoScheduleMap,
  type StudioVideoScheduleInfo,
} from '../utils/studioSchedule';
import { getPrimaryBookmarkSeconds, isVideoBookmarked } from '../utils/videoBookmarks';
import type { PlayerSyncStatus } from './YouTubeSyncPlayer';
import {
  useStudioPlayback,
  type StudioPendingFlush,
  type StudioSeekRequest,
} from '../hooks/useStudioPlayback';
import type {
  BookmarkComposerState,
  EditingBookmarkState,
} from './studio/StudioBookmarksPanel';
import { HeaderCourseSwitcher } from './HeaderCourseSwitcher';
import { StudioPlayerPane, type StudioPomodoroStatus } from './studio/StudioPlayerPane';
import { StudioCourseQueue, type StudioQueueFilter } from './studio/StudioCourseQueue';

export type { StudioPendingFlush, StudioSeekRequest };

interface StudioViewProps {
  course: CoursePlaylist;
  courses: CoursePlaylist[];
  schedule?: ScheduledDay[];
  todayIso?: string;
  activeVideoId: string | null;
  seekRequest?: StudioSeekRequest | null;
  onSelectCourse: (courseId: string) => void;
  onSelectVideo: (videoId: string) => void;
  onToggleComplete: (videoId: string) => void;
  onToggleBookmark: (videoId: string) => void;
  onAddBookmark?: (videoId: string, timeSeconds: number, note: string) => void;
  onUpdateBookmarkNote?: (videoId: string, bookmarkId: string, note: string) => void;
  onDeleteBookmark?: (videoId: string, bookmarkId: string) => void;
  onUpdateWatchedSeconds: (
    videoId: string,
    watchedSeconds: number,
    actualDurationSeconds?: number
  ) => void;
  onLogStudyMinutes: (minutes: number) => void;
  onUpdatePlaybackSpeed?: (speed: number) => void;
  onPlaybackStatusChange?: (
    courseId: string,
    videoId: string,
    status: PlayerSyncStatus | 'inactive'
  ) => void;
  onRegisterLeaveFlush?: (fn: (() => StudioPendingFlush | null) | null) => void;
  pomodoroStatus?: StudioPomodoroStatus;
  onStartPomodoroForVideo?: (video: VideoItem) => void;
  onOpenPomodoro?: () => void;
}

export const StudioView = React.memo(function StudioView({
  course,
  courses,
  schedule = [],
  todayIso,
  activeVideoId,
  seekRequest,
  onSelectCourse,
  onSelectVideo,
  onToggleComplete,
  onToggleBookmark,
  onAddBookmark,
  onUpdateBookmarkNote,
  onDeleteBookmark,
  onUpdateWatchedSeconds,
  onLogStudyMinutes,
  onUpdatePlaybackSpeed,
  onPlaybackStatusChange,
  onRegisterLeaveFlush,
  pomodoroStatus,
  onStartPomodoroForVideo,
  onOpenPomodoro,
}: StudioViewProps) {
  const resolvedVideoId = useMemo(() => {
    if (activeVideoId && course.videos.some((v) => v.id === activeVideoId)) {
      return activeVideoId;
    }
    if (
      course.lastWatchedVideoId &&
      course.videos.some((v) => v.id === course.lastWatchedVideoId)
    ) {
      return course.lastWatchedVideoId;
    }
    const inProgress = course.videos.find((v) => !v.completed && v.watchedSeconds > 0);
    if (inProgress) return inProgress.id;
    const firstPending = course.videos.find((v) => !v.completed);
    if (firstPending) return firstPending.id;
    return course.videos[0]?.id ?? null;
  }, [activeVideoId, course.lastWatchedVideoId, course.videos]);

  const activeIndex = Math.max(
    0,
    course.videos.findIndex((v) => v.id === resolvedVideoId)
  );
  const video = course.videos[activeIndex] ?? course.videos[0] ?? null;

  const [theaterMode, setTheaterMode] = useState(false);
  const [queueFilter, setQueueFilter] = useState<StudioQueueFilter>('all');
  const [queueSearch, setQueueSearch] = useState('');
  const [bookmarkComposer, setBookmarkComposer] = useState<BookmarkComposerState | null>(null);
  const [editingBookmark, setEditingBookmark] = useState<EditingBookmarkState | null>(null);

  const handleVideoChanged = useCallback(() => {
    setBookmarkComposer(null);
    setEditingBookmark(null);
  }, []);

  const playback = useStudioPlayback({
    course,
    video,
    seekRequest,
    onUpdateWatchedSeconds,
    onLogStudyMinutes,
    onPlaybackStatusChange,
    onRegisterLeaveFlush,
    onVideoChanged: handleVideoChanged,
  });

  const completedTotalCount = useMemo(
    () => course.videos.filter((v) => v.completed).length,
    [course.videos]
  );
  const remainingTotalCount = course.videos.length - completedTotalCount;
  const bookmarkedTotalCount = useMemo(
    () => course.videos.filter((v) => isVideoBookmarked(v)).length,
    [course.videos]
  );

  const effectiveTodayIso = todayIso ?? getTodayIso();
  const videoScheduleMap = useMemo(() => {
    if (course.plan.goalMode === 'free' || schedule.length === 0) {
      return new Map<string, StudioVideoScheduleInfo>();
    }
    const completedIds = new Set(course.videos.filter((v) => v.completed).map((v) => v.id));
    return buildStudioVideoScheduleMap(schedule, effectiveTodayIso, completedIds);
  }, [course.plan.goalMode, course.videos, schedule, effectiveTodayIso]);

  if (!video) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Çalışma Ortamı
          </h1>
          <HeaderCourseSwitcher
            courses={courses}
            activeCourse={course}
            onSelectCourse={onSelectCourse}
          />
        </div>
        <div className="rounded-xl border border-line bg-surface p-12 text-center">
          <p className="text-sm text-ink-body">
            Çalışmak için oynatma listende en az bir video bulunmalıdır.
          </p>
        </div>
      </div>
    );
  }

  const effSec = getEffectiveVideoSeconds(playback.displayDuration, course.plan);
  const prevVideo = activeIndex > 0 ? course.videos[activeIndex - 1] : null;
  const nextVideo = activeIndex < course.videos.length - 1 ? course.videos[activeIndex + 1] : null;

  const handleGoToNextVideo = () => {
    if (!nextVideo) return;
    playback.clearLocalSeekRequest();
    onSelectVideo(nextVideo.id);
  };

  const handleCompleteAndNext = () => {
    if (!video.completed) {
      onToggleComplete(video.id);
    }
    handleGoToNextVideo();
  };

  const handleOpenBookmarkComposer = () => {
    if (!onAddBookmark) {
      onToggleBookmark(video.id);
      return;
    }
    const capturedSec = playback.getCapturedPlaybackSeconds();
    const existingAtSec = (video.bookmarks ?? []).find((b) => b.timeSeconds === capturedSec);

    setEditingBookmark(null);
    setBookmarkComposer({
      videoId: video.id,
      timeSeconds: capturedSec,
      note: existingAtSec?.note ?? '',
    });
  };

  const handleSelectQueueVideo = (item: VideoItem) => {
    if (queueFilter === 'bookmarked') {
      const startSec = getPrimaryBookmarkSeconds(item);
      if (typeof startSec === 'number') {
        if (item.id === video.id) {
          playback.setImmediateLiveSeconds(startSec);
        }
        playback.triggerLocalSeek(item.id, startSec, true);
      } else {
        playback.clearLocalSeekRequest();
      }
    } else {
      playback.clearLocalSeekRequest();
    }
    onSelectVideo(item.id);
  };

  const initialResumeSeconds = playback.activeSeekForVideo
    ? playback.activeSeekForVideo.seconds
    : !video.completed &&
        video.watchedSeconds >= 1 &&
        video.watchedSeconds < video.durationSeconds - 3
      ? video.watchedSeconds
      : 0;

  return (
    <div className="space-y-6">
      {/* Studio Top Strip: View Title + Course Switcher, Lesson Info & Controls */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="font-display text-2xl font-bold tracking-tight text-ink">
              Çalışma Ortamı
            </span>
            <HeaderCourseSwitcher
              courses={courses}
              activeCourse={course}
              onSelectCourse={onSelectCourse}
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted font-mono tabular-nums">
              <span>
                Video {activeIndex + 1} / {course.videos.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>Süre {formatDurationClock(playback.displayDuration)}</span>
              {course.plan.playbackSpeed !== 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {course.plan.playbackSpeed}x: {formatDurationTurkish(effSec)}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Liste: {completedTotalCount}/{course.videos.length} bitti
              </span>
            </div>
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-ink mt-1 truncate">
              {video.title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheaterMode((m) => !m)}
            aria-pressed={theaterMode}
            title={theaterMode ? 'Standart görünüme geç' : 'Geniş görünüme geç'}
            className="hidden lg:inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            {theaterMode ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Standart</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Geniş Mod</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!prevVideo}
            onClick={() => {
              if (!prevVideo) return;
              playback.clearLocalSeekRequest();
              onSelectVideo(prevVideo.id);
            }}
            aria-label="Önceki video"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Önceki</span>
          </button>
          <button
            type="button"
            disabled={!nextVideo}
            onClick={() => {
              if (!nextVideo) return;
              playback.clearLocalSeekRequest();
              onSelectVideo(nextVideo.id);
            }}
            aria-label="Sonraki video"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <span>Sonraki</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <StudioPlayerPane
          course={course}
          video={video}
          nextVideo={nextVideo}
          theaterMode={theaterMode}
          hasYouTubePlayer={playback.hasYouTubePlayer}
          playerRef={playback.playerRef}
          isScrubbingRef={playback.isScrubbingRef}
          initialResumeSeconds={initialResumeSeconds}
          activeSeekForVideo={playback.activeSeekForVideo}
          watchedSec={playback.watchedSec}
          displayDuration={playback.displayDuration}
          effSec={effSec}
          syncStatus={playback.syncStatus}
          bookmarkComposer={bookmarkComposer}
          editingBookmark={editingBookmark}
          pomodoroStatus={pomodoroStatus}
          onLiveTime={playback.handleLiveTime}
          onVideoEnded={playback.handleVideoEnded}
          onPreviewScrubSeconds={playback.previewScrubSeconds}
          onCommitSeek={playback.commitSeek}
          onStepWatched={playback.handleStepWatched}
          onGoToNextVideo={handleGoToNextVideo}
          onCompleteAndNext={handleCompleteAndNext}
          onReplayCurrentVideo={playback.handleReplayCurrentVideo}
          onToggleComplete={onToggleComplete}
          onToggleBookmark={onToggleBookmark}
          onOpenBookmarkComposer={handleOpenBookmarkComposer}
          onChangeComposer={setBookmarkComposer}
          onChangeEditing={setEditingBookmark}
          onAddBookmark={onAddBookmark}
          onUpdateBookmarkNote={onUpdateBookmarkNote}
          onDeleteBookmark={onDeleteBookmark}
          onJumpToBookmark={playback.jumpToTimestamp}
          onUpdatePlaybackSpeed={onUpdatePlaybackSpeed}
          onStartPomodoroForVideo={onStartPomodoroForVideo}
          onOpenPomodoro={onOpenPomodoro}
        />

        <StudioCourseQueue
          course={course}
          activeVideoId={video.id}
          theaterMode={theaterMode}
          queueFilter={queueFilter}
          queueSearch={queueSearch}
          completedTotalCount={completedTotalCount}
          remainingTotalCount={remainingTotalCount}
          bookmarkedTotalCount={bookmarkedTotalCount}
          videoScheduleMap={videoScheduleMap}
          onChangeQueueFilter={setQueueFilter}
          onChangeQueueSearch={setQueueSearch}
          onSelectQueueVideo={handleSelectQueueVideo}
        />
      </div>
    </div>
  );
});
