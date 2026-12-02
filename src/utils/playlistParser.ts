export interface ParsedVideoDraft {
  title: string;
  durationSeconds: number;
  youtubeId?: string;
  channel?: string;
  thumbnailUrl?: string;
}

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

/**
 * Strictly validates a YouTube URL and extracts a safe playlist ID (`list=...`).
 * Returns null for any non-YouTube host, invalid scheme, or malformed playlist ID.
 */
export function extractYouTubePlaylistId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Allow direct playlist ID paste (e.g. PL...)
  if (/^(PL|UU|LL|FL|OLAK5uy_)[A-Za-z0-9_-]{8,58}$/.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  const listId = parsed.searchParams.get('list');
  if (!listId || !PLAYLIST_ID_REGEX.test(listId)) {
    return null;
  }

  return listId;
}

/**
 * Validates a YouTube video ID strictly to prevent injection into embed URLs.
 */
export function isValidYouTubeVideoId(videoId: unknown): videoId is string {
  return typeof videoId === 'string' && VIDEO_ID_REGEX.test(videoId);
}

/**
 * Builds a privacy-enhanced YouTube embed URL from a validated video ID.
 */
export function buildSafeYouTubeEmbedUrl(videoId?: string): string | null {
  if (!isValidYouTubeVideoId(videoId)) return null;
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
}

/**
 * Parses duration strings such as "12:34", "1:05:20", "45 dk", "1 sa 20 dk", or "90".
 * Returns duration in whole seconds (minimum 0).
 */
export function parseDurationText(raw: string): number {
  const text = raw.trim();
  if (!text) return 0;

  // Format HH:MM:SS or MM:SS
  const colonMatch = text.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonMatch) {
    const a = Number(colonMatch[1]);
    const b = Number(colonMatch[2]);
    const c = colonMatch[3] !== undefined ? Number(colonMatch[3]) : null;
    if (c !== null) {
      return a * 3600 + b * 60 + c;
    }
    return a * 60 + b;
  }

  // Turkish / English human formats: "1 sa 25 dk", "40 dk", "1h 15m"
  let total = 0;
  let matchedHuman = false;
  const hoursMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:saat|sa|hr|h)\b/i);
  if (hoursMatch) {
    total += Math.round(Number(hoursMatch[1].replace(',', '.')) * 3600);
    matchedHuman = true;
  }
  const minsMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:dakika|dk|min|m)\b/i);
  if (minsMatch) {
    total += Math.round(Number(minsMatch[1].replace(',', '.')) * 60);
    matchedHuman = true;
  }
  const secsMatch = text.match(/(\d+)\s*(?:saniye|sn|sec|s)\b/i);
  if (secsMatch) {
    total += Number(secsMatch[1]);
    matchedHuman = true;
  }
  if (matchedHuman) {
    return total;
  }

  // Bare number treated as minutes
  if (/^\d{1,4}$/.test(text)) {
    return Number(text) * 60;
  }

  return 0;
}

/**
 * Formats seconds as MM:SS or H:MM:SS for tabular video lists and timers.
 */
export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Formats seconds in compact Turkish prose, e.g. "2 sa 15 dk" or "42 dk".
 */
export function formatDurationTurkish(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes === 0 && safe > 0) {
    return `${safe} sn`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours} sa ${minutes} dk`;
  }
  if (hours > 0) {
    return `${hours} sa`;
  }
  return `${minutes} dk`;
}

/**
 * Parses a multi-line pasted list of videos into structured drafts.
 * Supports formats like:
 *   "01. Temel Kavramlar - 24:15"
 *   "Türev Kuralları | 1:05:10"
 *   "Fonksiyonlar (32 dk)"
 *   "Ders 4: Logaritma 18:40"
 */
export function parseBulkVideoText(input: string, defaultMinutes = 20): ParsedVideoDraft[] {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const results: ParsedVideoDraft[] = [];

  for (const line of lines) {
    let title = line;
    let durationSeconds = 0;

    // 1. Check pipe or dash separator with trailing duration
    const sepMatch = line.match(/^(.*?)\s*(?:\||—|–| - )\s*([^|—–-]+)$/);
    if (sepMatch) {
      const candidateDuration = parseDurationText(sepMatch[2]);
      if (candidateDuration > 0) {
        title = sepMatch[1].trim();
        durationSeconds = candidateDuration;
      }
    }

    // 2. Check parenthesized duration at end: "Title (18:30)" or "Title (25 dk)"
    if (durationSeconds === 0) {
      const parenMatch = line.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
      if (parenMatch) {
        const candidateDuration = parseDurationText(parenMatch[2]);
        if (candidateDuration > 0) {
          title = parenMatch[1].trim();
          durationSeconds = candidateDuration;
        }
      }
    }

    // 3. Check trailing clock token at end: "Title 24:15" or "Title 1:04:10"
    if (durationSeconds === 0) {
      const trailingClock = line.match(/^(.*?)\s+(\d{1,2}:\d{2}(?::\d{2})?)$/);
      if (trailingClock) {
        title = trailingClock[1].trim();
        durationSeconds = parseDurationText(trailingClock[2]);
      }
    }

    // Clean leading numbering like "1. " or "01) "
    const cleanedTitle = title.replace(/^\d{1,3}[.)]\s+/, '').trim();
    if (!cleanedTitle) continue;

    results.push({
      title: cleanedTitle,
      durationSeconds: durationSeconds > 0 ? durationSeconds : defaultMinutes * 60,
    });
  }

  return results;
}
