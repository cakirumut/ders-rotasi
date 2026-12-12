import type {
  CourseMetrics,
  CoursePlaylist,
  SchedulePaceSummary,
  ScheduledDay,
  ScheduledVideoSegment,
  StudyPlanSettings,
  VideoItem,
} from '../types/study';

export type ScheduleDailyLog = Record<
  string,
  { minutes: number; completedVideos: number; byCourse?: Record<string, number> }
>;

export interface CheckedSegmentOverride {
  courseId?: string;
  videoId: string;
  dateIso: string;
  startSeconds: number;
  endSeconds: number;
  partIndex?: number;
  totalParts?: number;
}

export interface GenerateScheduleOptions {
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
}

export interface SegmentProgress {
  watchedRawSeconds: number;
  remainingRawSeconds: number;
  watchedEffectiveSeconds: number;
  remainingEffectiveSeconds: number;
  percent: number;
  isCompleted: boolean;
  isPartiallyWatched: boolean;
}

export function isSegmentRangeCompleted(
  video: Pick<VideoItem, 'completed' | 'watchedSeconds' | 'durationSeconds'>,
  endSeconds: number
): boolean {
  if (video.completed) return true;
  if (endSeconds < video.durationSeconds) {
    return (video.watchedSeconds || 0) >= endSeconds;
  }
  return false;
}

export function isScheduledSegmentCompleted(
  seg: Pick<ScheduledVideoSegment, 'video' | 'endSeconds'>
): boolean {
  return isSegmentRangeCompleted(seg.video, seg.endSeconds);
}

/**
 * Computes exact watched vs remaining raw/effective seconds and percentage inside a scheduled segment.
 */
export function getSegmentProgress(
  seg: Pick<ScheduledVideoSegment, 'video' | 'startSeconds' | 'endSeconds' | 'effectiveSeconds'>,
  plan?: Pick<StudyPlanSettings, 'playbackSpeed' | 'bufferMinutesPerVideo'>
): SegmentProgress {
  const segSpanRaw = Math.max(0, seg.endSeconds - seg.startSeconds);
  const isCompleted = isScheduledSegmentCompleted(seg);
  if (isCompleted) {
    return {
      watchedRawSeconds: segSpanRaw,
      remainingRawSeconds: 0,
      watchedEffectiveSeconds: seg.effectiveSeconds,
      remainingEffectiveSeconds: 0,
      percent: 100,
      isCompleted: true,
      isPartiallyWatched: false,
    };
  }

  const clampedWatched = Math.min(
    seg.video.durationSeconds,
    Math.max(0, Math.round(seg.video.watchedSeconds || 0))
  );
  const watchedRawSeconds = Math.max(0, Math.min(seg.endSeconds, clampedWatched) - seg.startSeconds);
  const remainingRawSeconds = Math.max(0, segSpanRaw - watchedRawSeconds);

  if (watchedRawSeconds <= 0 || segSpanRaw <= 0) {
    return {
      watchedRawSeconds: 0,
      remainingRawSeconds: segSpanRaw,
      watchedEffectiveSeconds: 0,
      remainingEffectiveSeconds: seg.effectiveSeconds,
      percent: 0,
      isCompleted: false,
      isPartiallyWatched: false,
    };
  }

  let watchedEffectiveSeconds: number;
  if (plan) {
    const speed = Math.max(0.5, Math.min(3, plan.playbackSpeed || 1));
    watchedEffectiveSeconds = Math.min(
      Math.max(0, seg.effectiveSeconds - 1),
      Math.max(1, Math.round(watchedRawSeconds / speed))
    );
  } else {
    watchedEffectiveSeconds = Math.min(
      Math.max(0, seg.effectiveSeconds - 1),
      Math.max(1, Math.round((watchedRawSeconds / segSpanRaw) * seg.effectiveSeconds))
    );
  }
  const remainingEffectiveSeconds = Math.max(0, seg.effectiveSeconds - watchedEffectiveSeconds);
  const percent = Math.min(99, Math.max(1, Math.round((watchedRawSeconds / segSpanRaw) * 100)));

  return {
    watchedRawSeconds,
    remainingRawSeconds,
    watchedEffectiveSeconds,
    remainingEffectiveSeconds,
    percent,
    isCompleted: false,
    isPartiallyWatched: remainingRawSeconds > 0,
  };
}

/**
 * Returns the exact resume timestamp when launching a scheduled segment in Studio,
 * continuing from `video.watchedSeconds` whenever it falls inside the segment instead of rewinding.
 */
export function getSegmentResumeStartSeconds(
  seg: Pick<ScheduledVideoSegment, 'video' | 'startSeconds' | 'endSeconds' | 'totalParts'>
): number | undefined {
  const isCompleted = isScheduledSegmentCompleted(seg);
  const watched = Math.max(0, Math.round(seg.video.watchedSeconds || 0));
  if (!isCompleted && watched > seg.startSeconds && watched < seg.endSeconds) {
    return watched;
  }
  if (seg.totalParts > 1 || seg.startSeconds > 0) {
    return seg.startSeconds;
  }
  return undefined;
}

export const TURKISH_DAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const;
export const TURKISH_MONTH_SHORT = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
] as const;

export const DEFAULT_TARGET_DAYS = 14;

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(): string {
  return toIsoDate(new Date());
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function formatTurkishDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDate();
  const month = TURKISH_MONTH_SHORT[dt.getMonth()];
  const weekday = TURKISH_DAY_SHORT[dt.getDay()];
  return `${day} ${month}, ${weekday}`;
}

export function formatTurkishShortDate(iso: string): string {
  const dt = parseIsoDate(iso);
  return `${dt.getDate()} ${TURKISH_MONTH_SHORT[dt.getMonth()]}`;
}

/**
 * Effective seconds required to study a single video given playback speed and note buffer.
 */
export function getEffectiveVideoSeconds(
  durationSeconds: number,
  plan: Pick<StudyPlanSettings, 'playbackSpeed' | 'bufferMinutesPerVideo'>
): number {
  const speed = Math.max(0.5, Math.min(3, plan.playbackSpeed || 1));
  const buffer = Math.max(0, plan.bufferMinutesPerVideo || 0) * 60;
  return Math.round(Math.max(0, durationSeconds) / speed) + buffer;
}

/**
 * Finds the next valid study date on or after `fromIso` matching `studyDays`.
 */
function nextValidStudyDate(fromIso: string, studyDays: number[]): string {
  const allowed = studyDays.length > 0 ? new Set(studyDays) : new Set([0, 1, 2, 3, 4, 5, 6]);
  let cursor = fromIso;
  for (let i = 0; i < 14; i++) {
    const dt = parseIsoDate(cursor);
    if (allowed.has(dt.getDay())) {
      return cursor;
    }
    cursor = addDaysIso(cursor, 1);
  }
  return fromIso;
}

/**
 * Counts how many active study days exist from `startIso` through `endIso` (inclusive).
 */
