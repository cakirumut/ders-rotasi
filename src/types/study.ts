export interface VideoItem {
  id: string;
  youtubeId?: string;
  title: string;
  durationSeconds: number;
  watchedSeconds: number;
  completed: boolean;
  completedAt?: string; // YYYY-MM-DD
  notes: string;
  bookmarked?: boolean;
  channel?: string;
  thumbnailUrl?: string;
}

export type StudyGoalMode = 'days' | 'date' | 'minutes' | 'free';

export interface StudyPlanSettings {
  dailyMinutes: number;
  goalMode?: StudyGoalMode;
  /** Target active study days when goalMode === 'days' */
  targetDays?: number;
  /** Target completion date YYYY-MM-DD when goalMode === 'date' */
  targetEndDate?: string;
  /** Optional exam date YYYY-MM-DD used for deadline countdown & pace warnings */
  examDate?: string;
  /** 0 = Pazar, 1 = Pazartesi, ... 6 = Cumartesi */
  studyDays: number[];
  playbackSpeed: number;
  startDate: string; // YYYY-MM-DD
  /** Extra note-taking/review minutes added per video */
  bufferMinutesPerVideo: number;
}

export interface StudyReminderSettings {
  enabled: boolean;
  /** Daily reminder time in 24h HH:MM format */
  time: string;
}

export interface SchedulePaceSummary {
  goalMode: StudyGoalMode;
  avgMinutesPerDay: number;
  minMinutesPerDay: number;
  maxMinutesPerDay: number;
  minVideosPerDay: number;
  maxVideosPerDay: number;
  plannedStudyDays: number;
  estimatedFinishDate: string | null;
  paceLabel: string;
}

export interface CoursePlaylist {
  id: string;
  title: string;
  channel?: string;
  sourceUrl?: string;
  category: string;
  createdAt: string;
  videos: VideoItem[];
  plan: StudyPlanSettings;
  /** Optional user override mapping videoId -> YYYY-MM-DD */
  manualDayOverrides: Record<string, string>;
  /** ID of the last watched/selected video in Çalışma Ortamı */
  lastWatchedVideoId?: string;
  /** ISO timestamp when moved to trash; undefined/null means active playlist */
  deletedAt?: string;
}

export interface ScheduledDay {
  date: string; // YYYY-MM-DD
  dayOfWeek: number;
  isToday: boolean;
  isPast: boolean;
  videos: VideoItem[];
  rawTotalSeconds: number;
  effectiveTotalSeconds: number;
  completedCount: number;
  isCompletedDay: boolean;
}

export interface CourseMetrics {
  totalVideos: number;
  completedVideos: number;
  remainingVideos: number;
  totalSeconds: number;
  completedSeconds: number;
  remainingSeconds: number;
  effectiveRemainingSeconds: number;
  completionPercent: number;
  estimatedFinishDate: string | null;
  totalStudyDays: number;
  todayVideos: VideoItem[];
  overdueVideos: VideoItem[];
  streakDays: number;
}

export const DEFAULT_CATEGORIES = [
  'Matematik',
  'Yazılım',
  'Fen Bilimleri',
  'Yabancı Dil',
  'Tarih / Edebiyat',
  'Genel',
] as const;

export interface StudyAppState {
  version: number;
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  categories: string[];
  dailyLog: Record<string, { minutes: number; completedVideos: number }>;
  theme: 'light' | 'dark';
  reminder?: StudyReminderSettings;
  updatedAt?: string;
}

export type ActiveView = 'home' | 'schedule' | 'videos' | 'studio';
