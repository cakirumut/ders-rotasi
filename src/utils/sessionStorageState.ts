import type { CoursePlaylist, StudyAppState } from '../types/study';
import type { ParseBackupSuccess } from './backupJson';
import type { CheckedSegmentOverride } from './scheduler';
import { createEmptySafeState } from './storage';

const CHECKED_SEGMENTS_SESSION_KEY = 'dersrotasi.checked-segments.v1';
const COURSE_TODAY_MINUTES_SESSION_KEY = 'dersrotasi.course-today-minutes.v1';

export interface CourseTodayMinutesSession {
  dateIso: string;
  byCourse: Record<string, number>;
}

export type PendingConfirmAction =
  | { kind: 'trash-course'; course: CoursePlaylist }
  | { kind: 'permanent-delete-course'; course: CoursePlaylist }
  | { kind: 'empty-trash'; count: number }
  | { kind: 'delete-video'; videoId: string; title: string }
  | { kind: 'restore-backup'; parsed: ParseBackupSuccess; fileName: string };

export interface ConfirmDialogConfig {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'warning' | 'danger';
}

export function buildConfirmDialogConfig(
  pendingConfirm: PendingConfirmAction | null
): ConfirmDialogConfig | null {
  if (!pendingConfirm) return null;
  switch (pendingConfirm.kind) {
    case 'trash-course':
      return {
        title: 'Oynatma listesi çöp kutusuna taşınsın mı?',
        description: `"${pendingConfirm.course.title}" (${pendingConfirm.course.videos.length} video) çöp kutusuna taşınacak. İstediğin zaman çöp kutusundan geri yükleyebilirsin.`,
        confirmLabel: 'Çöp Kutusuna Taşı',
        tone: 'warning',
      };
    case 'permanent-delete-course':
      return {
        title: 'Oynatma listesi kalıcı olarak silinsin mi?',
        description: `"${pendingConfirm.course.title}" ve içindeki ${pendingConfirm.course.videos.length} video kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
        confirmLabel: 'Kalıcı Olarak Sil',
        tone: 'danger',
      };
    case 'empty-trash':
      return {
        title: 'Çöp kutusu boşaltılsın mı?',
        description: `Çöp kutusundaki ${pendingConfirm.count} oynatma listesi kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
        confirmLabel: 'Tümünü Kalıcı Sil',
        tone: 'danger',
      };
    case 'delete-video':
      return {
        title: 'Video listeden silinsin mi?',
        description: `"${pendingConfirm.title}" videosu listeden kaldırılacak. Çalışma çizelgesi kalan videolara göre güncellenir.`,
        confirmLabel: 'Videoyu Sil',
        tone: 'danger',
      };
    case 'restore-backup':
      return {
        title: 'JSON yedeği geri yüklensin mi?',
        description: `"${pendingConfirm.fileName}" dosyasından ${pendingConfirm.parsed.stats.activeCourses} aktif ders${
          pendingConfirm.parsed.stats.trashedCourses > 0
            ? `, ${pendingConfirm.parsed.stats.trashedCourses} çöp kutusu dersi`
            : ''
        } (${pendingConfirm.parsed.stats.totalVideos} video) ve ${pendingConfirm.parsed.stats.dailyLogDays} günlük kayıt yüklenecek. Mevcut çalışma verilerinin yerini alacak.`,
        confirmLabel: 'Yedeği Geri Yükle',
        tone: 'warning',
      };
  }
}

export function formatPopupAuthError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code;
  if (code === 'auth/popup-closed-by-user') {
    return 'Google giriş penceresi kapatıldı.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Tarayıcı açılır pencereyi engelledi. İzin verip tekrar dene.';
  }
  return fallback;
}

export function readCourseTodayMinutesSession(todayIso: string): CourseTodayMinutesSession {
  if (typeof window === 'undefined') return { dateIso: todayIso, byCourse: {} };
  try {
    const raw = window.sessionStorage.getItem(COURSE_TODAY_MINUTES_SESSION_KEY);
    if (!raw) return { dateIso: todayIso, byCourse: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.dateIso !== todayIso || !parsed.byCourse) {
      return { dateIso: todayIso, byCourse: {} };
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed.byCourse as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = v;
      }
    }
    return { dateIso: todayIso, byCourse: clean };
  } catch {
    return { dateIso: todayIso, byCourse: {} };
  }
}

export function writeCourseTodayMinutesSession(session: CourseTodayMinutesSession): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(session.byCourse).length === 0) {
      window.sessionStorage.removeItem(COURSE_TODAY_MINUTES_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(COURSE_TODAY_MINUTES_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function readCheckedSegmentsSession(todayIso: string): CheckedSegmentOverride[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(CHECKED_SEGMENTS_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CheckedSegmentOverride =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        entry.dateIso === todayIso &&
        typeof entry.videoId === 'string' &&
        (entry.courseId === undefined || typeof entry.courseId === 'string') &&
        typeof entry.startSeconds === 'number' &&
        Number.isFinite(entry.startSeconds) &&
        entry.startSeconds >= 0 &&
        typeof entry.endSeconds === 'number' &&
        Number.isFinite(entry.endSeconds) &&
        entry.endSeconds > entry.startSeconds &&
        (entry.partIndex === undefined ||
          (typeof entry.partIndex === 'number' &&
            Number.isInteger(entry.partIndex) &&
            entry.partIndex >= 1)) &&
        (entry.totalParts === undefined ||
          (typeof entry.totalParts === 'number' &&
            Number.isInteger(entry.totalParts) &&
            entry.totalParts >= 1))
    );
  } catch {
    return [];
  }
}

export function writeCheckedSegmentsSession(entries: CheckedSegmentOverride[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (entries.length === 0) {
      window.sessionStorage.removeItem(CHECKED_SEGMENTS_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(CHECKED_SEGMENTS_SESSION_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function createInitialClientState(): StudyAppState {
  const initial = createEmptySafeState();
  if (typeof window !== 'undefined') {
    try {
      const savedTheme = window.localStorage.getItem('dersrotasi-theme');
      if (savedTheme === 'dark' || savedTheme === 'light') {
        initial.theme = savedTheme;
      } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
        initial.theme = 'dark';
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  return initial;
}