export function countStudyDaysBetween(
  startIso: string,
  endIso: string,
  studyDays: number[]
): number {
  if (endIso < startIso) return 1;
  const allowed = studyDays.length > 0 ? new Set(studyDays) : new Set([0, 1, 2, 3, 4, 5, 6]);
  let count = 0;
  let cursor = startIso;
  let safety = 0;
  while (cursor <= endIso && safety < 1460) {
    safety++;
    if (allowed.has(parseIsoDate(cursor).getDay())) {
      count++;
    }
    cursor = addDaysIso(cursor, 1);
  }
  return Math.max(1, count);
}

/**
 * Returns `count` consecutive active study dates starting on or after `startIso`.
 */
function getStudyDatesSequence(
  startIso: string,
  studyDays: number[],
  count: number
): string[] {
  const dates: string[] = [];
  if (count <= 0) return dates;
  let cursor = nextValidStudyDate(startIso, studyDays);
  for (let i = 0; i < count; i++) {
    dates.push(cursor);
    cursor = nextValidStudyDate(addDaysIso(cursor, 1), studyDays);
  }
  return dates;
}

/**
 * Partitions an ordered array of video durations (seconds) into at most `targetDays`
 * sequential non-empty groups minimizing daily workload variance: sum((load_k - mean)^2).
 * Never reorders videos.
 */
export function partitionVideosBalanced(
  durationsSeconds: number[],
  targetDays: number,
  firstGroupBaseLoadSeconds: number = 0
): number[][] {
  const n = durationsSeconds.length;
  if (n === 0) return [];
  const kEff = Math.max(1, Math.min(n, Math.round(targetDays)));
  const baseFirstLoad = Math.max(0, firstGroupBaseLoadSeconds);

  if (kEff === 1) {
    return [durationsSeconds.map((_, idx) => idx)];
  }
  if (kEff === n) {
    return durationsSeconds.map((_, idx) => [idx]);
  }

  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + Math.max(1, durationsSeconds[i]);
  }
  const total = prefix[n] + baseFirstLoad;
  const mean = total / kEff;

  // For standard playlists (<= 300 videos), exact DP finds the globally optimal sequential balance.
  if (n <= 300) {
    const stride = n + 1;
    let prevDp = new Float64Array(stride);
    let currDp = new Float64Array(stride);
    const split = new Int16Array((kEff + 1) * stride);

    prevDp.fill(Infinity);
    for (let i = 1; i <= n - (kEff - 1); i++) {
      const diff = baseFirstLoad + prefix[i] - mean;
      prevDp[i] = diff * diff;
      split[stride + i] = 0;
    }

    for (let k = 2; k <= kEff; k++) {
      currDp.fill(Infinity);
      const maxI = n - (kEff - k);
      for (let i = k; i <= maxI; i++) {
        let bestCost = Infinity;
        let bestSplit = k - 1;
        for (let j = k - 1; j < i; j++) {
          const prevCost = prevDp[j];
          if (prevCost >= bestCost) continue;
          const seg = prefix[i] - prefix[j];
          const diff = seg - mean;
          const cost = prevCost + diff * diff;
          if (cost < bestCost) {
            bestCost = cost;
            bestSplit = j;
          }
        }
        currDp[i] = bestCost;
        split[k * stride + i] = bestSplit;
      }
      const tmp = prevDp;
      prevDp = currDp;
      currDp = tmp;
    }

    const groups: number[][] = new Array(kEff);
    let end = n;
    for (let k = kEff; k >= 1; k--) {
      const start = k === 1 ? 0 : split[k * stride + end];
      const bucket: number[] = [];
      for (let idx = start; idx < end; idx++) {
        bucket.push(idx);
      }
      groups[k - 1] = bucket;
      end = start;
    }
    return groups;
  }

  // Fallback greedy partitioning for synthetic inputs > 300 videos
  const groups: number[][] = [];
  let start = 0;
  for (let k = 0; k < kEff; k++) {
    const remainingGroups = kEff - k;
    const targetEnd = Math.round(((k + 1) * n) / kEff);
    const end = Math.min(n - remainingGroups + 1, Math.max(start + 1, targetEnd));
    const bucket: number[] = [];
    for (let idx = start; idx < end; idx++) bucket.push(idx);
    groups.push(bucket);
    start = end;
  }
  return groups;
}

/**
 * Generates an ordered day-by-day study schedule for a course playlist.
 * - Completed videos with `completedAt` are placed on their completion date (or override date).
 * - Manual overrides (`manualDayOverrides[videoId]`) pin a video to a specific date.
 * - When `goalMode` is `'days'` or `'date'`, remaining videos are partitioned sequentially across
 *   the target study days with balanced daily duration.
 * - When `goalMode` is `'minutes'` (or omitted on legacy plans), remaining videos are packed
 *   greedily respecting `dailyMinutes`.
 */
