import {
  DEFAULT_CATEGORIES,
  type CoursePlaylist,
  type DailyLogEntry,
  type StudyAppState,
} from '../types/study';
import { sanitizeExamTargets } from './agsCountdown';
import { getTodayIso } from './scheduler';
import { sanitizeCourse, sanitizeCourseId } from './storage';

const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

interface DersRotasiBackupPayload {
  app: 'DersRotası';
  version: number;
  exportedAt: string;
  state: StudyAppState;
}

interface BackupRestoreStats {
  totalCourses: number;
  activeCourses: number;
  trashedCourses: number;
  totalVideos: number;
  dailyLogDays: number;
  skippedCourses: number;
}

export interface ParseBackupSuccess {
  ok: true;
  state: StudyAppState;
  stats: BackupRestoreStats;
  exportedAt: string | null;
}

interface ParseBackupError {
  ok: false;
  error: string;
}

type ParseBackupResult = ParseBackupSuccess | ParseBackupError;

function normalizeBackupCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_CATEGORIES];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 30) break;
  }
  return out.length > 0 ? out : [...DEFAULT_CATEGORIES];
}

function normalizeBackupByCourse(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [rawId, rawMin] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 50) break;
    if (typeof rawMin !== 'number' || !Number.isFinite(rawMin)) continue;
    const mins = Math.round(rawMin);
    if (mins <= 0) continue;
    const id = sanitizeCourseId(rawId, '');
    if (!id) continue;
    out[id] = (out[id] ?? 0) + mins;
    count += 1;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeBackupDailyLog(raw: unknown): Record<string, DailyLogEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object')
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 400);

  const out: Record<string, DailyLogEntry> = {};
  for (const [k, rawEntry] of entries) {
    const entry = rawEntry as Record<string, unknown>;
    const byCourse = normalizeBackupByCourse(entry.byCourse);
    out[k] = {
      minutes:
        typeof entry.minutes === 'number' && Number.isFinite(entry.minutes)
          ? Math.max(0, Math.round(entry.minutes))
          : 0,
      completedVideos:
        typeof entry.completedVideos === 'number' && Number.isFinite(entry.completedVideos)
          ? Math.max(0, Math.round(entry.completedVideos))
          : 0,
      ...(byCourse ? { byCourse } : {}),
    };
  }
  return out;
}

function sanitizeStateForBackup(rawState: Record<string, unknown>): {
  state: StudyAppState;
  skippedCourses: number;
} {
  const rawCourses = Array.isArray(rawState.courses) ? rawState.courses : [];
  const usedIds = new Set<string>();
  const sanitizedCourses: CoursePlaylist[] = [];
  let skippedCourses = 0;

  for (let i = 0; i < rawCourses.length; i += 1) {
    if (sanitizedCourses.length >= 50) {
      skippedCourses += rawCourses.length - i;
      break;
    }
    const course = sanitizeCourse(rawCourses[i], i);
    if (!course) {
      skippedCourses += 1;
      continue;
    }

    let uniqueId = course.id;
    let suffix = 2;
    while (usedIds.has(uniqueId)) {
      const base = course.id.slice(0, Math.max(1, 74 - String(suffix).length));
      uniqueId = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(uniqueId);

    sanitizedCourses.push(uniqueId === course.id ? course : { ...course, id: uniqueId });
  }

  const activeCourses = sanitizedCourses.filter((c) => !c.deletedAt);
  const rawActiveCourseId =
    typeof rawState.activeCourseId === 'string' ? rawState.activeCourseId : null;
  const activeCourseId =
    rawActiveCourseId && activeCourses.some((c) => c.id === rawActiveCourseId)
      ? rawActiveCourseId
      : activeCourses[0]?.id ?? null;

  const categories = normalizeBackupCategories(rawState.categories);
  const dailyLog = normalizeBackupDailyLog(rawState.dailyLog);
  const examTargets = sanitizeExamTargets(rawState.examTargets);
  const theme = rawState.theme === 'dark' ? 'dark' : 'light';

  return {
    state: {
      version: BACKUP_FORMAT_VERSION,
      courses: sanitizedCourses,
      activeCourseId,
      categories,
      dailyLog,
      ...(examTargets ? { examTargets } : {}),
      theme,
    },
    skippedCourses,
  };
}

function createBackupPayload(
  state: StudyAppState,
  nowIso: string = new Date().toISOString()
): DersRotasiBackupPayload {
  const { state: cleanState } = sanitizeStateForBackup(state as unknown as Record<string, unknown>);
  return {
    app: 'DersRotası',
    version: BACKUP_FORMAT_VERSION,
    exportedAt: nowIso,
    state: cleanState,
  };
}

export function serializeBackupJson(
  state: StudyAppState,
  nowIso: string = new Date().toISOString()
): string {
  return JSON.stringify(createBackupPayload(state, nowIso), null, 2);
}

export function buildBackupFilename(dateIso: string = getTodayIso()): string {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : getTodayIso();
  return `dersrotasi-yedek-${safeDate}.json`;
}

export function parseBackupJson(rawText: string): ParseBackupResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Seçilen yedek dosyası boş.' };
  }

  const byteLength = new TextEncoder().encode(rawText).length;
  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      error: 'Yedek dosyası 10 MB sınırını aşıyor. Geçerli bir DersRotası yedeği seç.',
    };
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'JSON dosyası okunamadı. Dosya bozuk veya geçerli JSON biçiminde değil.',
    };
  }

  if (!parsedUnknown || typeof parsedUnknown !== 'object' || Array.isArray(parsedUnknown)) {
    return {
      ok: false,
      error: 'Geçersiz yedek biçimi. Beklenen DersRotası JSON nesnesi bulunamadı.',
    };
  }

  const root = parsedUnknown as Record<string, unknown>;
  let candidateStateObj: Record<string, unknown> | null = null;
  let exportedAt: string | null = null;

  if (root.state && typeof root.state === 'object' && !Array.isArray(root.state)) {
    candidateStateObj = root.state as Record<string, unknown>;
    if (typeof root.exportedAt === 'string' && !Number.isNaN(Date.parse(root.exportedAt))) {
      exportedAt = root.exportedAt;
    }
  } else if (Array.isArray(root.courses)) {
    candidateStateObj = root;
  }

  if (!candidateStateObj || !Array.isArray(candidateStateObj.courses)) {
    return {
      ok: false,
      error: 'Bu dosya DersRotası oynatma listesi verisi içermiyor.',
    };
  }

  const rawCourseCount = candidateStateObj.courses.length;
  const { state, skippedCourses } = sanitizeStateForBackup(candidateStateObj);

  if (rawCourseCount > 0 && state.courses.length === 0) {
    return {
      ok: false,
      error: 'Yedek dosyasındaki ders kayıtları geçersiz olduğu için içe aktarılamadı.',
    };
  }

  const activeCourses = state.courses.filter((c) => !c.deletedAt).length;
  const trashedCourses = state.courses.length - activeCourses;
  const totalVideos = state.courses.reduce((sum, c) => sum + c.videos.length, 0);
  const dailyLogDays = Object.keys(state.dailyLog).length;

  return {
    ok: true,
    state,
    exportedAt,
    stats: {
      totalCourses: state.courses.length,
      activeCourses,
      trashedCourses,
      totalVideos,
      dailyLogDays,
      skippedCourses,
    },
  };
}
