import { createSeedState } from '../data/seedData';
import type { CoursePlaylist, StudyAppState } from '../types/study';
import { parseBackupJson, serializeBackupJson } from './backupJson';
import { addDaysIso, getTodayIso } from './scheduler';
import type {
  YouTubePlaylistSearchResult,
  YouTubeSearchSort,
} from './youtubeSearchParser';

export const GUEST_ACTIVE_STORAGE_KEY = 'dersrotasi.guest.active.v1';
export const GUEST_STATE_STORAGE_KEY = 'dersrotasi.guest.state.v1';

export interface GuestSamplePlaylist {
  playlistId: string;
  title: string;
  channel: string;
  sourceUrl: string;
  videos: {
    youtubeId: string;
    title: string;
    durationSeconds: number;
    channel: string;
    thumbnailUrl: string;
  }[];
}

export function shouldAutoStartGuestFromSearch(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  const autostart = params.get('autostart');
  const guest = params.get('guest');
  return autostart === '1' || autostart === 'true' || guest === '1' || guest === 'true';
}

export function createGuestSeedState(
  todayIso: string = getTodayIso(),
  theme: 'light' | 'dark' = 'light'
): StudyAppState {
  const base = createSeedState(todayIso);
  const yesterday = addDaysIso(todayIso, -1);

  const enrichedMath: CoursePlaylist = {
    ...base.courses[0],
    videos: base.courses[0].videos.map((v) =>
      v.id === 'tm-4'
        ? {
            ...v,
            bookmarked: true,
            bookmarks: [
              {
                id: 'bm-guest-1',
                timeSeconds: 315,
                note: 'Mutlak değer eşitsizlik yön kuralı',
              },
              {
                id: 'bm-guest-2',
                timeSeconds: 1120,
                note: 'Çift taraflı kritik nokta tablosu',
              },
            ],
          }
        : v
    ),
  };

  const agsHistoryCourse: CoursePlaylist = {
    id: 'course-ags-tarih-demo',
    title: 'AGS Tarih Genel Tekrar Kampı',
    channel: 'Tarih Akademisi',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoAgsTarih2026',
    category: 'AGS',
    createdAt: yesterday,
    plan: {
      goalMode: 'minutes',
      dailyMinutes: 90,
      studyDays: [1, 3, 5],
      playbackSpeed: 1.25,
      startDate: todayIso,
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    videos: [
      {
        id: 'ags-t-1',
        title: 'GÜN 1 – İslamiyet Öncesi Türk Tarihi (Uzun Bölüm)',
        durationSeconds: 11555,
        watchedSeconds: 0,
        completed: false,
        notes: 'Uzun video günlük bütçeye bölünerek çok güne yayılır.',
      },
      {
        id: 'ags-t-2',
        title: 'GÜN 2 – Türk İslam Devletleri ve Kültür Medeniyet',
        durationSeconds: 8558,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
      {
        id: 'ags-t-3',
        title: 'GÜN 3 – Osmanlı Kuruluş ve Yükselme Dönemi',
        durationSeconds: 4080,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
  };

  const freeReadingCourse: CoursePlaylist = {
    id: 'course-free-english-demo',
    title: 'Akademik Okuma ve Kelime Atölyesi',
    channel: 'Dil Atölyesi',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoFreeEnglish2026',
    category: 'Genel',
    createdAt: yesterday,
    plan: {
      goalMode: 'free',
      dailyMinutes: 60,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: todayIso,
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    videos: [
      {
        id: 'eng-1',
        title: '01. Paragraf Yapısı ve Ana Fikir Tespiti',
        durationSeconds: 1320,
        watchedSeconds: 1320,
        completed: true,
        completedAt: yesterday,
        notes: '',
      },
      {
        id: 'eng-2',
        title: '02. Bağlaçlar ve Anlam Bütünlüğü Soruları',
        durationSeconds: 1560,
        watchedSeconds: 420,
        completed: false,
        notes: '',
      },
    ],
  };

  return {
    ...base,
    courses: [agsHistoryCourse, enrichedMath, base.courses[1], freeReadingCourse],
    activeCourseId: agsHistoryCourse.id,
    categories: ['AGS', 'Matematik', 'Yazılım', 'Fen Bilimleri', 'Genel'],
    theme,
  };
}

function getSafeBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readGuestActiveFlag(
  storage: Pick<Storage, 'getItem'> | null = getSafeBrowserStorage()
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(GUEST_ACTIVE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeGuestActiveFlag(
  active: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = getSafeBrowserStorage()
): void {
  if (!storage) return;
  try {
    if (active) {
      storage.setItem(GUEST_ACTIVE_STORAGE_KEY, '1');
    } else {
      storage.removeItem(GUEST_ACTIVE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
}

export function loadGuestState(
  todayIso: string = getTodayIso(),
  preferredTheme: 'light' | 'dark' = 'light',
  storage: Pick<Storage, 'getItem'> | null = getSafeBrowserStorage()
): StudyAppState {
  if (storage) {
    try {
      const raw = storage.getItem(GUEST_STATE_STORAGE_KEY);
      if (raw) {
        const parsed = parseBackupJson(raw);
        if (parsed.ok) {
          return {
            ...parsed.state,
            theme: preferredTheme,
          };
        }
      }
    } catch {
      // Fall back to fresh guest seed state
    }
  }
  return createGuestSeedState(todayIso, preferredTheme);
}

export function saveGuestState(
  state: StudyAppState,
  storage: Pick<Storage, 'setItem'> | null = getSafeBrowserStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(GUEST_STATE_STORAGE_KEY, serializeBackupJson(state));
  } catch {
    // Ignore quota/storage errors
  }
}

export function resetGuestState(
  todayIso: string = getTodayIso(),
  preferredTheme: 'light' | 'dark' = 'light',
  storage: Pick<Storage, 'setItem'> | null = getSafeBrowserStorage()
): StudyAppState {
  const fresh = createGuestSeedState(todayIso, preferredTheme);
  saveGuestState(fresh, storage);
  return fresh;
}

const GUEST_SAMPLE_PLAYLIST_CATALOG: (GuestSamplePlaylist & {
  updatedText: string;
  popularityRank: number;
  recencyRank: number;
  keywords: string[];
})[] = [
  {
    playlistId: 'PLDemoCografya2026',
    title: 'MEB-AGS Türkiye Coğrafyası Hızlı Kamp (2027)',
    channel: 'Coğrafya Kampüsü',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoCografya2026',
    updatedText: '3 gün önce güncellendi',
    popularityRank: 2,
    recencyRank: 1,
    keywords: ['ags', 'meb', 'coğrafya', 'cografya', 'türkiye', 'kamp', '2026', '2027'],
    videos: [
      {
        youtubeId: '',
        title: '1. Gün | Türkiye Coğrafi Konumu - MEB-AGS Kampı',
        durationSeconds: 1840,
        channel: 'Coğrafya Kampüsü',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '2. Gün | Yer Şekilleri ve Dağlar - MEB-AGS Kampı',
        durationSeconds: 2310,
        channel: 'Coğrafya Kampüsü',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '3. Gün | İklim Tipleri ve Bitki Örtüsü - MEB-AGS Kampı',
        durationSeconds: 2050,
        channel: 'Coğrafya Kampüsü',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '4. Gün | Nüfus, Yerleşme ve Ekonomik Coğrafya - MEB-AGS Kampı',
        durationSeconds: 2490,
        channel: 'Coğrafya Kampüsü',
        thumbnailUrl: '',
      },
    ],
  },
  {
    playlistId: 'PLDemoAgsTarih2026',
    title: 'AGS Tarih Genel Tekrar Kampı',
    channel: 'Tarih Akademisi',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoAgsTarih2026',
    updatedText: '1 hafta önce güncellendi',
    popularityRank: 1,
    recencyRank: 3,
    keywords: ['ags', 'tarih', 'genel tekrar', 'kamp', 'osmanlı', 'inkılap', '2026'],
    videos: [
      {
        youtubeId: '',
        title: 'GÜN 1 – İslamiyet Öncesi Türk Tarihi',
        durationSeconds: 2940,
        channel: 'Tarih Akademisi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: 'GÜN 2 – Türk İslam Devletleri ve Kültür Medeniyet',
        durationSeconds: 3120,
        channel: 'Tarih Akademisi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: 'GÜN 3 – Osmanlı Kuruluş ve Yükselme Dönemi',
        durationSeconds: 2760,
        channel: 'Tarih Akademisi',
        thumbnailUrl: '',
      },
    ],
  },
  {
    playlistId: 'PLDemoTytMat2027',
    title: '49 Günde TYT Matematik 2027 Güncel Kamp',
    channel: 'Matematik Atölyesi',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoTytMat2027',
    updatedText: 'Dün güncellendi',
    popularityRank: 3,
    recencyRank: 2,
    keywords: ['tyt', 'matematik', 'yks', 'problemler', 'temel', '2027', 'kamp'],
    videos: [
      {
        youtubeId: '',
        title: '1. Gün | Temel Kavramlar ve Sayı Kümeleri - 2027',
        durationSeconds: 2280,
        channel: 'Matematik Atölyesi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '2. Gün | Bölme ve Bölünebilme Kuralları - 2027',
        durationSeconds: 1980,
        channel: 'Matematik Atölyesi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '3. Gün | EBOB - EKOK ve Periyodik Problemler - 2027',
        durationSeconds: 2520,
        channel: 'Matematik Atölyesi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '4. Gün | Oran Orantı ve Sayı Problemleri - 2027',
        durationSeconds: 2700,
        channel: 'Matematik Atölyesi',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '5. Gün | Yüzde, Kâr-Zarar ve Karışım Problemleri - 2027',
        durationSeconds: 2400,
        channel: 'Matematik Atölyesi',
        thumbnailUrl: '',
      },
    ],
  },
  {
    playlistId: 'PLDemoKpssVatandaslik2027',
    title: 'KPSS & AGS Vatandaşlık ve Anayasa 2027',
    channel: 'Hukuk & Vatandaşlık',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLDemoKpssVatandaslik2027',
    updatedText: '5 gün önce güncellendi',
    popularityRank: 4,
    recencyRank: 4,
    keywords: ['kpss', 'ags', 'vatandaşlık', 'vatandaslik', 'anayasa', 'hukuk', '2027'],
    videos: [
      {
        youtubeId: '',
        title: '01 - Temel Hukuk Kavramları (2027 Güncel)',
        durationSeconds: 1920,
        channel: 'Hukuk & Vatandaşlık',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '02 - 1982 Anayasası ve Temel İlkeler (2027 Güncel)',
        durationSeconds: 2220,
        channel: 'Hukuk & Vatandaşlık',
        thumbnailUrl: '',
      },
      {
        youtubeId: '',
        title: '03 - Yasama, Yürütme ve Yargı Organları (2027 Güncel)',
        durationSeconds: 2640,
        channel: 'Hukuk & Vatandaşlık',
        thumbnailUrl: '',
      },
    ],
  },
];

export function getGuestSamplePlaylist(): GuestSamplePlaylist {
  const first = GUEST_SAMPLE_PLAYLIST_CATALOG[0];
  return {
    playlistId: first.playlistId,
    title: first.title,
    channel: first.channel,
    sourceUrl: first.sourceUrl,
    videos: first.videos,
  };
}

export function getGuestSamplePlaylistById(playlistId: string): GuestSamplePlaylist | null {
  const found = GUEST_SAMPLE_PLAYLIST_CATALOG.find((item) => item.playlistId === playlistId);
  if (!found) return null;
  return {
    playlistId: found.playlistId,
    title: found.title,
    channel: found.channel,
    sourceUrl: found.sourceUrl,
    videos: found.videos,
  };
}

export function searchGuestSamplePlaylists(
  query: string,
  sort: YouTubeSearchSort = 'relevance'
): YouTubePlaylistSearchResult[] {
  const terms = query
    .toLocaleLowerCase('tr-TR')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const scored = GUEST_SAMPLE_PLAYLIST_CATALOG.map((item) => {
    const haystack = [item.title, item.channel, ...item.keywords]
      .join(' ')
      .toLocaleLowerCase('tr-TR');
    const score = terms.reduce((acc, term) => acc + (haystack.includes(term) ? 1 : 0), 0);
    return { item, score };
  });

  const matched = scored.filter((entry) => entry.score > 0);
  const pool = matched.length > 0 ? matched : scored;

  pool.sort((a, b) => {
    if (sort === 'recent') {
      return a.item.recencyRank - b.item.recencyRank;
    }
    if (sort === 'views') {
      return a.item.popularityRank - b.item.popularityRank;
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.item.recencyRank - b.item.recencyRank;
  });

  return pool.map(({ item }) => ({
    playlistId: item.playlistId,
    title: item.title,
    channel: item.channel,
    videoCount: item.videos.length,
    videoCountLabel: `${item.videos.length} ders`,
    updatedText: item.updatedText,
    sampleVideoTitle: item.videos[0]?.title,
    thumbnailUrl: '',
    sourceUrl: item.sourceUrl,
  }));
}
