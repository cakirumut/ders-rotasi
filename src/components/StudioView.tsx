import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  RotateCcw,
  Search,
  SkipForward,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, VideoItem } from '../types/study';
import {
  formatDurationClock,
  formatDurationTurkish,
  isValidYouTubeVideoId,
} from '../utils/playlistParser';
import { getEffectiveVideoSeconds, getTodayIso } from '../utils/scheduler';
import {
  buildStudioVideoScheduleMap,
  type StudioVideoScheduleInfo,
} from '../utils/studioSchedule';
import { computeManualCompletionMinutes } from '../utils/studyStats';
import {
  MAX_BOOKMARK_NOTE_LENGTH,
  MAX_BOOKMARKS_PER_VIDEO,
  getPrimaryBookmarkSeconds,
  isVideoBookmarked,
} from '../utils/videoBookmarks';
import {
  computeCappedWallClockDeltaSeconds,
  computeRemainingCompletionMinutes,
  consumePendingWatchMinutes,
  shouldAutoCompleteVideo,
} from '../utils/videoProgress';
import {
  YouTubeSyncPlayer,
  type PlayerSyncStatus,
  type YouTubeSyncPlayerHandle,
} from './YouTubeSyncPlayer';

export interface StudioPendingFlush {
  courseId: string;
  videoId: string;
  minutes: number;
  watchedSeconds?: number;
  actualDurationSeconds?: number;
}

export interface StudioSeekRequest {
  videoId: string;
  seconds: number;
  autoPlay?: boolean;
  nonce: number;
}

interface StudioViewProps {
  course: CoursePlaylist;
  schedule?: ScheduledDay[];
  todayIso?: string;
  activeVideoId: string | null;
  seekRequest?: StudioSeekRequest | null;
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
  schedule = [],
  todayIso,
  activeVideoId,
  seekRequest,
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
  const onUpdateWatchedSecondsRef = useRef(onUpdateWatchedSeconds);
  onUpdateWatchedSecondsRef.current = onUpdateWatchedSeconds;
  const onLogStudyMinutesRef = useRef(onLogStudyMinutes);
  onLogStudyMinutesRef.current = onLogStudyMinutes;
  const onPlaybackStatusChangeRef = useRef(onPlaybackStatusChange);
  onPlaybackStatusChangeRef.current = onPlaybackStatusChange;
  const videoSnapshotRef = useRef<{
    courseId: string;
    playbackSpeed: number;
    video: VideoItem | null;
  }>({
    courseId: course.id,
    playbackSpeed: course.plan.playbackSpeed,
    video,
  });
  videoSnapshotRef.current = {
    courseId: course.id,
    playbackSpeed: course.plan.playbackSpeed,
    video,
  };
  const lastReportedStatusRef = useRef<{
    courseId: string;
    videoId: string;
    status: PlayerSyncStatus | 'inactive';
  } | null>(null);

  const localSeekNonceRef = useRef(0);
  const [localSeekRequest, setLocalSeekRequest] = useState<StudioSeekRequest | null>(null);
  const effectiveSeekRequest = localSeekRequest ?? seekRequest ?? null;
  const activeSeekForVideo =
    effectiveSeekRequest && video && effectiveSeekRequest.videoId === video.id
      ? effectiveSeekRequest
      : null;

  const initialWatchedValue = activeSeekForVideo
    ? activeSeekForVideo.seconds
    : video
      ? video.completed
        ? video.durationSeconds
        : video.watchedSeconds
      : 0;
  const [liveSeconds, setLiveSeconds] = useState<number>(initialWatchedValue);
  const [liveDuration, setLiveDuration] = useState<number>(() => video?.durationSeconds || 0);
  const liveSecondsRef = useRef<number>(initialWatchedValue);
  const liveDurationRef = useRef<number>(video?.durationSeconds || 0);
  const [syncStatus, setSyncStatus] = useState<PlayerSyncStatus>('ready');
  const [theaterMode, setTheaterMode] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [queueSearch, setQueueSearch] = useState('');
  const [bookmarkComposer, setBookmarkComposer] = useState<{
    videoId: string;
    timeSeconds: number;
    note: string;
  } | null>(null);
  const [editingBookmark, setEditingBookmark] = useState<{ id: string; note: string } | null>(null);
  const bookmarkNoteInputRef = useRef<HTMLInputElement | null>(null);

