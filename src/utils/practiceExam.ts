export type ExamOptionLetter = 'A' | 'B' | 'C' | 'D' | 'E';
export type ExamPenaltyRatio = 0 | 3 | 4;

export const EXAM_OPTIONS_4: readonly ExamOptionLetter[] = ['A', 'B', 'C', 'D'];
export const EXAM_OPTIONS_5: readonly ExamOptionLetter[] = ['A', 'B', 'C', 'D', 'E'];

export const MAX_EXAM_QUESTIONS = 250;
export const MAX_PRACTICE_EXAM_HISTORY = 100;

export interface PracticeExamAttempt {
  id: string;
  subject: string;
  topic: string;
  createdAt: string; // ISO timestamp
  questionCount: number;
  optionCount: 4 | 5;
  penaltyRatio: ExamPenaltyRatio;
  targetMinutes: number;
  elapsedSeconds: number;
  /** Compact string of A-E characters, length === questionCount */
  answerKey: string;
  /** Compact string of A-E or '_' (blank), length === questionCount */
  userAnswers: string;
  /** 0-based question indices flagged for review */
  flaggedIndices: number[];
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  netScore: number;
}

export interface ActivePracticeExamSession {
  subject: string;
  topic: string;
  questionCount: number;
  optionCount: 4 | 5;
  penaltyRatio: ExamPenaltyRatio;
  targetMinutes: number;
  answerKey: string;
  deferredAnswerKey: boolean;
  answers: (ExamOptionLetter | null)[];
  flagged: number[];
  elapsedSeconds: number;
  paused: boolean;
  startedAtIso: string;
}

export interface ParsedAnswerKeyResult {
  answers: ExamOptionLetter[];
  answerKeyString: string;
  hasOptionE: boolean;
  truncated: boolean;
  ignoredInvalidCount: number;
}

export interface GradedQuestionRow {
  index: number;
  number: number;
  userAnswer: ExamOptionLetter | null;
  correctAnswer: ExamOptionLetter;
  status: 'correct' | 'wrong' | 'blank';
  flagged: boolean;
}

export interface PracticeExamSummaryMetrics {
  questionCount: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  answeredCount: number;
  netScore: number;
  scorePercent: number;
  answeredAccuracyPercent: number;
  targetSeconds: number;
  elapsedSeconds: number;
  overtimeSeconds: number;
  savedSeconds: number;
  avgSecondsPerQuestion: number;
  avgSecondsPerAnswered: number;
  questions: GradedQuestionRow[];
}

function isOptionLetter(ch: string): ch is ExamOptionLetter {
  return ch === 'A' || ch === 'B' || ch === 'C' || ch === 'D' || ch === 'E';
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parses flexible Turkish answer key inputs such as:
 * - Contiguous: "ABCDEDBA..."
 * - Spaced/comma: "A B C D E" or "A, B, C, D"
 * - Numbered: "1-A 2-B 3-C", "1. A\n2. C\n3) E", "1:D, 2:A", "Soru 1: B"
 */
export function parseAnswerKeyInput(raw: string): ParsedAnswerKeyResult {
  const normalized = raw
    .toLocaleUpperCase('tr-TR')
    .replace(/\u0130/g, 'I') // dotted İ safety
    .trim();

  if (!normalized) {
    return {
      answers: [],
      answerKeyString: '',
      hasOptionE: false,
      truncated: false,
      ignoredInvalidCount: 0,
    };
  }

  const extracted: ExamOptionLetter[] = [];
  let ignoredInvalidCount = 0;

  // Check if input uses numbered question-answer pairs (e.g., "1-A", "1. B", "12) C", "Soru 1: D")
  const numberedPairRegex = /(?:SORU\s*)?\d{1,3}\s*(?:[-.):–—/]|(?:\s+))\s*([A-Z])/g;
  const numberedMatches = Array.from(normalized.matchAll(numberedPairRegex));

  // If numbered pairs cover the input well, parse them cleanly so labels like "SORU" don't pollute
  if (numberedMatches.length >= 2) {
    for (const match of numberedMatches) {
      const letter = match[1];
      if (isOptionLetter(letter)) {
        extracted.push(letter);
      } else {
        ignoredInvalidCount += 1;
      }
    }
  } else {
    // Strip optional single numbered prefix ("1-A") or separators and read letters
    const cleaned = normalized
      .replace(/\bSORU\b/g, ' ')
      .replace(/\bCEVAP\b/g, ' ')
      .replace(/\bANAHTARI\b/g, ' ')
      .replace(/\d+/g, ' ');

    for (const ch of cleaned) {
      if (isOptionLetter(ch)) {
        extracted.push(ch);
      } else if (/[A-ZÇĞİÖŞÜ]/.test(ch)) {
        ignoredInvalidCount += 1;
      }
    }
  }

  const truncated = extracted.length > MAX_EXAM_QUESTIONS;
  const bounded = extracted.slice(0, MAX_EXAM_QUESTIONS);
  const answerKeyString = bounded.join('');

  return {
    answers: bounded,
    answerKeyString,
    hasOptionE: bounded.includes('E'),
    truncated,
    ignoredInvalidCount,
  };
}