export function generateStudySchedule(
  course: CoursePlaylist,
  todayIso: string = getTodayIso(),
  options?: GenerateScheduleOptions
): ScheduledDay[] {
  const { videos, plan, manualDayOverrides } = course;
  if (videos.length === 0 || (plan.goalMode ?? 'minutes') === 'free') return [];

  const segmentBuckets = new Map<string, ScheduledVideoSegment[]>();

  const pushSegmentToDay = (dateIso: string, seg: ScheduledVideoSegment) => {
    const list = segmentBuckets.get(dateIso);
    if (list) {
      list.push(seg);
    } else {
      segmentBuckets.set(dateIso, [seg]);
    }
  };

  const checkedByVideo = new Map<string, CheckedSegmentOverride[]>();
  if (options?.checkedSegmentsToday) {
    for (const entry of options.checkedSegmentsToday) {
      if (entry.dateIso !== todayIso) continue;
      if (entry.courseId && entry.courseId !== course.id) continue;
      const existingList = checkedByVideo.get(entry.videoId);
      if (existingList) {
        existingList.push(entry);
      } else {
        checkedByVideo.set(entry.videoId, [entry]);
      }
    }
  }

  // Track effective time already assigned to each day via overrides, completions, checked parts, or dailyLog
  const dayLoadSeconds = new Map<string, number>();

  const goalMode = plan.goalMode ?? 'minutes';
  const speed = Math.max(0.5, Math.min(3, plan.playbackSpeed || 1));
  const bufferSec = Math.max(0, plan.bufferMinutesPerVideo || 0) * 60;
  const dailyBudgetSeconds = Math.max(10, plan.dailyMinutes || 60) * 60;
  const softBudget = dailyBudgetSeconds * 1.15;
  const minSliceEff = Math.min(15 * 60, Math.max(5 * 60, Math.round(dailyBudgetSeconds * 0.35)));
  const minTailEff = Math.min(10 * 60, Math.max(3 * 60, Math.round(dailyBudgetSeconds * 0.25)));

  const emitCheckedSegmentsForVideo = (video: VideoItem): { emitted: boolean; maxEnd: number } => {
    const checkedList = checkedByVideo.get(video.id);
    if (!checkedList || checkedList.length === 0) return { emitted: false, maxEnd: 0 };
    const sortedChecked = [...checkedList].sort(
      (a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds
    );
    let emitted = false;
    let lastEnd = 0;
    for (const checkedToday of sortedChecked) {
      const segStart = Math.max(
        lastEnd,
        Math.max(0, Math.min(video.durationSeconds, Math.round(checkedToday.startSeconds)))
      );
      const segEnd = Math.min(video.durationSeconds, Math.round(checkedToday.endSeconds));
      const isFinalPart = segEnd >= video.durationSeconds;
      const isValidChecked = video.completed
        ? video.completedAt === todayIso && (isFinalPart || segEnd < video.durationSeconds)
        : !isFinalPart && (video.watchedSeconds || 0) >= segEnd;

      if (!isValidChecked) continue;
      const segRaw = Math.max(0, segEnd - segStart);
      if (segRaw <= 0) continue;

      const segEff = Math.round(segRaw / speed) + (segStart === 0 ? bufferSec : 0);
      pushSegmentToDay(todayIso, {
        video,
        startSeconds: segStart,
        endSeconds: segEnd,
        rawSeconds: segRaw,
        effectiveSeconds: segEff,
        partIndex: checkedToday.partIndex ?? 1,
        totalParts: checkedToday.totalParts ?? 1,
      });
      dayLoadSeconds.set(todayIso, (dayLoadSeconds.get(todayIso) || 0) + segEff);
      lastEnd = segEnd;
      emitted = true;
    }
    return { emitted, maxEnd: lastEnd };
  };

  /**
   * Resolves the calendar date on which an incomplete video's partial watch progress should be included.
   * Uses explicit `video.lastWatchedAt` (clamped to `<= todayIso`), or falls back to `todayIso` for the
   * course's active `lastWatchedVideoId` so existing pre-update partial progress is immediately visible.
   */
  const resolvePartialWatchDate = (video: VideoItem): string | null => {
    if (video.completed) return null;
    const watched = Math.min(video.durationSeconds, Math.max(0, Math.round(video.watchedSeconds || 0)));
    if (watched <= 0 || watched >= video.durationSeconds) return null;
    if (video.lastWatchedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.lastWatchedAt)) {
      return video.lastWatchedAt <= todayIso ? video.lastWatchedAt : todayIso;
    }
    if (course.lastWatchedVideoId && course.lastWatchedVideoId === video.id) {
      return todayIso;
    }
    return null;
  };

  const emitWatchedPortionForVideo = (video: VideoItem, alreadyCoveredEnd: number): void => {
    if (video.completed) return;
    const watched = Math.min(video.durationSeconds, Math.max(0, Math.round(video.watchedSeconds || 0)));
    if (watched <= alreadyCoveredEnd || watched >= video.durationSeconds) return;
    const watchDate = resolvePartialWatchDate(video);
    if (!watchDate) return;

    const segStart = Math.max(0, alreadyCoveredEnd);
    const segRaw = watched - segStart;
    if (segRaw <= 0) return;
    const segEff = Math.round(segRaw / speed) + (segStart === 0 ? bufferSec : 0);
    pushSegmentToDay(watchDate, {
      video,
      startSeconds: segStart,
      endSeconds: watched,
      rawSeconds: segRaw,
      effectiveSeconds: segEff,
      partIndex: 1,
      totalParts: 1,
    });
    dayLoadSeconds.set(watchDate, (dayLoadSeconds.get(watchDate) || 0) + segEff);
  };

  // Deferred manual overrides that need splitting in minutes mode (processed after dailyLog seeding)
  const splitOverridesQueue: Array<{ video: VideoItem; startDate: string }> = [];

  // 1. Assign videos with explicit manual overrides, completedAt dates, checked segments, or partial watched progress
  const autoQueue: VideoItem[] = [];
  for (const video of videos) {
    const override = manualDayOverrides?.[video.id];
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
      if (video.completed) {
        const eff = getEffectiveVideoSeconds(video.durationSeconds, plan);
        pushSegmentToDay(override, {
          video,
          startSeconds: 0,
          endSeconds: video.durationSeconds,
          rawSeconds: video.durationSeconds,
          effectiveSeconds: eff,
          partIndex: 1,
          totalParts: 1,
        });
        dayLoadSeconds.set(override, (dayLoadSeconds.get(override) || 0) + eff);
        continue;
      }

      const checkedInfo = emitCheckedSegmentsForVideo(video);
      emitWatchedPortionForVideo(video, checkedInfo.maxEnd);

      const startRaw = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
      const remRaw = Math.max(0, video.durationSeconds - startRaw);
      if (remRaw <= 0) continue;
      const remEff = Math.round(remRaw / speed) + (startRaw === 0 ? bufferSec : 0);

      if (goalMode === 'minutes' && remEff > softBudget) {
        splitOverridesQueue.push({ video, startDate: override });
      } else {
        pushSegmentToDay(override, {
          video,
          startSeconds: startRaw,
          endSeconds: video.durationSeconds,
          rawSeconds: remRaw,
          effectiveSeconds: remEff,
          partIndex: 1,
          totalParts: 1,
        });
        dayLoadSeconds.set(override, (dayLoadSeconds.get(override) || 0) + remEff);
      }
      continue;
    }

    if (video.completed && video.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.completedAt)) {
      // If a split video's segment(s) were explicitly completed today, display those exact parts
      // rather than charging the entire multi-day video duration onto today's budget.
      if (video.completedAt === todayIso && emitCheckedSegmentsForVideo(video).emitted) {
        continue;
      }

      const eff = getEffectiveVideoSeconds(video.durationSeconds, plan);
      pushSegmentToDay(video.completedAt, {
        video,
        startSeconds: 0,
        endSeconds: video.durationSeconds,
        rawSeconds: video.durationSeconds,
        effectiveSeconds: eff,
        partIndex: 1,
        totalParts: 1,
      });

      // Prevent a multi-day video finished on `completedAt` from inflating that day's load
      // beyond what was actually logged on `completedAt` (e.g. watched 90m Day 1 + 64m Day 2).
      const loggedMinsOnDate = options?.dailyLog?.[video.completedAt]?.minutes;
      const loggedSecsOnDate =
        typeof loggedMinsOnDate === 'number' && Number.isFinite(loggedMinsOnDate) && loggedMinsOnDate > 0
          ? Math.round(loggedMinsOnDate * 60)
          : null;
      const loadContribution =
        eff > softBudget && loggedSecsOnDate !== null && loggedSecsOnDate < eff
          ? loggedSecsOnDate
          : eff;

      dayLoadSeconds.set(
        video.completedAt,
        (dayLoadSeconds.get(video.completedAt) || 0) + loadContribution
      );
      continue;
    }

    const checkedInfo = emitCheckedSegmentsForVideo(video);
    emitWatchedPortionForVideo(video, checkedInfo.maxEnd);
    autoQueue.push(video);
  }

  // Incorporate logged watch minutes (<= todayIso) without double-counting completed/override segments
  if (options?.dailyLog) {
    for (const [dateIso, entry] of Object.entries(options.dailyLog)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || dateIso > todayIso) continue;
      const logSeconds =
        entry && Number.isFinite(entry.minutes) && entry.minutes > 0
          ? Math.round(entry.minutes * 60)
          : 0;
      if (logSeconds > 0) {
        dayLoadSeconds.set(dateIso, Math.max(dayLoadSeconds.get(dateIso) || 0, logSeconds));
      }
    }
  }

  const isPastQuotaSatisfied = (dateIso: string, load: number): boolean =>
    dateIso < todayIso && load >= dailyBudgetSeconds * 0.85;

  const isDayFull = (dateIso: string, minRequiredEff: number): boolean => {
    const load = dayLoadSeconds.get(dateIso) || 0;
    if (load >= dailyBudgetSeconds || isPastQuotaSatisfied(dateIso, load)) return true;
    return load > 0 && dailyBudgetSeconds - load < minRequiredEff;
  };

  /**
   * Splits a single long video across study days starting from `startCursorDate` in minutes mode.
   * When `forceFirstDate` is true (manual day override), Part 1 starts on `startCursorDate` even
   * if that date is not in `plan.studyDays` or already has some load.
   */
  const splitVideoAcrossMinutesDays = (
    video: VideoItem,
    startRaw: number,
    initialCursorDate: string,
    forceFirstDate: boolean
  ): string => {
    let cursorDate = initialCursorDate;
    const initialBuffer = startRaw === 0 ? bufferSec : 0;

    if (!forceFirstDate) {
      let skipGuard = 0;
      while (isDayFull(cursorDate, minSliceEff + initialBuffer) && skipGuard < 730) {
        skipGuard++;
        cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
      }
    }

    const parts: Array<{
      date: string;
      startSeconds: number;
      endSeconds: number;
      rawSeconds: number;
      effectiveSeconds: number;
    }> = [];

    let cursorRaw = startRaw;
    let partGuard = 0;
    while (cursorRaw < video.durationSeconds && partGuard < 730) {
      partGuard += 1;
      const partBuffer = parts.length === 0 ? initialBuffer : 0;

      if (!(forceFirstDate && parts.length === 0)) {
        let innerSkipGuard = 0;
        while (isDayFull(cursorDate, minSliceEff + partBuffer) && innerSkipGuard < 730) {
          innerSkipGuard++;
          cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
        }
      }

      const currentLoad = dayLoadSeconds.get(cursorDate) || 0;
      const availableEff = Math.max(
        forceFirstDate && parts.length === 0 ? dailyBudgetSeconds : 0,
        dailyBudgetSeconds - currentLoad
      );
      const remainingRaw = video.durationSeconds - cursorRaw;
      const remainingEff = Math.round(remainingRaw / speed) + partBuffer;

      if (
        partGuard >= 730 ||
        remainingEff <= availableEff + minTailEff ||
        (currentLoad === 0 && remainingEff <= softBudget) ||
        remainingRaw <= 60
      ) {
        parts.push({
          date: cursorDate,
          startSeconds: cursorRaw,
          endSeconds: video.durationSeconds,
          rawSeconds: remainingRaw,
          effectiveSeconds: remainingEff,
        });
        dayLoadSeconds.set(cursorDate, currentLoad + remainingEff);
        if (dailyBudgetSeconds - (currentLoad + remainingEff) < minSliceEff) {
          cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
        }
        break;
      }

      const watchBudgetEff = Math.max(60, availableEff - partBuffer);
      const maxTakeRaw = Math.max(60, remainingRaw - 60);
      let rawSlice = Math.min(maxTakeRaw, Math.max(60, Math.round(watchBudgetEff * speed)));
      const tailRaw = remainingRaw - rawSlice;
      const tailEff = Math.round(tailRaw / speed);
      if (tailRaw <= 60 || tailEff < Math.min(minTailEff, 180)) {
        // Avoid leaving a tiny <3-minute trailing sliver on the next day
        rawSlice = remainingRaw;
      }
      const actualEff = Math.round(rawSlice / speed) + partBuffer;
      const endRaw = cursorRaw + rawSlice;

      parts.push({
        date: cursorDate,
        startSeconds: cursorRaw,
        endSeconds: endRaw,
        rawSeconds: rawSlice,
        effectiveSeconds: actualEff,
      });
      dayLoadSeconds.set(cursorDate, currentLoad + actualEff);
      cursorRaw = endRaw;
      if (cursorRaw < video.durationSeconds || dailyBudgetSeconds - (currentLoad + actualEff) < minSliceEff) {
        cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
      }
    }

    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      pushSegmentToDay(part.date, {
        video,
        startSeconds: part.startSeconds,
        endSeconds: part.endSeconds,
        rawSeconds: part.rawSeconds,
        effectiveSeconds: part.effectiveSeconds,
        partIndex: idx + 1,
        totalParts: parts.length,
      });
    }

    return cursorDate;
  };

  // Place deferred split manual overrides before autoQueue
  for (const item of splitOverridesQueue) {
    const startRaw = Math.min(item.video.durationSeconds, Math.max(0, item.video.watchedSeconds || 0));
    if (startRaw < item.video.durationSeconds) {
      splitVideoAcrossMinutesDays(item.video, startRaw, item.startDate, true);
    }
  }

  // 2. Schedule remaining autoQueue videos according to goalMode
  const baseStart =
    plan.startDate && /^\d{4}-\d{2}-\d{2}$/.test(plan.startDate) ? plan.startDate : todayIso;

  if (autoQueue.length > 0 && (goalMode === 'days' || goalMode === 'date')) {
    const effectiveStart = nextValidStudyDate(
      baseStart > todayIso ? baseStart : todayIso,
      plan.studyDays
    );

    let targetDayCount: number;
    if (goalMode === 'days') {
      const rawTargetDays = Math.max(
        1,
        Math.min(365, Math.round(plan.targetDays || DEFAULT_TARGET_DAYS))
      );
      const anchorDates = getStudyDatesSequence(baseStart, plan.studyDays, rawTargetDays);
      const anchorEndDate = anchorDates[anchorDates.length - 1] ?? effectiveStart;
      targetDayCount = countStudyDaysBetween(effectiveStart, anchorEndDate, plan.studyDays);
    } else {
      const targetEndDate =
        plan.targetEndDate && /^\d{4}-\d{2}-\d{2}$/.test(plan.targetEndDate)
          ? plan.targetEndDate
          : addDaysIso(effectiveStart, DEFAULT_TARGET_DAYS - 1);
      targetDayCount = countStudyDaysBetween(effectiveStart, targetEndDate, plan.studyDays);
    }

    const autoItems = autoQueue
      .map((v) => {
        const startRaw = v.completed
          ? v.durationSeconds
          : Math.min(v.durationSeconds, Math.max(0, v.watchedSeconds || 0));
        const remRaw = Math.max(0, v.durationSeconds - startRaw);
        const eff = remRaw > 0 ? Math.round(remRaw / speed) + (startRaw === 0 ? bufferSec : 0) : 0;
        return { video: v, startRaw, remRaw, eff };
      })
      .filter((item) => item.remRaw > 0);

    if (autoItems.length > 0) {
      const todayDoneSeconds = dayLoadSeconds.get(todayIso) || 0;
      const totalRemEff = autoItems.reduce((sum, item) => sum + item.eff, 0);
      const idealDailySeconds = (todayDoneSeconds + totalRemEff) / targetDayCount;

      let partitionStartDate = effectiveStart;
      let partitionDayCount = targetDayCount;
      let firstDayBaseLoad = 0;

      if (effectiveStart === todayIso && todayDoneSeconds > 0) {
        if (targetDayCount > 1 && todayDoneSeconds >= idealDailySeconds * 0.85) {
          partitionStartDate = nextValidStudyDate(addDaysIso(todayIso, 1), plan.studyDays);
          partitionDayCount = targetDayCount - 1;
        } else {
          firstDayBaseLoad = todayDoneSeconds;
        }
      }

      const targetDailySec = (firstDayBaseLoad + totalRemEff) / Math.max(1, partitionDayCount);
      const MIN_VIDEO_EFF_TO_SPLIT = 20 * 60;
      const shouldSplitLongVideos =
        partitionDayCount > 1 &&
        autoItems.some(
          (item) => item.eff > Math.max(MIN_VIDEO_EFF_TO_SPLIT, targetDailySec * 1.15)
        );

      if (!shouldSplitLongVideos) {
        const effDurations = autoItems.map((item) => item.eff);
        const partitions = partitionVideosBalanced(effDurations, partitionDayCount, firstDayBaseLoad);
        const studyDates = getStudyDatesSequence(
          partitionStartDate,
          plan.studyDays,
          partitions.length
        );

        for (let dayIdx = 0; dayIdx < partitions.length; dayIdx++) {
          const dateIso = studyDates[dayIdx];
          for (const itemIdx of partitions[dayIdx]) {
            const item = autoItems[itemIdx];
            pushSegmentToDay(dateIso, {
              video: item.video,
              startSeconds: item.startRaw,
              endSeconds: item.video.durationSeconds,
              rawSeconds: item.remRaw,
              effectiveSeconds: item.eff,
              partIndex: 1,
              totalParts: 1,
            });
          }
        }
      } else {
        // Split long videos across the exact target study dates while keeping daily loads balanced
        const studyDates = getStudyDatesSequence(
          partitionStartDate,
          plan.studyDays,
          partitionDayCount
        );
        const goalMinSliceEff = Math.min(
          15 * 60,
          Math.max(5 * 60, Math.round(targetDailySec * 0.3))
        );
        const goalMinTailEff = Math.min(
          10 * 60,
          Math.max(3 * 60, Math.round(targetDailySec * 0.22))
        );

        let dayIdx = 0;
        let currentDayLoad = firstDayBaseLoad;
        let remainingAllEff = totalRemEff;

        for (const item of autoItems) {
          let cursorRaw = item.startRaw;
          let isFirstPartOfVideo = true;
          let partGuard = 0;

          while (cursorRaw < item.video.durationSeconds && partGuard < 730) {
            partGuard += 1;
            const remainingRaw = item.video.durationSeconds - cursorRaw;
            const partBuffer = isFirstPartOfVideo && item.startRaw === 0 ? bufferSec : 0;
            const remainingEff = Math.round(remainingRaw / speed) + partBuffer;

            const isLastDay = dayIdx >= studyDates.length - 1;
            if (isLastDay) {
              pushSegmentToDay(studyDates[studyDates.length - 1], {
                video: item.video,
                startSeconds: cursorRaw,
                endSeconds: item.video.durationSeconds,
                rawSeconds: remainingRaw,
                effectiveSeconds: remainingEff,
                partIndex: 1,
                totalParts: 1,
              });
              currentDayLoad += remainingEff;
              remainingAllEff = Math.max(0, remainingAllEff - remainingEff);
              break;
            }

            const daysLeft = studyDates.length - dayIdx;
            const dynamicDayTarget = Math.max(
              10 * 60,
              (currentDayLoad + remainingAllEff) / daysLeft
            );
            const dynamicSoftBudget = dynamicDayTarget * 1.15;
            const availableEff = Math.max(0, dynamicDayTarget - currentDayLoad);

            // If this day is already near full, move to next study day before placing or slicing
            if (currentDayLoad > 0 && availableEff - partBuffer < goalMinSliceEff) {
              dayIdx += 1;
              currentDayLoad = 0;
              continue;
            }

            const isShortVideo =
              isFirstPartOfVideo && remainingEff <= Math.max(MIN_VIDEO_EFF_TO_SPLIT, dynamicSoftBudget);

            if (
              remainingEff <= availableEff + goalMinTailEff ||
              (currentDayLoad === 0 && isShortVideo) ||
              remainingRaw <= 60
            ) {
              pushSegmentToDay(studyDates[dayIdx], {
                video: item.video,
                startSeconds: cursorRaw,
                endSeconds: item.video.durationSeconds,
                rawSeconds: remainingRaw,
                effectiveSeconds: remainingEff,
                partIndex: 1,
                totalParts: 1,
              });
              currentDayLoad += remainingEff;
              remainingAllEff = Math.max(0, remainingAllEff - remainingEff);
              if (currentDayLoad >= dynamicDayTarget - goalMinSliceEff && dayIdx < studyDates.length - 1) {
                dayIdx += 1;
                currentDayLoad = 0;
              }
              break;
            }

            // If a short video doesn't fit in the remaining sliver of today, move it whole to tomorrow
            if (isShortVideo && currentDayLoad > 0) {
              dayIdx += 1;
              currentDayLoad = 0;
              continue;
            }

            const watchBudgetEff = Math.max(60, availableEff - partBuffer);
            const maxTakeRaw = Math.max(60, remainingRaw - 60);
            let rawSlice = Math.min(maxTakeRaw, Math.max(60, Math.round(watchBudgetEff * speed)));
            const tailRaw = remainingRaw - rawSlice;
            const tailEff = Math.round(tailRaw / speed);
            if (tailRaw <= 60 || tailEff < Math.min(goalMinTailEff, 180)) {
              rawSlice = remainingRaw;
            }
            const actualEff = Math.round(rawSlice / speed) + partBuffer;
            const endRaw = cursorRaw + rawSlice;

            pushSegmentToDay(studyDates[dayIdx], {
              video: item.video,
              startSeconds: cursorRaw,
              endSeconds: endRaw,
              rawSeconds: rawSlice,
              effectiveSeconds: actualEff,
              partIndex: 1,
              totalParts: 1,
            });
            currentDayLoad += actualEff;
            remainingAllEff = Math.max(0, remainingAllEff - actualEff);
            cursorRaw = endRaw;
            isFirstPartOfVideo = false;
            if (dayIdx < studyDates.length - 1) {
              dayIdx += 1;
              currentDayLoad = 0;
            }
          }
        }
      }
    }
  } else {
    let cursorDate = nextValidStudyDate(baseStart, plan.studyDays);

    for (const video of autoQueue) {
      const startRaw = video.completed
        ? video.durationSeconds
        : Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
      const remRaw = Math.max(0, video.durationSeconds - startRaw);
      if (remRaw <= 0) continue;
      const effSec = Math.round(remRaw / speed) + (startRaw === 0 ? bufferSec : 0);

      const watchDate = startRaw > 0 ? resolvePartialWatchDate(video) : null;
      const jumpedAheadToWatchDate = Boolean(watchDate && cursorDate < watchDate);
      let placeCursor = jumpedAheadToWatchDate && watchDate ? watchDate : cursorDate;

      const currentLoadAtCursor = dayLoadSeconds.get(placeCursor) || 0;
      const availableAtCursor = dailyBudgetSeconds - currentLoadAtCursor;
      const shouldFinishPartialSliceOnCursor =
        startRaw > 0 &&
        watchDate === placeCursor &&
        currentLoadAtCursor > 0 &&
        currentLoadAtCursor + effSec > softBudget &&
        availableAtCursor >= minSliceEff &&
        effSec - availableAtCursor >= minTailEff;

      if (effSec <= softBudget && !shouldFinishPartialSliceOnCursor) {
        let safety = 0;
        while (safety < 730) {
          safety++;
          const currentLoad = dayLoadSeconds.get(placeCursor) || 0;

          if (
            currentLoad < dailyBudgetSeconds &&
            !isPastQuotaSatisfied(placeCursor, currentLoad) &&
            (currentLoad === 0 || currentLoad + effSec <= softBudget)
          ) {
            pushSegmentToDay(placeCursor, {
              video,
              startSeconds: startRaw,
              endSeconds: video.durationSeconds,
              rawSeconds: remRaw,
              effectiveSeconds: effSec,
              partIndex: 1,
              totalParts: 1,
            });
            dayLoadSeconds.set(placeCursor, currentLoad + effSec);
            if (currentLoad + effSec >= dailyBudgetSeconds) {
              placeCursor = nextValidStudyDate(addDaysIso(placeCursor, 1), plan.studyDays);
            }
            break;
          }

          placeCursor = nextValidStudyDate(addDaysIso(placeCursor, 1), plan.studyDays);
        }
        if (!jumpedAheadToWatchDate) {
          cursorDate = placeCursor;
        }
        continue;
      }

      // Long video exceeds daily budget (or partially watched video continues on today's remaining budget):
      // split remaining watch range cleanly across study days
      const nextCursor = splitVideoAcrossMinutesDays(video, startRaw, placeCursor, false);
      if (!jumpedAheadToWatchDate) {
        cursorDate = nextCursor;
      }
    }
  }

  // 2.4 Merge contiguous watched + remaining segments of the same video that land on the same day
  // so a video partially watched today with its remainder also on today displays as 1 unified segment with progress.
  const sortedDates = Array.from(segmentBuckets.keys()).sort();
  for (const date of sortedDates) {
    const rawList = segmentBuckets.get(date);
    if (!rawList || rawList.length < 2) continue;
    const mergedList: ScheduledVideoSegment[] = [];
    for (const seg of rawList) {
      const segIsIncomplete = !isScheduledSegmentCompleted(seg);
      let didMerge = false;
      if (segIsIncomplete) {
        for (let i = mergedList.length - 1; i >= 0; i--) {
          const prev = mergedList[i];
          if (prev.video.id === seg.video.id && prev.endSeconds === seg.startSeconds) {
            mergedList[i] = {
              ...prev,
              endSeconds: seg.endSeconds,
              rawSeconds: prev.rawSeconds + seg.rawSeconds,
              effectiveSeconds: prev.effectiveSeconds + seg.effectiveSeconds,
            };
            didMerge = true;
            break;
          }
        }
      }
      if (!didMerge) {
        mergedList.push(seg);
      }
    }
    segmentBuckets.set(date, mergedList);
  }

  // 2.5 Normalize partIndex / totalParts across any video that spans multiple segments (including watched/checked parts)
  const segmentsByVideoId = new Map<string, ScheduledVideoSegment[]>();
  for (const date of sortedDates) {
    for (const seg of segmentBuckets.get(date) || []) {
      const arr = segmentsByVideoId.get(seg.video.id);
      if (arr) {
        arr.push(seg);
      } else {
        segmentsByVideoId.set(seg.video.id, [seg]);
      }
    }
  }
  for (const list of segmentsByVideoId.values()) {
    if (list.length > 1) {
      for (let i = 0; i < list.length; i++) {
        list[i].partIndex = i + 1;
        list[i].totalParts = list.length;
      }
    } else if (
      list.length === 1 &&
      list[0].startSeconds === 0 &&
      list[0].endSeconds >= list[0].video.durationSeconds
    ) {
      list[0].partIndex = 1;
      list[0].totalParts = 1;
    }
  }

  // 3. Build sorted ScheduledDay array with accurate time-based watch progress
  return sortedDates.map((date) => {
    const segments = segmentBuckets.get(date) || [];
    const seenVideoIds = new Set<string>();
    const dayVideos: VideoItem[] = [];
    for (const seg of segments) {
      if (!seenVideoIds.has(seg.video.id)) {
        seenVideoIds.add(seg.video.id);
        dayVideos.push(seg.video);
      }
    }
    const rawTotalSeconds = segments.reduce((acc, seg) => acc + seg.rawSeconds, 0);
    const effectiveTotalSeconds = segments.reduce((acc, seg) => acc + seg.effectiveSeconds, 0);
    let completedCount = 0;
    let watchedEffectiveSeconds = 0;
    let remainingEffectiveSeconds = 0;
    for (const seg of segments) {
      const prog = getSegmentProgress(seg, plan);
      if (prog.isCompleted) completedCount += 1;
      watchedEffectiveSeconds += prog.watchedEffectiveSeconds;
      remainingEffectiveSeconds += prog.remainingEffectiveSeconds;
    }
    const isCompletedDay = segments.length > 0 && completedCount === segments.length;
    const progressPercent = isCompletedDay
      ? 100
      : effectiveTotalSeconds > 0 && watchedEffectiveSeconds > 0
        ? Math.min(99, Math.max(1, Math.round((watchedEffectiveSeconds / effectiveTotalSeconds) * 100)))
        : 0;
    const dt = parseIsoDate(date);

    return {
      date,
      dayOfWeek: dt.getDay(),
      isToday: date === todayIso,
      isPast: date < todayIso,
      videos: dayVideos,
      segments,
      rawTotalSeconds,
      effectiveTotalSeconds,
      watchedEffectiveSeconds,
      remainingEffectiveSeconds,
      progressPercent,
      completedCount,
      isCompletedDay,
    };
  });
}

