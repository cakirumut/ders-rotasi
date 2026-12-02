import { isValidYouTubeVideoId } from './playlistParser';

export interface AuthenticatedPlaylistVideo {
  youtubeId: string;
  title: string;
  durationSeconds: number;
  channel: string;
  thumbnailUrl: string;
}

export interface AuthenticatedPlaylistResult {
  playlistId: string;
  title: string;
  channel: string;
  sourceUrl: string;
  videos: AuthenticatedPlaylistVideo[];
  authenticated: true;
}

export interface UserYouTubePlaylistSummary {
  id: string;
  title: string;
  channel: string;
  itemCount: number;
}

/**
 * Parses an ISO 8601 duration string from YouTube Data API v3 (e.g. "PT1H05M20S", "PT15M29S", "PT45S").
 */
export function parseIso8601Duration(iso: unknown): number {
  if (typeof iso !== 'string') return 0;
  const match = iso.trim().match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;

  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);

  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

export class YouTubeAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'YouTubeAuthError';
    this.status = status;
  }
}

async function ytFetchJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (res.status === 401) {
    throw new YouTubeAuthError(
      'Google oturumunuzun süresi doldu. Lütfen tekrar "Google ile Bağlan" butonuna tıklayın.',
      401
    );
  }

  if (!res.ok) {
    let apiMsg = '';
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      apiMsg = errBody?.error?.message || '';
    } catch {
      // ignore parse failure
    }
    throw new YouTubeAuthError(
      apiMsg
        ? `YouTube API hatası (${res.status}): ${apiMsg}`
        : `YouTube API isteği başarısız oldu (HTTP ${res.status}).`,
      res.status
    );
  }

  return (await res.json()) as T;
}

interface PlaylistsApiResponse {
  items?: {
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
    };
    contentDetails?: {
      itemCount?: number;
    };
  }[];
}

interface PlaylistItemsApiResponse {
  nextPageToken?: string;
  items?: {
    snippet?: {
      title?: string;
      channelTitle?: string;
      videoOwnerChannelTitle?: string;
      resourceId?: {
        videoId?: string;
      };
    };
    contentDetails?: {
      videoId?: string;
    };
    status?: {
      privacyStatus?: string;
    };
  }[];
}

interface VideosApiResponse {
  items?: {
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
    };
    contentDetails?: {
      duration?: string;
    };
  }[];
}

/**
 * Fetches a YouTube playlist using the signed-in user's OAuth token via YouTube Data API v3.
 * Supports members-only ("Katıl") videos and unlisted/private playlists accessible to the user's Google account.
 */
export async function fetchAuthenticatedYouTubePlaylist(
  playlistId: string,
  accessToken: string
): Promise<AuthenticatedPlaylistResult> {
  const safeId = encodeURIComponent(playlistId);

  // 1. Fetch playlist metadata
  const metaData = await ytFetchJson<PlaylistsApiResponse>(
    `https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=${safeId}`,
    accessToken
  );

  const metaItem = metaData.items?.[0];
  const playlistTitle = metaItem?.snippet?.title?.trim() || 'YouTube Oynatma Listesi';
  const playlistChannel = metaItem?.snippet?.channelTitle?.trim() || 'YouTube Kanalı';

  // 2. Fetch playlist items (paginated up to 5 pages = 250 items)
  const orderedRawItems: {
    videoId: string;
    title: string;
    channel: string;
  }[] = [];
  const seenIds = new Set<string>();
  let pageToken: string | undefined;

  for (let page = 0; page < 5 && orderedRawItems.length < 250; page++) {
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const itemsResp = await ytFetchJson<PlaylistItemsApiResponse>(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails,status&playlistId=${safeId}&maxResults=50${pageParam}`,
      accessToken
    );

    for (const item of itemsResp.items || []) {
      const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
      if (!isValidYouTubeVideoId(videoId) || seenIds.has(videoId)) continue;

      const rawTitle = (item.snippet?.title || '').trim();
      if (!rawTitle || rawTitle === 'Deleted video' || rawTitle === '[Deleted video]') {
        continue;
      }

      seenIds.add(videoId);
      orderedRawItems.push({
        videoId,
        title: rawTitle,
        channel:
          item.snippet?.videoOwnerChannelTitle?.trim() ||
          item.snippet?.channelTitle?.trim() ||
          playlistChannel,
      });
      if (orderedRawItems.length >= 250) break;
    }

    pageToken = itemsResp.nextPageToken;
    if (!pageToken) break;
  }

  if (orderedRawItems.length === 0) {
    throw new Error('Bu oynatma listesinde hesabınızın erişebildiği video bulunamadı.');
  }

  // 3. Batch-fetch video durations & refined titles (chunks of 50)
  const detailsById = new Map<string, { durationSeconds: number; title?: string; channel?: string }>();
  for (let i = 0; i < orderedRawItems.length; i += 50) {
    const chunk = orderedRawItems.slice(i, i + 50);
    const idsParam = chunk.map((c) => encodeURIComponent(c.videoId)).join(',');
    const vidsResp = await ytFetchJson<VideosApiResponse>(
      `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${idsParam}`,
      accessToken
    );

    for (const vid of vidsResp.items || []) {
      if (!isValidYouTubeVideoId(vid.id)) continue;
      detailsById.set(vid.id, {
        durationSeconds: parseIso8601Duration(vid.contentDetails?.duration),
        title: vid.snippet?.title?.trim(),
        channel: vid.snippet?.channelTitle?.trim(),
      });
    }
  }

  const videos: AuthenticatedPlaylistVideo[] = [];
  for (const raw of orderedRawItems) {
    const details = detailsById.get(raw.videoId);
    const resolvedTitle = details?.title || raw.title;
    // Skip truly inaccessible private entries that have no details and generic Private video title
    if (
      !details &&
      (resolvedTitle === 'Private video' || resolvedTitle === '[Private video]')
    ) {
      continue;
    }

    videos.push({
      youtubeId: raw.videoId,
      title: resolvedTitle,
      durationSeconds: details && details.durationSeconds > 0 ? details.durationSeconds : 600,
      channel: details?.channel || raw.channel,
      thumbnailUrl: `https://i.ytimg.com/vi/${raw.videoId}/mqdefault.jpg`,
    });
  }

  if (videos.length === 0) {
    throw new Error('Oynatma listesi videolarına erişilemedi.');
  }

  return {
    playlistId,
    title: playlistTitle,
    channel: playlistChannel,
    sourceUrl: `https://www.youtube.com/playlist?list=${safeId}`,
    videos,
    authenticated: true,
  };
}

/**
 * Fetches the signed-in user's own YouTube playlists for 1-click import.
 */
export async function fetchMyYouTubePlaylists(
  accessToken: string
): Promise<UserYouTubePlaylistSummary[]> {
  const data = await ytFetchJson<PlaylistsApiResponse>(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=25',
    accessToken
  );

  return (data.items || [])
    .filter((item): item is Required<Pick<typeof item, 'id'>> & typeof item => Boolean(item.id))
    .map((item) => ({
      id: item.id,
      title: item.snippet?.title?.trim() || 'Adsız Liste',
      channel: item.snippet?.channelTitle?.trim() || 'Benim Kanalım',
      itemCount: item.contentDetails?.itemCount ?? 0,
    }));
}