export function encodeUserAnswers(answers: (ExamOptionLetter | null)[]): string {
  return answers.map((a) => (a && isOptionLetter(a) ? a : '_')).join('');
}

export function decodeUserAnswers(
  encoded: string,
  expectedLength: number
): (ExamOptionLetter | null)[] {
  const result: (ExamOptionLetter | null)[] = [];
  for (let i = 0; i < expectedLength; i++) {
    const ch = encoded[i];
    result.push(ch && isOptionLetter(ch) ? ch : null);
  }
  return result;
}

export function calculateNetScore(
  correctCount: number,
  wrongCount: number,
  penaltyRatio: ExamPenaltyRatio
): number {
  if (penaltyRatio === 0) {
    return roundTo2(correctCount);
  }
  return roundTo2(correctCount - wrongCount / penaltyRatio);
}

export function gradePracticeExam(params: {
  answerKey: string;
  answers: (ExamOptionLetter | null)[] | string;
  penaltyRatio: ExamPenaltyRatio;
  targetMinutes: number;
  elapsedSeconds: number;
  flaggedIndices?: number[];
}): PracticeExamSummaryMetrics {
  const key = params.answerKey.trim().toUpperCase();
  const questionCount = key.length;
  let userList: (ExamOptionLetter | null)[];
  if (typeof params.answers === 'string') {
    userList = decodeUserAnswers(params.answers, questionCount);
  } else {
    const answerArray = params.answers;
    userList = Array.from({ length: questionCount }, (_, idx) => answerArray[idx] ?? null);
  }

  const flaggedSet = new Set(
    (params.flaggedIndices ?? []).filter(
      (idx) => Number.isInteger(idx) && idx >= 0 && idx < questionCount
    )
  );

  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  const questions: GradedQuestionRow[] = [];

  for (let i = 0; i < questionCount; i++) {
    const rawKey = key[i];
    const correctAnswer: ExamOptionLetter = isOptionLetter(rawKey) ? rawKey : 'A';
    const userAnswer = userList[i] ?? null;

    let status: 'correct' | 'wrong' | 'blank';
    if (!userAnswer) {
      blankCount += 1;
      status = 'blank';
    } else if (userAnswer === correctAnswer) {
      correctCount += 1;
      status = 'correct';
    } else {
      wrongCount += 1;
      status = 'wrong';
    }

    questions.push({
      index: i,
      number: i + 1,
      userAnswer,
      correctAnswer,
      status,
      flagged: flaggedSet.has(i),
    });
  }

  const answeredCount = correctCount + wrongCount;
  const netScore = calculateNetScore(correctCount, wrongCount, params.penaltyRatio);
  const scorePercent =
    questionCount > 0 ? Math.max(0, Math.round((netScore / questionCount) * 1000) / 10) : 0;
  const answeredAccuracyPercent =
    answeredCount > 0 ? Math.round((correctCount / answeredCount) * 1000) / 10 : 0;

  const targetSeconds = Math.max(60, Math.round(params.targetMinutes) * 60);
  const elapsedSeconds = Math.max(0, Math.round(params.elapsedSeconds));
  const overtimeSeconds = Math.max(0, elapsedSeconds - targetSeconds);
  const savedSeconds = Math.max(0, targetSeconds - elapsedSeconds);
  const avgSecondsPerQuestion = questionCount > 0 ? Math.round(elapsedSeconds / questionCount) : 0;
  const avgSecondsPerAnswered = answeredCount > 0 ? Math.round(elapsedSeconds / answeredCount) : 0;

  return {
    questionCount,
    correctCount,
    wrongCount,
    blankCount,
    answeredCount,
    netScore,
    scorePercent,
    answeredAccuracyPercent,
    targetSeconds,
    elapsedSeconds,
    overtimeSeconds,
    savedSeconds,
    avgSecondsPerQuestion,
    avgSecondsPerAnswered,
    questions,
  };
}

export function buildCompletedExamAttempt(params: {
  id: string;
  subject: string;
  topic: string;
  answerKey: string;
  answers: (ExamOptionLetter | null)[];
  optionCount: 4 | 5;
  penaltyRatio: ExamPenaltyRatio;
  targetMinutes: number;
  elapsedSeconds: number;
  flaggedIndices: number[];
  createdAtIso?: string;
}): PracticeExamAttempt {
  const safeKey = params.answerKey.trim().toUpperCase().slice(0, MAX_EXAM_QUESTIONS);
  const questionCount = safeKey.length;
  const normalizedAnswers = Array.from(
    { length: questionCount },
    (_, i) => params.answers[i] ?? null
  );
  const cleanFlagged = Array.from(
    new Set(
      params.flaggedIndices.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < questionCount
      )
    )
  ).sort((a, b) => a - b);

  const summary = gradePracticeExam({
    answerKey: safeKey,
    answers: normalizedAnswers,
    penaltyRatio: params.penaltyRatio,
    targetMinutes: params.targetMinutes,
    elapsedSeconds: params.elapsedSeconds,
    flaggedIndices: cleanFlagged,
  });

  const resolvedOptionCount: 4 | 5 = safeKey.includes('E') ? 5 : params.optionCount;

  return {
    id: params.id,
    subject: params.subject.trim().slice(0, 80) || 'Genel Deneme',
    topic: params.topic.trim().slice(0, 120),
    createdAt: params.createdAtIso || new Date().toISOString(),
    questionCount,
    optionCount: resolvedOptionCount,
    penaltyRatio: params.penaltyRatio,
    targetMinutes: Math.max(1, Math.min(600, Math.round(params.targetMinutes))),
    elapsedSeconds: Math.max(0, Math.min(86400, Math.round(params.elapsedSeconds))),
    answerKey: safeKey,
    userAnswers: encodeUserAnswers(normalizedAnswers),
    flaggedIndices: cleanFlagged,
    correctCount: summary.correctCount,
    wrongCount: summary.wrongCount,
    blankCount: summary.blankCount,
    netScore: summary.netScore,
  };
}

