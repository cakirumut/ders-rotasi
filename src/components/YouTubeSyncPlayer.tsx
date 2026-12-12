import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { isValidYouTubeVideoId } from '../utils/playlistParser';
import { resolveBufferingPlaybackStatus } from '../utils/videoProgress';
import { YOUTUBE_TARGET_QUALITY, applyYouTube1080pQuality } from '../utils/youtubeQuality';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: Record<string, unknown>
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  destroy(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates?(): number[];
  setPlaybackQuality?(suggestedQuality: string): void;
  setPlaybackQualityRange?(minQuality: string, maxQuality?: string): void;
  getAvailableQualityLevels?(): string[];
  getPlaybackQuality?(): string;
}

export interface YouTubeSyncPlayerHandle {
  seekTo: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  getCurrentTime: () => number | null;
}

export type PlayerSyncStatus = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';

interface PlayerSeekRequest {
  seconds: number;
  autoPlay?: boolean;
  nonce: number;
}

interface YouTubeSyncPlayerProps {
  videoId: string;
  title: string;
  initialStartSeconds: number;
  seekRequest?: PlayerSeekRequest | null;
  playbackSpeed: number;
  onLiveTime: (
    currentSeconds: number,
    durationSeconds: number,
    status: PlayerSyncStatus,
    ytVideoId?: string
  ) => void;
  onVideoEnded: (durationSeconds: number, ytVideoId?: string) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve();
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousCallback === 'function') {
        previousCallback();
      }
      resolve();
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (existingScript) {
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve();
      }
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytApiPromise = null;
      window.onYouTubeIframeAPIReady = previousCallback;
      script.remove();
      reject(new Error('YouTube oynatıcı yüklenemedi.'));
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

