import { useCallback, useEffect, useRef, useState } from 'react';
import { formatFirestoreErrorTurkish } from '../utils/firestoreErrors';
import {
  MAX_EXAM_QUESTIONS,
  MAX_PRACTICE_EXAM_HISTORY,
  createGuestSeedPracticeExams,
  sanitizePracticeExamAttempt,
  type ActivePracticeExamSession,
  type ExamOptionLetter,
  type ExamPenaltyRatio,
  type PracticeExamAttempt,
} from '../utils/practiceExam';
import {
  deleteUserPracticeExam,
  loadUserPracticeExams,
  saveUserPracticeExam,
} from '../utils/practiceExamFirestore';

const GUEST_EXAMS_STORAGE_KEY = 'dersrotasi.guest.practiceExams.v1';
const ACTIVE_DRAFT_STORAGE_KEY = 'dersrotasi.practiceExam.draft.v1';
const DRAFT_TICK_SAVE_INTERVAL_MS = 5000;

function isOptionLetter(val: unknown): val is ExamOptionLetter {
  return val === 'A' || val === 'B' || val === 'C' || val === 'D' || val === 'E';
}

function readActiveDraftFromStorage(): ActivePracticeExamSession | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return null;

    const subject = typeof obj.subject === 'string' ? obj.subject.trim().slice(0, 80) : '';
    const topic = typeof obj.topic === 'string' ? obj.topic.trim().slice(0, 120) : '';
    const questionCount =
      typeof obj.questionCount === 'number' &&
      Number.isInteger(obj.questionCount) &&
      obj.questionCount >= 1 &&
      obj.questionCount <= MAX_EXAM_QUESTIONS
        ? obj.questionCount
        : 0;
    if (!subject || !questionCount) return null;

    const penaltyRatio: ExamPenaltyRatio = obj.penaltyRatio === 0 ? 0 : 4;
    const targetMinutes =
      typeof obj.targetMinutes === 'number' && Number.isFinite(obj.targetMinutes)
        ? Math.max(1, Math.min(600, Math.round(obj.targetMinutes)))
        : 30;
    const deferredAnswerKey = Boolean(obj.deferredAnswerKey);
    const rawKey = typeof obj.answerKey === 'string' ? obj.answerKey.trim().toUpperCase() : '';
    if (!deferredAnswerKey && (!/^[A-E]+$/.test(rawKey) || rawKey.length !== questionCount)) {
      return null;
    }

    const rawAnswers = Array.isArray(obj.answers) ? obj.answers : [];
    const answers: (ExamOptionLetter | null)[] = Array.from({ length: questionCount }, (_, idx) => {
      const candidate = rawAnswers[idx];
      return isOptionLetter(candidate) ? candidate : null;
    });

    const flagged = Array.isArray(obj.flagged)
      ? Array.from(
          new Set(
            obj.flagged.filter(
              (n): n is number =>
                typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < questionCount
            )
          )
        ).sort((a, b) => a - b)
      : [];

    const elapsedSeconds =
      typeof obj.elapsedSeconds === 'number' && Number.isFinite(obj.elapsedSeconds)
        ? Math.max(0, Math.min(86400, Math.round(obj.elapsedSeconds)))
        : 0;
    const startedAtIso =
      typeof obj.startedAtIso === 'string' && !Number.isNaN(Date.parse(obj.startedAtIso))
        ? obj.startedAtIso
        : new Date().toISOString();

    return {
      subject,
      topic,
      questionCount,
      optionCount: 5,
      penaltyRatio,
      targetMinutes,
      answerKey: deferredAnswerKey ? '' : rawKey,
      deferredAnswerKey,
      answers,
      flagged,
      elapsedSeconds,
      // Always resume paused after a full page reload so time doesn't keep ticking unexpectedly
      paused: true,
      startedAtIso,
    };
  } catch {
    return null;
  }
}

