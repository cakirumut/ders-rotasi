import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { StudyAppState } from '../types/study';
import {
  OperationType,
  extractFirebaseErrorCode,
  handleFirestoreError,
} from './firestoreErrors';
import {
  buildCourseDocData,
  buildUserProfileDocData,
  parseCloudSnapshot,
  type DirtyCloudChanges,
  type ParsedCloudSnapshot,
} from './firestoreSyncHelpers';

export interface RemoteCloudMeta {
  hasProfileDoc: boolean;
  knownCourseIds: Set<string>;
}

function isOfflineReadFailure(error: unknown): boolean {
  const code = extractFirebaseErrorCode(error);
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

/**
 * Loads users/{uid} and users/{uid}/courses in parallel (filtered by ownerUid == uid to satisfy secure list rules).
 * When `source === 'server'`, bypasses stale IndexedDB cache via getDocFromServer/getDocsFromServer
 * and falls back to Firestore offline cache only when offline.
 */
export async function loadUserCloudSnapshot(
  uid: string,
  source: 'default' | 'server' = 'server'
): Promise<ParsedCloudSnapshot> {
  const userPath = `users/${uid}`;
  const coursesPath = `users/${uid}/courses`;
  const userRef = doc(db, 'users', uid);
  const coursesQuery = query(
    collection(db, 'users', uid, 'courses'),
    where('ownerUid', '==', uid)
  );

  const fetchProfile = async (): Promise<Record<string, unknown> | null> => {
    try {
      const profileSnap =
        source === 'server'
          ? await getDocFromServer(userRef).catch((err) => {
              if (isOfflineReadFailure(err)) return getDoc(userRef);
              throw err;
            })
          : await getDoc(userRef);
      return profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }
  };

  const fetchCourses = async (): Promise<Array<{ id: string; data: Record<string, unknown> }>> => {
    try {
      const coursesSnap =
        source === 'server'
          ? await getDocsFromServer(coursesQuery).catch((err) => {
              if (isOfflineReadFailure(err)) return getDocs(coursesQuery);
              throw err;
            })
          : await getDocs(coursesQuery);
      return coursesSnap.docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
      }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, coursesPath);
    }
  };

  const [profileData, courseDocs] = await Promise.all([fetchProfile(), fetchCourses()]);
  return parseCloudSnapshot(uid, profileData, courseDocs);
}

/**
 * Writes ONLY the dirty user profile doc and/or dirty/deleted course docs in one atomic batch.
 * Minimizes Firestore daily write quota usage.
 */
export async function flushDirtyStateToCloud(
  uid: string,
  state: StudyAppState,
  diff: DirtyCloudChanges,
  remoteMeta: RemoteCloudMeta
): Promise<{
  wroteCount: number;
  syncedAtIso: string;
  hasProfileDoc: boolean;
  knownCourseIds: Set<string>;
}> {
  const totalOps =
    (diff.profileDirty ? 1 : 0) + diff.dirtyCourseIds.length + diff.deletedCourseIds.length;
  if (totalOps === 0) {
    return {
      wroteCount: 0,
      syncedAtIso: new Date().toISOString(),
      hasProfileDoc: remoteMeta.hasProfileDoc,
      knownCourseIds: new Set(remoteMeta.knownCourseIds),
    };
  }

  const batch = writeBatch(db);
  const ts = serverTimestamp();
  const nextKnownIds = new Set(remoteMeta.knownCourseIds);
  let nextHasProfile = remoteMeta.hasProfileDoc;

  // Ensure parent users/{uid} exists whenever writing any course (Master Gate atomicity)
  const mustWriteProfile = diff.profileDirty || !remoteMeta.hasProfileDoc;
  if (mustWriteProfile) {
    const userRef = doc(db, 'users', uid);
    const profilePayload = buildUserProfileDocData(uid, state, ts, !remoteMeta.hasProfileDoc);
    if (remoteMeta.hasProfileDoc) {
      batch.update(userRef, profilePayload);
    } else {
      batch.set(userRef, profilePayload);
    }
    nextHasProfile = true;
  }

  const courseById = new Map(state.courses.map((c) => [c.id, c]));
  for (const id of diff.dirtyCourseIds) {
    const course = courseById.get(id);
    if (!course) continue;
    const isCreate = !remoteMeta.knownCourseIds.has(course.id);
    const { courseId, data } = buildCourseDocData(uid, course, ts, isCreate);
    const courseRef = doc(db, 'users', uid, 'courses', courseId);
    if (isCreate) {
      batch.set(courseRef, data);
    } else {
      batch.update(courseRef, data);
    }
    nextKnownIds.add(courseId);
  }

  for (const deletedId of diff.deletedCourseIds) {
    if (remoteMeta.knownCourseIds.has(deletedId)) {
      batch.delete(doc(db, 'users', uid, 'courses', deletedId));
      nextKnownIds.delete(deletedId);
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    const targetPath =
      diff.dirtyCourseIds.length === 1 && !mustWriteProfile
        ? `users/${uid}/courses/${diff.dirtyCourseIds[0]}`
        : `users/${uid}`;
    handleFirestoreError(error, OperationType.WRITE, targetPath);
  }

  return {
    wroteCount:
      (mustWriteProfile ? 1 : 0) + diff.dirtyCourseIds.length + diff.deletedCourseIds.length,
    syncedAtIso: new Date().toISOString(),
    hasProfileDoc: nextHasProfile,
    knownCourseIds: nextKnownIds,
  };
}
