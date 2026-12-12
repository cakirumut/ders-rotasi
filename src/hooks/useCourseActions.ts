import React, { useCallback, useRef, useState } from 'react';
import type {
  ActiveView,
  CoursePlaylist,
  ExamTarget,
  StudyAppState,
  StudyPlanSettings,
} from '../types/study';
import { auth } from '../firebase';
import { MAX_VIDEOS_PER_COURSE } from '../utils/storage';
import {
  getTodayIso,
  replanOverdueCourse,
  scopeScheduleOptionsForCourse,
  type CheckedSegmentOverride,
  type GenerateScheduleOptions,
} from '../utils/scheduler';
import { moveCourseInList, normalizeCourseCategory } from '../utils/courseOrganization';
import { reconcileDailyLogWithCourses } from '../utils/studyStats';
import { formatDurationClock } from '../utils/playlistParser';
import {
  addVideoBookmark,
  deleteVideoBookmark,
  updateVideoBookmarkNote,
} from '../utils/videoBookmarks';
import {
  applyStudyMinutesLog,
  applyToggleVideoComplete,
  applyWatchedSecondsUpdate,
  type ToggleUndoStore,
  type VideoToggleSegment,
} from '../utils/videoProgress';
import { getGuestSamplePlaylist } from '../utils/guestMode';
import { fetchAuthenticatedYouTubePlaylist, YouTubeAuthError } from '../utils/youtubeApi';
import {
  getSyncableYouTubePlaylistId,
  mergeFetchedPlaylistVideos,
  type FetchedSyncVideo,
} from '../utils/playlistSync';
import type {
  CourseTodayMinutesSession,
  PendingConfirmAction,
} from '../utils/sessionStorageState';
import {
  applyCourseTitleCleanup,
  restoreCourseTitlesFromSnapshot,
  type TitleCleanupUndoSnapshot,
} from '../utils/courseTitleCleanup';