function writeActiveDraftToStorage(session: ActivePracticeExamSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(ACTIVE_DRAFT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_DRAFT_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getDraftStructuralSignature(session: ActivePracticeExamSession | null): string {
  if (!session) return '';
  return `${session.startedAtIso}|${session.paused ? 1 : 0}|${session.answers.join(',')}|${session.flagged.join(',')}`;
}

function readGuestExamsFromStorage(): PracticeExamAttempt[] {
  try {
    const raw = window.localStorage.getItem(GUEST_EXAMS_STORAGE_KEY);
    if (raw === null) {
      const seeded = createGuestSeedPracticeExams();
      window.localStorage.setItem(GUEST_EXAMS_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean = parsed
      .map((item) => sanitizePracticeExamAttempt(item))
      .filter((item): item is PracticeExamAttempt => item !== null);
    clean.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return clean.slice(0, MAX_PRACTICE_EXAM_HISTORY);
  } catch {
    return createGuestSeedPracticeExams();
  }
}

function writeGuestExamsToStorage(attempts: PracticeExamAttempt[]): void {
  try {
    window.localStorage.setItem(
      GUEST_EXAMS_STORAGE_KEY,
      JSON.stringify(attempts.slice(0, MAX_PRACTICE_EXAM_HISTORY))
    );
  } catch {
    // Ignore storage errors
  }
}

export interface UsePracticeExamsParams {
  uid: string | null;
  isGuest: boolean;
  enabled?: boolean;
  onFeedback?: (msg: string) => void;
}

export interface UsePracticeExamsResult {
  attempts: PracticeExamAttempt[];
  activeSession: ActivePracticeExamSession | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  startSession: (session: ActivePracticeExamSession) => void;
  updateSession: (
    updater: (prev: ActivePracticeExamSession | null) => ActivePracticeExamSession | null
  ) => void;
  clearSession: () => void;
  saveCompletedAttempt: (attempt: PracticeExamAttempt) => Promise<boolean>;
  deleteAttempt: (examId: string) => Promise<boolean>;
  reload: () => Promise<void>;
  clearError: () => void;
}

export function usePracticeExams({
  uid,
  isGuest,
  enabled = true,
  onFeedback,
}: UsePracticeExamsParams): UsePracticeExamsResult {
  const [attempts, setAttempts] = useState<PracticeExamAttempt[]>([]);
  const [activeSession, setActiveSession] = useState<ActivePracticeExamSession | null>(() =>
    readActiveDraftFromStorage()
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attemptsRef = useRef<PracticeExamAttempt[]>(attempts);
  attemptsRef.current = attempts;
  const activeSessionRef = useRef<ActivePracticeExamSession | null>(activeSession);
  activeSessionRef.current = activeSession;
  const loadSeqRef = useRef(0);
  const lastDraftSaveMsRef = useRef(0);
  const lastDraftSigRef = useRef<string>(getDraftStructuralSignature(activeSession));

  const loadExams = useCallback(async () => {
    const seq = ++loadSeqRef.current;

    if (uid) {
      if (!enabled) return;
      setLoading(true);
      setError(null);
      try {
        const list = await loadUserPracticeExams(uid, 'server');
        if (seq !== loadSeqRef.current) return;
        setAttempts(list);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(formatFirestoreErrorTurkish(err));
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
      return;
    }

    if (isGuest) {
      setError(null);
      setLoading(false);
      setAttempts(readGuestExamsFromStorage());
      return;
    }

    setAttempts([]);
    setLoading(false);
    setError(null);
  }, [uid, isGuest, enabled]);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  // Persist active draft immediately on structural changes, and throttled on pure timer ticks
  useEffect(() => {
    const sig = getDraftStructuralSignature(activeSession);
    const now = Date.now();
    if (
      sig !== lastDraftSigRef.current ||
      !activeSession ||
      now - lastDraftSaveMsRef.current >= DRAFT_TICK_SAVE_INTERVAL_MS
    ) {
      lastDraftSigRef.current = sig;
      lastDraftSaveMsRef.current = now;
      writeActiveDraftToStorage(activeSession);
    }
  }, [activeSession]);

  // Flush latest elapsedSeconds when leaving the page
  useEffect(() => {
    const flushDraft = () => {
      if (activeSessionRef.current) {
        writeActiveDraftToStorage(activeSessionRef.current);
      }
    };
    window.addEventListener('pagehide', flushDraft);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      flushDraft();
    };
  }, []);

  const startSession = useCallback((session: ActivePracticeExamSession) => {
    setError(null);
    setActiveSession(session);
  }, []);

  const updateSession = useCallback(
    (updater: (prev: ActivePracticeExamSession | null) => ActivePracticeExamSession | null) => {
      setActiveSession((prev) => updater(prev));
    },
    []
  );

  const clearSession = useCallback(() => {
    setActiveSession(null);
  }, []);

  const saveCompletedAttempt = useCallback(
    async (attempt: PracticeExamAttempt): Promise<boolean> => {
      const nextList = [
        attempt,
        ...attemptsRef.current.filter((item) => item.id !== attempt.id),
      ].slice(0, MAX_PRACTICE_EXAM_HISTORY);

      setAttempts(nextList);
      setActiveSession(null);
      setError(null);

      if (uid) {
        setSaving(true);
        try {
          await saveUserPracticeExam(uid, attempt);
          onFeedback?.('Deneme kaydedildi.');
          return true;
        } catch (err) {
          const message = formatFirestoreErrorTurkish(err);
          setError(message);
          onFeedback?.('Deneme buluta kaydedilemedi.');
          return false;
        } finally {
          setSaving(false);
        }
      }

      if (isGuest) {
        writeGuestExamsToStorage(nextList);
        onFeedback?.('Deneme kaydedildi.');
        return true;
      }

      return true;
    },
    [uid, isGuest, onFeedback]
  );

  const deleteAttempt = useCallback(
    async (examId: string): Promise<boolean> => {
      const previous = attemptsRef.current;
      const nextList = previous.filter((item) => item.id !== examId);
      setAttempts(nextList);
      setError(null);

      if (uid) {
        try {
          await deleteUserPracticeExam(uid, examId);
          onFeedback?.('Deneme silindi.');
          return true;
        } catch (err) {
          setAttempts(previous);
          const message = formatFirestoreErrorTurkish(err);
          setError(message);
          return false;
        }
      }

      if (isGuest) {
        writeGuestExamsToStorage(nextList);
        onFeedback?.('Deneme silindi.');
        return true;
      }

      return true;
    },
    [uid, isGuest, onFeedback]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    attempts,
    activeSession,
    loading,
    saving,
    error,
    startSession,
    updateSession,
    clearSession,
    saveCompletedAttempt,
    deleteAttempt,
    reload: loadExams,
    clearError,
  };
}