/**
 * Summarizes the live daily pace of a generated schedule, e.g.:
 * "Ort. 54 dk/gün · Günde 2–3 video"
 */
export function computeSchedulePaceSummary(
  course: CoursePlaylist,
  schedule: ScheduledDay[]
): SchedulePaceSummary {
  const goalMode = course.plan.goalMode ?? 'minutes';
  if (goalMode === 'free') {
    return {
      goalMode: 'free',
      avgMinutesPerDay: 0,
      minMinutesPerDay: 0,
      maxMinutesPerDay: 0,
      minVideosPerDay: 0,
      maxVideosPerDay: 0,
      plannedStudyDays: 0,
      estimatedFinishDate: null,
      paceLabel: 'Serbest çalışma',
    };
  }
  const remainingDays = schedule.filter((d) =>
    d.segments.some((seg) => !isScheduledSegmentCompleted(seg))
  );

  if (remainingDays.length === 0) {
    return {
      goalMode,
      avgMinutesPerDay: 0,
      minMinutesPerDay: 0,
      maxMinutesPerDay: 0,
      minVideosPerDay: 0,
      maxVideosPerDay: 0,
      plannedStudyDays: 0,
      estimatedFinishDate: schedule[schedule.length - 1]?.date ?? null,
      paceLabel: 'Tüm videolar tamamlandı',
    };
  }

  const dayCounts: number[] = [];
  const dayMinutes: number[] = [];
  let totalRemainingEffSec = 0;

  for (const day of remainingDays) {
    const remSegments = day.segments.filter((seg) => !isScheduledSegmentCompleted(seg));
    const effSec = remSegments.reduce(
      (sum, seg) => sum + getSegmentProgress(seg, course.plan).remainingEffectiveSeconds,
      0
    );
    totalRemainingEffSec += effSec;
    dayCounts.push(remSegments.length);
    dayMinutes.push(Math.max(1, Math.round(effSec / 60)));
  }

  const avgMinutesPerDay = Math.max(1, Math.round(totalRemainingEffSec / 60 / remainingDays.length));
  const minMinutesPerDay = Math.min(...dayMinutes);
  const maxMinutesPerDay = Math.max(...dayMinutes);
  const minVideosPerDay = Math.min(...dayCounts);
  const maxVideosPerDay = Math.max(...dayCounts);

  const hasSplitSegments = remainingDays.some((day) =>
    day.segments.some((seg) => !isScheduledSegmentCompleted(seg) && seg.totalParts > 1)
  );
  const unitWord = hasSplitSegments ? 'bölüm' : 'video';
  const videoRangeText =
    minVideosPerDay === maxVideosPerDay
      ? `${minVideosPerDay} ${unitWord}`
      : `${minVideosPerDay}–${maxVideosPerDay} ${unitWord}`;

  return {
    goalMode,
    avgMinutesPerDay,
    minMinutesPerDay,
    maxMinutesPerDay,
    minVideosPerDay,
    maxVideosPerDay,
    plannedStudyDays: remainingDays.length,
    estimatedFinishDate: remainingDays[remainingDays.length - 1].date,
    paceLabel: `Ort. ${avgMinutesPerDay} dk/gün · Günde ${videoRangeText}`,
  };
}

