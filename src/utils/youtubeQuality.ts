export const YOUTUBE_TARGET_QUALITY = 'hd1080' as const;

const YOUTUBE_QUALITY_FALLBACK_ORDER = [
  'hd1080',
  'hd720',
  'large',
  'medium',
  'small',
  'tiny',
] as const;

export interface YouTubeQualityController {
  getAvailableQualityLevels?(): string[];
  getPlaybackQuality?(): string;
  setPlaybackQuality?(suggestedQuality: string): void;
  setPlaybackQualityRange?(minQuality: string, maxQuality?: string): void;
}

/**
 * Selects 'hd1080' whenever available (or when available levels haven't loaded yet),
 * falling back cleanly to the highest available resolution if a video doesn't offer 1080p.
 */
export function resolvePreferredYouTubeQuality(availableLevels?: readonly string[]): string {
  if (!availableLevels || availableLevels.length === 0) {
    return YOUTUBE_TARGET_QUALITY;
  }
  if (availableLevels.includes(YOUTUBE_TARGET_QUALITY)) {
    return YOUTUBE_TARGET_QUALITY;
  }
  const fallback = YOUTUBE_QUALITY_FALLBACK_ORDER.find((q) => availableLevels.includes(q));
  if (fallback) {
    return fallback;
  }
  const firstKnown = availableLevels.find((q) => q && q !== 'auto' && q !== 'default');
  return firstKnown ?? YOUTUBE_TARGET_QUALITY;
}

/**
 * Applies both `setPlaybackQualityRange(q, q)` (which pins YouTube's ABR floor/ceiling)
 * and `setPlaybackQuality(q)` so videos open and stay at 1080p whenever available.
 */
export function applyYouTube1080pQuality(player: YouTubeQualityController): string {
  const available = player.getAvailableQualityLevels?.() ?? [];
  const desired = resolvePreferredYouTubeQuality(available);
  const current = player.getPlaybackQuality?.();

  if (typeof player.setPlaybackQualityRange === 'function') {
    player.setPlaybackQualityRange(desired, desired);
  }
  if (typeof player.setPlaybackQuality === 'function' && current !== desired) {
    player.setPlaybackQuality(desired);
  }
  return desired;
}
