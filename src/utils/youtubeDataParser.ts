import { isValidYouTubeVideoId, parseDurationText } from './playlistParser.ts';

export interface ExtractedYouTubeVideo {
  youtubeId: string;
  title: string;
  durationSeconds: number;
  channel: string;
  thumbnailUrl: string;
}

export interface ParsedYouTubePage {
  title: string;
  channel: string;
  videos: ExtractedYouTubeVideo[];
  continuationToken: string | null;
  truncated?: boolean;
}

function readTextRuns(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.content === 'string') return obj.content.trim();
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, unknown>).text
          : ''
      )
      .join('')
      .trim();
  }
  return '';
}

function extractDurationFromLockup(lockup: Record<string, unknown>): number {
  const contentImage = lockup.contentImage as Record<string, unknown> | undefined;
  const thumbVm = contentImage?.thumbnailViewModel as Record<string, unknown> | undefined;
  const overlays = Array.isArray(thumbVm?.overlays) ? thumbVm.overlays : [];

  for (const overlay of overlays) {
    if (!overlay || typeof overlay !== 'object') continue;
    const bottomOverlay = (overlay as Record<string, unknown>).thumbnailBottomOverlayViewModel as
      | Record<string, unknown>
      | undefined;
    const badges = Array.isArray(bottomOverlay?.badges) ? bottomOverlay.badges : [];

    for (const badge of badges) {
      if (!badge || typeof badge !== 'object') continue;
      const badgeVm = (badge as Record<string, unknown>).thumbnailBadgeViewModel as
        | Record<string, unknown>
        | undefined;
      if (!badgeVm) continue;

      if (typeof badgeVm.text === 'string') {
        const secs = parseDurationText(badgeVm.text);
        if (secs > 0) return secs;
      }

      const accLabel = (
        (badgeVm.rendererContext as Record<string, unknown> | undefined)?.accessibilityContext as
          | Record<string, unknown>
          | undefined
      )?.label;
      if (typeof accLabel === 'string') {
        const secs = parseDurationText(accLabel);
        if (secs > 0) return secs;
      }
    }
  }

  return 0;
}

