import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Minimize2,
  Search,
  SkipForward,
  Timer,
} from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../types/study';
import {
  formatDurationClock,
  formatDurationTurkish,
  isValidYouTubeVideoId,
} from '../utils/playlistParser';
import { getEffectiveVideoSeconds } from '../utils/scheduler';
import { computeManualCompletionMinutes } from '../utils/studyStats';
import {
  computeCappedWallClockDeltaSeconds,
  computeRemainingCompletionMinutes,
  shouldAutoCompleteVideo,
} from '../utils/videoProgress';
import {
  YouTubeSyncPlayer,
  type PlayerSyncStatus,
  type YouTubeSyncPlayerHandle,
} from './YouTubeSyncPlayer';

interface StudioViewProps {
  course: CoursePlaylist;
  activeVideoId: string | null;
  onSelectVideo: (videoId: string) => void;
  onToggleComplete: (videoId: string) => void;
  onToggleBookmark: (videoId: string) => void;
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
  pomodoroStatus?: {
    phase: 'idle' | 'focus' | 'break';
    running: boolean;
    targetCourseId: string | null;
    targetVideoId: string | null;
  };
  onStartPomodoroForVideo?: (video: VideoItem) => void;
  onOpenPomodoro?: () => void;
}

type QueueFilter = 'all' | 'remaining' | 'bookmarked';

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;

const SYNC_STATUS_LABELS: Record<PlayerSyncStatus, string> = {
  loading: 'Oynatıcı hazırlanıyor',
  ready: 'Anlık senkronize · Hazır',
  playing: 'Anlık senkronize · Oynatılıyor',
  paused: 'Anlık senkronize · Duraklatıldı',
  ended: 'Video tamamlandı',
  error: 'Manuel ilerleme modu',
};

