import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { StudyAppState } from '../types/study';
import { OperationType, handleFirestoreError } from './firestoreErrors';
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

/**
 * Loads users/{uid} and users/{uid}/courses (filtered by ownerUid == uid to satisfy secure list rules).
 * Works seamlessly both online and from Firestore's IndexedDB offline cache.
 */
export async function loadUserCloudSnapshot(uid: string): Promise<ParsedCloudSnapshot> {
  const userPath = `users/${uid}`;
  const coursesPath = `users/${uid}/courses`;

  let profileData: Record<string, unknown> | null = null;
  try {
    const profileSnap = await getDoc(doc(db, 'users', uid));
    profileData = profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let courseDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  try {
    const coursesQuery = query(
      collection(db, 'users', uid, 'courses'),
      where('ownerUid', '==', uid)
    );
    const coursesSnap = await getDocs(coursesQuery);
    courseDocs = coursesSnap.docs.map((d) => ({
      id: d.id,
      data: d.data() as Record<string, unknown>,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, coursesPath);
  }

  return parseCloudSnapshot(uid, profileData, courseDocs);
}

/**
 * Uploads the entire local StudyAppState to Firestore in a single atomic batch.
 * Used either on first sign-in when cloud is empty, or when the user explicitly chooses
 * "Bu Cihazdaki Veriyi Buluta Yaz" in the conflict prompt.
 */
export async function pushFullStateToCloud(
  uid: string,
  state: StudyAppState,
  remoteMeta: RemoteCloudMeta
): Promise<{ syncedAtIso: string; hasProfileDoc: boolean; knownCourseIds: Set<string> }> {
  const userRef = doc(db, 'users', uid);
  const batch = writeBatch(db);
  const ts = serverTimestamp();

  const profilePayload = buildUserProfileDocData(uid, state, ts, !remoteMeta.hasProfileDoc);
  if (remoteMeta.hasProfileDoc) {
    batch.update(userRef, profilePayload);
  } else {
    batch.set(userRef, profilePayload);
  }

  const nextCourseIds = new Set<string>();
  for (const course of state.courses.slice(0, 50)) {
    const isCreate = !remoteMeta.knownCourseIds.has(course.id);
    const { courseId, data } = buildCourseDocData(uid, course, ts, isCreate);
    const courseRef = doc(db, 'users', uid, 'courses', courseId);
    if (isCreate) {
      batch.set(courseRef, data);
    } else {
      batch.update(courseRef, data);
    }
    nextCourseIds.add(courseId);
  }

  // Delete cloud courses that no longer exist in the chosen local state
  for (const oldId of remoteMeta.knownCourseIds) {
    if (!nextCourseIds.has(oldId)) {
      batch.delete(doc(db, 'users', uid, 'courses', oldId));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  return {
    syncedAtIso: new Date().toISOString(),
    hasProfileDoc: true,
    knownCourseIds: nextCourseIds,
  };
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