  const prevCompletedRef = useRef<boolean>(Boolean(video?.completed));
  const prevWatchedPropRef = useRef<number>(video?.watchedSeconds ?? 0);
  const activeSeekRef = useRef(activeSeekForVideo);
  activeSeekRef.current = activeSeekForVideo;
  const hasUserPositionChangeRef = useRef<boolean>(false);
  const initialSeekTargetRef = useRef<number | null>(
    activeSeekForVideo ? activeSeekForVideo.seconds : null
  );

  useEffect(() => {
    setLocalSeekRequest(null);
    if (seekRequest && video && seekRequest.videoId === video.id) {
      hasUserPositionChangeRef.current = false;
      initialSeekTargetRef.current = seekRequest.seconds;
      liveSecondsRef.current = seekRequest.seconds;
      setLiveSeconds(seekRequest.seconds);
    }
  }, [seekRequest?.nonce]);

  useEffect(() => {
    if (bookmarkComposer) {
      bookmarkNoteInputRef.current?.focus();
    }
  }, [bookmarkComposer?.videoId, bookmarkComposer?.timeSeconds]);

  const flushPartialPendingSeconds = useCallback(() => {
    const { loggedMinutes } = consumePendingWatchMinutes(
      pendingPlaybackSecRef.current,
      settledCompletionRef.current
    );
    pendingPlaybackSecRef.current = 0;
    if (loggedMinutes > 0) {
      loggedMinutesForVideoRef.current += loggedMinutes;
      onLogStudyMinutesRef.current(loggedMinutes);
    }
  }, []);

  const consumeLeaveFlush = useCallback((): StudioPendingFlush | null => {
    const snap = videoSnapshotRef.current;
    if (!snap.video) return null;

    const { loggedMinutes, nextPendingSeconds } = consumePendingWatchMinutes(
      pendingPlaybackSecRef.current,
      settledCompletionRef.current
    );
    pendingPlaybackSecRef.current = nextPendingSeconds;
    if (loggedMinutes > 0) {
      loggedMinutesForVideoRef.current += loggedMinutes;
    }

    const curWatched = liveSecondsRef.current;
    const curDur = liveDurationRef.current;
    const hasDurationUpdate = curDur > 10 && curDur !== snap.video.durationSeconds;
    const canPersistWatched =
      hasUserPositionChangeRef.current || initialSeekTargetRef.current === null;
    const hasWatchedChange =
      !snap.video.completed &&
      canPersistWatched &&
      curWatched > 0 &&
      curWatched !== snap.video.watchedSeconds;
    const hasWatchedOrDurationUpdate =
      hasWatchedChange || (!snap.video.completed && hasDurationUpdate);

    if (loggedMinutes === 0 && !hasWatchedOrDurationUpdate) {
      return null;
    }

    return {
      courseId: snap.courseId,
      videoId: snap.video.id,
      minutes: loggedMinutes,
      ...(hasWatchedOrDurationUpdate
        ? { watchedSeconds: hasWatchedChange ? curWatched : snap.video.watchedSeconds }
        : {}),
      ...(hasWatchedOrDurationUpdate && hasDurationUpdate ? { actualDurationSeconds: curDur } : {}),
    };
  }, []);