/**
 * Recommends a practical active study days count (~55 min/day) for a playlist.
 * Allows recommending more days than video count when long videos can be split across days.
 */
export function computeSuggestedTargetDays(
  videos: Array<Pick<VideoItem, 'durationSeconds' | 'completed'> & { watchedSeconds?: number }>,
  plan: Pick<StudyPlanSettings, 'playbackSpeed' | 'bufferMinutesPerVideo'>
): number {
  const remaining = videos.filter((v) => !v.completed);
  if (remaining.length === 0) return DEFAULT_TARGET_DAYS;

  const totalMinutes =
    remaining.reduce((sum, v) => {
      const remRaw = Math.max(
        0,
        v.durationSeconds - Math.min(v.durationSeconds, Math.max(0, v.watchedSeconds || 0))
      );
      return sum + (remRaw > 0 ? getEffectiveVideoSeconds(remRaw, plan) : 0);
    }, 0) / 60;
  const maxSuggestedByContent = Math.max(remaining.length, Math.ceil(totalMinutes / 20));
  const roughDays = Math.round(totalMinutes / 55);
  return Math.max(1, Math.min(maxSuggestedByContent, Math.min(30, Math.max(3, roughDays))));
}

/**
 * Computes consecutive daily study streak ending today (or yesterday if not studied yet today).
 */
