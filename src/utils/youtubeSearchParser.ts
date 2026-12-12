export type YouTubeSearchSort = 'relevance' | 'recent' | 'views';

export interface YouTubePlaylistSearchResult {
  playlistId: string;
  title: string;
  channel: string;
  videoCount: number | null;
  videoCountLabel: string;
  updatedText?: string;
  sampleVideoTitle?: string;
  thumbnailUrl: string;
  sourceUrl: string;
}

const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;

const ALLOWED_THUMBNAIL_HOSTS = new Set([
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'i9.ytimg.com',
  'img.youtube.com',
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
]);

/**
 * YouTube InnerTube protobuf filter parameters:
 * - relevance: type = playlist (EgIQAw==)
 * - recent: sort = upload date + type = playlist (CAISAhAD)
 * - views: sort = view count + type = playlist (CAMSAhAD)
 */
export const YOUTUBE_SEARCH_SORT_PARAMS: Record<YouTubeSearchSort, string> = {
  relevance: 'EgIQAw==',
  recent: 'CAISAhAD',
  views: 'CAMSAhAD',
};

export function normalizeSearchSort(raw: unknown): YouTubeSearchSort {
  if (raw === 'recent' || raw === 'views' || raw === 'relevance') {
    return raw;
  }
  return 'relevance';
}

export function normalizeSearchQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function isValidYouTubeThumbnailUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_THUMBNAIL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function parseVideoCountText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d[\d.,]*)/);
  if (!match) return null;
  const digits = match[1].replace(/[.,]/g, '');
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function readText(node: unknown): string {
  if (typeof node === 'string') return node.trim();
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

function pickBestThumbnailUrl(sources: unknown): string {
  if (!Array.isArray(sources)) return '';
  const validSources: { url: string; width: number }[] = [];
  for (const item of sources) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (isValidYouTubeThumbnailUrl(obj.url)) {
      const width = typeof obj.width === 'number' && Number.isFinite(obj.width) ? obj.width : 0;
      validSources.push({ url: obj.url, width });
    }
  }
  if (validSources.length === 0) return '';
  // Prefer a crisp medium-res thumbnail (~360-720px) for fast modal loading
  validSources.sort((a, b) => a.width - b.width);
  const medium = validSources.find((s) => s.width >= 320);
  return (medium || validSources[validSources.length - 1]).url;
}

function extractBadgeTextFromOverlays(overlays: unknown): string {
  if (!Array.isArray(overlays)) return '';
  for (const overlay of overlays) {
    if (!overlay || typeof overlay !== 'object') continue;
    const rec = overlay as Record<string, unknown>;
    const badgeOverlay = rec.thumbnailOverlayBadgeViewModel as Record<string, unknown> | undefined;
    const badges = Array.isArray(badgeOverlay?.thumbnailBadges)
      ? badgeOverlay.thumbnailBadges
      : Array.isArray(
            (rec.thumbnailBottomOverlayViewModel as Record<string, unknown> | undefined)?.badges
          )
        ? ((rec.thumbnailBottomOverlayViewModel as Record<string, unknown>).badges as unknown[])
        : [];

    for (const badge of badges) {
      if (!badge || typeof badge !== 'object') continue;
      const vm = (badge as Record<string, unknown>).thumbnailBadgeViewModel as
        | Record<string, unknown>
        | undefined;
      if (vm && typeof vm.text === 'string' && vm.text.trim()) {
        return vm.text.trim();
      }
    }
  }
  return '';
}

function isUpdatedTimeHint(text: string): boolean {
  return /(güncellendi|önce|updated|ago|bugün|dün|today|yesterday)/i.test(text);
}

function isGenericPlaylistLabel(text: string): boolean {
  return /^(oynatma listesi|kurs|playlist|course|mix|dersin tamamını göster|oynatma listesinin tamamını görüntüle|view full playlist|view full course)$/i.test(
    text.trim()
  );
}

