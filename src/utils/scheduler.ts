import type {
  CourseMetrics,
  CoursePlaylist,
  SchedulePaceSummary,
  ScheduledDay,
  ScheduledVideoSegment,
  StudyPlanSettings,
  VideoItem,
} from '../types/study';

export type ScheduleDailyLog = Record<string, { minutes: number; completedVideos: number }>;

export interface CheckedSegmentOverride {
  courseId?: string;
  videoId: string;
  dateIso: string;
  startSeconds: number;
  endSeconds: number;
}

export interface GenerateScheduleOptions {
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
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

  // 1. Assign videos with explicit manual overrides, completedAt dates, or checked split segments today
  const autoQueue: VideoItem[] = [];
  for (const video of videos) {
    const override = manualDayOverrides?.[video.id];
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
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

    if (video.completed && video.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.completedAt)) {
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
      dayLoadSeconds.set(video.completedAt, (dayLoadSeconds.get(video.completedAt) || 0) + eff);
      continue;
    }

    const checkedList = checkedByVideo.get(video.id);
    if (checkedList && checkedList.length > 0 && !video.completed) {
      const sortedChecked = [...checkedList].sort((a, b) => a.startSeconds - b.startSeconds);
      for (const checkedToday of sortedChecked) {
        if (
          checkedToday.endSeconds < video.durationSeconds &&
          (video.watchedSeconds || 0) >= checkedToday.endSeconds
        ) {
          const segStart = Math.max(0, Math.min(checkedToday.endSeconds, Math.round(checkedToday.startSeconds)));
          const segEnd = Math.min(video.durationSeconds, Math.round(checkedToday.endSeconds));
          const segRaw = Math.max(0, segEnd - segStart);
          if (segRaw > 0) {
            const segEff = getEffectiveVideoSeconds(segRaw, plan);
            pushSegmentToDay(todayIso, {
              video,
              startSeconds: segStart,
              endSeconds: segEnd,
              rawSeconds: segRaw,
              effectiveSeconds: segEff,
              partIndex: 1,
              totalParts: 1,
            });
            dayLoadSeconds.set(todayIso, (dayLoadSeconds.get(todayIso) || 0) + segEff);
          }
        }
      }
    }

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