export function computeStudyStreak(
  completedDates: Set<string>,
  todayIso: string = getTodayIso()
): number {
  let streak = 0;
  let cursor = completedDates.has(todayIso) ? todayIso : addDaysIso(todayIso, -1);

  while (completedDates.has(cursor)) {
    streak++;
    cursor = addDaysIso(cursor, -1);
  }
  return streak;
}

/**
 * Computes high-level progress & timing metrics for a course.
 */
export function computeCourseMetrics(
  course: CoursePlaylist,
  schedule: ScheduledDay[],
  todayIso: string = getTodayIso()
): CourseMetrics {
  const totalVideos = course.videos.length;
  let completedVideos = 0;
  let totalSeconds = 0;
  let completedSeconds = 0;
  let remainingSeconds = 0;
  let effectiveRemainingSeconds = 0;

  const completedDateSet = new Set<string>();

  for (const video of course.videos) {
    totalSeconds += video.durationSeconds;
    if (video.completed) {
      completedVideos++;
      completedSeconds += video.durationSeconds;
      if (video.completedAt) {
        completedDateSet.add(video.completedAt);
      }
    } else {
      const clampedWatched = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
      completedSeconds += clampedWatched;
      const left = Math.max(0, video.durationSeconds - clampedWatched);
      remainingSeconds += left;
      effectiveRemainingSeconds += getEffectiveVideoSeconds(left, course.plan);
    }
  }

  const remainingVideos = totalVideos - completedVideos;
  const completionPercent =
    totalSeconds > 0 ? Math.min(100, Math.round((completedSeconds / totalSeconds) * 100)) : 0;

  // Find latest scheduled day containing an incomplete video (or last day overall)
  const incompleteDays = schedule.filter((d) => !d.isCompletedDay);
  const estimatedFinishDate =
    incompleteDays.length > 0
      ? incompleteDays[incompleteDays.length - 1].date
      : schedule.length > 0
        ? schedule[schedule.length - 1].date
        : null;

  const todayEntry = schedule.find((d) => d.isToday);
  const todayVideos = todayEntry ? todayEntry.videos : [];
  const overdueVideoMap = new Map<string, VideoItem>();
  for (const d of schedule) {
    if (!d.isPast) continue;
    for (const seg of d.segments) {
      if (!isScheduledSegmentCompleted(seg) && !overdueVideoMap.has(seg.video.id)) {
        overdueVideoMap.set(seg.video.id, seg.video);
      }
    }
  }
  const overdueVideos = Array.from(overdueVideoMap.values());

  return {
    totalVideos,
    completedVideos,
    remainingVideos,
    totalSeconds,
    completedSeconds,
    remainingSeconds,
    effectiveRemainingSeconds,
    completionPercent,
    estimatedFinishDate,
    totalStudyDays: schedule.length,
    todayVideos,
    overdueVideos,
    streakDays: computeStudyStreak(completedDateSet, todayIso),
  };
}

