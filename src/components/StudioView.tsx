import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Maximize2,
  Minimize2,
  Search,
  SkipForward,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import {
  formatDurationClock,
  formatDurationTurkish,
  isValidYouTubeVideoId,
} from '../utils/playlistParser';
import { getEffectiveVideoSeconds } from '../utils/scheduler';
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
  onUpdateNotes: (videoId: string, notes: string) => void;
  onLogStudyMinutes: (minutes: number) => void;
  onUpdatePlaybackSpeed?: (speed: number) => void;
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

interface NoteTimestamp {
  label: string;
  seconds: number;
  snippet: string;
}

function extractTimestampsFromNotes(notes: string, maxDuration: number): NoteTimestamp[] {
  if (!notes.trim()) return [];
  const results: NoteTimestamp[] = [];
  const seenSeconds = new Set<number>();
  const lines = notes.split('\n');

  for (const line of lines) {
    const regex = /\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(line)) !== null) {
      let seconds = 0;
      if (match[3] !== undefined) {
        seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      } else {
        seconds = Number(match[1]) * 60 + Number(match[2]);
      }
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > maxDuration) continue;
      if (seenSeconds.has(seconds)) continue;
      seenSeconds.add(seconds);

      const snippet = line
        .slice(match.index + match[0].length)
        .replace(/^[\s\-–:]+/, '')
        .trim()
        .slice(0, 42);

      results.push({
        label: match[0].slice(1, -1),
        seconds,
        snippet,
      });

      if (results.length >= 20) return results;
    }
  }

  return results;
}

