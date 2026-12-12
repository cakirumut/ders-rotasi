import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoursePlaylist, VideoItem } from '../types/study';
import { isValidYouTubeVideoId } from '../utils/playlistParser';
import { computeManualCompletionMinutes } from '../utils/studyStats';
import {
  computeCappedWallClockDeltaSeconds,
  computeRemainingCompletionMinutes,
  consumePendingWatchMinutes,
  shouldAutoCompleteVideo,
} from '../utils/videoProgress';
import type { PlayerSyncStatus, YouTubeSyncPlayerHandle } from '../components/YouTubeSyncPlayer';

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

interface UseStudioPlaybackParams {
  course: CoursePlaylist;
  video: VideoItem | null;
  seekRequest?: StudioSeekRequest | null;
  onUpdateWatchedSeconds: (
    videoId: string,
    watchedSeconds: number,
    actualDurationSeconds?: number
  ) => void;
  onLogStudyMinutes: (minutes: number) => void;
  onPlaybackStatusChange?: (
    courseId: string,
    videoId: string,
    status: PlayerSyncStatus | 'inactive'
  ) => void;
  onRegisterLeaveFlush?: (fn: (() => StudioPendingFlush | null) | null) => void;
  onVideoChanged?: () => void;
}

export function useStudioPlayback({
  course,
  video,
  seekRequest,
  onUpdateWatchedSeconds,
  onLogStudyMinutes,
  onPlaybackStatusChange,
  onRegisterLeaveFlush,
  onVideoChanged,
}: UseStudioPlaybackParams) {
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
  const onVideoChangedRef = useRef(onVideoChanged);
  onVideoChangedRef.current = onVideoChanged;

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

  // Flush trailing >=30s partial watch time and clear active playback status when switching videos or leaving StudioView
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
    onVideoChangedRef.current?.();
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

  const handleVideoEnded = useCallback((durationSec: number, ytVideoId?: string) => {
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
  }, []);

  const displayDuration = Math.max(1, liveDuration || (video?.durationSeconds ?? 1));
  const hasYouTubePlayer = Boolean(video && isValidYouTubeVideoId(video.youtubeId));
  const watchedSec = Math.min(displayDuration, Math.max(0, liveSeconds));

  const triggerLocalSeek = useCallback((targetVideoId: string, seconds: number, autoPlay: boolean) => {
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
  }, []);

  const clearLocalSeekRequest = useCallback(() => {
    setLocalSeekRequest(null);
  }, []);

  const commitSeek = useCallback(
    (targetSeconds: number) => {
      if (!video) return;
      const prevCommittedWatched = video.completed ? displayDuration : video.watchedSeconds || 0;
      const clamped = Math.max(0, Math.min(displayDuration, Math.round(targetSeconds)));
      hasUserPositionChangeRef.current = true;
      initialSeekTargetRef.current = null;
      liveSecondsRef.current = clamped;
      setLiveSeconds(clamped);
      onUpdateWatchedSecondsRef.current(video.id, clamped);
      if (hasYouTubePlayer) {
        playerRef.current?.seekTo(clamped);
      } else if (!video.completed && !settledCompletionRef.current) {
        if (shouldAutoCompleteVideo(clamped, displayDuration)) {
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
            onLogStudyMinutesRef.current(remainingMin);
          }
        } else if (clamped - prevCommittedWatched >= 60) {
          const forwardDelta = clamped - prevCommittedWatched;
          const mins = computeManualCompletionMinutes(
            forwardDelta,
            0,
            course.plan.playbackSpeed
          );
          if (mins > 0) {
            loggedMinutesForVideoRef.current += mins;
            onLogStudyMinutesRef.current(mins);
          }
        }
      }
    },
    [video, displayDuration, hasYouTubePlayer, course.plan.playbackSpeed]
  );

  const handleStepWatched = useCallback(
    (deltaSeconds: number) => {
      if (!video) return;
      const nextTarget = Math.max(0, Math.min(displayDuration, watchedSec + deltaSeconds));
      const actualDelta = nextTarget - watchedSec;
      commitSeek(nextTarget);
      if (hasYouTubePlayer && !video.completed && !settledCompletionRef.current && actualDelta >= 60) {
        const mins = computeManualCompletionMinutes(
          actualDelta,
          0,
          course.plan.playbackSpeed
        );
        if (mins > 0) {
          loggedMinutesForVideoRef.current += mins;
          onLogStudyMinutesRef.current(mins);
        }
      }
    },
    [video, displayDuration, watchedSec, commitSeek, hasYouTubePlayer, course.plan.playbackSpeed]
  );

  const handleReplayCurrentVideo = useCallback(() => {
    if (!video) return;
    setSyncStatus('ready');
    liveSecondsRef.current = 0;
    setLiveSeconds(0);
    if (hasYouTubePlayer) {
      triggerLocalSeek(video.id, 0, true);
    }
  }, [video, hasYouTubePlayer, triggerLocalSeek]);

  const jumpToTimestamp = useCallback(
    (seconds: number) => {
      if (!video) return;
      const clamped = Math.max(0, Math.min(displayDuration, Math.round(seconds)));
      liveSecondsRef.current = clamped;
      setLiveSeconds(clamped);
      if (hasYouTubePlayer) {
        triggerLocalSeek(video.id, clamped, true);
      }
    },
    [video, displayDuration, hasYouTubePlayer, triggerLocalSeek]
  );

  const getCapturedPlaybackSeconds = useCallback((): number => {
    const playerCur = hasYouTubePlayer ? playerRef.current?.getCurrentTime?.() : null;
    const rawSec =
      typeof playerCur === 'number' &&
      Number.isFinite(playerCur) &&
      (playerCur > 0 || liveSecondsRef.current === 0)
        ? playerCur
        : liveSecondsRef.current;
    return Math.max(0, Math.min(displayDuration, Math.round(rawSec)));
  }, [hasYouTubePlayer, displayDuration]);

  const previewScrubSeconds = useCallback((seconds: number) => {
    setLiveSeconds(seconds);
  }, []);

  const setImmediateLiveSeconds = useCallback((seconds: number) => {
    liveSecondsRef.current = seconds;
    setLiveSeconds(seconds);
  }, []);

  return {
    playerRef,
    isScrubbingRef,
    activeSeekForVideo,
    liveSeconds,
    watchedSec,
    displayDuration,
    syncStatus,
    hasYouTubePlayer,
    handleLiveTime,
    handleVideoEnded,
    commitSeek,
    handleStepWatched,
    triggerLocalSeek,
    clearLocalSeekRequest,
    handleReplayCurrentVideo,
    jumpToTimestamp,
    getCapturedPlaybackSeconds,
    previewScrubSeconds,
    setImmediateLiveSeconds,
  };
}
