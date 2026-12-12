import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import { createPlaylistAuthMiddleware } from './src/utils/playlistAuth.ts';
import { extractYouTubePlaylistId } from './src/utils/playlistParser.ts';
import {
  parseYouTubePlaylistData,
  type ExtractedYouTubeVideo,
} from './src/utils/youtubeDataParser.ts';
import {
  YOUTUBE_SEARCH_SORT_PARAMS,
  normalizeSearchQuery,
  normalizeSearchSort,
  parseYouTubeSearchPlaylists,
  type YouTubePlaylistSearchResult,
  type YouTubeSearchSort,
} from './src/utils/youtubeSearchParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ExtractedPlaylist {
  playlistId: string;
  title: string;
  channel: string;
  sourceUrl: string;
  videos: ExtractedYouTubeVideo[];
  truncated?: boolean;
}

const YOUTUBE_CLIENT_CONTEXT = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20241126.01.00',
    hl: 'tr',
    gl: 'TR',
  },
};

function extractBalancedJson(source: string, startIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let openIndex = -1;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) openIndex = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && openIndex !== -1) {
        return source.slice(openIndex, i + 1);
      }
    }
  }
  return null;
}

async function callYouTubeBrowseApi(
  body: Record<string, unknown>,
  playlistId: string
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Origin: 'https://www.youtube.com',
        Referer: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      },
      body: JSON.stringify({
        context: YOUTUBE_CLIENT_CONTEXT,
        ...body,
      }),
    });

    if (!response.ok) {
      throw new Error(`YouTube servisine erişilemedi (HTTP ${response.status}).`);
    }

    const text = await response.text();
    if (text.length > 8_000_000) {
      throw new Error('Oynatma listesi yanıtı çok büyük.');
    }

    return JSON.parse(text) as Record<string, unknown>;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchPlaylistViaHtmlFallback(playlistId: string): Promise<ExtractedPlaylist | null> {
  const targetUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=tr`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
      },
    });

    const finalHost = new URL(response.url).hostname.toLowerCase();
    if (finalHost !== 'youtube.com' && !finalHost.endsWith('.youtube.com')) {
      throw new Error('Beklenmeyen yönlendirme algılandı.');
    }
    if (!response.ok) return null;

    const html = await response.text();
    if (html.length > 8_000_000) return null;

    const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
    let jsonStr: string | null = null;
    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx !== -1) {
        jsonStr = extractBalancedJson(html, idx + marker.length);
        if (jsonStr) break;
      }
    }
    if (!jsonStr) return null;

    const data = JSON.parse(jsonStr) as Record<string, unknown>;
    const parsed = parseYouTubePlaylistData(data);
    if (parsed.videos.length === 0) return null;

    return {
      playlistId,
      title: parsed.title,
      channel: parsed.channel,
      sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      videos: parsed.videos,
      ...(parsed.truncated ? { truncated: true } : {}),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchPublicYouTubePlaylist(playlistId: string): Promise<ExtractedPlaylist> {
  // Primary path: YouTube InnerTube browse endpoint (handles both modern lockupViewModel and pagination)
  const browseId = playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;
  const allVideos: ExtractedYouTubeVideo[] = [];
  const seenIds = new Set<string>();
  let title = 'YouTube Oynatma Listesi';
  let channel = 'YouTube Kanalı';

  let truncated = false;

  try {
    const firstPageData = await callYouTubeBrowseApi({ browseId }, playlistId);
    const firstPage = parseYouTubePlaylistData(firstPageData);
    title = firstPage.title;
    channel = firstPage.channel;
    if (firstPage.truncated) {
      truncated = true;
    }

    for (const video of firstPage.videos) {
      if (!seenIds.has(video.youtubeId)) {
        if (allVideos.length >= 250) {
          truncated = true;
          break;
        }
        seenIds.add(video.youtubeId);
        allVideos.push(video);
      }
    }

    // Fetch up to 2 continuation pages (up to ~250 videos total) for long courses
    let nextToken = firstPage.continuationToken;
    for (let page = 0; page < 2 && nextToken && allVideos.length < 250; page++) {
      try {
        const contData = await callYouTubeBrowseApi({ continuation: nextToken }, playlistId);
        const contParsed = parseYouTubePlaylistData(contData, channel);
        if (contParsed.truncated) {
          truncated = true;
        }
        let added = 0;
        for (const video of contParsed.videos) {
          if (!seenIds.has(video.youtubeId)) {
            if (allVideos.length >= 250) {
              truncated = true;
              break;
            }
            seenIds.add(video.youtubeId);
            allVideos.push(video);
            added++;
          }
        }
        nextToken = added > 0 ? contParsed.continuationToken : null;
      } catch {
        break;
      }
    }

    if (nextToken && allVideos.length >= 250) {
      truncated = true;
    }
  } catch {
    // Fall through to HTML fallback
  }

  if (allVideos.length > 0) {
    return {
      playlistId,
      title,
      channel,
      sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      videos: allVideos,
      ...(truncated ? { truncated: true } : {}),
    };
  }

  // Fallback path: direct playlist HTML parse
  const htmlFallback = await fetchPlaylistViaHtmlFallback(playlistId);
  if (htmlFallback && htmlFallback.videos.length > 0) {
    return htmlFallback;
  }

  throw new Error(
    'Oynatma listesi gizli, silinmiş veya herkese açık değil. Gizli veya üyelere özel listeler için YouTube hesabınla bağlanarak listeyi alabilirsin.'
  );
}

async function callYouTubeSearchApi(
  query: string,
  sort: YouTubeSearchSort
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
      },
      body: JSON.stringify({
        context: YOUTUBE_CLIENT_CONTEXT,
        query,
        params: YOUTUBE_SEARCH_SORT_PARAMS[sort],
      }),
    });

    if (!response.ok) {
      throw new Error(`YouTube arama servisine erişilemedi (HTTP ${response.status}).`);
    }

    const text = await response.text();
    if (text.length > 8_000_000) {
      throw new Error('YouTube arama yanıtı çok büyük.');
    }

    return JSON.parse(text) as Record<string, unknown>;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function searchYouTubePlaylistsViaHtmlFallback(
  query: string,
  sort: YouTubeSearchSort
): Promise<YouTubePlaylistSearchResult[]> {
  const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=${encodeURIComponent(YOUTUBE_SEARCH_SORT_PARAMS[sort])}&hl=tr`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
      },
    });

    const finalHost = new URL(response.url).hostname.toLowerCase();
    if (finalHost !== 'youtube.com' && !finalHost.endsWith('.youtube.com')) {
      throw new Error('Beklenmeyen yönlendirme algılandı.');
    }
    if (!response.ok) return [];

    const html = await response.text();
    if (html.length > 8_000_000) return [];

    const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
    let jsonStr: string | null = null;
    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx !== -1) {
        jsonStr = extractBalancedJson(html, idx + marker.length);
        if (jsonStr) break;
      }
    }
    if (!jsonStr) return [];

    const data = JSON.parse(jsonStr) as Record<string, unknown>;
    return parseYouTubeSearchPlaylists(data, 15);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function searchPublicYouTubePlaylists(
  query: string,
  sort: YouTubeSearchSort
): Promise<YouTubePlaylistSearchResult[]> {
  try {
    const data = await callYouTubeSearchApi(query, sort);
    const parsed = parseYouTubeSearchPlaylists(data, 15);
    if (parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fall through to HTML search fallback
  }

  return searchYouTubePlaylistsViaHtmlFallback(query, sort);
}

const MAX_RATE_LIMIT_ENTRIES = 5000;
const playlistRateLimitMap = new Map<string, { count: number; resetTime: number }>();
const playlistRateCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of playlistRateLimitMap.entries()) {
    if (now > entry.resetTime) {
      playlistRateLimitMap.delete(ip);
    }
  }
}, 5 * 60 * 1000);
playlistRateCleanupTimer.unref();