interface UseCourseActionsParams {
  activeCourseId: string | null;
  stateRef: React.MutableRefObject<StudyAppState>;
  setState: React.Dispatch<React.SetStateAction<StudyAppState>>;
  toggleUndoStoreRef: React.MutableRefObject<ToggleUndoStore>;
  scheduleOptionsRef: React.MutableRefObject<GenerateScheduleOptions>;
  isGuestMode: boolean;
  youtubeAccessToken: string | null;
  onYouTubeTokenExpired: () => void;
  markRecentlyWatched: (courseId: string, videoId: string) => void;
  setCheckedSegmentsToday: React.Dispatch<React.SetStateAction<CheckedSegmentOverride[]>>;
  setCourseTodayMinutesState: React.Dispatch<React.SetStateAction<CourseTodayMinutesSession>>;
  setActiveView: React.Dispatch<React.SetStateAction<ActiveView>>;
  setActiveVideoId: React.Dispatch<React.SetStateAction<string | null>>;
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setTrashModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setPendingConfirm: React.Dispatch<React.SetStateAction<PendingConfirmAction | null>>;
  setFeedback: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useCourseActions({
  activeCourseId,
  stateRef,
  setState,
  toggleUndoStoreRef,
  scheduleOptionsRef,
  isGuestMode,
  youtubeAccessToken,
  onYouTubeTokenExpired,
  markRecentlyWatched,
  setCheckedSegmentsToday,
  setCourseTodayMinutesState,
  setActiveView,
  setActiveVideoId,
  setSidebarOpen,
  setTrashModalOpen,
  setPendingConfirm,
  setFeedback,
}: UseCourseActionsParams) {
  const [syncingCourseId, setSyncingCourseId] = useState<string | null>(null);
  const syncingCourseIdRef = useRef<string | null>(null);
  const [lastTitleCleanupUndo, setLastTitleCleanupUndo] = useState<{
    snapshot: TitleCleanupUndoSnapshot;
    changedVideosCount: number;
    affectedCoursesCount: number;
  } | null>(null);

  const updateActiveCourse = useCallback(
    (updater: (course: CoursePlaylist) => CoursePlaylist) => {
      if (!activeCourseId) return;
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === activeCourseId ? updater(c) : c)),
      }));
    },
    [activeCourseId, setState]
  );

  const handleToggleCompleteInCourse = useCallback(
    (courseId: string, videoId: string, segment?: VideoToggleSegment) => {
      const today = getTodayIso();
      const prevState = stateRef.current;
      const prevCourse = prevState.courses.find((c) => c.id === courseId);
      const prevVideo = prevCourse?.videos.find((v) => v.id === videoId);
      const nextState = applyToggleVideoComplete(
        prevState,
        courseId,
        videoId,
        today,
        segment,
        toggleUndoStoreRef.current
      );
      if (nextState === prevState) return;
      stateRef.current = nextState;
      setState(nextState);

      const prevTodayMins = prevState.dailyLog[today]?.minutes ?? 0;
      const nextTodayMins = nextState.dailyLog[today]?.minutes ?? 0;
      const todayDelta = nextTodayMins - prevTodayMins;
      if (todayDelta !== 0) {
        setCourseTodayMinutesState((prevSession) => {
          const base = prevSession.dateIso === today ? prevSession.byCourse : {};
          const nextCourseMins = Math.max(0, (base[courseId] ?? 0) + todayDelta);
          const nextByCourse = { ...base };
          if (nextCourseMins === 0) {
            delete nextByCourse[courseId];
          } else {
            nextByCourse[courseId] = nextCourseMins;
          }
          return { dateIso: today, byCourse: nextByCourse };
        });
      }

      const nextCourse = nextState.courses.find((c) => c.id === courseId);
      const nextVideo = nextCourse?.videos.find((v) => v.id === videoId);
      if (!nextVideo) return;

      const prevWatched = prevVideo ? prevVideo.watchedSeconds || 0 : 0;
      const segStart = segment ? Math.max(0, Math.round(segment.startSeconds)) : 0;
      const segEnd = segment ? Math.round(segment.endSeconds) : 0;

      if (
        segment &&
        !nextVideo.completed &&
        segEnd < nextVideo.durationSeconds &&
        nextVideo.watchedSeconds >= segEnd &&
        (!prevVideo || (!prevVideo.completed && prevWatched < segEnd))
      ) {
        const entryStart = prevWatched < segStart ? Math.max(0, Math.round(prevWatched)) : segStart;
        setCheckedSegmentsToday((prevEntries) => {
          const filtered = prevEntries.filter(
            (e) =>
              e.dateIso === today &&
              !(
                e.courseId === courseId &&
                e.videoId === videoId &&
                (Math.round(e.endSeconds) === segEnd ||
                  (e.startSeconds >= entryStart && e.endSeconds <= segEnd))
              )
          );
          return [
            ...filtered,
            {
              courseId,
              videoId,
              dateIso: today,
              startSeconds: entryStart,
              endSeconds: segEnd,
              ...(typeof segment.partIndex === 'number' ? { partIndex: segment.partIndex } : {}),
              ...(typeof segment.totalParts === 'number' ? { totalParts: segment.totalParts } : {}),
            },
          ];
        });
        markRecentlyWatched(courseId, videoId);
      } else if (
        segment &&
        segment.totalParts &&
        segment.totalParts > 1 &&
        nextVideo.completed &&
        nextVideo.completedAt === today &&
        segEnd >= nextVideo.durationSeconds
      ) {
        if (prevWatched >= segStart && segStart > 0) {
          setCheckedSegmentsToday((prevEntries) => {
            const kept = prevEntries.filter((e) => {
              if (e.dateIso !== today) return false;
              if (e.courseId !== courseId || e.videoId !== videoId) return true;
              return e.endSeconds <= segStart;
            });
            return [
              ...kept,
              {
                courseId,
                videoId,
                dateIso: today,
                startSeconds: segStart,
                endSeconds: nextVideo.durationSeconds,
                ...(typeof segment.partIndex === 'number' ? { partIndex: segment.partIndex } : {}),
                ...(typeof segment.totalParts === 'number' ? { totalParts: segment.totalParts } : {}),
              },
            ];
          });
        } else {
          setCheckedSegmentsToday((prevEntries) =>
            prevEntries.filter(
              (e) => e.dateIso === today && !(e.courseId === courseId && e.videoId === videoId)
            )
          );
        }
      } else {
        setCheckedSegmentsToday((prevEntries) =>
          prevEntries.filter((e) => {
            if (e.dateIso !== today) return false;
            if (e.courseId !== courseId || e.videoId !== videoId) return true;
            if (nextVideo.completed) {
              return nextVideo.completedAt === today && e.endSeconds <= nextVideo.durationSeconds;
            }
            return (
              nextVideo.watchedSeconds >= e.endSeconds && e.endSeconds < nextVideo.durationSeconds
            );
          })
        );
      }
    },
    [
      markRecentlyWatched,
      setCheckedSegmentsToday,
      setCourseTodayMinutesState,
      setState,
      stateRef,
      toggleUndoStoreRef,
    ]
  );

  const handleToggleComplete = useCallback(
    (videoId: string, segment?: VideoToggleSegment) => {
      if (!activeCourseId) return;
      handleToggleCompleteInCourse(activeCourseId, videoId, segment);
    },
    [activeCourseId, handleToggleCompleteInCourse]
  );

  const handleToggleBookmark = useCallback(
    (videoId: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? { ...v, bookmarked: !v.bookmarked } : v
        ),
      }));
    },
    [updateActiveCourse]
  );

  const handleAddBookmark = useCallback(
    (videoId: string, timeSeconds: number, note: string) => {
      const clampedSec = Math.max(0, Math.round(timeSeconds));
      const nowIso = new Date().toISOString();
      const bmId = `bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? addVideoBookmark(v, clampedSec, note, bmId, nowIso) : v
        ),
      }));
      setFeedback(`${formatDurationClock(clampedSec)} anı işaretlendi.`);
    },
    [updateActiveCourse, setFeedback]
  );

  const handleUpdateBookmarkNote = useCallback(
    (videoId: string, bookmarkId: string, note: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? updateVideoBookmarkNote(v, bookmarkId, note) : v
        ),
      }));
      setFeedback('İşaret açıklaması güncellendi.');
    },
    [updateActiveCourse, setFeedback]
  );

  const handleDeleteBookmark = useCallback(
    (videoId: string, bookmarkId: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? deleteVideoBookmark(v, bookmarkId) : v
        ),
      }));
      setFeedback('İşaretli an kaldırıldı.');
    },
    [updateActiveCourse, setFeedback]
  );

  const handleUpdateWatchedSeconds = useCallback(
    (videoId: string, watchedSeconds: number, actualDurationSeconds?: number) => {
      if (!activeCourseId) return;
      const today = getTodayIso();
      const prevState = stateRef.current;
      const nextState = applyWatchedSecondsUpdate(
        prevState,
        activeCourseId,
        videoId,
        watchedSeconds,
        today,
        actualDurationSeconds
      );
      if (nextState === prevState) return;
      stateRef.current = nextState;
      setState(nextState);
      if (watchedSeconds > 0) {
        markRecentlyWatched(activeCourseId, videoId);
      }

      const prevTodayMins = prevState.dailyLog[today]?.minutes ?? 0;
      const nextTodayMins = nextState.dailyLog[today]?.minutes ?? 0;
      const todayDelta = nextTodayMins - prevTodayMins;
      if (todayDelta !== 0) {
        setCourseTodayMinutesState((prevSession) => {
          const base = prevSession.dateIso === today ? prevSession.byCourse : {};
          const nextCourseMins = Math.max(0, (base[activeCourseId] ?? 0) + todayDelta);
          const nextByCourse = { ...base };
          if (nextCourseMins === 0) {
            delete nextByCourse[activeCourseId];
          } else {
            nextByCourse[activeCourseId] = nextCourseMins;
          }
          return { dateIso: today, byCourse: nextByCourse };
        });
      }
    },
    [activeCourseId, markRecentlyWatched, setCourseTodayMinutesState, setState, stateRef]
  );

  const handleRequestDeleteVideo = useCallback(
    (videoId: string) => {
      if (!activeCourseId) return;
      const course = stateRef.current.courses.find(
        (c) => !c.deletedAt && c.id === activeCourseId
      );
      const target = course?.videos.find((v) => v.id === videoId);
      if (!target) return;
      setPendingConfirm({ kind: 'delete-video', videoId, title: target.title });
    },
    [activeCourseId, setPendingConfirm, stateRef]
  );

  const handleConfirmDeleteVideo = useCallback(
    (videoId: string) => {
      if (!activeCourseId) return;
      setState((prev) => {
        const nextCourses = prev.courses.map((course) => {
          if (course.id !== activeCourseId) return course;
          const nextOverrides = { ...course.manualDayOverrides };
          delete nextOverrides[videoId];
          const nextVideos = course.videos.filter((v) => v.id !== videoId);
          const { lastWatchedVideoId, ...restCourse } = course;
          return {
            ...restCourse,
            videos: nextVideos,
            manualDayOverrides: nextOverrides,
            ...(lastWatchedVideoId && lastWatchedVideoId !== videoId
              ? { lastWatchedVideoId }
              : {}),
          };
        });
        const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, nextCourses);
        return {
          ...prev,
          courses: nextCourses,
          dailyLog: reconciled.dailyLog,
        };
      });
      setActiveVideoId((prev) => (prev === videoId ? null : prev));
      setFeedback('Video listeden silindi.');
    },
    [activeCourseId, setActiveVideoId, setFeedback, setState]
  );

  const handleAddVideo = useCallback(
    (title: string, durationSeconds: number) => {
      const active = stateRef.current.courses.find((c) => c.id === stateRef.current.activeCourseId);
      if (active && active.videos.length >= MAX_VIDEOS_PER_COURSE) {
        setFeedback(`Bir derste en fazla ${MAX_VIDEOS_PER_COURSE} video saklanabilir.`);
        return;
      }
      updateActiveCourse((course) => {
        if (course.videos.length >= MAX_VIDEOS_PER_COURSE) return course;
        return {
          ...course,
          videos: [
            ...course.videos,
            {
              id: `v-${Date.now()}`,
              title,
              durationSeconds,
              watchedSeconds: 0,
              completed: false,
              notes: '',
            },
          ],
        };
      });
      setFeedback('Video listeye eklendi ve çizelge güncellendi.');
    },
    [setFeedback, stateRef, updateActiveCourse]
  );

  const handleEditVideo = useCallback(
    (videoId: string, title: string, durationSeconds: number) => {
      const cleanedTitle = title.trim().slice(0, 160);
      const clampedDuration = Math.max(30, Math.round(durationSeconds));
      if (!cleanedTitle) return;
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) => {
          if (v.id !== videoId) return v;
          const nextWatched = v.completed
            ? clampedDuration
            : Math.min(clampedDuration, Math.max(0, v.watchedSeconds));
          return {
            ...v,
            title: cleanedTitle,
            durationSeconds: clampedDuration,
            watchedSeconds: nextWatched,
          };
        }),
      }));
      setFeedback('Video bilgileri güncellendi.');
    },
    [setFeedback, updateActiveCourse]
  );

  const handleUpdatePlan = useCallback(
    (patch: Partial<StudyPlanSettings>, notifyMessage?: string) => {
      updateActiveCourse((course) => ({
        ...course,
        plan: { ...course.plan, ...patch },
      }));
      if (notifyMessage) {
        setFeedback(notifyMessage);
      }
    },
    [setFeedback, updateActiveCourse]
  );

  const handleUpdatePlaybackSpeed = useCallback(
    (speed: number) => {
      handleUpdatePlan({ playbackSpeed: speed });
    },
    [handleUpdatePlan]
  );

  const handleMoveVideoToDate = useCallback(
    (videoId: string, newDateIso: string) => {
      updateActiveCourse((course) => ({
        ...course,
        manualDayOverrides: {
          ...course.manualDayOverrides,
          [videoId]: newDateIso,
        },
      }));
    },
    [updateActiveCourse]
  );

  const handleClearVideoOverride = useCallback(
    (videoId: string) => {
      updateActiveCourse((course) => {
        if (!course.manualDayOverrides || !(videoId in course.manualDayOverrides)) return course;
        const nextOverrides = { ...course.manualDayOverrides };
        delete nextOverrides[videoId];
        return {
          ...course,
          manualDayOverrides: nextOverrides,
        };
      });
      setFeedback('Video otomatik sıralamaya geri alındı.');
    },
    [setFeedback, updateActiveCourse]
  );

  const handleClearManualOverrides = useCallback(() => {
    updateActiveCourse((course) => ({
      ...course,
      manualDayOverrides: {},
    }));
    setFeedback('Çizelge otomatik olarak yeniden sıralandı.');
  }, [setFeedback, updateActiveCourse]);

  const handleReplanOverdueCourse = useCallback(() => {
    if (!activeCourseId) return;
    const today = getTodayIso();
    const activeList = stateRef.current.courses.filter((c) => !c.deletedAt);
    const opts = scopeScheduleOptionsForCourse(
      activeList,
      activeCourseId,
      today,
      scheduleOptionsRef.current
    );
    const target = stateRef.current.courses.find((c) => c.id === activeCourseId);
    if (!target || replanOverdueCourse(target, today, opts) === target) return;

    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((course) =>
        course.id === activeCourseId ? replanOverdueCourse(course, today, opts) : course
      ),
    }));
    setFeedback('Gecikmiş videolar bugünden itibaren yeniden planlandı.');
  }, [activeCourseId, scheduleOptionsRef, setFeedback, setState, stateRef]);

  const handleReplanAllOverdue = useCallback(() => {
    const today = getTodayIso();
    const activeList = stateRef.current.courses.filter((c) => !c.deletedAt);
    const baseOpts = scheduleOptionsRef.current;
    const changedCount = activeList.filter((c) => {
      const scoped = scopeScheduleOptionsForCourse(activeList, c.id, today, baseOpts);
      return replanOverdueCourse(c, today, scoped) !== c;
    }).length;
    if (changedCount === 0) return;

    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((c) => {
        if (c.deletedAt) return c;
        const scoped = scopeScheduleOptionsForCourse(activeList, c.id, today, baseOpts);
        return replanOverdueCourse(c, today, scoped);
      }),
    }));
    setFeedback(
      changedCount === 1
        ? 'Gecikmiş videolar bugünden itibaren yeniden planlandı.'
        : `${changedCount} dersteki gecikmiş videolar bugünden itibaren yeniden planlandı.`
    );
  }, [scheduleOptionsRef, setFeedback, setState, stateRef]);

  const handleCreateCourse = useCallback(
    (course: CoursePlaylist) => {
      if (stateRef.current.courses.length >= 50) {
        setFeedback('En fazla 50 oynatma listesi saklanabilir. Çöp kutusunu boşaltıp tekrar dene.');
        return;
      }
      setState((prev) => {
        if (prev.courses.length >= 50) return prev;
        return {
          ...prev,
          courses: [course, ...prev.courses],
          activeCourseId: course.id,
        };
      });
      const isFree = course.plan.goalMode === 'free';
      setActiveVideoId(course.videos[0]?.id ?? null);
      setActiveView(isFree ? 'videos' : 'schedule');
      setFeedback(
        isFree
          ? `"${course.title}" serbest çalışma listesi olarak eklendi.`
          : `"${course.title}" için çalışma çizelgesi oluşturuldu.`
      );
    },
    [setActiveVideoId, setActiveView, setFeedback, setState, stateRef]
  );

  const handleRenameCourse = useCallback(
    (courseId: string, newTitle: string) => {
      const cleaned = newTitle.trim().slice(0, 120);
      if (!cleaned) return;
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === courseId ? { ...c, title: cleaned } : c)),
      }));
      setFeedback('Oynatma listesi adı güncellendi.');
    },
    [setFeedback, setState]
  );

  const handleCleanCourseTitles = useCallback(
    (targetCourseIds?: string[]) => {
      const prevState = stateRef.current;
      const result = applyCourseTitleCleanup(prevState.courses, targetCourseIds);
      if (result.changedVideosCount === 0) {
        setFeedback('Video başlıkları zaten sade ve temiz.');
        return;
      }

      const nextState: StudyAppState = {
        ...prevState,
        courses: result.courses,
      };
      stateRef.current = nextState;
      setState(nextState);
      setLastTitleCleanupUndo({
        snapshot: result.undoSnapshot,
        changedVideosCount: result.changedVideosCount,
        affectedCoursesCount: result.affectedCoursesCount,
      });
      setFeedback(
        result.affectedCoursesCount === 1
          ? `${result.changedVideosCount} video başlığı temizlendi; istatistikler ve ilerlemeler korundu.`
          : `${result.affectedCoursesCount} listede ${result.changedVideosCount} video başlığı temizlendi; istatistikler ve ilerlemeler korundu.`
      );
    },
    [setFeedback, setState, stateRef]
  );

  const handleUndoCleanCourseTitles = useCallback(() => {
    if (!lastTitleCleanupUndo) return;
    const prevState = stateRef.current;
    const restored = restoreCourseTitlesFromSnapshot(
      prevState.courses,
      lastTitleCleanupUndo.snapshot
    );
    setLastTitleCleanupUndo(null);
    if (restored.restoredVideosCount === 0) return;

    const nextState: StudyAppState = {
      ...prevState,
      courses: restored.courses,
    };
    stateRef.current = nextState;
    setState(nextState);
    setFeedback(`${restored.restoredVideosCount} video başlığı önceki haline döndürüldü.`);
  }, [lastTitleCleanupUndo, setFeedback, setState, stateRef]);

  const handleDismissTitleCleanupUndo = useCallback(() => {
    setLastTitleCleanupUndo(null);
  }, []);

  const handleMoveCourse = useCallback(
    (courseId: string, direction: 'up' | 'down', scopeIds: string[]) => {
      setState((prev) => {
        const nextCourses = moveCourseInList(prev.courses, courseId, direction, scopeIds);
        if (nextCourses === prev.courses) return prev;
        return {
          ...prev,
          courses: nextCourses,
        };
      });
    },
    [setState]
  );

  const handleUpdateCourseCategory = useCallback(
    (courseId: string, newCategory: string) => {
      const cleaned = normalizeCourseCategory(newCategory);
      setState((prev) => {
        const target = prev.courses.find((c) => c.id === courseId);
        if (!target || normalizeCourseCategory(target.category) === cleaned) return prev;
        const hasCategory = prev.categories.some(
          (c) => c.toLocaleLowerCase('tr-TR') === cleaned.toLocaleLowerCase('tr-TR')
        );
        return {
          ...prev,
          categories:
            hasCategory || prev.categories.length >= 30
              ? prev.categories
              : [...prev.categories, cleaned],
          courses: prev.courses.map((c) =>
            c.id === courseId ? { ...c, category: cleaned } : c
          ),
        };
      });
      setFeedback(`Liste kategorisi "${cleaned}" olarak güncellendi.`);
    },
    [setFeedback, setState]
  );

  const handleRequestDeleteCourse = useCallback(
    (courseId: string) => {
      const target = stateRef.current.courses.find((c) => !c.deletedAt && c.id === courseId);
      if (!target) return;
      setSidebarOpen(false);
      setPendingConfirm({ kind: 'trash-course', course: target });
    },
    [setPendingConfirm, setSidebarOpen, stateRef]
  );

  const handleSyncCourseFromYouTube = useCallback(
    async (courseId: string) => {
      if (syncingCourseIdRef.current) return;
      const target = stateRef.current.courses.find((c) => !c.deletedAt && c.id === courseId);
      if (!target) return;

      const playlistId = getSyncableYouTubePlaylistId(target);
      if (!playlistId) {
        setFeedback('Bu liste YouTube oynatma listesi bağlantısına sahip değil.');
        return;
      }

      syncingCourseIdRef.current = courseId;
      setSyncingCourseId(courseId);

      try {
        let fetchedVideos: FetchedSyncVideo[] | null = null;
        let fetchedTitle: string | undefined;
        let fetchedChannel: string | undefined;

        if (youtubeAccessToken) {
          try {
            const authData = await fetchAuthenticatedYouTubePlaylist(
              playlistId,
              youtubeAccessToken
            );
            fetchedVideos = authData.videos;
            fetchedTitle = authData.title;
            fetchedChannel = authData.channel;
          } catch (err) {
            if (err instanceof YouTubeAuthError && err.status === 401) {
              onYouTubeTokenExpired();
              if (!auth.currentUser) {
                setFeedback(
                  'YouTube erişim süresi doldu. Yeni Liste Ekle penceresinden YouTube bağlantını yenileyebilirsin.'
                );
                return;
              }
            }
          }
        }

        if (!fetchedVideos) {
          const currentUser = auth.currentUser;
          if (!currentUser) {
            if (isGuestMode) {
              const sample = getGuestSamplePlaylist();
              if (playlistId === sample.playlistId) {
                fetchedVideos = sample.videos;
                fetchedTitle = sample.title;
                fetchedChannel = sample.channel;
              } else {
                setFeedback(
                  'Misafir modunda gerçek YouTube listeleri taranamaz. Google hesabınla giriş yaparak listelerini güncelleyebilirsin.'
                );
                return;
              }
            } else {
              setFeedback("Listeyi YouTube'dan güncellemek için Google hesabınla giriş yap.");
              return;
            }
          } else {
            const requestUrl =
              target.sourceUrl?.trim() ||
              `https://www.youtube.com/playlist?list=${playlistId}`;
            let idToken = await currentUser.getIdToken();
            let res = await fetch('/api/playlist', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ url: requestUrl }),
            });

            if (res.status === 401) {
              idToken = await currentUser.getIdToken(true);
              res = await fetch('/api/playlist', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ url: requestUrl }),
              });
            }

            const data = (await res.json().catch(() => null)) as {
              title?: string;
              playlistTitle?: string;
              channel?: string;
              videos?: FetchedSyncVideo[];
              error?: string;
            } | null;

            if (!res.ok || !data || !Array.isArray(data.videos)) {
              const baseErr = data?.error || 'YouTube listesi güncellenemedi.';
              setFeedback(
                res.status === 401 || res.status === 403 || res.status === 429
                  ? baseErr
                  : `${baseErr} Gizli veya Katıl listesi ise YouTube erişimini açarak tekrar dene.`
              );
              return;
            }

            fetchedVideos = data.videos;
            fetchedTitle = data.title ?? data.playlistTitle;
            fetchedChannel = data.channel;
          }
        }

        const latestCourse = stateRef.current.courses.find(
          (c) => !c.deletedAt && c.id === courseId
        );
        if (!latestCourse) return;

        const merged = mergeFetchedPlaylistVideos(latestCourse, fetchedVideos, {
          playlistTitle: fetchedTitle,
          channel: fetchedChannel,
          cleanTitles: true,
        });

        if (merged.addedCount > 0) {
          setState((prev) => ({
            ...prev,
            courses: prev.courses.map((c) => (c.id === courseId ? merged.nextCourse : c)),
          }));
          if (merged.skippedDueToCap > 0) {
            setFeedback(
              `"${latestCourse.title}" listesine ${merged.addedCount} yeni video eklendi (liste ${MAX_VIDEOS_PER_COURSE} video sınırına ulaştığı için ${merged.skippedDueToCap} video eklenmedi).`
            );
          } else {
            setFeedback(
              `"${latestCourse.title}" listesine ${merged.addedCount} yeni video eklendi.`
            );
          }
        } else if (merged.skippedDueToCap > 0) {
          setFeedback(
            `"${latestCourse.title}" zaten ${MAX_VIDEOS_PER_COURSE} video sınırında; yeni video eklenemedi.`
          );
        } else {
          setFeedback(`"${latestCourse.title}" zaten güncel; yeni video bulunamadı.`);
        }
      } catch {
        setFeedback('YouTube bağlantısı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.');
      } finally {
        syncingCourseIdRef.current = null;
        setSyncingCourseId(null);
      }
    },
    [isGuestMode, onYouTubeTokenExpired, setFeedback, setState, stateRef, youtubeAccessToken]
  );

  const handleConfirmTrashCourse = useCallback(
    (courseId: string) => {
      const deletedAt = new Date().toISOString();
      setState((prev) => {
        const updated = prev.courses.map((c) => (c.id === courseId ? { ...c, deletedAt } : c));
        const remainingActive = updated.filter((c) => !c.deletedAt);
        const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, updated);
        return {
          ...prev,
          courses: updated,
          dailyLog: reconciled.dailyLog,
          activeCourseId:
            prev.activeCourseId === courseId ? remainingActive[0]?.id ?? null : prev.activeCourseId,
        };
      });
      if (activeCourseId === courseId) {
        setActiveVideoId(null);
      }
      setFeedback('Oynatma listesi çöp kutusuna taşındı.');
    },
    [activeCourseId, setActiveVideoId, setFeedback, setState]
  );

  const handleRestoreCourse = useCallback(
    (courseId: string) => {
      setState((prev) => {
        const updated: CoursePlaylist[] = prev.courses.map((c) => {
          if (c.id !== courseId) return c;
          const { deletedAt: _removed, ...rest } = c;
          return rest;
        });
        const hasCurrentActive = updated.some((c) => !c.deletedAt && c.id === prev.activeCourseId);
        const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, updated);
        return {
          ...prev,
          courses: updated,
          dailyLog: reconciled.dailyLog,
          activeCourseId: hasCurrentActive ? prev.activeCourseId : courseId,
        };
      });
      setFeedback('Oynatma listesi çöp kutusundan geri yüklendi.');
    },
    [setFeedback, setState]
  );

  const handleConfirmPermanentDeleteCourse = useCallback(
    (courseId: string) => {
      setState((prev) => ({
        ...prev,
        courses: prev.courses.filter((c) => c.id !== courseId),
      }));
      setFeedback('Oynatma listesi kalıcı olarak silindi.');
    },
    [setFeedback, setState]
  );

  const handleConfirmEmptyTrash = useCallback(() => {
    setState((prev) => ({
      ...prev,
      courses: prev.courses.filter((c) => !c.deletedAt),
    }));
    setTrashModalOpen(false);
    setFeedback('Çöp kutusu boşaltıldı.');
  }, [setFeedback, setState, setTrashModalOpen]);

  const handleAddCategory = useCallback(
    (rawName: string): string | null => {
      const cleaned = rawName.trim().slice(0, 40);
      if (!cleaned) return null;
      const key = cleaned.toLocaleLowerCase('tr-TR');
      const exists = stateRef.current.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key);
      if (exists) return null;
      if (stateRef.current.categories.length >= 30) {
        setFeedback('En fazla 30 kategori eklenebilir.');
        return null;
      }
      setState((prev) => {
        if (prev.categories.length >= 30) return prev;
        if (prev.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key)) return prev;
        return {
          ...prev,
          categories: [...prev.categories, cleaned],
        };
      });
      setFeedback(`"${cleaned}" kategorisi eklendi.`);
      return cleaned;
    },
    [setFeedback, setState, stateRef]
  );

  const handleDeleteCategory = useCallback(
    (name: string) => {
      setState((prev) => {
        if (prev.categories.length <= 1) return prev;
        const nextCategories = prev.categories.filter((c) => c !== name);
        if (nextCategories.length === prev.categories.length) return prev;
        const fallbackCategory = nextCategories.includes('Genel') ? 'Genel' : nextCategories[0];
        return {
          ...prev,
          categories: nextCategories,
          courses: prev.courses.map((c) =>
            c.category === name ? { ...c, category: fallbackCategory } : c
          ),
        };
      });
      setFeedback(`"${name}" kategorisi silindi.`);
    },
    [setFeedback, setState]
  );

  const handleUpdateExamTargets = useCallback(
    (nextTargets: ExamTarget[]) => {
      setState((prev) => ({
        ...prev,
        examTargets: nextTargets,
      }));
    },
    [setState]
  );

  const handleLogStudyMinutes = useCallback(
    (minutes: number) => {
      if (!Number.isFinite(minutes) || minutes <= 0) return;
      const today = getTodayIso();
      const prevState = stateRef.current;
      const targetCourseId = prevState.activeCourseId;
      const nextState = applyStudyMinutesLog(prevState, minutes, today, targetCourseId);
      if (nextState === prevState) return;
      stateRef.current = nextState;
      setState(nextState);

      const delta =
        (nextState.dailyLog[today]?.minutes ?? 0) - (prevState.dailyLog[today]?.minutes ?? 0);
      if (delta > 0 && targetCourseId) {
        setCourseTodayMinutesState((prevSession) => {
          const base = prevSession.dateIso === today ? prevSession.byCourse : {};
          return {
            dateIso: today,
            byCourse: {
              ...base,
              [targetCourseId]: (base[targetCourseId] ?? 0) + delta,
            },
          };
        });
      }
    },
    [setCourseTodayMinutesState, setState, stateRef]
  );

  return {
    syncingCourseId,
    lastTitleCleanupUndo,
    updateActiveCourse,
    handleToggleCompleteInCourse,
    handleToggleComplete,
    handleToggleBookmark,
    handleAddBookmark,
    handleUpdateBookmarkNote,
    handleDeleteBookmark,
    handleUpdateWatchedSeconds,
    handleRequestDeleteVideo,
    handleConfirmDeleteVideo,
    handleAddVideo,
    handleEditVideo,
    handleUpdatePlan,
    handleUpdatePlaybackSpeed,
    handleMoveVideoToDate,
    handleClearVideoOverride,
    handleClearManualOverrides,
    handleReplanOverdueCourse,
    handleReplanAllOverdue,
    handleCreateCourse,
    handleRenameCourse,
    handleCleanCourseTitles,
    handleUndoCleanCourseTitles,
    handleDismissTitleCleanupUndo,
    handleMoveCourse,
    handleUpdateCourseCategory,
    handleRequestDeleteCourse,
    handleSyncCourseFromYouTube,
    handleConfirmTrashCourse,
    handleRestoreCourse,
    handleConfirmPermanentDeleteCourse,
    handleConfirmEmptyTrash,
    handleAddCategory,
    handleDeleteCategory,
    handleUpdateExamTargets,
    handleLogStudyMinutes,
  };
}
