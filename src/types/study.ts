export interface VideoBookmark {
  id: string;
  timeSeconds: number;
  note: string;
  createdAt?: string;
}

export interface VideoItem {
  id: string;
  youtubeId?: string;
  title: string;
  durationSeconds: number;
  watchedSeconds: number;
  completed: boolean;
  completedAt?: string; // YYYY-MM-DD
  lastWatchedAt?: string; // YYYY-MM-DD
  notes: string;
  bookmarked?: boolean;
  bookmarks?: VideoBookmark[];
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
  /** 0 = Pazar, 1 = Pazartesi, ... 6 = Cumartesi */
  studyDays: number[];
  playbackSpeed: number;
  startDate: string; // YYYY-MM-DD
  /** Extra note-taking/review minutes added per video */
  bufferMinutesPerVideo: number;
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

export interface ScheduledVideoSegment {
  video: VideoItem;
  /** Starting timestamp in raw video seconds for this day's portion */
  startSeconds: number;
  /** Ending timestamp in raw video seconds for this day's portion */
  endSeconds: number;
  /** Raw video seconds covered by this segment */
  rawSeconds: number;
  /** Effective study seconds (adjusted for playback speed & buffer) for this segment */
  effectiveSeconds: number;
  /** 1-based part number when a long video is split across multiple days */
  partIndex: number;
  /** Total number of parts this video spans (>= 1) */
  totalParts: number;
}

export interface ScheduledDay {
  date: string; // YYYY-MM-DD
  dayOfWeek: number;
  isToday: boolean;
  isPast: boolean;
  videos: VideoItem[];
  segments: ScheduledVideoSegment[];
  rawTotalSeconds: number;
  effectiveTotalSeconds: number;
  watchedEffectiveSeconds?: number;
  remainingEffectiveSeconds?: number;
  progressPercent?: number;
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

export interface ExamTarget {
  id: string;
  title: string;
  subtitle?: string;
  targetDate: string; // YYYY-MM-DD
  targetTime?: string; // HH:MM
  startDate?: string; // YYYY-MM-DD
  presetKey?: 'ags-2027';
}

export interface DailyLogEntry {
  minutes: number;
  completedVideos: number;
  byCourse?: Record<string, number>;
}

export interface StudyAppState {
  version: number;
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  categories: string[];
  dailyLog: Record<string, DailyLogEntry>;
  examTargets?: ExamTarget[];
  theme: 'light' | 'dark';
  updatedAt?: string;
}

export type ActiveView = 'home' | 'playlists' | 'schedule' | 'videos' | 'studio' | 'tools';