  useEffect(() => {
    if (!onRegisterLeaveFlush) return;
    onRegisterLeaveFlush(consumeLeaveFlush);
    return () => {
      onRegisterLeaveFlush(null);
    };
  }, [onRegisterLeaveFlush, consumeLeaveFlush]);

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
    prevWatchedPropRef.current = video.watchedSeconds;
    settledCompletionRef.current = Boolean(video.completed);
    const pendingTarget = activeSeekRef.current;
    const hasPendingSeek = Boolean(pendingTarget && pendingTarget.videoId === video.id);
    const baselineWatched =
      hasPendingSeek && pendingTarget
        ? pendingTarget.seconds
        : video.completed
          ? video.durationSeconds
          : video.watchedSeconds || 0;
    hasUserPositionChangeRef.current = false;
    initialSeekTargetRef.current = hasPendingSeek && pendingTarget ? pendingTarget.seconds : null;
    initialWatchedAtMountRef.current = video.completed
      ? video.durationSeconds
      : video.watchedSeconds || 0;
    isScrubbingRef.current = false;
    liveSecondsRef.current = baselineWatched;
    liveDurationRef.current = video.durationSeconds;
    setLiveSeconds(baselineWatched);
    setLiveDuration(video.durationSeconds);
    setSyncStatus('ready');
    setBookmarkComposer(null);
    setEditingBookmark(null);
    setLocalSeekRequest((prev) => (prev && prev.videoId === video.id ? prev : null));
    lastPersistMsRef.current = 0;
    lastPlaybackTickSecRef.current = null;
    lastPlaybackTickMsRef.current = null;
    pendingPlaybackSecRef.current = 0;
    loggedMinutesForVideoRef.current = 0;
  }, [course.id, video?.id]);

  useEffect(() => {
    if (!video || isScrubbingRef.current) return;
    const prevCompleted = prevCompletedRef.current;
    const prevWatchedProp = prevWatchedPropRef.current;
    prevCompletedRef.current = video.completed;
    prevWatchedPropRef.current = video.watchedSeconds;

    if (!prevCompleted && video.completed) {
      // If toggled complete manually, applyToggleVideoComplete already logged minutes; mark settled
      settledCompletionRef.current = true;
      pendingPlaybackSecRef.current = 0;
      liveSecondsRef.current = video.durationSeconds;
      setLiveSeconds(video.durationSeconds);
    } else if (prevCompleted && !video.completed) {
      settledCompletionRef.current = false;
      initialWatchedAtMountRef.current = 0;
      loggedMinutesForVideoRef.current = 0;
      pendingPlaybackSecRef.current = 0;
      lastPlaybackTickSecRef.current = null;
      lastPlaybackTickMsRef.current = null;
      liveSecondsRef.current = video.watchedSeconds;
      setLiveSeconds(video.watchedSeconds);
    } else if (
      !video.completed &&
      video.watchedSeconds !== prevWatchedProp &&
      syncStatus !== 'playing' &&
      syncStatus !== 'loading'
    ) {
      liveSecondsRef.current = video.watchedSeconds;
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
      const { courseId: curCourseId, playbackSpeed, video: curVideo } = videoSnapshotRef.current;
      if (!curVideo) return;
      if (ytVideoId && curVideo.youtubeId && ytVideoId !== curVideo.youtubeId) return;
      setSyncStatus(status);

      const resolvedDuration =
        durationSec > 10 ? Math.round(durationSec) : curVideo.durationSeconds;
      if (durationSec > 10) {
        liveDurationRef.current = resolvedDuration;
        setLiveDuration(resolvedDuration);
      }

      if (isScrubbingRef.current) return;

      const lastReported = lastReportedStatusRef.current;
      if (
        !lastReported ||
        lastReported.courseId !== curCourseId ||
        lastReported.videoId !== curVideo.id ||
        lastReported.status !== status
      ) {
        lastReportedStatusRef.current = { courseId: curCourseId, videoId: curVideo.id, status };
        onPlaybackStatusChangeRef.current?.(curCourseId, curVideo.id, status);
      }

      const roundedCur = Math.max(0, Math.min(resolvedDuration, Math.round(currentSec)));
      liveSecondsRef.current = roundedCur;
      setLiveSeconds(roundedCur);

      const now = Date.now();

      // Accumulate real wall-clock watch time during playback (scaled by speed, bounded by elapsed wall time)
      let playbackAdvanced = false;
      if (status === 'playing' && !curVideo.completed && !settledCompletionRef.current) {
        const prevTick = lastPlaybackTickSecRef.current;
        if (prevTick !== null && roundedCur > prevTick) {
          const elapsedMs =
            lastPlaybackTickMsRef.current !== null ? now - lastPlaybackTickMsRef.current : null;
          const wallDelta = computeCappedWallClockDeltaSeconds(
            prevTick,
            roundedCur,
            elapsedMs,
            playbackSpeed
          );
          if (wallDelta > 0) {
            playbackAdvanced = true;
            pendingPlaybackSecRef.current += wallDelta;
            if (pendingPlaybackSecRef.current >= 60) {
              const minsToLog = Math.floor(pendingPlaybackSecRef.current / 60);
              pendingPlaybackSecRef.current %= 60;
              loggedMinutesForVideoRef.current += minsToLog;
              onLogStudyMinutesRef.current(minsToLog);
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

      if (initialSeekTargetRef.current !== null) {
        const movedFromSeekTarget = Math.abs(roundedCur - initialSeekTargetRef.current) >= 3;
        if (
          status === 'ended' ||
          playbackAdvanced ||
          (status === 'playing' && Math.abs(roundedCur - initialSeekTargetRef.current) >= 1) ||
          (status === 'paused' && movedFromSeekTarget)
        ) {
          hasUserPositionChangeRef.current = true;
          initialSeekTargetRef.current = null;
        }
      } else if (status === 'playing' || status === 'ended') {
        hasUserPositionChangeRef.current = true;
      }

      const canPersistPosition =
        hasUserPositionChangeRef.current || initialSeekTargetRef.current === null;

      const willAutoComplete =
        canPersistPosition &&
        !curVideo.completed &&
        shouldAutoCompleteVideo(roundedCur, resolvedDuration);

      const shouldPersist =
        status === 'paused' ||
        status === 'ended' ||
        willAutoComplete ||
        now - lastPersistMsRef.current >= 2000;

      const hasDurationUpdate = durationSec > 10 && resolvedDuration !== curVideo.durationSeconds;
      const hasProgressChange =
        (canPersistPosition && roundedCur !== curVideo.watchedSeconds) ||
        hasDurationUpdate ||
        (status === 'ended' && !curVideo.completed);

      if (
        shouldPersist &&
        hasProgressChange &&
        (hasDurationUpdate || roundedCur > 0 || status === 'paused' || status === 'ended')
      ) {
        lastPersistMsRef.current = now;
        const watchedToPersist = canPersistPosition ? roundedCur : curVideo.watchedSeconds;
        onUpdateWatchedSecondsRef.current(
          curVideo.id,
          watchedToPersist,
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
          playbackSpeed,
          loggedMinutesForVideoRef.current
        );
        if (remainingMinToLog > 0) {
          loggedMinutesForVideoRef.current += remainingMinToLog;
          onLogStudyMinutesRef.current(remainingMinToLog);
        }
      }
    },
    []
  );

  const handleVideoEnded = useCallback(
    (durationSec: number, ytVideoId?: string) => {
      const { playbackSpeed, video: curVideo } = videoSnapshotRef.current;
      if (!curVideo) return;
      if (ytVideoId && curVideo.youtubeId && ytVideoId !== curVideo.youtubeId) return;
      hasUserPositionChangeRef.current = true;
      initialSeekTargetRef.current = null;
      const finalDur = durationSec > 10 ? Math.round(durationSec) : curVideo.durationSeconds;
      liveSecondsRef.current = finalDur;
      liveDurationRef.current = finalDur;
      setLiveSeconds(finalDur);
      setLiveDuration(finalDur);
      onUpdateWatchedSecondsRef.current(curVideo.id, finalDur, finalDur);
      if (!settledCompletionRef.current) {
        settledCompletionRef.current = true;
        const remainingMinToLog = computeRemainingCompletionMinutes(
          finalDur,
          initialWatchedAtMountRef.current,
          playbackSpeed,
          loggedMinutesForVideoRef.current
        );
        if (remainingMinToLog > 0) {
          loggedMinutesForVideoRef.current += remainingMinToLog;
          onLogStudyMinutesRef.current(remainingMinToLog);
        }
      }
      pendingPlaybackSecRef.current = 0;
    },
    []
  );

  const displayDuration = Math.max(1, liveDuration || (video?.durationSeconds ?? 1));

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
    hasUserPositionChangeRef.current = true;
    initialSeekTargetRef.current = null;
    liveSecondsRef.current = clamped;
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

  const handleGoToNextVideo = () => {
    if (!nextVideo) return;
    setLocalSeekRequest(null);
    onSelectVideo(nextVideo.id);
  };

  const handleCompleteAndNext = () => {
    if (!video.completed) {
      onToggleComplete(video.id);
    }
    handleGoToNextVideo();
  };

  const handleReplayCurrentVideo = () => {
    setSyncStatus('ready');
    liveSecondsRef.current = 0;
    setLiveSeconds(0);
    if (hasYouTubePlayer) {
      triggerLocalSeek(video.id, 0, true);
    }
  };

  const triggerLocalSeek = (targetVideoId: string, seconds: number, autoPlay: boolean) => {
    const roundedTarget = Math.max(0, Math.round(seconds));
    hasUserPositionChangeRef.current = false;
    initialSeekTargetRef.current = roundedTarget;
    localSeekNonceRef.current -= 1;
    setLocalSeekRequest({
      videoId: targetVideoId,
      seconds: roundedTarget,
      autoPlay,
      nonce: localSeekNonceRef.current,
    });
  };

  const videoBookmarks = video.bookmarks ?? [];
  const hasAnyBookmark = isVideoBookmarked(video);

  const handleOpenBookmarkComposer = () => {
    if (!onAddBookmark) {
      onToggleBookmark(video.id);
      return;
    }
    const playerCur = hasYouTubePlayer ? playerRef.current?.getCurrentTime?.() : null;
    const rawSec =
      typeof playerCur === 'number' &&
      Number.isFinite(playerCur) &&
      (playerCur > 0 || liveSecondsRef.current === 0)
        ? playerCur
        : liveSecondsRef.current;
    const capturedSec = Math.max(0, Math.min(displayDuration, Math.round(rawSec)));
    const existingAtSec = videoBookmarks.find((b) => b.timeSeconds === capturedSec);

    setEditingBookmark(null);
    setBookmarkComposer({
      videoId: video.id,
      timeSeconds: capturedSec,
      note: existingAtSec?.note ?? '',
    });
  };

  const isAtBookmarkLimit =
    bookmarkComposer !== null &&
    videoBookmarks.length >= MAX_BOOKMARKS_PER_VIDEO &&
    !videoBookmarks.some((b) => b.timeSeconds === bookmarkComposer.timeSeconds);

  const handleSaveBookmarkComposer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookmarkComposer || !onAddBookmark || isAtBookmarkLimit) return;
    onAddBookmark(bookmarkComposer.videoId, bookmarkComposer.timeSeconds, bookmarkComposer.note);
    setBookmarkComposer(null);
  };

  const handleJumpToBookmark = (seconds: number) => {
    const clamped = Math.max(0, Math.min(displayDuration, Math.round(seconds)));
    liveSecondsRef.current = clamped;
    setLiveSeconds(clamped);
    if (hasYouTubePlayer) {
      triggerLocalSeek(video.id, clamped, true);
    }
  };

  const handleSaveBookmarkEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBookmark || !onUpdateBookmarkNote) return;
    onUpdateBookmarkNote(video.id, editingBookmark.id, editingBookmark.note);
    setEditingBookmark(null);
  };

  const handleSelectQueueVideo = (item: VideoItem) => {
    if (queueFilter === 'bookmarked') {
      const startSec = getPrimaryBookmarkSeconds(item);
      if (typeof startSec === 'number') {
        if (item.id === video.id) {
          liveSecondsRef.current = startSec;
          setLiveSeconds(startSec);
        }
        triggerLocalSeek(item.id, startSec, true);
      } else {
        setLocalSeekRequest(null);
      }
    } else {
      setLocalSeekRequest(null);
    }
    onSelectVideo(item.id);
  };

  const initialResumeSeconds = activeSeekForVideo
    ? activeSeekForVideo.seconds
    : !video.completed && video.watchedSeconds >= 1 && video.watchedSeconds < video.durationSeconds - 3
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
            onClick={() => {
              if (!prevVideo) return;
              setLocalSeekRequest(null);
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
              setLocalSeekRequest(null);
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
        {/* Video Player / Progress Scrubber */}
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
                onLiveTime={handleLiveTime}
                onVideoEnded={handleVideoEnded}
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
                      onClick={handleGoToNextVideo}
                      data-testid="studio-ended-next-video-btn"
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#4CC3D1] hover:bg-[#6FD3DE] px-4 py-2 text-xs sm:text-sm font-semibold text-[#061A1F] transition-colors whitespace-nowrap"
                    >
                      <span>Sıradaki Videoya Geç</span>
                      <SkipForward className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleReplayCurrentVideo}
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
                  onChange={(e) => commitSeek(Number(e.target.value))}
                  className="w-full accent-[#4CC3D1] cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={watchedSec <= 0}
                  onClick={() => handleStepWatched(-5 * 60)}
                  className="min-h-[36px] rounded-lg bg-[#1E4650] hover:bg-[#0E6B78] disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 font-mono text-xs text-[#E6F3F1] transition-colors whitespace-nowrap"
                >
                  -5 dk geri
                </button>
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
                  onPointerDown={(e) => {
                    isScrubbingRef.current = true;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignore unsupported pointer capture environments
                    }
                  }}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setLiveSeconds(val);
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
                    commitSeek(Number(e.currentTarget.value));
                  }}
                  onPointerCancel={(e) => {
                    if (!isScrubbingRef.current) return;
                    isScrubbingRef.current = false;
                    commitSeek(Number(e.currentTarget.value));
                  }}
                  onLostPointerCapture={(e) => {
                    if (!isScrubbingRef.current) return;
                    isScrubbingRef.current = false;
                    commitSeek(Number(e.currentTarget.value));
                  }}
                  onBlur={() => {
                    isScrubbingRef.current = false;
                  }}
                  onKeyUp={(e) => {
                    commitSeek(Number(e.currentTarget.value));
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

                {nextVideo &&
                  (video.completed ? (
                    <button
                      type="button"
                      onClick={handleGoToNextVideo}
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
                      onClick={handleCompleteAndNext}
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
                  onClick={handleOpenBookmarkComposer}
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
                    onClick={() => setBookmarkComposer(null)}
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
                        setBookmarkComposer((prev) =>
                          prev ? { ...prev, note: e.target.value } : prev
                        )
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
                        onClick={() => setBookmarkComposer(null)}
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
                                  setEditingBookmark({ id: bm.id, note: e.target.value })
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
                                  onClick={() => setEditingBookmark(null)}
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
                                  onClick={() => handleJumpToBookmark(bm.timeSeconds)}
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
                                    onClick={() => setEditingBookmark({ id: bm.id, note: bm.note })}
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
                const primaryBookmarkSec = getPrimaryBookmarkSeconds(item);
                const bookmarkCount = item.bookmarks?.length ?? 0;
                const scheduledInfo = videoScheduleMap.get(item.id) ?? null;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectQueueVideo(item)}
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
      </div>
    </div>
  );
});