function evictRateLimitOverflow(now: number): void {
  if (playlistRateLimitMap.size < MAX_RATE_LIMIT_ENTRIES) return;
  for (const [key, entry] of playlistRateLimitMap.entries()) {
    if (now > entry.resetTime) {
      playlistRateLimitMap.delete(key);
    }
  }
  while (playlistRateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = playlistRateLimitMap.keys().next().value;
    if (oldestKey === undefined) break;
    playlistRateLimitMap.delete(oldestKey);
  }
}

function playlistRateLimiter(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxRequests = 25;

  let record = playlistRateLimitMap.get(ip);
  if (!record || now > record.resetTime) {
    evictRateLimitOverflow(now);
    record = { count: 1, resetTime: now + windowMs };
    playlistRateLimitMap.set(ip, record);
    next();
    return;
  }

  record.count += 1;
  if (record.count > maxRequests) {
    res.status(429).json({
      error: 'Çok fazla istek gönderdin. 1 dakika bekleyip tekrar dene.',
    });
    return;
  }

  next();
}

let cachedAdminAuth: Auth | null = null;

function getFirebaseAdminAuth(): Auth {
  if (cachedAdminAuth) return cachedAdminAuth;

  if (getApps().length > 0) {
    cachedAdminAuth = getAuth(getApp());
    return cachedAdminAuth;
  }

  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('firebase-applet-config.json bulunamadı.');
  }
  const rawConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
  const projectId = rawConfig.projectId?.trim();
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId yapılandırılmamış.');
  }

  const adminApp = initializeApp({ projectId });
  cachedAdminAuth = getAuth(adminApp);
  return cachedAdminAuth;
}