export const StudioView = React.memo(function StudioView({
  course,
  activeVideoId,
  onSelectVideo,
  onToggleComplete,
  onToggleBookmark,
  onUpdateWatchedSeconds,
  onLogStudyMinutes,
  onUpdatePlaybackSpeed,
  onPlaybackStatusChange,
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

  const playerRef = useRef<YouTubeSyncPlayerHandle | null>(null);
  const lastPersistMsRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);
  const lastPlaybackTickSecRef = useRef<number | null>(null);
  const lastPlaybackTickMsRef = useRef<number | null>(null);
  const pendingPlaybackSecRef = useRef<number>(0);
  const loggedMinutesForVideoRef = useRef<number>(0);
  const settledCompletionRef = useRef<boolean>(Boolean(video?.completed));
  const initialWatchedAtMountRef = useRef<number>(
    video ? (video.completed ? video.durationSeconds : video.watchedSeconds || 0) : 0
  );
  const onLogStudyMinutesRef = useRef(onLogStudyMinutes);
  onLogStudyMinutesRef.current = onLogStudyMinutes;
  const onPlaybackStatusChangeRef = useRef(onPlaybackStatusChange);
  onPlaybackStatusChangeRef.current = onPlaybackStatusChange;
  const lastReportedStatusRef = useRef<{
    courseId: string;
    videoId: string;
    status: PlayerSyncStatus | 'inactive';
  } | null>(null);

  const [liveSeconds, setLiveSeconds] = useState<number>(() =>
    video ? (video.completed ? video.durationSeconds : video.watchedSeconds) : 0
  );
  const [liveDuration, setLiveDuration] = useState<number>(() => video?.durationSeconds || 0);
  const [syncStatus, setSyncStatus] = useState<PlayerSyncStatus>('ready');
  const [theaterMode, setTheaterMode] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [queueSearch, setQueueSearch] = useState('');

  const prevCompletedRef = useRef<boolean>(Boolean(video?.completed));

  const flushPartialPendingSeconds = useCallback(() => {
    if (!settledCompletionRef.current && pendingPlaybackSecRef.current >= 30) {
      const roundedMins = Math.round(pendingPlaybackSecRef.current / 60);
      if (roundedMins > 0) {
        loggedMinutesForVideoRef.current += roundedMins;
        onLogStudyMinutesRef.current(roundedMins);
      }
    }
    pendingPlaybackSecRef.current = 0;
  }, []);

  // Flush any trailing >=30s partial watch time and clear active playback status when switching videos or leaving StudioView
  useEffect(() => {
    const currentCourseId = course.id;
    const currentVideoId = video?.id;
    return () => {
      flushPartialPendingSeconds();
      if (currentVideoId) {
        lastReportedStatusRef.current = null;
        onPlaybackStatusChangeRef.current?.(currentCourseId, currentVideoId, 'inactive');
      }
    };
  }, [course.id, video?.id, flushPartialPendingSeconds]);

  // Sync local liveSeconds when user switches active course or video
  useEffect(() => {
    if (!video) return;
    prevCompletedRef.current = video.completed;
    settledCompletionRef.current = Boolean(video.completed);
    const baselineWatched = video.completed ? video.durationSeconds : video.watchedSeconds || 0;
    initialWatchedAtMountRef.current = baselineWatched;
    setLiveSeconds(baselineWatched);
    setLiveDuration(video.durationSeconds);
    setSyncStatus('ready');
    lastPersistMsRef.current = 0;
    lastPlaybackTickSecRef.current = null;
    lastPlaybackTickMsRef.current = null;
    pendingPlaybackSecRef.current = 0;
    loggedMinutesForVideoRef.current = 0;
  }, [course.id, video?.id]);

  useEffect(() => {
    if (!video || isScrubbingRef.current) return;
    const prevCompleted = prevCompletedRef.current;
    prevCompletedRef.current = video.completed;

    if (!prevCompleted && video.completed) {
      // If toggled complete manually, applyToggleVideoComplete already logged minutes; mark settled
      settledCompletionRef.current = true;
      pendingPlaybackSecRef.current = 0;
      setLiveSeconds(video.durationSeconds);
    } else if (prevCompleted && !video.completed) {
      settledCompletionRef.current = false;
      initialWatchedAtMountRef.current = 0;
      loggedMinutesForVideoRef.current = 0;
      pendingPlaybackSecRef.current = 0;
      lastPlaybackTickSecRef.current = null;
      lastPlaybackTickMsRef.current = null;
      setLiveSeconds(video.watchedSeconds);
    } else if (!video.completed && syncStatus !== 'playing' && syncStatus !== 'loading') {
      setLiveSeconds(video.watchedSeconds);
    }
  }, [video?.completed, video?.watchedSeconds, video?.durationSeconds, syncStatus]);

  const handleLiveTime = useCallback(
    (
      currentSec: number,
      durationSec: number,
      status: PlayerSyncStatus,
      ytVideoId?: string
    ) => {
      if (!video) return;
      if (ytVideoId && video.youtubeId && ytVideoId !== video.youtubeId) return;
      setSyncStatus(status);

      const resolvedDuration =
        durationSec > 10 ? Math.round(durationSec) : video.durationSeconds;
      if (durationSec > 10) {
        setLiveDuration(resolvedDuration);
      }

      if (isScrubbingRef.current) return;

      const lastReported = lastReportedStatusRef.current;
      if (
        !lastReported ||
        lastReported.courseId !== course.id ||
        lastReported.videoId !== video.id ||
        lastReported.status !== status
      ) {
        lastReportedStatusRef.current = { courseId: course.id, videoId: video.id, status };
        onPlaybackStatusChangeRef.current?.(course.id, video.id, status);
      }

      const roundedCur = Math.max(0, Math.min(resolvedDuration, Math.round(currentSec)));
      setLiveSeconds(roundedCur);

      const now = Date.now();

      // Accumulate real wall-clock watch time during playback (scaled by speed, bounded by elapsed wall time)
      if (status === 'playing' && !video.completed && !settledCompletionRef.current) {
        const prevTick = lastPlaybackTickSecRef.current;
        if (prevTick !== null && roundedCur > prevTick) {
          const elapsedMs =
            lastPlaybackTickMsRef.current !== null ? now - lastPlaybackTickMsRef.current : null;
          const wallDelta = computeCappedWallClockDeltaSeconds(
            prevTick,
            roundedCur,
            elapsedMs,
            course.plan.playbackSpeed
          );
          if (wallDelta > 0) {
            pendingPlaybackSecRef.current += wallDelta;
            if (pendingPlaybackSecRef.current >= 60) {
              const minsToLog = Math.floor(pendingPlaybackSecRef.current / 60);
              pendingPlaybackSecRef.current %= 60;
              loggedMinutesForVideoRef.current += minsToLog;
              onLogStudyMinutes(minsToLog);
            }
          }
          lastPlaybackTickSecRef.current = roundedCur;
          lastPlaybackTickMsRef.current = now;
        } else if (prevTick === null || roundedCur < prevTick) {
          lastPlaybackTickSecRef.current = roundedCur;
          lastPlaybackTickMsRef.current = now;
        }
      } else {
        lastPlaybackTickSecRef.current = null;
        lastPlaybackTickMsRef.current = null;
      }

      const willAutoComplete =
        !video.completed && shouldAutoCompleteVideo(roundedCur, resolvedDuration);

      const shouldPersist =
        status === 'paused' ||
        status === 'ended' ||
        willAutoComplete ||
        now - lastPersistMsRef.current >= 2000;

      const hasDurationUpdate = durationSec > 10 && resolvedDuration !== video.durationSeconds;
      const hasProgressChange =
        roundedCur !== video.watchedSeconds ||
        hasDurationUpdate ||
        (status === 'ended' && !video.completed);

      if (
        shouldPersist &&
        hasProgressChange &&
        (roundedCur > 0 || status === 'paused' || status === 'ended')
      ) {
        lastPersistMsRef.current = now;
        onUpdateWatchedSeconds(
          video.id,
          roundedCur,
          durationSec > 10 ? resolvedDuration : undefined
        );
      }

      // Immediately settle any remaining unlogged minutes right when >=98% auto-completion triggers
      if (willAutoComplete && !settledCompletionRef.current) {
        settledCompletionRef.current = true;
        pendingPlaybackSecRef.current = 0;
        const remainingMinToLog = computeRemainingCompletionMinutes(
          resolvedDuration,
          initialWatchedAtMountRef.current,
          course.plan.playbackSpeed,
          loggedMinutesForVideoRef.current
        );
        if (remainingMinToLog > 0) {
          loggedMinutesForVideoRef.current += remainingMinToLog;
          onLogStudyMinutes(remainingMinToLog);
        }
      }
    },
    [course.id, video, course.plan.playbackSpeed, onUpdateWatchedSeconds, onLogStudyMinutes]
  );

  const handleVideoEnded = useCallback(
    (durationSec: number, ytVideoId?: string) => {
      if (!video) return;
      if (ytVideoId && video.youtubeId && ytVideoId !== video.youtubeId) return;
      const finalDur = durationSec > 10 ? Math.round(durationSec) : video.durationSeconds;
      setLiveSeconds(finalDur);
      setLiveDuration(finalDur);
      onUpdateWatchedSeconds(video.id, finalDur, finalDur);
      if (!settledCompletionRef.current) {
        settledCompletionRef.current = true;
        const remainingMinToLog = computeRemainingCompletionMinutes(
          finalDur,
          initialWatchedAtMountRef.current,
          course.plan.playbackSpeed,
          loggedMinutesForVideoRef.current
        );
        if (remainingMinToLog > 0) {
          loggedMinutesForVideoRef.current += remainingMinToLog;
          onLogStudyMinutes(remainingMinToLog);
        }
      }
      pendingPlaybackSecRef.current = 0;
    },
    [video, course.plan.playbackSpeed, onUpdateWatchedSeconds, onLogStudyMinutes]
  );

  const displayDuration = Math.max(1, liveDuration || (video?.durationSeconds ?? 1));

  const completedTotalCount = useMemo(
    () => course.videos.filter((v) => v.completed).length,
    [course.videos]
  );
  const remainingTotalCount = course.videos.length - completedTotalCount;
  const bookmarkedTotalCount = useMemo(
    () => course.videos.filter((v) => Boolean(v.bookmarked)).length,
    [course.videos]
  );

  const filteredQueueVideos = useMemo(() => {
    const query = queueSearch.trim().toLocaleLowerCase('tr-TR');
    return course.videos
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (queueFilter === 'remaining' && item.completed) return false;
        if (queueFilter === 'bookmarked' && !item.bookmarked) return false;
        if (query && !item.title.toLocaleLowerCase('tr-TR').includes(query)) return false;
        return true;
      });
  }, [course.videos, queueFilter, queueSearch]);

  if (!video) {
    return (
      <div className="rounded-xl border border-line bg-surface p-12 text-center">
        <p className="text-sm text-ink-body">
          Çalışmak için oynatma listende en az bir video bulunmalıdır.
        </p>
      </div>
    );
  }

  const hasYouTubePlayer = isValidYouTubeVideoId(video.youtubeId);
  const watchedSec = Math.min(displayDuration, Math.max(0, liveSeconds));
  const pct = Math.min(100, Math.round((watchedSec / displayDuration) * 100));
  const effSec = getEffectiveVideoSeconds(displayDuration, course.plan);

  const prevVideo = activeIndex > 0 ? course.videos[activeIndex - 1] : null;
  const nextVideo = activeIndex < course.videos.length - 1 ? course.videos[activeIndex + 1] : null;

  const commitSeek = (targetSeconds: number) => {
    const clamped = Math.max(0, Math.min(displayDuration, Math.round(targetSeconds)));
    setLiveSeconds(clamped);
    onUpdateWatchedSeconds(video.id, clamped);
    if (hasYouTubePlayer) {
      playerRef.current?.seekTo(clamped);
    } else if (
      !video.completed &&
      !settledCompletionRef.current &&
      shouldAutoCompleteVideo(clamped, displayDuration)
    ) {
      settledCompletionRef.current = true;
      pendingPlaybackSecRef.current = 0;
      const remainingMin = computeRemainingCompletionMinutes(
        displayDuration,
        initialWatchedAtMountRef.current,
        course.plan.playbackSpeed,
        loggedMinutesForVideoRef.current
      );
      if (remainingMin > 0) {
        loggedMinutesForVideoRef.current += remainingMin;
        onLogStudyMinutes(remainingMin);
      }
    }
  };

  const handleStepWatched = (deltaSeconds: number) => {
    const nextTarget = Math.max(0, Math.min(displayDuration, watchedSec + deltaSeconds));
    const actualDelta = nextTarget - watchedSec;
    commitSeek(nextTarget);
    if (!video.completed && !settledCompletionRef.current && actualDelta >= 60) {
      const mins = computeManualCompletionMinutes(
        actualDelta,
        0,
        course.plan.playbackSpeed
      );
      if (mins > 0) {
        loggedMinutesForVideoRef.current += mins;
        onLogStudyMinutes(mins);
      }
    }
  };

  const handleCompleteAndNext = () => {
    if (!video.completed) {
      onToggleComplete(video.id);
    }
    if (nextVideo) {
      onSelectVideo(nextVideo.id);
    }
  };

  const initialResumeSeconds =
    !video.completed && video.watchedSeconds >= 1 && video.watchedSeconds < video.durationSeconds - 3
      ? video.watchedSeconds
      : 0;

  const playerColClass = theaterMode ? 'lg:col-span-12' : 'lg:col-span-7';
  const queueColClass = theaterMode ? 'lg:col-span-12' : 'lg:col-span-5';

  return (
    <div className="space-y-6">
      {/* Studio Top Strip: Lesson Info, Layout Mode & Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted font-mono tabular-nums">
            <span>
              Video {activeIndex + 1} / {course.videos.length}
            </span>
            <span aria-hidden="true">·</span>
            <span>Süre {formatDurationClock(displayDuration)}</span>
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
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink mt-1 truncate">
            {video.title}
          </h1>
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
            onClick={() => prevVideo && onSelectVideo(prevVideo.id)}
            aria-label="Önceki video"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Önceki</span>
          </button>
          <button
            type="button"
            disabled={!nextVideo}
            onClick={() => nextVideo && onSelectVideo(nextVideo.id)}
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
        {/* Video Player / Progress Scrubber */}
        <section
          className={`${playerColClass} rounded-xl border border-line bg-surface overflow-hidden`}
        >
          {hasYouTubePlayer && video.youtubeId ? (
            <YouTubeSyncPlayer
              ref={playerRef}
              videoId={video.youtubeId}
              title={video.title}
              initialStartSeconds={initialResumeSeconds}
              playbackSpeed={course.plan.playbackSpeed}
              onLiveTime={handleLiveTime}
              onVideoEnded={handleVideoEnded}
            />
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
                  step={15}
                  value={watchedSec}
                  onChange={(e) => commitSeek(Number(e.target.value))}
                  className="w-full accent-[#4CC3D1] cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStepWatched(5 * 60)}
                  className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
                >
                  +5 dk ilerle
                </button>
                <button
                  type="button"
                  onClick={() => handleStepWatched(15 * 60)}
                  className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
                >
                  +15 dk ilerle
                </button>
                {watchedSec > 0 && !video.completed && (
                  <button
                    type="button"
                    onClick={() => commitSeek(0)}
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
                    <span
                      data-testid="player-sync-status"
                      className="text-primary font-medium"
                    >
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
                  onMouseDown={() => {
                    isScrubbingRef.current = true;
                  }}
                  onTouchStart={() => {
                    isScrubbingRef.current = true;
                  }}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setLiveSeconds(val);
                  }}
                  onMouseUp={(e) => {
                    isScrubbingRef.current = false;
                    commitSeek(Number((e.target as HTMLInputElement).value));
                  }}
                  onTouchEnd={(e) => {
                    isScrubbingRef.current = false;
                    commitSeek(Number((e.target as HTMLInputElement).value));
                  }}
                  onKeyUp={(e) => {
                    commitSeek(Number((e.target as HTMLInputElement).value));
                  }}
                  className="w-full accent-primary cursor-pointer"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStepWatched(-15)}
                      className="min-h-[30px] min-w-[34px] rounded-md border border-line-strong px-2 py-1 font-mono text-xs tabular-nums text-ink-body hover:bg-surface-hover transition-colors"
                    >
                      -15 sn
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepWatched(15)}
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

                {!video.completed && nextVideo && (
                  <button
                    type="button"
                    onClick={handleCompleteAndNext}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/30 dark:border-primary/40 bg-surface-tint px-3.5 py-2 text-xs font-semibold text-ink dark:text-accent hover:bg-accent/40 dark:hover:bg-line transition-colors whitespace-nowrap"
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tamamla ve Sonraki</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleBookmark(video.id)}
                  aria-pressed={Boolean(video.bookmarked)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    video.bookmarked
                      ? 'border-warning-line bg-warning-soft text-warning-ink'
                      : 'border-line-strong bg-surface dark:bg-surface-hover text-ink-body hover:bg-surface-hover dark:hover:bg-line'
                  }`}
                >
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{video.bookmarked ? 'İşaretli' : 'İşaretle'}</span>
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
                      <Timer className="h-3.5 w-3.5 shrink-0 text-primary dark:text-accent" aria-hidden="true" />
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
          </div>
        </section>

        {/* Enhanced Filterable Course Queue */}
        <section
          aria-label="Ders akışı"
          className={`${queueColClass} rounded-xl border border-line bg-surface overflow-hidden`}
        >
          <div className="flex flex-col gap-3 px-5 py-3.5 border-b border-line">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-ink">
                Ders Akışı
              </h2>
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
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="Derste ara..."
                    aria-label="Ders akışında ara"
                    className="min-h-[36px] w-full rounded-md border border-line-strong bg-surface-hover/55 dark:bg-surface-hover pl-8 pr-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1 rounded-md bg-surface-tint p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setQueueFilter('all')}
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
                  onClick={() => setQueueFilter('remaining')}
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
                  onClick={() => setQueueFilter('bookmarked')}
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
                const isCurrent = item.id === video.id;
                const partialPct =
                  !item.completed && item.watchedSeconds > 5
                    ? Math.min(99, Math.round((item.watchedSeconds / item.durationSeconds) * 100))
                    : 0;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectVideo(item.id)}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={`flex min-h-[38px] w-full items-center justify-between gap-3 px-5 py-2 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'bg-accent/30 dark:bg-surface-hover text-ink dark:text-accent font-semibold'
                          : 'text-ink-body hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.completed ? (
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-success-soft text-success-ink">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="font-mono text-xs tabular-nums text-ink-muted w-6 text-center shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        )}
                        <span
                          className={`truncate ${
                            item.completed && !isCurrent
                              ? 'line-through text-ink-muted dark:text-ink-muted/70'
                              : ''
                          }`}
                        >
                          {item.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.bookmarked && (
                          <Bookmark
                            className="h-3.5 w-3.5 text-warning-ink"
                            aria-label="İşaretli"
                          />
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
      </div>
    </div>
  );
});
