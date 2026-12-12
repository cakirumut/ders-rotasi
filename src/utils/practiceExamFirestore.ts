import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  OperationType,
  extractFirebaseErrorCode,
  handleFirestoreError,
} from './firestoreErrors';
import {
  MAX_PRACTICE_EXAM_HISTORY,
  sanitizePracticeExamAttempt,
  type PracticeExamAttempt,
} from './practiceExam';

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
 * Loads up to 100 independent practice exam attempts for the signed-in user.
 * Uses `where('ownerUid', '==', uid)` to satisfy hardened Firestore list rules.
 */
export async function loadUserPracticeExams(
  uid: string,
  source: 'default' | 'server' = 'server'
): Promise<PracticeExamAttempt[]> {
  const path = `users/${uid}/practiceExams`;
  const examsQuery = query(
    collection(db, 'users', uid, 'practiceExams'),
    where('ownerUid', '==', uid),
    limit(MAX_PRACTICE_EXAM_HISTORY)
  );

  try {
    const snap =
      source === 'server'
        ? await getDocsFromServer(examsQuery).catch((err) => {
            if (isOfflineReadFailure(err)) return getDocs(examsQuery);
            throw err;
          })
        : await getDocs(examsQuery);

    const parsed: PracticeExamAttempt[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const attempt = sanitizePracticeExamAttempt({ ...data, id: d.id });
      if (attempt) {
        parsed.push(attempt);
      }
    }

    parsed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return parsed.slice(0, MAX_PRACTICE_EXAM_HISTORY);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Persists a single completed practice exam attempt to `/users/{uid}/practiceExams/{examId}`.
 * Only called once on exam completion (never on per-question clicks).
 */
export async function saveUserPracticeExam(
  uid: string,
  attempt: PracticeExamAttempt
): Promise<void> {
  const safe = sanitizePracticeExamAttempt(attempt);
  if (!safe) {
    throw new Error('Geçersiz deneme sınavı kaydı.');
  }

  const path = `users/${uid}/practiceExams/${safe.id}`;
  const ref = doc(db, 'users', uid, 'practiceExams', safe.id);
  const ts = serverTimestamp();

  const payload = {
    id: safe.id,
    ownerUid: uid,
    subject: safe.subject,
    topic: safe.topic,
    createdAt: safe.createdAt,
    questionCount: safe.questionCount,
    optionCount: safe.optionCount,
    penaltyRatio: safe.penaltyRatio,
    targetMinutes: safe.targetMinutes,
    elapsedSeconds: safe.elapsedSeconds,
    answerKey: safe.answerKey,
    userAnswers: safe.userAnswers,
    flaggedIndices: safe.flaggedIndices,
    correctCount: safe.correctCount,
    wrongCount: safe.wrongCount,
    blankCount: safe.blankCount,
    netScore: safe.netScore,
    serverCreatedAt: ts,
    updatedAt: ts,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Deletes a practice exam attempt document from `/users/{uid}/practiceExams/{examId}`.
 */
export async function deleteUserPracticeExam(uid: string, examId: string): Promise<void> {
  const path = `users/${uid}/practiceExams/${examId}`;
  const ref = doc(db, 'users', uid, 'practiceExams', examId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