const requireAllowedPlaylistUser = createPlaylistAuthMiddleware({
  getAllowedUid: () => process.env.ALLOWED_UID,
  verifyIdToken: async (idToken: string) => {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(idToken);
    return { uid: decoded.uid };
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '256kb' }));

  app.post('/api/playlist', playlistRateLimiter, requireAllowedPlaylistUser, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const playlistId = extractYouTubePlaylistId(rawUrl);

    if (!playlistId) {
      res.status(400).json({
        error:
          'Geçerli bir YouTube oynatma listesi bağlantısı gir (ör. youtube.com/playlist?list=...).',
      });
      return;
    }

    try {
      const playlist = await fetchPublicYouTubePlaylist(playlistId);
      res.json(playlist);
    } catch (err) {
      const safeUserErrors = [
        'YouTube servisine erişilemedi',
        'Oynatma listesi yanıtı çok büyük.',
        'Beklenmeyen yönlendirme algılandı.',
        'Oynatma listesi gizli, silinmiş veya herkese açık değil.',
      ];
      let message = 'Oynatma listesi alınamadı. Lütfen bağlantıyı kontrol edip tekrar dene.';
      if (err instanceof Error && err.name === 'AbortError') {
        message =
          'YouTube yanıt vermedi (zaman aşımı). İnternet bağlantını kontrol et veya daha sonra tekrar dene.';
      } else if (
        err instanceof Error &&
        safeUserErrors.some((prefix) => err.message.startsWith(prefix))
      ) {
        message = err.message;
      }
      res.status(422).json({ error: message });
    }
  });

  app.post('/api/playlist/search', playlistRateLimiter, requireAllowedPlaylistUser, async (req, res) => {
    const query = normalizeSearchQuery(req.body?.query);
    const sort = normalizeSearchSort(req.body?.sort);

    if (query.length < 2) {
      res.status(400).json({
        error: 'Aramak için en az 2 karakterlik bir konu, ders veya kanal adı yaz.',
      });
      return;
    }

    try {
      const results = await searchPublicYouTubePlaylists(query, sort);
      res.json({ query, sort, results });
    } catch (err) {
      let message = 'YouTube araması yapılamadı. Biraz sonra tekrar dene.';
      if (err instanceof Error && err.name === 'AbortError') {
        message = 'YouTube arama yanıt vermedi (zaman aşımı). İnternet bağlantını kontrol edip tekrar dene.';
      }
      res.status(502).json({ error: message });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API uç noktası bulunamadı.' });
  });

  const httpServer = http.createServer(app);

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`DersRotası server running on http://0.0.0.0:${port}`);
  });
}

startServer();