function extractPlaylistFromLockup(
  lockup: Record<string, unknown>
): YouTubePlaylistSearchResult | null {
  const contentType = lockup.contentType;
  if (
    typeof contentType === 'string' &&
    contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST' &&
    contentType !== 'LOCKUP_CONTENT_TYPE_COURSE'
  ) {
    return null;
  }

  const playlistId = typeof lockup.contentId === 'string' ? lockup.contentId.trim() : '';
  if (!PLAYLIST_ID_REGEX.test(playlistId)) return null;

  const metadata = lockup.metadata as Record<string, unknown> | undefined;
  const lockupMeta = metadata?.lockupMetadataViewModel as Record<string, unknown> | undefined;
  const title = readText(lockupMeta?.title);
  if (!title) return null;

  const contentImage = lockup.contentImage as Record<string, unknown> | undefined;
  const collectionThumb = contentImage?.collectionThumbnailViewModel as
    | Record<string, unknown>
    | undefined;
  const primaryThumb = collectionThumb?.primaryThumbnail as Record<string, unknown> | undefined;
  const thumbVm =
    (primaryThumb?.thumbnailViewModel as Record<string, unknown> | undefined) ||
    (contentImage?.thumbnailViewModel as Record<string, unknown> | undefined);

  const imageObj = thumbVm?.image as Record<string, unknown> | undefined;
  const thumbnailUrl = pickBestThumbnailUrl(imageObj?.sources);
  const rawBadgeText = extractBadgeTextFromOverlays(thumbVm?.overlays);
  const videoCount = parseVideoCountText(rawBadgeText);
  const videoCountLabel = rawBadgeText || (videoCount ? `${videoCount} video` : '');

  const contentMeta = (lockupMeta?.metadata as Record<string, unknown> | undefined)
    ?.contentMetadataViewModel as Record<string, unknown> | undefined;
  const rows = Array.isArray(contentMeta?.metadataRows) ? contentMeta.metadataRows : [];

  let channel = 'YouTube Kanalı';
  let updatedText: string | undefined;
  let sampleVideoTitle: string | undefined;

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx];
    if (!row || typeof row !== 'object') continue;
    const parts = Array.isArray((row as Record<string, unknown>).metadataParts)
      ? ((row as Record<string, unknown>).metadataParts as unknown[])
      : [];

    for (const part of parts) {
      if (!part || typeof part !== 'object') continue;
      const text = readText((part as Record<string, unknown>).text);
      if (!text || isGenericPlaylistLabel(text)) continue;

      if (rowIdx === 0 && channel === 'YouTube Kanalı' && !isUpdatedTimeHint(text)) {
        channel = text;
        continue;
      }

      if (!updatedText && isUpdatedTimeHint(text) && text.length <= 60) {
        updatedText = text;
        continue;
      }

      if (rowIdx >= 1 && !sampleVideoTitle && text.includes('·') && text.length <= 140) {
        sampleVideoTitle = text;
      }
    }
  }

  return {
    playlistId,
    title,
    channel,
    videoCount,
    videoCountLabel,
    ...(updatedText ? { updatedText } : {}),
    ...(sampleVideoTitle ? { sampleVideoTitle } : {}),
    thumbnailUrl,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
  };
}

function extractPlaylistFromLegacyRenderer(
  renderer: Record<string, unknown>
): YouTubePlaylistSearchResult | null {
  const playlistId = typeof renderer.playlistId === 'string' ? renderer.playlistId.trim() : '';
  if (!PLAYLIST_ID_REGEX.test(playlistId)) return null;

  const title = readText(renderer.title);
  if (!title) return null;

  const channel =
    readText(renderer.shortBylineText) ||
    readText(renderer.longBylineText) ||
    'YouTube Kanalı';

  const videoCountRaw =
    typeof renderer.videoCount === 'string'
      ? renderer.videoCount
      : readText(renderer.videoCountText);
  const videoCount = parseVideoCountText(videoCountRaw);
  const videoCountLabel = videoCount ? `${videoCount} video` : '';

  const publishedTimeText = readText(renderer.publishedTimeText);
  const updatedText =
    publishedTimeText && publishedTimeText.length <= 60 ? publishedTimeText : undefined;

  let thumbnailUrl = '';
  if (Array.isArray(renderer.thumbnails)) {
    for (const group of renderer.thumbnails) {
      if (!group || typeof group !== 'object') continue;
      const url = pickBestThumbnailUrl((group as Record<string, unknown>).thumbnails);
      if (url) {
        thumbnailUrl = url;
        break;
      }
    }
  }

  let sampleVideoTitle: string | undefined;
  if (Array.isArray(renderer.videos)) {
    for (const child of renderer.videos) {
      if (!child || typeof child !== 'object') continue;
      const childRenderer = (child as Record<string, unknown>).childVideoRenderer as
        | Record<string, unknown>
        | undefined;
      const childTitle = readText(childRenderer?.title);
      const childLen = readText(childRenderer?.lengthText);
      if (childTitle) {
        sampleVideoTitle = childLen ? `${childTitle} · ${childLen}` : childTitle;
        break;
      }
    }
  }

  return {
    playlistId,
    title,
    channel,
    videoCount,
    videoCountLabel,
    ...(updatedText ? { updatedText } : {}),
    ...(sampleVideoTitle ? { sampleVideoTitle } : {}),
    thumbnailUrl,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
  };
}

/**
 * Extracts playlist search results from a YouTube InnerTube `/youtubei/v1/search`
 * or `ytInitialData` payload, supporting both modern `lockupViewModel` (playlist & course)
 * and legacy `playlistRenderer` nodes.
 */
export function parseYouTubeSearchPlaylists(
  data: Record<string, unknown>,
  maxResults = 15
): YouTubePlaylistSearchResult[] {
  const limit = Math.max(1, Math.min(30, maxResults));
  const results: YouTubePlaylistSearchResult[] = [];
  const seenIds = new Set<string>();

  const walk = (node: unknown, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 30 || results.length >= limit) return;

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1);
        if (results.length >= limit) return;
      }
      return;
    }

    const rec = node as Record<string, unknown>;

    if (rec.lockupViewModel && typeof rec.lockupViewModel === 'object') {
      const parsed = extractPlaylistFromLockup(rec.lockupViewModel as Record<string, unknown>);
      if (parsed && !seenIds.has(parsed.playlistId)) {
        seenIds.add(parsed.playlistId);
        results.push(parsed);
      }
      return;
    }

    if (rec.playlistRenderer && typeof rec.playlistRenderer === 'object') {
      const parsed = extractPlaylistFromLegacyRenderer(
        rec.playlistRenderer as Record<string, unknown>
      );
      if (parsed && !seenIds.has(parsed.playlistId)) {
        seenIds.add(parsed.playlistId);
        results.push(parsed);
      }
      return;
    }

    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        walk(val, depth + 1);
        if (results.length >= limit) return;
      }
    }
  };

  walk(data);
  return results;
}