export function sanitizePracticeExamAttempt(raw: unknown): PracticeExamAttempt | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_\-]{1,80}$/.test(obj.id.trim())
      ? obj.id.trim()
      : '';
  if (!id) return null;

  const subject = typeof obj.subject === 'string' ? obj.subject.trim().slice(0, 80) : '';
  if (!subject) return null;

  const topic = typeof obj.topic === 'string' ? obj.topic.trim().slice(0, 120) : '';
  const answerKey =
    typeof obj.answerKey === 'string' ? obj.answerKey.trim().toUpperCase() : '';
  if (!answerKey || answerKey.length > MAX_EXAM_QUESTIONS || !/^[A-E]+$/.test(answerKey)) {
    return null;
  }

  const questionCount = answerKey.length;
  const rawUserAnswers =
    typeof obj.userAnswers === 'string' ? obj.userAnswers.trim().toUpperCase() : '';
  const decoded = decodeUserAnswers(rawUserAnswers, questionCount);
  const penaltyRatio: ExamPenaltyRatio =
    obj.penaltyRatio === 0 || obj.penaltyRatio === 3 || obj.penaltyRatio === 4
      ? obj.penaltyRatio
      : 4;
  const optionCount: 4 | 5 =
    answerKey.includes('E') || obj.optionCount === 5 ? 5 : 4;
  const targetMinutes =
    typeof obj.targetMinutes === 'number' && Number.isFinite(obj.targetMinutes)
      ? Math.max(1, Math.min(600, Math.round(obj.targetMinutes)))
      : 30;
  const elapsedSeconds =
    typeof obj.elapsedSeconds === 'number' && Number.isFinite(obj.elapsedSeconds)
      ? Math.max(0, Math.min(86400, Math.round(obj.elapsedSeconds)))
      : 0;
  const flaggedIndices = Array.isArray(obj.flaggedIndices)
    ? Array.from(
        new Set(
          obj.flaggedIndices.filter(
            (n): n is number =>
              typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < questionCount
          )
        )
      ).sort((a, b) => a - b)
    : [];

  const createdAt =
    typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
      ? obj.createdAt.slice(0, 40)
      : new Date().toISOString();

  return buildCompletedExamAttempt({
    id,
    subject,
    topic,
    answerKey,
    answers: decoded,
    optionCount,
    penaltyRatio,
    targetMinutes,
    elapsedSeconds,
    flaggedIndices,
    createdAtIso: createdAt,
  });
}

export function formatExamClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatExamDurationTurkish(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins} dk ${secs} sn` : `${mins} dk`;
  }
  return `${secs} sn`;
}

export function formatNetScoreTurkish(net: number): string {
  const rounded = roundTo2(net);
  if (Number.isInteger(rounded)) {
    return String(rounded);
  }
  return rounded.toFixed(2).replace(/0$/, '').replace('.', ',');
}

export function getPenaltyRuleLabel(penaltyRatio: ExamPenaltyRatio): string {
  if (penaltyRatio === 4) return '4 yanlış 1 doğru';
  if (penaltyRatio === 3) return '3 yanlış 1 doğru';
  return 'Yanlış götürmez';
}

export function createGuestSeedPracticeExams(): PracticeExamAttempt[] {
  const key = 'ABCDEBCADECABDEBDACA';
  const answers: (ExamOptionLetter | null)[] = [
    'A', 'B', 'C', 'D', 'E',
    'B', 'C', 'A', 'E', 'E', // 9: wrong (D->E)
    'C', 'A', null, 'D', 'E', // 13: blank
    'B', 'A', 'A', null, 'A', // 17: wrong (D->A), 19: blank
  ];
  const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return [
    buildCompletedExamAttempt({
      id: 'exam-demo-ags-tarih-1',
      subject: 'AGS Tarih',
      topic: 'Osmanlı Kültür ve Medeniyeti Branş Denemesi #1',
      answerKey: key,
      answers,
      optionCount: 5,
      penaltyRatio: 4,
      targetMinutes: 20,
      elapsedSeconds: 1092, // 18 dk 12 sn
      flaggedIndices: [8, 12, 16],
      createdAtIso: yesterdayIso,
    }),
  ];
}
