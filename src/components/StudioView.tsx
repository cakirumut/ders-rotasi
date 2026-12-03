import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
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
}

const TIMER_PRESETS = [
  { id: 'pomodoro', label: 'Pomodoro (25 dk)', seconds: 25 * 60 },
  { id: 'deep', label: 'Derin Odak (50 dk)', seconds: 50 * 60 },
  { id: 'break', label: 'Kısa Mola (5 dk)', seconds: 5 * 60 },
] as const;

const SYNC_STATUS_LABELS: Record<PlayerSyncStatus, string> = {
  loading: 'Oynatıcı hazırlanıyor',
  ready: 'Anlık senkronize · Hazır',
  playing: 'Anlık senkronize · Oynatılıyor',
  paused: 'Anlık senkronize · Duraklatıldı',
  ended: 'Video tamamlandı',
  error: 'Manuel ilerleme modu',
};

export function StudioView({
  course,
  activeVideoId,
  onSelectVideo,
  onToggleComplete,
  onToggleBookmark,
  onUpdateWatchedSeconds,
  onUpdateNotes,
  onLogStudyMinutes,
}: StudioViewProps) {
  const activeIndex = Math.max(
    0,
    course.videos.findIndex((v) => v.id === activeVideoId)
  );
  const video = course.videos[activeIndex] ?? course.videos[0] ?? null;

  const playerRef = useRef<YouTubeSyncPlayerHandle | null>(null);
  const lastPersistMsRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);

  const [liveSeconds, setLiveSeconds] = useState<number>(() =>
    video ? (video.completed ? video.durationSeconds : video.watchedSeconds) : 0
  );
  const [liveDuration, setLiveDuration] = useState<number>(() => video?.durationSeconds || 0);
  const [syncStatus, setSyncStatus] = useState<PlayerSyncStatus>('ready');

  const [presetId, setPresetId] = useState<'pomodoro' | 'deep' | 'break'>('pomodoro');
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  const prevCompletedRef = useRef<boolean>(Boolean(video?.completed));

  // Sync local liveSeconds when user switches active video or toggles completion externally
  useEffect(() => {
    if (!video) return;
    prevCompletedRef.current = video.completed;
    setLiveSeconds(video.completed ? video.durationSeconds : video.watchedSeconds);
    setLiveDuration(video.durationSeconds);
    setSyncStatus('ready');
    lastPersistMsRef.current = 0;
  }, [video?.id]);

  useEffect(() => {
    if (!video || isScrubbingRef.current) return;
    const becameCompleted = !prevCompletedRef.current && video.completed;
    prevCompletedRef.current = video.completed;

    if (becameCompleted) {
      setLiveSeconds(video.durationSeconds);
    } else if (syncStatus !== 'playing') {
      setLiveSeconds(video.completed ? video.durationSeconds : video.watchedSeconds);
    }
  }, [video?.completed, video?.watchedSeconds, video?.durationSeconds, syncStatus]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          if (presetId !== 'break') {
            onLogStudyMinutes(presetId === 'deep' ? 50 : 25);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning, presetId, onLogStudyMinutes]);

  const handleSelectPreset = (id: 'pomodoro' | 'deep' | 'break') => {
    const found = TIMER_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(id);
    setTimerRunning(false);
    setTimerSecondsLeft(found.seconds);
  };

  const handleLiveTime = useCallback(
    (currentSec: number, durationSec: number, status: PlayerSyncStatus) => {
      if (!video) return;
      setSyncStatus(status);

      const resolvedDuration =
        durationSec > 10 ? Math.round(durationSec) : video.durationSeconds;
      if (durationSec > 10) {
        setLiveDuration(resolvedDuration);
      }

      if (isScrubbingRef.current) return;

      const roundedCur = Math.max(0, Math.min(resolvedDuration, Math.round(currentSec)));
      setLiveSeconds(roundedCur);

      const now = Date.now();
      const shouldPersist =
        status === 'paused' ||
        status === 'ended' ||
        now - lastPersistMsRef.current >= 2000;

      const hasDurationUpdate = durationSec > 10 && resolvedDuration !== video.durationSeconds;
      const hasProgressChange =
        roundedCur !== video.watchedSeconds || hasDurationUpdate || (status === 'ended' && !video.completed);

      if (shouldPersist && hasProgressChange && (roundedCur > 0 || status === 'paused' || status === 'ended')) {
        lastPersistMsRef.current = now;
        onUpdateWatchedSeconds(
          video.id,
          roundedCur,
          durationSec > 10 ? resolvedDuration : undefined
        );
      }
    },
    [video, onUpdateWatchedSeconds]
  );

  const handleVideoEnded = useCallback(
    (durationSec: number) => {
      if (!video) return;
      const finalDur = durationSec > 10 ? Math.round(durationSec) : video.durationSeconds;
      setLiveSeconds(finalDur);
      setLiveDuration(finalDur);
      onUpdateWatchedSeconds(video.id, finalDur, finalDur);
      onLogStudyMinutes(Math.max(1, Math.round(finalDur / 60)));
    },
    [video, onUpdateWatchedSeconds, onLogStudyMinutes]
  );

  if (!video) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-12 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Çalışmak için oynatma listenizde en az bir video bulunmalıdır.
        </p>
      </div>
    );
  }

  const hasYouTubePlayer = isValidYouTubeVideoId(video.youtubeId);
  const displayDuration = Math.max(1, liveDuration || video.durationSeconds);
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

  const handleInsertTimestamp = () => {
    const stamp = `[${formatDurationClock(watchedSec)}] `;
    const separator = video.notes.trim().length > 0 && !video.notes.endsWith('\n') ? '\n' : '';
    onUpdateNotes(video.id, `${video.notes}${separator}${stamp}`);
  };

  const initialResumeSeconds =
    !video.completed && video.watchedSeconds > 3 && video.watchedSeconds < video.durationSeconds - 5
      ? video.watchedSeconds
      : 0;

  return (
    <div className="space-y-6">
      {/* Studio Top Strip: Video Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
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
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-1 truncate">
            {video.title}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!prevVideo}
            onClick={() => prevVideo && onSelectVideo(prevVideo.id)}
            aria-label="Önceki video"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Önceki</span>
          </button>
          <button
            type="button"
            disabled={!nextVideo}
            onClick={() => nextVideo && onSelectVideo(nextVideo.id)}
            aria-label="Sonraki video"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <span>Sonraki</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Video Player / Interactive Progress Scrubber + Quick Course Queue */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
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
              <div className="p-6 sm:p-8 bg-slate-900 dark:bg-slate-950 text-slate-100 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-400">Etkileşimli Video İlerleme Takibi</p>
                    <p className="font-display text-lg font-semibold text-white">{video.title}</p>
                  </div>
                  <span className="font-mono text-lg font-semibold tabular-nums text-teal-400 shrink-0">
                    %{pct}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-300">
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
                    className="w-full accent-teal-400 cursor-pointer"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleStepWatched(5 * 60)}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 font-mono text-xs text-slate-100 transition-colors whitespace-nowrap"
                  >
                    +5 dk ilerle
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepWatched(15 * 60)}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 font-mono text-xs text-slate-100 transition-colors whitespace-nowrap"
                  >
                    +15 dk ilerle
                  </button>
                  {watchedSec > 0 && !video.completed && (
                    <button
                      type="button"
                      onClick={() => commitSeek(0)}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap"
                    >
                      Sıfırla
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Action Bar & Live-Synced Progress Slider below YouTube Player */}
            <div className="p-5 space-y-4">
              {hasYouTubePlayer && (
                <div className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatDurationClock(watchedSec)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        /
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDurationClock(displayDuration)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span
                        data-testid="player-sync-status"
                        className="text-teal-700 dark:text-teal-400 font-medium"
                      >
                        {SYNC_STATUS_LABELS[syncStatus]}
                      </span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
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
                    className="w-full accent-teal-600 dark:accent-teal-500 cursor-pointer"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStepWatched(-15)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        -15 sn
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepWatched(15)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        +15 sn
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Kaydırıcıyı sürükleyerek videoda istediğiniz saniyeye atlayabilirsiniz.
                    </span>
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
                        : 'bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500'
                    }`}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>{video.completed ? 'Tamamlandı' : 'Videoyu Tamamla'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleBookmark(video.id)}
                    aria-pressed={Boolean(video.bookmarked)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      video.bookmarked
                        ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-400 transition-colors whitespace-nowrap"
                  >
                    <span>YouTube&apos;da aç</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </section>

          {/* Compact Playlist Queue inside Studio */}
          <section
            aria-label="Ders akışı"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ders Akışı
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {course.videos.filter((v) => v.completed).length} / {course.videos.length} tamamlandı
              </span>
            </div>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {course.videos.map((item, idx) => {
                const isCurrent = item.id === video.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectVideo(item.id)}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={`flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'bg-teal-50/80 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-[11px] tabular-nums text-slate-400 w-5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`truncate ${
                            item.completed && !isCurrent
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : ''
                          }`}
                        >
                          {item.title}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                        {formatDurationClock(item.durationSeconds)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* Right 5 Cols: Focus Timer & Video Study Notes */}
        <div className="lg:col-span-5 space-y-6">
          {/* Focus Timer */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Odak Zamanlayıcı
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {timerRunning ? 'Çalışılıyor' : 'Hazır'}
              </span>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  aria-pressed={presetId === preset.id}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    presetId === preset.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {preset.id === 'pomodoro' ? '25 dk' : preset.id === 'deep' ? '50 dk' : '5 dk mola'}
                </button>
              ))}
            </div>

            <div
              data-testid="focus-timer-display"
              className="py-3 text-center font-mono text-4xl font-semibold tabular-nums tracking-tight text-slate-900 dark:text-slate-100"
            >
              {formatDurationClock(timerSecondsLeft)}
            </div>

            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors whitespace-nowrap"
              >
                {timerRunning ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Duraklat</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Başlat</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleSelectPreset(presetId)}
                aria-label="Zamanlayıcıyı sıfırla"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sıfırla</span>
              </button>
            </div>
          </section>

          {/* Study Notes */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="video-study-notes"
                className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Ders Notları
              </label>
              <button
                type="button"
                onClick={handleInsertTimestamp}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 transition-colors whitespace-nowrap"
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>Zaman ekle ({formatDurationClock(watchedSec)})</span>
              </button>
            </div>

            <textarea
              id="video-study-notes"
              rows={6}
              value={video.notes}
              onChange={(e) => onUpdateNotes(video.id, e.target.value)}
              placeholder="Önemli formülleri, kavramları veya tekrar edeceğiniz dakikaları buraya not alın..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none resize-y"
            />
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Notlarınız Google hesabınızla Firebase veritabanına otomatik olarak kaydedilir.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
