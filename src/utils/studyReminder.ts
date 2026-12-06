import type { StudyReminderSettings } from '../types/study';
import { formatDurationTurkish } from './playlistParser';
import type { TodayDashboardData } from './todaySummary';

export const DEFAULT_REMINDER_SETTINGS: StudyReminderSettings = {
  enabled: false,
  time: '20:00',
};

export const REMINDER_SETTINGS_STORAGE_KEY = 'dersrotasi_reminder_settings';
export const REMINDER_LAST_SENT_STORAGE_KEY = 'dersrotasi_reminder_last_sent_date';

const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function isValidReminderTime(value: string): boolean {
  return TIME_HHMM_RE.test(value);
}

export function normalizeReminderSettings(
  raw: Partial<StudyReminderSettings> | null | undefined
): StudyReminderSettings {
  return {
    enabled: Boolean(raw?.enabled),
    time: raw?.time && isValidReminderTime(raw.time) ? raw.time : DEFAULT_REMINDER_SETTINGS.time,
  };
}

export function getLocalTimeHHMM(now: Date = new Date()): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface ShouldTriggerReminderParams {
  settings: StudyReminderSettings;
  nowTimeHHMM: string;
  todayIso: string;
  lastSentDate: string | null;
  totalTodayVideos: number;
  remainingTodayVideos: number;
  remainingActiveVideos: number;
}

export function shouldTriggerStudyReminder(params: ShouldTriggerReminderParams): boolean {
  const {
    settings,
    nowTimeHHMM,
    todayIso,
    lastSentDate,
    totalTodayVideos,
    remainingTodayVideos,
    remainingActiveVideos,
  } = params;

  if (!settings.enabled) return false;
  if (!isValidReminderTime(settings.time) || !isValidReminderTime(nowTimeHHMM)) return false;
  if (lastSentDate === todayIso) return false;
  if (nowTimeHHMM < settings.time) return false;

  // Never nag if today's planned tasks are already completed
  if (totalTodayVideos > 0 && remainingTodayVideos === 0) return false;

  // Trigger if there are remaining videos today OR remaining videos in active courses
  return remainingTodayVideos > 0 || remainingActiveVideos > 0;
}

export function buildReminderNotificationPayload(summary: TodayDashboardData): {
  title: string;
  body: string;
} {
  const { todayStats, overdueItems, resumeTarget } = summary;
  if (todayStats.remainingVideos > 0) {
    const durationText = formatDurationTurkish(todayStats.remainingEffectiveSeconds);
    const overdueSuffix =
      overdueItems.length > 0 ? ` · ${overdueItems.length} geciken video bekliyor` : '';
    return {
      title: 'DersRotası · Çalışma Zamanı',
      body: `Bugün planlanan ${todayStats.remainingVideos} video (${durationText}) kaldı${overdueSuffix}.`,
    };
  }

  if (resumeTarget) {
    return {
      title: 'DersRotası · Kaldığın Yerden Devam Et',
      body: `${resumeTarget.course.title}: "${resumeTarget.video.title}" seni bekliyor.`,
    };
  }

  return {
    title: 'DersRotası · Günlük Çalışma Hatırlatması',
    body: 'Bugünkü ders hedeflerine göz atıp çalışma oturumunu başlatabilirsin.',
  };
}

export function getNotificationPermissionStatus(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return Notification.permission;
  }
}

export async function dispatchPwaNotification(
  title: string,
  body: string
): Promise<'sent' | 'denied' | 'unsupported' | 'error'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission !== 'granted') {
    return 'denied';
  }

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'dersrotasi-study-reminder',
    data: { url: '/' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race<ServiceWorkerRegistration | null>([
        navigator.serviceWorker.ready,
        new Promise((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return 'sent';
      }
    }

    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return 'sent';
  } catch {
    return 'error';
  }
}

export function readStoredReminderSettings(): StudyReminderSettings | null {
  try {
    const raw = window.localStorage.getItem(REMINDER_SETTINGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudyReminderSettings>;
    return normalizeReminderSettings(parsed);
  } catch {
    return null;
  }
}

export function writeStoredReminderSettings(settings: StudyReminderSettings): void {
  try {
    window.localStorage.setItem(REMINDER_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function readLastReminderSentDate(): string | null {
  try {
    return window.localStorage.getItem(REMINDER_LAST_SENT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeLastReminderSentDate(dateIso: string): void {
  try {
    window.localStorage.setItem(REMINDER_LAST_SENT_STORAGE_KEY, dateIso);
  } catch {
    // ignore storage errors
  }
}