function extractVideoFromLockup(
  lockup: Record<string, unknown>,
  fallbackChannel: string
): ExtractedYouTubeVideo | null {
  const contentType = lockup.contentType;
  if (typeof contentType === 'string' && contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') {
    return null;
  }

  const videoId = lockup.contentId;
  if (!isValidYouTubeVideoId(videoId)) return null;

  const metadata = lockup.metadata as Record<string, unknown> | undefined;
  const lockupMeta = metadata?.lockupMetadataViewModel as Record<string, unknown> | undefined;
  const title = readTextRuns(lockupMeta?.title);
  if (
    !title ||
    title === '[Deleted video]' ||
    title === '[Private video]' ||
    title === '[Silinmiş video]' ||
    title === '[Gizli video]'
  ) {
    return null;
  }

  const durationSeconds = extractDurationFromLockup(lockup);

  return {
    youtubeId: videoId,
    title,
    durationSeconds: durationSeconds > 0 ? durationSeconds : 600,
    channel: fallbackChannel,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
}

function extractVideoFromLegacyRenderer(
  renderer: Record<string, unknown>,
  fallbackChannel: string
): ExtractedYouTubeVideo | null {
  const videoId = renderer.videoId;
  if (!isValidYouTubeVideoId(videoId)) return null;

  const title = readTextRuns(renderer.title);
  if (
    !title ||
    title === '[Deleted video]' ||
    title === '[Private video]' ||
    title === '[Silinmiş video]' ||
    title === '[Gizli video]'
  ) {
    return null;
  }

  let durationSeconds = 0;
  if (typeof renderer.lengthSeconds === 'string' && /^\d+$/.test(renderer.lengthSeconds)) {
    durationSeconds = Number(renderer.lengthSeconds);
  } else if (
    typeof renderer.lengthSeconds === 'number' &&
    Number.isFinite(renderer.lengthSeconds)
  ) {
    durationSeconds = Math.max(0, Math.round(renderer.lengthSeconds));
  } else {
    durationSeconds = parseDurationText(readTextRuns(renderer.lengthText));
  }

  const channel = readTextRuns(renderer.shortBylineText) || fallbackChannel;

  return {
    youtubeId: videoId,
    title,
    durationSeconds: durationSeconds > 0 ? durationSeconds : 600,
    channel,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
}

/**
 * Extracts playlist metadata, videos (supporting both modern `lockupViewModel`
 * and legacy `playlistVideoRenderer` formats), and any pagination continuation token
 * from a YouTube browse/ytInitialData JSON payload.
 */
export function parseYouTubePlaylistData(
  data: Record<string, unknown>,
  fallbackChannel = 'YouTube Kanalı'
): ParsedYouTubePage {
  const metadata = (data.metadata as Record<string, unknown> | undefined)
    ?.playlistMetadataRenderer as Record<string, unknown> | undefined;
  const headerObj = data.header as Record<string, unknown> | undefined;
  const playlistHeader = headerObj?.playlistHeaderRenderer as Record<string, unknown> | undefined;
  const pageHeader = headerObj?.pageHeaderRenderer as Record<string, unknown> | undefined;

  const title =
    (typeof metadata?.title === 'string' && metadata.title.trim()) ||
    readTextRuns(playlistHeader?.title) ||
    (typeof pageHeader?.pageTitle === 'string' && pageHeader.pageTitle.trim()) ||
    'YouTube Oynatma Listesi';

  const channel =
    readTextRuns(playlistHeader?.ownerText) ||
    readTextRuns((playlistHeader?.byline as unknown[] | undefined)?.[0]) ||
    fallbackChannel;

  const MAX_VIDLIST_SIZE = 250;
  const videos: ExtractedYouTubeVideo[] = [];
  const seenIds = new Set<string>();
  let continuationToken: string | null = null;
  let truncated = false;

  const walk = (node: unknown, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 35 || truncated) return;

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
        if (truncated) return;
      }
      return;
    }

    const record = node as Record<string, unknown>;

    // Modern YouTube playlist item (2025/2026+)
    if (record.lockupViewModel && typeof record.lockupViewModel === 'object') {
      const extracted = extractVideoFromLockup(
        record.lockupViewModel as Record<string, unknown>,
        channel
      );
      if (extracted && !seenIds.has(extracted.youtubeId)) {
        if (videos.length >= MAX_VIDLIST_SIZE) {
          truncated = true;
          return;
        }
        seenIds.add(extracted.youtubeId);
        videos.push(extracted);
      }
      return;
    }

    // Legacy YouTube playlist item
    if (record.playlistVideoRenderer && typeof record.playlistVideoRenderer === 'object') {
      const extracted = extractVideoFromLegacyRenderer(
        record.playlistVideoRenderer as Record<string, unknown>,
        channel
      );
      if (extracted && !seenIds.has(extracted.youtubeId)) {
        if (videos.length >= MAX_VIDLIST_SIZE) {
          truncated = true;
          return;
        }
        seenIds.add(extracted.youtubeId);
        videos.push(extracted);
      }
      return;
    }

    // Modern continuation token (lockup lists)
    if (!continuationToken && record.continuationItemViewModel && typeof record.continuationItemViewModel === 'object') {
      const civm = record.continuationItemViewModel as Record<string, unknown>;
      const outerCmd = civm.continuationCommand as Record<string, unknown> | undefined;
      const innertube = outerCmd?.innertubeCommand as Record<string, unknown> | undefined;
      const innerCmd = innertube?.continuationCommand as Record<string, unknown> | undefined;
      const token =
        (typeof innerCmd?.token === 'string' && innerCmd.token) ||
        (typeof outerCmd?.token === 'string' && outerCmd.token) ||
        null;
      if (token) {
        continuationToken = token;
        if (videos.length >= MAX_VIDLIST_SIZE) {
          truncated = true;
        }
      }
      return;
    }

    // Legacy continuation token
    if (!continuationToken && record.continuationItemRenderer && typeof record.continuationItemRenderer === 'object') {
      const cir = record.continuationItemRenderer as Record<string, unknown>;
      const endpoint = cir.continuationEndpoint as Record<string, unknown> | undefined;
      const cmd = endpoint?.continuationCommand as Record<string, unknown> | undefined;
      if (typeof cmd?.token === 'string' && cmd.token) {
        continuationToken = cmd.token;
        if (videos.length >= MAX_VIDLIST_SIZE) {
          truncated = true;
        }
      }
      return;
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === 'object') {
        walk(val, depth + 1);
        if (truncated) return;
      }
    }
  };

  walk(data);

  return {
    title,
    channel,
    videos,
    continuationToken,
    ...(truncated ? { truncated: true } : {}),
  };
}