export const MIN_DAILY_MINUTES = 20;
export const MAX_DAILY_MINUTES = 480;
export const DAILY_MINUTES_STEP = 5;

/**
 * Returns true if the generated schedule contains at least one incomplete segment
 * scheduled before today (`isPast`).
 */
export function hasOverdueScheduleVideos(schedule: ScheduledDay[]): boolean {
  return schedule.some(
    (day) => day.isPast && day.segments.some((seg) => !isScheduledSegmentCompleted(seg))
  );
}

/**
 * Reschedules overdue incomplete videos in a course so nothing incomplete
 * remains scheduled before `todayIso`.
 */
export function replanOverdueCourse(
  course: CoursePlaylist,
  todayIso: string = getTodayIso(),
  options?: GenerateScheduleOptions
): CoursePlaylist {
  const goalMode = course.plan.goalMode ?? 'minutes';
  if (goalMode === 'free' || course.videos.length === 0) {
    return course;
  }

  const currentSchedule = generateStudySchedule(course, todayIso, options);
  if (!hasOverdueScheduleVideos(currentSchedule)) {
    return course;
  }

  const videoMap = new Map(course.videos.map((v) => [v.id, v]));
  const nextOverrides: Record<string, string> = {};
  let overridesChanged = false;

  for (const [videoId, dateIso] of Object.entries(course.manualDayOverrides || {})) {
    const video = videoMap.get(videoId);
    if (!video) {
      overridesChanged = true;
      continue;
    }
    if (!video.completed && dateIso < todayIso) {
      overridesChanged = true;
      continue;
    }
    nextOverrides[videoId] = dateIso;
  }

  let nextPlan: StudyPlanSettings = { ...course.plan };
  let planChanged = false;

  if (!nextPlan.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextPlan.startDate) || nextPlan.startDate < todayIso) {
    nextPlan = { ...nextPlan, startDate: todayIso };
    planChanged = true;
  }

  if (goalMode === 'date' && nextPlan.targetEndDate && nextPlan.targetEndDate < todayIso) {
    nextPlan = {
      ...nextPlan,
      targetEndDate: addDaysIso(todayIso, DEFAULT_TARGET_DAYS - 1),
    };
    planChanged = true;
  }

  const candidate: CoursePlaylist = {
    ...course,
    plan: nextPlan,
    manualDayOverrides: overridesChanged ? nextOverrides : course.manualDayOverrides,
  };

  if (goalMode === 'days' || goalMode === 'date') {
    const nextSchedule = generateStudySchedule(candidate, todayIso, options);
    const nextPace = computeSchedulePaceSummary(candidate, nextSchedule);
    if (nextPace.avgMinutesPerDay > 0) {
      const syncedDaily = Math.max(15, Math.min(600, nextPace.avgMinutesPerDay));
      if (syncedDaily !== candidate.plan.dailyMinutes) {
        candidate.plan = { ...candidate.plan, dailyMinutes: syncedDaily };
        planChanged = true;
      }
    }
  }

  if (!overridesChanged && !planChanged) {
    return course;
  }

  return candidate;
}