export const YouTubeSyncPlayer = forwardRef<YouTubeSyncPlayerHandle, YouTubeSyncPlayerProps>(
  function YouTubeSyncPlayer(
    { videoId, title, initialStartSeconds, seekRequest, playbackSpeed, onLiveTime, onVideoEnded },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const pollTimerRef = useRef<number | null>(null);
    const [embedError, setEmbedError] = useState<string | null>(null);

    const onLiveTimeRef = useRef(onLiveTime);
    const onVideoEndedRef = useRef(onVideoEnded);
    const speedRef = useRef(playbackSpeed);
    const initialStartRef = useRef(initialStartSeconds);
    const pendingInitialSeekRef = useRef(0);
    const autoPlayOnReadyRef = useRef(Boolean(seekRequest?.autoPlay));
    const latestSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
    const appliedSeekNonceRef = useRef<number | null>(null);

    // Sync synchronously during render so the [videoId] mount effect reads the latest target start/autoplay
    initialStartRef.current = initialStartSeconds;
    autoPlayOnReadyRef.current = Boolean(seekRequest?.autoPlay);
    latestSeekNonceRef.current = seekRequest?.nonce ?? null;

    useEffect(() => {
      onLiveTimeRef.current = onLiveTime;
    }, [onLiveTime]);

    useEffect(() => {
      onVideoEndedRef.current = onVideoEnded;
    }, [onVideoEnded]);

    useEffect(() => {
      speedRef.current = playbackSpeed;
      const p = playerRef.current;
      if (p) {
        try {
          p.setPlaybackRate(playbackSpeed);
        } catch {
          // ignore if player not ready yet
        }
      }
    }, [playbackSpeed]);

    useEffect(() => {
      if (!seekRequest) return;
      if (appliedSeekNonceRef.current === seekRequest.nonce) return;
      const p = playerRef.current;
      if (!p) return;

      appliedSeekNonceRef.current = seekRequest.nonce;
      const targetSec = Math.max(0, Math.round(seekRequest.seconds));
      pendingInitialSeekRef.current = 0;
      try {
        applyYouTube1080pQuality(p);
        p.seekTo(targetSec, true);
        if (seekRequest.autoPlay) {
          p.playVideo();
        }
      } catch {
        // ignore if player not ready yet
      }
    }, [seekRequest]);

    useImperativeHandle(
      ref,
      () => ({
        seekTo: (seconds: number) => {
          const p = playerRef.current;
          if (!p) return;
          pendingInitialSeekRef.current = 0;
          try {
            p.seekTo(Math.max(0, seconds), true);
          } catch {
            // ignore if player not ready
          }
        },
        play: () => {
          try {
            playerRef.current?.playVideo();
          } catch {
            // ignore
          }
        },
        pause: () => {
          try {
            playerRef.current?.pauseVideo();
          } catch {
            // ignore
          }
        },
        getCurrentTime: () => {
          const p = playerRef.current;
          if (!p) return null;
          try {
            const cur = p.getCurrentTime();
            return Number.isFinite(cur) ? cur : null;
          } catch {
            return null;
          }
        },
      }),
      []
    );

    useEffect(() => {
      if (!isValidYouTubeVideoId(videoId)) return;

      let cancelled = false;
      let wasPlaying = false;
      appliedSeekNonceRef.current = latestSeekNonceRef.current;
      pendingInitialSeekRef.current =
        initialStartRef.current >= 1 ? Math.floor(initialStartRef.current) : 0;
      let qualityForceCount = 0;
      let startupQualityTimers: number[] = [];
      let scheduledStartupQuality = false;
      const mountedAtMs = Date.now();

      const clearStartupQualityTimers = () => {
        for (const id of startupQualityTimers) {
          window.clearTimeout(id);
        }
        startupQualityTimers = [];
      };

      const enforce1080pQuality = (target: YTPlayerInstance): string => {
        try {
          return applyYouTube1080pQuality(target);
        } catch {
          return YOUTUBE_TARGET_QUALITY;
        }
      };

      const scheduleStartupQualityEnforcement = (target: YTPlayerInstance) => {
        if (scheduledStartupQuality) return;
        scheduledStartupQuality = true;
        // YouTube's adaptive bitrate engine frequently downgrades right after first PLAYING;
        // re-pin 1080p across the initial startup window so playback opens and stays sharp.
        for (const delayMs of [350, 1100, 2400]) {
          const id = window.setTimeout(() => {
            if (cancelled || playerRef.current !== target) return;
            enforce1080pQuality(target);
          }, delayMs);
          startupQualityTimers.push(id);
        }
      };

      setEmbedError(null);
      onLiveTimeRef.current(initialStartRef.current, 0, 'loading', videoId);

      const stopPolling = () => {
        if (pollTimerRef.current !== null) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      };

      const startPolling = () => {
        stopPolling();
        pollTimerRef.current = window.setInterval(() => {
          const p = playerRef.current;
          if (!p || cancelled) return;
          try {
            const current = p.getCurrentTime();
            const duration = p.getDuration();
            if (pendingInitialSeekRef.current >= 2 && (!Number.isFinite(current) || current < 1)) {
              return;
            }
            if (Number.isFinite(current)) {
              onLiveTimeRef.current(
                current,
                Number.isFinite(duration) ? duration : 0,
                'playing',
                videoId
              );
            }
          } catch {
            // ignore transient state errors
          }
        }, 400);
      };

      loadYouTubeIframeApi()
        .then(() => {
          if (cancelled || !containerRef.current || !window.YT) return;

          // Mount into a fresh inner div so React owns containerRef cleanly
          containerRef.current.innerHTML = '';
          const mountNode = document.createElement('div');
          mountNode.style.width = '100%';
          mountNode.style.height = '100%';
          containerRef.current.appendChild(mountNode);

          const startAt =
            initialStartRef.current >= 1 ? Math.floor(initialStartRef.current) : undefined;
          pendingInitialSeekRef.current = startAt ?? 0;

          const player = new window.YT.Player(mountNode, {
            // Standard youtube.com host preserves signed-in YouTube / Katıl membership session cookies
            host: 'https://www.youtube.com',
            videoId,
            width: '100%',
            height: '100%',
            playerVars: {
              rel: 0,
              modestbranding: 1,
              enablejsapi: 1,
              vq: 'hd1080',
              origin: window.location.origin,
              ...(startAt ? { start: startAt } : {}),
            },
            events: {
              onReady: (event: { target: YTPlayerInstance }) => {
                if (cancelled) return;
                try {
                  event.target.setPlaybackRate(speedRef.current);
                  enforce1080pQuality(event.target);
                  const dur = event.target.getDuration();
                  const cur = event.target.getCurrentTime();
                  onLiveTimeRef.current(
                    Number.isFinite(cur) && cur > 0 ? cur : initialStartRef.current,
                    Number.isFinite(dur) ? dur : 0,
                    'ready',
                    videoId
                  );
                  if (autoPlayOnReadyRef.current) {
                    event.target.playVideo();
                  }
                } catch {
                  onLiveTimeRef.current(initialStartRef.current, 0, 'ready', videoId);
                }
              },
              onPlaybackQualityChange: (event: { data: string; target: YTPlayerInstance }) => {
                if (cancelled) return;
                const withinStartupWindow = Date.now() - mountedAtMs < 12000;
                if (withinStartupWindow && qualityForceCount < 6 && event.data !== YOUTUBE_TARGET_QUALITY) {
                  qualityForceCount += 1;
                  enforce1080pQuality(event.target);
                }
              },
              onStateChange: (event: { data: number; target: YTPlayerInstance }) => {
                if (cancelled || !window.YT) return;
                const state = event.data;
                const PS = window.YT.PlayerState;
                if (state === PS.CUED || state === PS.BUFFERING || state === PS.PLAYING) {
                  enforce1080pQuality(event.target);
                  if (state === PS.PLAYING) {
                    scheduleStartupQualityEnforcement(event.target);
                  }
                }
                let cur = 0;
                let dur = 0;
                try {
                  cur = event.target.getCurrentTime();
                  dur = event.target.getDuration();
                } catch {
                  // ignore
                }

                if (state === PS.PLAYING) {
                  wasPlaying = true;
                  if (
                    pendingInitialSeekRef.current >= 2 &&
                    (!Number.isFinite(cur) || cur < pendingInitialSeekRef.current - 3)
                  ) {
                    const resumeTarget = pendingInitialSeekRef.current;
                    pendingInitialSeekRef.current = 0;
                    try {
                      event.target.seekTo(resumeTarget, true);
                    } catch {
                      // ignore
                    }
                    onLiveTimeRef.current(
                      resumeTarget,
                      Number.isFinite(dur) ? dur : 0,
                      'playing',
                      videoId
                    );
                  } else {
                    pendingInitialSeekRef.current = 0;
                    onLiveTimeRef.current(
                      Number.isFinite(cur) ? cur : 0,
                      Number.isFinite(dur) ? dur : 0,
                      'playing',
                      videoId
                    );
                  }
                  startPolling();
                } else if (state === PS.PAUSED) {
                  wasPlaying = false;
                  stopPolling();
                  const safePausedCur =
                    pendingInitialSeekRef.current >= 2 && (!Number.isFinite(cur) || cur < 1)
                      ? pendingInitialSeekRef.current
                      : Number.isFinite(cur)
                        ? cur
                        : 0;
                  onLiveTimeRef.current(
                    safePausedCur,
                    Number.isFinite(dur) ? dur : 0,
                    'paused',
                    videoId
                  );
                } else if (state === PS.ENDED) {
                  wasPlaying = false;
                  pendingInitialSeekRef.current = 0;
                  stopPolling();
                  const finalDur = Number.isFinite(dur) && dur > 0 ? dur : cur;
                  onLiveTimeRef.current(finalDur, finalDur, 'ended', videoId);
                  onVideoEndedRef.current(finalDur, videoId);
                } else if (state === PS.BUFFERING) {
                  const safeBufCur =
                    pendingInitialSeekRef.current >= 2 && (!Number.isFinite(cur) || cur < 1)
                      ? pendingInitialSeekRef.current
                      : Number.isFinite(cur)
                        ? cur
                        : 0;
                  onLiveTimeRef.current(
                    safeBufCur,
                    Number.isFinite(dur) ? dur : 0,
                    resolveBufferingPlaybackStatus(wasPlaying),
                    videoId
                  );
                }
              },
              onError: (event: { data: number }) => {
                if (cancelled) return;
                wasPlaying = false;
                stopPolling();
                const code = event.data;
                if (code === 101 || code === 150 || code === 153) {
                  setEmbedError(
                    'Bu video kanal sahibi tarafından gömülü oynatmaya kapatılmış veya tarayıcıda YouTube oturumu gerektiriyor. YouTube üzerinde açıp izleyebilirsin.'
                  );
                } else {
                  setEmbedError(
                    'Video oynatıcıda açılamadı. Üyelik (Katıl) videosuysa bu tarayıcıda YouTube hesabının açık olduğundan emin ol.'
                  );
                }
                onLiveTimeRef.current(initialStartRef.current, 0, 'error', videoId);
              },
            },
          });

          playerRef.current = player;
        })
        .catch(() => {
          if (!cancelled) {
            setEmbedError('YouTube oynatıcısı yüklenemedi.');
            onLiveTimeRef.current(initialStartRef.current, 0, 'error', videoId);
          }
        });

      return () => {
        cancelled = true;
        clearStartupQualityTimers();
        stopPolling();
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // ignore
          }
          playerRef.current = null;
        }
      };
    }, [videoId]);

    if (!isValidYouTubeVideoId(videoId)) return null;

    return (
      <div className="relative aspect-video w-full bg-[#061A1F]">
        <div
          ref={containerRef}
          aria-label={`${title} video oynatıcısı`}
          className="h-full w-full"
        />
        {embedError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#061A1F] p-6 text-center text-[#E6F3F1]">
            <p className="max-w-md text-xs sm:text-sm leading-relaxed text-[#C2DAD8]">{embedError}</p>
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#4CC3D1] px-4 py-2 text-xs sm:text-sm font-semibold text-[#061A1F] hover:bg-[#6FD3DE] transition-colors"
            >
              <span>YouTube&apos;da İzle</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    );
  }
);
