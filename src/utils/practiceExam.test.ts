import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCompletedExamAttempt,
  calculateNetScore,
  createGuestSeedPracticeExams,
  formatExamClock,
  formatNetScoreTurkish,
  gradePracticeExam,
  parseAnswerKeyInput,
  sanitizePracticeExamAttempt,
} from './practiceExam';

test('parseAnswerKeyInput parses contiguous, spaced, comma, and numbered Turkish answer keys', () => {
  const contiguous = parseAnswerKeyInput('abcdeBDAC');
  assert.equal(contiguous.answerKeyString, 'ABCDEBDAC');
  assert.equal(contiguous.hasOptionE, true);
  assert.equal(contiguous.ignoredInvalidCount, 0);

  const numbered = parseAnswerKeyInput('1-A 2-B 3-C 4-D 5-A');
  assert.equal(numbered.answerKeyString, 'ABCDA');
  assert.equal(numbered.hasOptionE, false);

  const multiline = parseAnswerKeyInput('Soru 1: A\nSoru 2: C\nSoru 3: E\nSoru 4: B');
  assert.equal(multiline.answerKeyString, 'ACEB');
  assert.equal(multiline.hasOptionE, true);

  const withCommas = parseAnswerKeyInput('1. d, 2. b, 3) a, 4: c');
  assert.equal(withCommas.answerKeyString, 'DBAC');
});

test('calculateNetScore supports 4Y1D, 3Y1D, and zero-penalty rules accurately', () => {
  assert.equal(calculateNetScore(16, 3, 4), 15.25);
  assert.equal(calculateNetScore(15, 2, 3), 14.33);
  assert.equal(calculateNetScore(15, 5, 0), 15);
  assert.equal(calculateNetScore(0, 4, 4), -1);
});

test('gradePracticeExam produces exact counts, timing comparisons, and per-question statuses', () => {
  const summary = gradePracticeExam({
    answerKey: 'ABCDE',
    answers: ['A', 'B', 'D', null, 'E'],
    penaltyRatio: 4,
    targetMinutes: 5,
    elapsedSeconds: 365, // 6m 5s -> 65s overtime
    flaggedIndices: [2, 3],
  });

  assert.equal(summary.questionCount, 5);
  assert.equal(summary.correctCount, 3);
  assert.equal(summary.wrongCount, 1);
  assert.equal(summary.blankCount, 1);
  assert.equal(summary.answeredCount, 4);
  assert.equal(summary.netScore, 2.75);
  assert.equal(summary.overtimeSeconds, 65);
  assert.equal(summary.savedSeconds, 0);
  assert.equal(summary.avgSecondsPerQuestion, 73);
  assert.deepEqual(
    summary.questions.map((q) => q.status),
    ['correct', 'correct', 'wrong', 'blank', 'correct']
  );
  assert.deepEqual(
    summary.questions.map((q) => q.flagged),
    [false, false, true, true, false]
  );
});

test('buildCompletedExamAttempt and sanitizePracticeExamAttempt roundtrip cleanly and reject invalid payloads', () => {
  const attempt = buildCompletedExamAttempt({
    id: 'exam-101',
    subject: 'TYT Matematik',
    topic: 'Problemler Deneme 1',
    answerKey: 'ABCA',
    answers: ['A', 'C', null, 'A'],
    optionCount: 4,
    penaltyRatio: 4,
    targetMinutes: 10,
    elapsedSeconds: 480,
    flaggedIndices: [1, 99],
  });

  assert.equal(attempt.questionCount, 4);
  assert.equal(attempt.userAnswers, 'AC_A');
  assert.deepEqual(attempt.flaggedIndices, [1]);
  assert.equal(attempt.correctCount, 2);
  assert.equal(attempt.wrongCount, 1);
  assert.equal(attempt.blankCount, 1);
  assert.equal(attempt.netScore, 1.75);

  const sanitized = sanitizePracticeExamAttempt(attempt);
  assert.deepEqual(sanitized, attempt);

  assert.equal(sanitizePracticeExamAttempt({ id: 'bad id!', subject: 'X', answerKey: 'AB' }), null);
  assert.equal(sanitizePracticeExamAttempt({ id: 'ok-1', subject: 'X', answerKey: 'ABZ' }), null);
});

test('format helpers and guest seed data work as expected', () => {
  assert.equal(formatExamClock(65), '01:05');
  assert.equal(formatExamClock(3665), '1:01:05');
  assert.equal(formatNetScoreTurkish(14.25), '14,25');
  assert.equal(formatNetScoreTurkish(15), '15');
  assert.equal(formatNetScoreTurkish(14.5), '14,5');

  const seeded = createGuestSeedPracticeExams();
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].questionCount, 20);
  assert.equal(seeded[0].correctCount, 16);
  assert.equal(seeded[0].wrongCount, 2);
  assert.equal(seeded[0].blankCount, 2);
  assert.equal(seeded[0].netScore, 15.5);
});