export const StudioView = React.memo(function StudioView({
  course,
  activeVideoId,
  onSelectVideo,
  onToggleComplete,
  onToggleBookmark,
  onUpdateWatchedSeconds,
  onUpdateNotes,
  onLogStudyMinutes,
  onUpdatePlaybackSpeed,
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
  const copyTimerRef = useRef<number | null>(null);
  const lastPlaybackTickSecRef = useRef<number | null>(null);
  const pendingPlaybackSecRef = useRef<number>(0);
  const loggedMinutesForVideoRef = useRef<number>(0);

  const [liveSeconds, setLiveSeconds] = useState<number>(() =>
    video ? (video.completed ? video.durationSeconds : video.watchedSeconds) : 0
  );
  const [liveDuration, setLiveDuration] = useState<number>(() => video?.durationSeconds || 0);
  const [syncStatus, setSyncStatus] = useState<PlayerSyncStatus>('ready');
  const [theaterMode, setTheaterMode] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [queueSearch, setQueueSearch] = useState('');
  const [notesCopied, setNotesCopied] = useState(false);

  const prevCompletedRef = useRef<boolean>(Boolean(video?.completed));

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Sync local liveSeconds when user switches active course or video
  useEffect(() => {
    if (!video) return;
    prevCompletedRef.current = video.completed;
    setLiveSeconds(video.completed ? video.durationSeconds : video.watchedSeconds);
    setLiveDuration(video.durationSeconds);
    setSyncStatus('ready');
    setNotesCopied(false);
    lastPersistMsRef.current = 0;
    lastPlaybackTickSecRef.current = null;
    pendingPlaybackSecRef.current = 0;
    loggedMinutesForVideoRef.current = 0;
  }, [course.id, video?.id]);

  useEffect(() => {
    if (!video || isScrubbingRef.current) return;
    const prevCompleted = prevCompletedRef.current;
    prevCompletedRef.current = video.completed;

    if (!prevCompleted && video.completed) {
      setLiveSeconds(video.durationSeconds);
    } else if (prevCompleted && !video.completed) {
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

      const roundedCur = Math.max(0, Math.min(resolvedDuration, Math.round(currentSec)));
      setLiveSeconds(roundedCur);

      // Accumulate real forward watch time during playback (ignore large seeks)
      if (status === 'playing') {
        const prevTick = lastPlaybackTickSecRef.current;
        if (prevTick !== null && roundedCur > prevTick && roundedCur - prevTick <= 15) {
          pendingPlaybackSecRef.current += roundedCur - prevTick;
          if (pendingPlaybackSecRef.current >= 60) {
            const minsToLog = Math.floor(pendingPlaybackSecRef.current / 60);
            pendingPlaybackSecRef.current %= 60;
            loggedMinutesForVideoRef.current += minsToLog;
            onLogStudyMinutes(minsToLog);
          }
        }
        lastPlaybackTickSecRef.current = roundedCur;
      } else {
        lastPlaybackTickSecRef.current = null;
      }

      const now = Date.now();
      const shouldPersist =
        status === 'paused' ||
        status === 'ended' ||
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
    },
    [video, onUpdateWatchedSeconds, onLogStudyMinutes]
  );

  const handleVideoEnded = useCallback(
    (durationSec: number, ytVideoId?: string) => {
      if (!video) return;
      if (ytVideoId && video.youtubeId && ytVideoId !== video.youtubeId) return;
      const finalDur = durationSec > 10 ? Math.round(durationSec) : video.durationSeconds;
      setLiveSeconds(finalDur);
      setLiveDuration(finalDur);
      onUpdateWatchedSeconds(video.id, finalDur, finalDur);
      const totalRoundedMin = Math.max(1, Math.round(finalDur / 60));
      const remainingMinToLog = Math.max(0, totalRoundedMin - loggedMinutesForVideoRef.current);
      if (remainingMinToLog > 0) {
        loggedMinutesForVideoRef.current += remainingMinToLog;
        onLogStudyMinutes(remainingMinToLog);
      }
      pendingPlaybackSecRef.current = 0;
    },
    [video, onUpdateWatchedSeconds, onLogStudyMinutes]
  );

  const displayDuration = Math.max(1, liveDuration || (video?.durationSeconds ?? 1));
  const noteTimestamps = useMemo(
    () => (video ? extractTimestampsFromNotes(video.notes, displayDuration) : []),
    [video?.notes, displayDuration]
  );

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
      <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-12 text-center">
        <p className="text-sm text-[#3B4C75] dark:text-[#CBD5EB]">
          Çalışmak için oynatma listenizde en az bir video bulunmalıdır.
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
    }
  };

  const handleStepWatched = (deltaSeconds: number) => {
    commitSeek(watchedSec + deltaSeconds);
    if (deltaSeconds >= 60) {
      onLogStudyMinutes(Math.max(1, Math.round(deltaSeconds / 60)));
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

  const handleInsertTimestamp = () => {
    const stamp = `[${formatDurationClock(watchedSec)}] `;
    const separator = video.notes.trim().length > 0 && !video.notes.endsWith('\n') ? '\n' : '';
    const nextNotes = `${video.notes}${separator}${stamp}`.slice(0, 4000);
    onUpdateNotes(video.id, nextNotes);
  };

  const handleCopyNotes = async () => {
    if (!video.notes.trim() || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(video.notes);
      setNotesCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setNotesCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const initialResumeSeconds =
    !video.completed && video.watchedSeconds >= 1 && video.watchedSeconds < video.durationSeconds - 3
      ? video.watchedSeconds
      : 0;

  const playerColClass = theaterMode ? 'lg:col-span-12' : 'lg:col-span-7';
  const notesColClass = theaterMode ? 'lg:col-span-6' : 'lg:col-span-5';
  const queueColClass = theaterMode ? 'lg:col-span-6' : 'lg:col-span-12';

  return (
    <div className="space-y-6">
      {/* Studio Top Strip: Lesson Info, Layout Mode & Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums">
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
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] mt-1 truncate">
            {video.title}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheaterMode((m) => !m)}
            aria-pressed={theaterMode}
            title={theaterMode ? 'Standart görünüme geç' : 'Geniş görünüme geç'}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3 py-2 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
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
            className="inline-flex items-center gap-1 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3 py-2 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Önceki</span>
          </button>
          <button
            type="button"
            disabled={!nextVideo}
            onClick={() => nextVideo && onSelectVideo(nextVideo.id)}
            aria-label="Sonraki video"
            className="inline-flex items-center gap-1 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3 py-2 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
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
          className={`${playerColClass} rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] overflow-hidden`}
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
            <div className="p-6 sm:p-8 bg-[#162342] dark:bg-[#0D1529] text-[#FBFDD8] space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-[#96A9CA]">Etkileşimli Video İlerleme Takibi</p>
                  <p className="font-display text-lg font-semibold text-[#FBFDD8]">{video.title}</p>
                </div>
                <span className="font-mono text-lg font-semibold tabular-nums text-[#CFD661] shrink-0">
                  %{pct}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#CBD5EB]">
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
                  className="w-full accent-[#53A2C7] cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStepWatched(5 * 60)}
                  className="rounded-lg bg-[#243766] hover:bg-[#324E90] px-3 py-2 font-mono text-xs text-[#FBFDD8] transition-colors whitespace-nowrap"
                >
                  +5 dk ilerle
                </button>
                <button
                  type="button"
                  onClick={() => handleStepWatched(15 * 60)}
                  className="rounded-lg bg-[#243766] hover:bg-[#324E90] px-3 py-2 font-mono text-xs text-[#FBFDD8] transition-colors whitespace-nowrap"
                >
                  +15 dk ilerle
                </button>
                {watchedSec > 0 && !video.completed && (
                  <button
                    type="button"
                    onClick={() => commitSeek(0)}
                    className="rounded-lg border border-[#3A5699] px-3 py-2 text-xs text-[#CBD5EB] hover:text-[#FBFDD8] hover:border-[#53A2C7] transition-colors whitespace-nowrap"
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
              <div className="space-y-2.5 pb-4 border-b border-[#E2E6B8] dark:border-[#243766]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
                      {formatDurationClock(watchedSec)}
                    </span>
                    <span className="text-[#5A6B91] dark:text-[#96A9CA]" aria-hidden="true">
                      /
                    </span>
                    <span className="font-mono tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                      {formatDurationClock(displayDuration)}
                    </span>
                    <span className="text-[#DCE0AC] dark:text-[#2A3F73]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      data-testid="player-sync-status"
                      className="text-[#324E90] dark:text-[#53A2C7] font-medium"
                    >
                      {SYNC_STATUS_LABELS[syncStatus]}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[#162342] dark:text-[#CFD661]">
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
                  className="w-full accent-[#324E90] dark:accent-[#53A2C7] cursor-pointer"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStepWatched(-15)}
                      className="rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2 py-1 font-mono text-[11px] tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                    >
                      -15 sn
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepWatched(15)}
                      className="rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2 py-1 font-mono text-[11px] tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                    >
                      +15 sn
                    </button>
                  </div>

                  {onUpdatePlaybackSpeed && (
                    <div
                      role="group"
                      aria-label="Oynatma hızı"
                      className="flex items-center gap-1 rounded-md bg-[#EFF2C8] dark:bg-[#1A284C] p-0.5"
                    >
                      {SPEED_OPTIONS.map((speed) => {
                        const active = course.plan.playbackSpeed === speed;
                        return (
                          <button
                            key={speed}
                            type="button"
                            onClick={() => onUpdatePlaybackSpeed(speed)}
                            aria-pressed={active}
                            className={`rounded-sm px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                              active
                                ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#CFD661] font-semibold shadow-xs'
                                : 'text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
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
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    video.completed
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529]'
                  }`}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>{video.completed ? 'Tamamlandı' : 'Videoyu Tamamla'}</span>
                </button>

                {!video.completed && nextVideo && (
                  <button
                    type="button"
                    onClick={handleCompleteAndNext}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#324E90]/30 dark:border-[#53A2C7]/40 bg-[#EFF2C8] dark:bg-[#1A284C] px-3 py-2 text-xs font-semibold text-[#162342] dark:text-[#CFD661] hover:bg-[#CFD661]/40 dark:hover:bg-[#243766] transition-colors whitespace-nowrap"
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tamamla ve Sonraki</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleBookmark(video.id)}
                  aria-pressed={Boolean(video.bookmarked)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    video.bookmarked
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      : 'border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#223361]'
                  }`}
                >
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{video.bookmarked ? 'İşaretli' : 'İşaretle'}</span>
                </button>
              </div>

              {video.youtubeId && (
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeId)}&t=${Math.floor(watchedSec)}s`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6B91] hover:text-[#324E90] dark:text-[#96A9CA] dark:hover:text-[#53A2C7] transition-colors whitespace-nowrap"
                >
                  <span>YouTube&apos;da aç</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </section>

        {/* Enhanced Study Notes Panel */}
        <section
          className={`${notesColClass} rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-5 space-y-3.5`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="video-study-notes"
              className="font-display text-base font-semibold text-[#162342] dark:text-[#FBFDD8]"
            >
              Ders Notları
            </label>
            <div className="flex items-center gap-1.5">
              {video.notes.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyNotes()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2.5 py-1 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>{notesCopied ? 'Kopyalandı' : 'Kopyala'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleInsertTimestamp}
                className="inline-flex items-center gap-1 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2.5 py-1 font-mono text-xs tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] transition-colors whitespace-nowrap"
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>Zaman ekle ({formatDurationClock(watchedSec)})</span>
              </button>
            </div>
          </div>

          <textarea
            id="video-study-notes"
            rows={10}
            maxLength={4000}
            value={video.notes}
            onChange={(e) => onUpdateNotes(video.id, e.target.value)}
            placeholder="Önemli formülleri, kavramları veya tekrar edeceğiniz dakikaları ([04:15] gibi) buraya not alın..."
            className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] px-3.5 py-2.5 text-sm leading-relaxed text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:bg-white dark:focus:bg-[#1A284C] focus:outline-none resize-y"
          />

          {/* Clickable Timestamp Jump Shortcuts extracted from notes */}
          {noteTimestamps.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
                Notlardaki dakikalara hızlı atla:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {noteTimestamps.map((ts) => (
                  <button
                    key={ts.seconds}
                    type="button"
                    onClick={() => commitSeek(ts.seconds)}
                    title={ts.snippet || `${ts.label} saniyesine git`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#EFF2C8] dark:bg-[#1A284C] px-2 py-1 text-[11px] text-[#162342] dark:text-[#FBFDD8] hover:border-[#324E90] dark:hover:border-[#53A2C7] transition-colors max-w-full"
                  >
                    <span className="font-mono font-semibold tabular-nums text-[#324E90] dark:text-[#53A2C7]">
                      {ts.label}
                    </span>
                    {ts.snippet && (
                      <span className="truncate text-[#3B4C75] dark:text-[#CBD5EB] max-w-[160px]">
                        {ts.snippet}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
            <span>Notlarınız buluta otomatik kaydedilir.</span>
            <span className="font-mono tabular-nums">{video.notes.length} / 4000</span>
          </div>
        </section>

        {/* Enhanced Filterable Course Queue */}
        <section
          aria-label="Ders akışı"
          className={`${queueColClass} rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] overflow-hidden`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E2E6B8] dark:border-[#243766]">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-sm font-semibold text-[#162342] dark:text-[#FBFDD8]">
                Ders Akışı
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                {completedTotalCount} / {course.videos.length} tamamlandı
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {course.videos.length > 6 && (
                <div className="relative">
                  <Search
                    className="h-3.5 w-3.5 text-[#5A6B91] dark:text-[#96A9CA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="Derste ara..."
                    aria-label="Ders akışında ara"
                    className="w-40 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] pl-8 pr-2.5 py-1 text-xs text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center gap-1 rounded-md bg-[#EFF2C8] dark:bg-[#1A284C] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setQueueFilter('all')}
                  aria-pressed={queueFilter === 'all'}
                  className={`rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                    queueFilter === 'all'
                      ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] font-semibold shadow-xs'
                      : 'text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                  }`}
                >
                  Tümü ({course.videos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('remaining')}
                  aria-pressed={queueFilter === 'remaining'}
                  className={`rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                    queueFilter === 'remaining'
                      ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] font-semibold shadow-xs'
                      : 'text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                  }`}
                >
                  Kalan ({remainingTotalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('bookmarked')}
                  aria-pressed={queueFilter === 'bookmarked'}
                  className={`rounded-sm px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                    queueFilter === 'bookmarked'
                      ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] font-semibold shadow-xs'
                      : 'text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                  }`}
                >
                  İşaretli ({bookmarkedTotalCount})
                </button>
              </div>
            </div>
          </div>

          {filteredQueueVideos.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-[#5A6B91] dark:text-[#96A9CA]">
              Seçili filtreyle eşleşen ders videosu bulunamadı.
            </p>
          ) : (
            <ul className="divide-y divide-[#E2E6B8] dark:divide-[#243766] max-h-72 overflow-y-auto">
              {filteredQueueVideos.map(({ item, idx }) => {
                const isCurrent = item.id === video.id;
                const hasNotes = item.notes.trim().length > 0;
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
                      className={`flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'bg-[#CFD661]/30 dark:bg-[#1A284C] text-[#223668] dark:text-[#CFD661] font-semibold'
                          : 'text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F9FAD8] dark:hover:bg-[#1A284C]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.completed ? (
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-emerald-600/15 text-emerald-700 dark:text-emerald-400">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] tabular-nums text-[#5A6B91] dark:text-[#96A9CA] w-5 text-center shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        )}
                        <span
                          className={`truncate ${
                            item.completed && !isCurrent
                              ? 'line-through text-[#5A6B91] dark:text-[#96A9CA]/70'
                              : ''
                          }`}
                        >
                          {item.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {hasNotes && (
                          <FileText
                            className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]"
                            aria-label="Not içeriyor"
                          />
                        )}
                        {item.bookmarked && (
                          <Bookmark
                            className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400"
                            aria-label="İşaretli"
                          />
                        )}
                        {partialPct > 0 && (
                          <span className="font-mono text-[10px] tabular-nums text-[#324E90] dark:text-[#53A2C7]">
                            %{partialPct}
                          </span>
                        )}
                        <span className="font-mono text-[11px] tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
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