/**
 * Scopes global `dailyLog[todayIso]` and `checkedSegmentsToday` to a single target course
 * so studying or completing items in another course does not drain this course's daily budget.
 */
export function scopeScheduleOptionsForCourse(
  courses: CoursePlaylist[],
  targetCourseId: string,
  todayIso: string,
  options?: GenerateScheduleOptions
): GenerateScheduleOptions | undefined {
  if (!options) return undefined;
  const scopedChecked = options.checkedSegmentsToday?.filter(
    (entry) => !entry.courseId || entry.courseId === targetCourseId
  );
  const dailyLog = options.dailyLog;
  const todayEntry = dailyLog?.[todayIso];
  if (!todayEntry || todayEntry.minutes <= 0) {
    return {
      dailyLog,
      checkedSegmentsToday: scopedChecked,
    };
  }

  let otherAttributedMinutes = 0;
  const byCourseToday = todayEntry.byCourse;
  for (const other of courses) {
    if (other.deletedAt || other.id === targetCourseId) continue;
    const persistedCourseMins = Math.max(0, Math.round(byCourseToday?.[other.id] ?? 0));
    const sessionMins = Math.max(0, options.courseTodayMinutes?.[other.id] ?? 0);
    let checkedTodaySecs = 0;
    const checkedVideoIds = new Set<string>();
    if (options.checkedSegmentsToday) {
      for (const e of options.checkedSegmentsToday) {
        if (e.dateIso === todayIso && e.courseId === other.id) {
          checkedVideoIds.add(e.videoId);
          checkedTodaySecs += getEffectiveVideoSeconds(
            Math.max(0, e.endSeconds - e.startSeconds),
            other.plan
          );
        }
      }
    }
    let completedTodaySecs = 0;
    for (const v of other.videos) {
      if (v.completed && v.completedAt === todayIso && !checkedVideoIds.has(v.id)) {
        completedTodaySecs += getEffectiveVideoSeconds(v.durationSeconds, other.plan);
      } else if (
        !v.completed &&
        v.lastWatchedAt === todayIso &&
        (v.watchedSeconds || 0) > 0 &&
        !checkedVideoIds.has(v.id)
      ) {
        completedTodaySecs += getEffectiveVideoSeconds(v.watchedSeconds, {
          playbackSpeed: other.plan.playbackSpeed,
          bufferMinutesPerVideo: 0,
        });
      }
    }
    const derivedMins = Math.round((completedTodaySecs + checkedTodaySecs) / 60);
    const bestOtherMins =
      persistedCourseMins > 0
        ? Math.max(persistedCourseMins, sessionMins)
        : sessionMins > 0
          ? sessionMins
          : derivedMins;
    otherAttributedMinutes += bestOtherMins;
  }

  if (otherAttributedMinutes <= 0) {
    return {
      dailyLog,
      checkedSegmentsToday: scopedChecked,
    };
  }

  const scopedTodayMinutes = Math.max(0, todayEntry.minutes - otherAttributedMinutes);
  return {
    dailyLog: {
      ...dailyLog,
      [todayIso]: {
        minutes: scopedTodayMinutes,
        completedVideos: todayEntry.completedVideos,
        ...(todayEntry.byCourse ? { byCourse: todayEntry.byCourse } : {}),
      },
    },
    checkedSegmentsToday: scopedChecked,
  };
}


