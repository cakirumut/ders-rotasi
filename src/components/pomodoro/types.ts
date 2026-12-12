import type { CoursePlaylist, VideoItem } from '../../types/study';

export type VideoCandidateGroup = 'resume' | 'today' | 'overdue' | 'course';

export interface VideoCandidate {
  key: string;
  orderNumber: number;
  course: CoursePlaylist;
  video: VideoItem;
  effectiveRemainingSeconds: number;
  group: VideoCandidateGroup;
  groupLabel: string;
}

export interface CourseSummary {
  course: CoursePlaylist;
  incompleteCount: number;
  totalVideosCount: number;
  totalRemainingEffectiveSeconds: number;
  remainingPomodoros: number;
  todayCount: number;
  overdueCount: number;
  preferredVideoId: string | null;
}

export interface SelectedVideoSummary {
  speed: number;
  watchMins: number;
  bufferMins: number;
  pomodoroCount: number;
  blocks: number[];
}

export const GROUP_BADGE_STYLES: Record<VideoCandidateGroup, string> = {
  resume: 'bg-primary/15 text-primary dark:text-accent border-primary/25',
  today: 'bg-surface-tint text-ink-body border-line-strong',
  overdue: 'bg-warning-soft text-warning-ink border-warning-line',
  course: 'bg-surface-hover text-ink-muted border-line',
};