  // 2. Schedule remaining autoQueue videos according to goalMode
  const baseStart =
    plan.startDate && /^\d{4}-\d{2}-\d{2}$/.test(plan.startDate) ? plan.startDate : todayIso;
  const goalMode = plan.goalMode ?? 'minutes';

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
        const eff = remRaw > 0 ? getEffectiveVideoSeconds(remRaw, plan) : 0;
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
    }
  } else {
    const speed = Math.max(0.5, Math.min(3, plan.playbackSpeed || 1));
    const bufferSec = Math.max(0, plan.bufferMinutesPerVideo || 0) * 60;
    const dailyBudgetSeconds = Math.max(10, plan.dailyMinutes || 60) * 60;
    const softBudget = dailyBudgetSeconds * 1.15;
    const minSliceEff = Math.min(15 * 60, Math.max(5 * 60, Math.round(dailyBudgetSeconds * 0.35)));
    const minTailEff = Math.min(10 * 60, Math.max(3 * 60, Math.round(dailyBudgetSeconds * 0.25)));

    const isPastQuotaSatisfied = (dateIso: string, load: number): boolean =>
      dateIso < todayIso && load >= dailyBudgetSeconds * 0.85;

    const isDayFull = (dateIso: string, minRequiredEff: number): boolean => {
      const load = dayLoadSeconds.get(dateIso) || 0;
      if (load >= dailyBudgetSeconds || isPastQuotaSatisfied(dateIso, load)) return true;
      return load > 0 && dailyBudgetSeconds - load < minRequiredEff;
    };

    let cursorDate = nextValidStudyDate(baseStart, plan.studyDays);

    for (const video of autoQueue) {
      const startRaw = video.completed
        ? video.durationSeconds
        : Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
      const remRaw = Math.max(0, video.durationSeconds - startRaw);
      if (remRaw <= 0) continue;
      const effSec = Math.round(remRaw / speed) + bufferSec;

      if (effSec <= softBudget) {
        let safety = 0;
        while (safety < 730) {
          safety++;
          const currentLoad = dayLoadSeconds.get(cursorDate) || 0;

          if (
            currentLoad < dailyBudgetSeconds &&
            !isPastQuotaSatisfied(cursorDate, currentLoad) &&
            (currentLoad === 0 || currentLoad + effSec <= softBudget)
          ) {
            pushSegmentToDay(cursorDate, {
              video,
              startSeconds: startRaw,
              endSeconds: video.durationSeconds,
              rawSeconds: remRaw,
              effectiveSeconds: effSec,
              partIndex: 1,
              totalParts: 1,
            });
            dayLoadSeconds.set(cursorDate, currentLoad + effSec);
            if (currentLoad + effSec >= dailyBudgetSeconds) {
              cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
            }
            break;
          }

          cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
        }
        continue;
      }

      // Long video exceeds daily budget: split remaining watch range cleanly across study days
      let skipGuard = 0;
      while (isDayFull(cursorDate, minSliceEff) && skipGuard < 730) {
        skipGuard++;
        cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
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
      while (cursorRaw < video.durationSeconds && partGuard < 180) {
        partGuard += 1;
        let innerSkipGuard = 0;
        while (isDayFull(cursorDate, minSliceEff) && innerSkipGuard < 730) {
          innerSkipGuard++;
          cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
        }

        const currentLoad = dayLoadSeconds.get(cursorDate) || 0;
        const availableEff = Math.max(0, dailyBudgetSeconds - currentLoad);
        const remainingRaw = video.durationSeconds - cursorRaw;
        const partBuffer = parts.length === 0 ? bufferSec : 0;
        const remainingEff = Math.round(remainingRaw / speed) + partBuffer;

        if (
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
        const rawSlice = Math.min(maxTakeRaw, Math.max(60, Math.round(watchBudgetEff * speed)));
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
        cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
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
    }
  }

  // 2.5 Normalize partIndex / totalParts across any video that spans multiple segments (including checked parts today)
  const sortedDates = Array.from(segmentBuckets.keys()).sort();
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
    }
  }

  // 3. Build sorted ScheduledDay array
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
    const completedCount = segments.filter((seg) => isScheduledSegmentCompleted(seg)).length;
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
      completedCount,
      isCompletedDay: segments.length > 0 && completedCount === segments.length,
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
    const effSec = remSegments.reduce((sum, seg) => sum + seg.effectiveSeconds, 0);
    totalRemainingEffSec += effSec;
    dayCounts.push(remSegments.length);
    dayMinutes.push(Math.max(1, Math.round(effSec / 60)));
  }

  const avgMinutesPerDay = Math.max(1, Math.round(totalRemainingEffSec / 60 / remainingDays.length));
  const minMinutesPerDay = Math.min(...dayMinutes);
  const maxMinutesPerDay = Math.max(...dayMinutes);
  const minVideosPerDay = Math.min(...dayCounts);
  const maxVideosPerDay = Math.max(...dayCounts);

  const videoRangeText =
    minVideosPerDay === maxVideosPerDay
      ? `${minVideosPerDay} video`
      : `${minVideosPerDay}–${maxVideosPerDay} video`;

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
  const roughDays = Math.round(totalMinutes / 55);
  return Math.max(1, Math.min(remaining.length, Math.min(30, Math.max(3, roughDays))));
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
  for (const other of courses) {
    if (other.deletedAt || other.id === targetCourseId) continue;
    const sessionMins = Math.max(0, options.courseTodayMinutes?.[other.id] ?? 0);
    let completedTodaySecs = 0;
    for (const v of other.videos) {
      if (v.completed && v.completedAt === todayIso) {
        completedTodaySecs += getEffectiveVideoSeconds(v.durationSeconds, other.plan);
      }
    }
    let checkedTodaySecs = 0;
    if (options.checkedSegmentsToday) {
      for (const e of options.checkedSegmentsToday) {
        if (e.dateIso === todayIso && e.courseId === other.id) {
          checkedTodaySecs += getEffectiveVideoSeconds(
            Math.max(0, e.endSeconds - e.startSeconds),
            other.plan
          );
        }
      }
    }
    const derivedMins = Math.round((completedTodaySecs + checkedTodaySecs) / 60);
    otherAttributedMinutes += sessionMins > 0 ? sessionMins : derivedMins;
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
      },
    },
    checkedSegmentsToday: scopedChecked,
  };
}


