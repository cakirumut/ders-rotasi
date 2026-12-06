import type { CoursePlaylist } from '../types/study';

export interface CategoryChipSummary {
  category: string;
  count: number;
}

export interface PartitionedCourses {
  inProgress: CoursePlaylist[];
  completed: CoursePlaylist[];
}

export function normalizeCourseCategory(category: string | undefined): string {
  const cleaned = (category ?? '').trim().slice(0, 40);
  return cleaned || 'Genel';
}

export function getCourseCompletionPercent(course: CoursePlaylist): number {
  if (course.videos.length === 0) return 0;

  let total = 0;
  let done = 0;
  let allCompleted = true;

  for (const v of course.videos) {
    const dur = Math.max(0, v.durationSeconds || 0);
    total += dur;
    if (v.completed) {
      done += dur;
    } else {
      allCompleted = false;
      done += Math.min(dur, Math.max(0, v.watchedSeconds || 0));
    }
  }

  if (allCompleted) return 100;
  if (total === 0) {
    const completedCount = course.videos.filter((v) => v.completed).length;
    return Math.min(99, Math.round((completedCount / course.videos.length) * 100));
  }
  if (done >= total) return 100;

  return Math.min(99, Math.round((done / total) * 100));
}

export function isCourseCompleted(course: CoursePlaylist): boolean {
  return course.videos.length > 0 && getCourseCompletionPercent(course) === 100;
}

export function partitionCoursesByCompletion(
  courses: CoursePlaylist[]
): PartitionedCourses {
  const inProgress: CoursePlaylist[] = [];
  const completed: CoursePlaylist[] = [];

  for (const course of courses) {
    if (isCourseCompleted(course)) {
      completed.push(course);
    } else {
      inProgress.push(course);
    }
  }

  return { inProgress, completed };
}

export function getSidebarCategoryChips(
  courses: CoursePlaylist[],
  configuredCategories: string[] = []
): CategoryChipSummary[] {
  const counts = new Map<string, number>();

  for (const course of courses) {
    const cat = normalizeCourseCategory(course.category);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }

  const ordered: CategoryChipSummary[] = [];
  const seen = new Set<string>();

  for (const rawCat of configuredCategories) {
    const cat = normalizeCourseCategory(rawCat);
    if (seen.has(cat)) continue;
    const count = counts.get(cat);
    if (count && count > 0) {
      ordered.push({ category: cat, count });
      seen.add(cat);
    }
  }

  for (const [cat, count] of counts.entries()) {
    if (!seen.has(cat) && count > 0) {
      ordered.push({ category: cat, count });
      seen.add(cat);
    }
  }

  return ordered;
}

export function moveCourseInList(
  courses: CoursePlaylist[],
  courseId: string,
  direction: 'up' | 'down',
  scopeIds?: string[]
): CoursePlaylist[] {
  const effectiveScope =
    scopeIds && scopeIds.length > 0
      ? scopeIds
      : courses.filter((c) => !c.deletedAt).map((c) => c.id);

  const scopeIdx = effectiveScope.indexOf(courseId);
  if (scopeIdx === -1) return courses;

  const targetScopeIdx = direction === 'up' ? scopeIdx - 1 : scopeIdx + 1;
  if (targetScopeIdx < 0 || targetScopeIdx >= effectiveScope.length) {
    return courses;
  }

  const neighborId = effectiveScope[targetScopeIdx];
  if (!neighborId || neighborId === courseId) return courses;

  const idxA = courses.findIndex((c) => c.id === courseId);
  const idxB = courses.findIndex((c) => c.id === neighborId);
  if (idxA === -1 || idxB === -1 || idxA === idxB) return courses;

  const next = [...courses];
  const temp = next[idxA];
  next[idxA] = next[idxB];
  next[idxB] = temp;
  return next;
}
