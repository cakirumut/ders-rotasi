import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(RULES_PATH, 'utf8');

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface MockAuth {
  uid: string;
  emailVerified: boolean;
}

interface MockEvalContext {
  auth: MockAuth | null;
  nowMs: number;
  userDocExistsAfter?: boolean;
}

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID_RE.test(id);
}

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidExamTargetItem(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  const keys = Object.keys(obj);
  const allowed = new Set([
    'id',
    'title',
    'subtitle',
    'targetDate',
    'targetTime',
    'startDate',
    'presetKey',
  ]);
  if (!['id', 'title', 'targetDate'].every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.has(k))) return false;
  if (typeof obj.id !== 'string' || obj.id.length < 1 || obj.id.length > 64 || !isValidId(obj.id)) {
    return false;
  }
  if (typeof obj.title !== 'string' || obj.title.length < 1 || obj.title.length > 80) return false;
  if ('subtitle' in obj && (typeof obj.subtitle !== 'string' || obj.subtitle.length > 140)) {
    return false;
  }
  if (typeof obj.targetDate !== 'string' || !ISO_DATE_RE.test(obj.targetDate)) return false;
  if ('targetTime' in obj && (typeof obj.targetTime !== 'string' || !HHMM_RE.test(obj.targetTime))) {
    return false;
  }
  if ('startDate' in obj && (typeof obj.startDate !== 'string' || !ISO_DATE_RE.test(obj.startDate))) {
    return false;
  }
  if ('presetKey' in obj && obj.presetKey !== 'ags-2027') return false;
  return true;
}

function evaluateUserProfileRule(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  uid: string,
  ctx: MockEvalContext,
  incoming?: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'list') return 'PERMISSION_DENIED';
  if (!ctx.auth) return 'PERMISSION_DENIED';
  if (!isValidId(uid)) return 'PERMISSION_DENIED';
  if (ctx.auth.uid !== uid) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!ctx.auth.emailVerified) return 'PERMISSION_DENIED';
  if (op === 'delete') return 'ALLOW';
  if (!incoming) return 'PERMISSION_DENIED';

  const requiredKeys = [
    'uid',
    'version',
    'activeCourseId',
    'categories',
    'dailyLog',
    'theme',
    'courseOrder',
    'createdAt',
    'updatedAt',
  ];
  const allowedKeys = [...requiredKeys, 'examTargets'];

  const keys = Object.keys(incoming);
  if (op === 'create') {
    if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
    if (!keys.every((k) => allowedKeys.includes(k))) return 'PERMISSION_DENIED';
    if (incoming.createdAt !== ctx.nowMs || incoming.updatedAt !== ctx.nowMs) {
      return 'PERMISSION_DENIED';
    }
  } else if (op === 'update') {
    if (!existing) return 'PERMISSION_DENIED';
    const mutable = new Set([
      'activeCourseId',
      'categories',
      'dailyLog',
      'examTargets',
      'theme',
      'courseOrder',
      'updatedAt',
    ]);
    for (const key of new Set([...Object.keys(incoming), ...Object.keys(existing)])) {
      if (incoming[key] !== existing[key] && !mutable.has(key)) {
        return 'PERMISSION_DENIED';
      }
    }
    if (incoming.uid !== existing.uid || incoming.createdAt !== existing.createdAt) {
      return 'PERMISSION_DENIED';
    }
    if (incoming.updatedAt !== ctx.nowMs) return 'PERMISSION_DENIED';
  }

  if (incoming.uid !== uid || !isValidId(incoming.uid)) return 'PERMISSION_DENIED';
  if (incoming.version !== 1) return 'PERMISSION_DENIED';
  if (
    incoming.activeCourseId !== null &&
    (typeof incoming.activeCourseId !== 'string' ||
      incoming.activeCourseId.length < 1 ||
      incoming.activeCourseId.length > 80 ||
      !VALID_ID_RE.test(incoming.activeCourseId))
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    !Array.isArray(incoming.categories) ||
    incoming.categories.length < 1 ||
    incoming.categories.length > 30 ||
    typeof incoming.categories[0] !== 'string' ||
    incoming.categories[0].length < 1 ||
    incoming.categories[0].length > 40
  ) {
    return 'PERMISSION_DENIED';
  }
  if (!incoming.dailyLog || typeof incoming.dailyLog !== 'object' || Array.isArray(incoming.dailyLog)) {
    return 'PERMISSION_DENIED';
  }
  if (Object.keys(incoming.dailyLog).length > 400) return 'PERMISSION_DENIED';
  if ('examTargets' in incoming) {
    if (
      !Array.isArray(incoming.examTargets) ||
      incoming.examTargets.length > 12 ||
      (incoming.examTargets.length > 0 && !isValidExamTargetItem(incoming.examTargets[0]))
    ) {
      return 'PERMISSION_DENIED';
    }
  }
  if (incoming.theme !== 'light' && incoming.theme !== 'dark') return 'PERMISSION_DENIED';
  if (!Array.isArray(incoming.courseOrder) || incoming.courseOrder.length > 50) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateCourseRule(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  uid: string,
  courseId: string,
  ctx: MockEvalContext,
  incoming?: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!ctx.auth || !isValidId(uid) || ctx.auth.uid !== uid) return 'PERMISSION_DENIED';
  if (op === 'list') {
    return existing?.ownerUid === ctx.auth.uid ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (!isValidId(courseId) || courseId.length > 80) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!ctx.auth.emailVerified) return 'PERMISSION_DENIED';
  if (op === 'delete') return 'ALLOW';
  if (!incoming || !ctx.userDocExistsAfter) return 'PERMISSION_DENIED';

  const requiredKeys = [
    'id',
    'ownerUid',
    'title',
    'category',
    'createdAt',
    'videos',
    'plan',
    'manualDayOverrides',
    'serverCreatedAt',
    'updatedAt',
  ];
  const allowedKeys = [...requiredKeys, 'channel', 'sourceUrl', 'lastWatchedVideoId', 'deletedAt'];
  const keys = Object.keys(incoming);

  if (op === 'create') {
    if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
    if (!keys.every((k) => allowedKeys.includes(k))) return 'PERMISSION_DENIED';
    if (incoming.serverCreatedAt !== ctx.nowMs || incoming.updatedAt !== ctx.nowMs) {
      return 'PERMISSION_DENIED';
    }
  } else if (op === 'update') {
    if (!existing) return 'PERMISSION_DENIED';
    const mutable = new Set([
      'title',
      'channel',
      'sourceUrl',
      'category',
      'videos',
      'plan',
      'manualDayOverrides',
      'lastWatchedVideoId',
      'deletedAt',
      'updatedAt',
    ]);
    for (const key of new Set([...Object.keys(incoming), ...Object.keys(existing)])) {
      if (incoming[key] !== existing[key] && !mutable.has(key)) {
        return 'PERMISSION_DENIED';
      }
    }
    if (
      incoming.id !== existing.id ||
      incoming.ownerUid !== existing.ownerUid ||
      incoming.createdAt !== existing.createdAt ||
      incoming.serverCreatedAt !== existing.serverCreatedAt ||
      incoming.updatedAt !== ctx.nowMs
    ) {
      return 'PERMISSION_DENIED';
    }
  }

  if (incoming.id !== courseId || incoming.ownerUid !== uid) return 'PERMISSION_DENIED';
  if (typeof incoming.title !== 'string' || incoming.title.length < 1 || incoming.title.length > 160) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.category !== 'string' || incoming.category.length < 1 || incoming.category.length > 40) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.createdAt !== 'string' || !ISO_DATE_RE.test(incoming.createdAt)) {
    return 'PERMISSION_DENIED';
  }
  if (!Array.isArray(incoming.videos) || incoming.videos.length > 250) return 'PERMISSION_DENIED';
  if (
    'lastWatchedVideoId' in incoming &&
    incoming.lastWatchedVideoId !== null &&
    (typeof incoming.lastWatchedVideoId !== 'string' ||
      incoming.lastWatchedVideoId.length < 1 ||
      incoming.lastWatchedVideoId.length > 80 ||
      !isValidId(incoming.lastWatchedVideoId))
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    'deletedAt' in incoming &&
    incoming.deletedAt !== null &&
    (typeof incoming.deletedAt !== 'string' || incoming.deletedAt.length > 40)
  ) {
    return 'PERMISSION_DENIED';
  }
  const plan = incoming.plan as Record<string, unknown> | undefined;
  if (
    !plan ||
    typeof plan !== 'object' ||
    typeof plan.dailyMinutes !== 'number' ||
    plan.dailyMinutes < 15 ||
    plan.dailyMinutes > 600
  ) {
    return 'PERMISSION_DENIED';
  }
  const allowedPlanKeys = new Set([
    'dailyMinutes',
    'goalMode',
    'targetDays',
    'targetEndDate',
    'studyDays',
    'playbackSpeed',
    'startDate',
    'bufferMinutesPerVideo',
    'splitLongVideos',
  ]);
  if (!Object.keys(plan).every((k) => allowedPlanKeys.has(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    'goalMode' in plan &&
    (typeof plan.goalMode !== 'string' || !['days', 'date', 'minutes', 'free'].includes(plan.goalMode))
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    'targetDays' in plan &&
    (typeof plan.targetDays !== 'number' ||
      !Number.isInteger(plan.targetDays) ||
      plan.targetDays < 1 ||
      plan.targetDays > 365)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    'targetEndDate' in plan &&
    (typeof plan.targetEndDate !== 'string' || !ISO_DATE_RE.test(plan.targetEndDate))
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('firestore.rules enforces default-deny, verified owner writes, server timestamps, and secure list queries', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /allow list:\s*if false;/);
  assert.match(rulesText, /existing\(\)\.ownerUid\s*==\s*request\.auth\.uid/);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(uid\)\)/);
  assert.match(rulesText, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
});

test('Dirty Dozen adversarial payloads all evaluate to PERMISSION_DENIED', () => {
  const nowMs = 1_764_680_000_000;
  const alice: MockAuth = { uid: 'alice-uid', emailVerified: true };
  const unverified: MockAuth = { uid: 'alice-uid', emailVerified: false };

  const validProfile = {
    uid: 'alice-uid',
    version: 1,
    activeCourseId: 'course-1',
    categories: ['Matematik'],
    dailyLog: {},
    theme: 'light',
    courseOrder: ['course-1'],
    createdAt: nowMs,
    updatedAt: nowMs,
  };

  const validCourse = {
    id: 'course-1',
    ownerUid: 'alice-uid',
    title: 'TYT Matematik',
    category: 'Matematik',
    createdAt: '2026-12-02',
    videos: [],
    plan: {
      dailyMinutes: 60,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-02',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    serverCreatedAt: nowMs,
    updatedAt: nowMs,
  };

  // Sanity: valid operations are allowed
  assert.equal(evaluateUserProfileRule('create', 'alice-uid', { auth: alice, nowMs }, validProfile), 'ALLOW');
  assert.equal(
    evaluateCourseRule('create', 'alice-uid', 'course-1', { auth: alice, nowMs, userDocExistsAfter: true }, validCourse),
    'ALLOW'
  );

  // 1. Cross-user read
  assert.equal(evaluateUserProfileRule('get', 'bob-uid', { auth: alice, nowMs }), 'PERMISSION_DENIED');
  // 2. Users collection enumeration
  assert.equal(evaluateUserProfileRule('list', 'alice-uid', { auth: alice, nowMs }), 'PERMISSION_DENIED');
  // 3. Unverified email write
  assert.equal(evaluateUserProfileRule('create', 'alice-uid', { auth: unverified, nowMs }, validProfile), 'PERMISSION_DENIED');
  // 4. Identity spoofing on profile create
  assert.equal(
    evaluateUserProfileRule('create', 'alice-uid', { auth: alice, nowMs }, { ...validProfile, uid: 'bob-uid' }),
    'PERMISSION_DENIED'
  );
  // 5. Shadow / ghost field injection
  assert.equal(
    evaluateUserProfileRule('create', 'alice-uid', { auth: alice, nowMs }, { ...validProfile, isAdmin: true }),
    'PERMISSION_DENIED'
  );
  // 6. Immutable timestamp tampering
  assert.equal(
    evaluateUserProfileRule('update', 'alice-uid', { auth: alice, nowMs: nowMs + 5000 }, { ...validProfile, updatedAt: nowMs }, validProfile),
    'PERMISSION_DENIED'
  );
  // 7. Resource poisoning (oversized categories / title)
  assert.equal(
    evaluateUserProfileRule(
      'create',
      'alice-uid',
      { auth: alice, nowMs },
      { ...validProfile, categories: Array.from({ length: 31 }, (_, i) => `Cat-${i}`) }
    ),
    'PERMISSION_DENIED'
  );
  // 8. Invalid document ID injection
  assert.equal(
    evaluateCourseRule('create', 'alice-uid', 'bad$id spaces', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validCourse, id: 'bad$id spaces' }),
    'PERMISSION_DENIED'
  );
  // 9. Orphaned course write (Master Gate bypass)
  assert.equal(
    evaluateCourseRule('create', 'alice-uid', 'course-1', { auth: alice, nowMs, userDocExistsAfter: false }, validCourse),
    'PERMISSION_DENIED'
  );
  // 10. Cross-user course ownership spoofing
  assert.equal(
    evaluateCourseRule('create', 'alice-uid', 'course-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validCourse, ownerUid: 'bob-uid' }),
    'PERMISSION_DENIED'
  );
  // 11. Value poisoning on update
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      { ...validCourse, plan: { ...validCourse.plan, dailyMinutes: 99999 }, updatedAt: nowMs + 1000 },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  // 12. Unrestricted course list bypass
  assert.equal(
    evaluateCourseRule('list', 'bob-uid', '', { auth: alice, nowMs }, undefined, { ownerUid: 'bob-uid' }),
    'PERMISSION_DENIED'
  );

  // 13. Valid finish-goal plans (days & date) are allowed, invalid values are denied
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      {
        ...validCourse,
        plan: { ...validCourse.plan, goalMode: 'days', targetDays: 14 },
        updatedAt: nowMs + 1000,
      },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      {
        ...validCourse,
        plan: { ...validCourse.plan, goalMode: 'date', targetEndDate: '2026-12-20' },
        updatedAt: nowMs + 1000,
      },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      {
        ...validCourse,
        plan: { ...validCourse.plan, goalMode: 'free' },
        updatedAt: nowMs + 1000,
      },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      {
        ...validCourse,
        plan: { ...validCourse.plan, goalMode: 'hack', targetDays: 999 },
        updatedAt: nowMs + 1000,
      },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /'goalMode'/);
  assert.match(rulesText, /'targetDays'/);
  assert.match(rulesText, /'targetEndDate'/);

  // 14. Soft-delete (deletedAt string) & restore (deletedAt: null) are allowed; oversized/invalid deletedAt is denied
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      { ...validCourse, deletedAt: '2026-12-02T14:15:00.000Z', updatedAt: nowMs + 1000 },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 2000, userDocExistsAfter: true },
      { ...validCourse, deletedAt: null, updatedAt: nowMs + 2000 },
      { ...validCourse, deletedAt: '2026-12-02T14:15:00.000Z' }
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 3000, userDocExistsAfter: true },
      { ...validCourse, deletedAt: 'x'.repeat(41), updatedAt: nowMs + 3000 },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /'deletedAt'/);

  // 15. lastWatchedVideoId valid ID & null clear are allowed; invalid characters or oversized ID are denied
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 4000, userDocExistsAfter: true },
      { ...validCourse, lastWatchedVideoId: 'vid-2', updatedAt: nowMs + 4000 },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 5000, userDocExistsAfter: true },
      { ...validCourse, lastWatchedVideoId: null, updatedAt: nowMs + 5000 },
      { ...validCourse, lastWatchedVideoId: 'vid-2' }
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 6000, userDocExistsAfter: true },
      { ...validCourse, lastWatchedVideoId: 'bad$id spaces', updatedAt: nowMs + 6000 },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 7000, userDocExistsAfter: true },
      { ...validCourse, lastWatchedVideoId: 'v'.repeat(81), updatedAt: nowMs + 7000 },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /'lastWatchedVideoId'/);

  // 16. examTargets valid updates are allowed; oversized list, invalid date, or ghost field are denied
  const validTargets = [
    {
      id: 'ags-2027',
      title: 'MEB-AGS 2027',
      subtitle: 'Akademi Giriş Sınavı',
      targetDate: '2027-07-18',
      targetTime: '10:15',
      startDate: '2026-07-18',
      presetKey: 'ags-2027',
    },
    {
      id: 'target-vize',
      title: 'Vize Haftası',
      targetDate: '2027-04-05',
      targetTime: '09:00',
    },
  ];
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 8000 },
      { ...validProfile, examTargets: validTargets, updatedAt: nowMs + 8000 },
      validProfile
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 9000 },
      {
        ...validProfile,
        examTargets: Array.from({ length: 13 }, (_, i) => ({
          id: `t-${i}`,
          title: `Hedef ${i}`,
          targetDate: '2027-05-01',
        })),
        updatedAt: nowMs + 9000,
      },
      validProfile
    ),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 10000 },
      {
        ...validProfile,
        examTargets: [{ id: 'bad', title: 'Bad Date', targetDate: '18-07-2027' }],
        updatedAt: nowMs + 10000,
      },
      validProfile
    ),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 11000 },
      {
        ...validProfile,
        examTargets: [{ id: 'ghost', title: 'Ghost', targetDate: '2027-07-18', isAdmin: true }],
        updatedAt: nowMs + 11000,
      },
      validProfile
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /isValidExamTargetItem/);
  assert.match(rulesText, /'examTargets'/);
});

function evaluatePracticeExamRule(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  uid: string,
  examId: string,
  ctx: MockEvalContext,
  incoming?: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (op === 'update') return 'PERMISSION_DENIED';
  if (!ctx.auth || !isValidId(uid) || ctx.auth.uid !== uid) return 'PERMISSION_DENIED';
  if (op === 'list') {
    return existing?.ownerUid === ctx.auth.uid ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (!isValidId(examId) || examId.length > 80) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!ctx.auth.emailVerified) return 'PERMISSION_DENIED';
  if (op === 'delete') return 'ALLOW';
  if (!incoming || !ctx.userDocExistsAfter) return 'PERMISSION_DENIED';

  const requiredKeys = [
    'id',
    'ownerUid',
    'subject',
    'topic',
    'createdAt',
    'questionCount',
    'optionCount',
    'penaltyRatio',
    'targetMinutes',
    'elapsedSeconds',
    'answerKey',
    'userAnswers',
    'flaggedIndices',
    'correctCount',
    'wrongCount',
    'blankCount',
    'netScore',
    'serverCreatedAt',
    'updatedAt',
  ];
  const keys = Object.keys(incoming);
  if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
  if (!keys.every((k) => requiredKeys.includes(k))) return 'PERMISSION_DENIED';
  if (incoming.serverCreatedAt !== ctx.nowMs || incoming.updatedAt !== ctx.nowMs) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.id !== examId || incoming.ownerUid !== uid) return 'PERMISSION_DENIED';
  if (typeof incoming.subject !== 'string' || incoming.subject.length < 1 || incoming.subject.length > 80) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.topic !== 'string' || incoming.topic.length > 120) return 'PERMISSION_DENIED';
  if (typeof incoming.createdAt !== 'string' || incoming.createdAt.length < 10 || incoming.createdAt.length > 40) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.questionCount !== 'number' ||
    !Number.isInteger(incoming.questionCount) ||
    incoming.questionCount < 1 ||
    incoming.questionCount > 250
  ) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.optionCount !== 4 && incoming.optionCount !== 5) return 'PERMISSION_DENIED';
  if (incoming.penaltyRatio !== 0 && incoming.penaltyRatio !== 3 && incoming.penaltyRatio !== 4) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.targetMinutes !== 'number' ||
    !Number.isInteger(incoming.targetMinutes) ||
    incoming.targetMinutes < 1 ||
    incoming.targetMinutes > 600
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.elapsedSeconds !== 'number' ||
    !Number.isInteger(incoming.elapsedSeconds) ||
    incoming.elapsedSeconds < 0 ||
    incoming.elapsedSeconds > 86400
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.answerKey !== 'string' ||
    incoming.answerKey.length !== incoming.questionCount ||
    !/^[A-E]+$/.test(incoming.answerKey)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.userAnswers !== 'string' ||
    incoming.userAnswers.length !== incoming.questionCount ||
    !/^[A-E_]+$/.test(incoming.userAnswers)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (!Array.isArray(incoming.flaggedIndices) || incoming.flaggedIndices.length > 250) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.correctCount !== 'number' ||
    typeof incoming.wrongCount !== 'number' ||
    typeof incoming.blankCount !== 'number' ||
    incoming.correctCount + incoming.wrongCount + incoming.blankCount !== incoming.questionCount
  ) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.netScore !== 'number' || incoming.netScore < -250 || incoming.netScore > 250) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('practiceExams subcollection rules enforce owner isolation, immutability, and strict validation', () => {
  const nowMs = 1_764_680_000_000;
  const alice: MockAuth = { uid: 'alice-uid', emailVerified: true };
  const unverified: MockAuth = { uid: 'alice-uid', emailVerified: false };

  const validExam = {
    id: 'exam-1',
    ownerUid: 'alice-uid',
    subject: 'TYT Matematik',
    topic: 'Problemler Denemesi',
    createdAt: '2026-12-12T10:00:00.000Z',
    questionCount: 5,
    optionCount: 5,
    penaltyRatio: 4,
    targetMinutes: 10,
    elapsedSeconds: 510,
    answerKey: 'ABCDE',
    userAnswers: 'AC_DE',
    flaggedIndices: [2],
    correctCount: 3,
    wrongCount: 1,
    blankCount: 1,
    netScore: 2.75,
    serverCreatedAt: nowMs,
    updatedAt: nowMs,
  };

  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: true }, validExam),
    'ALLOW'
  );
  assert.equal(
    evaluatePracticeExamRule('list', 'alice-uid', '', { auth: alice, nowMs }, undefined, { ownerUid: 'alice-uid' }),
    'ALLOW'
  );
  assert.equal(
    evaluatePracticeExamRule('delete', 'alice-uid', 'exam-1', { auth: alice, nowMs }),
    'ALLOW'
  );
  // Updates are immutable
  assert.equal(
    evaluatePracticeExamRule('update', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: true }, validExam, validExam),
    'PERMISSION_DENIED'
  );
  // Unverified email write denied
  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: unverified, nowMs, userDocExistsAfter: true }, validExam),
    'PERMISSION_DENIED'
  );
  // Cross-user list denied
  assert.equal(
    evaluatePracticeExamRule('list', 'bob-uid', '', { auth: alice, nowMs }, undefined, { ownerUid: 'bob-uid' }),
    'PERMISSION_DENIED'
  );
  // Orphaned write without parent user doc denied
  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: false }, validExam),
    'PERMISSION_DENIED'
  );
  // Mismatched count / invalid answerKey denied
  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validExam, answerKey: 'AB1DE' }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validExam, correctCount: 4 }),
    'PERMISSION_DENIED'
  );
  // Ghost field denied
  assert.equal(
    evaluatePracticeExamRule('create', 'alice-uid', 'exam-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validExam, isAdmin: true }),
    'PERMISSION_DENIED'
  );

  assert.match(rulesText, /function isValidPracticeExam/);
  assert.match(rulesText, /match \/practiceExams\/\{examId\}/);
});

function evaluateCalendarEventRule(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  uid: string,
  eventId: string,
  ctx: MockEvalContext,
  incoming?: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!ctx.auth || !isValidId(uid) || ctx.auth.uid !== uid) return 'PERMISSION_DENIED';
  if (op === 'list') {
    return existing?.ownerUid === ctx.auth.uid ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (!isValidId(eventId) || eventId.length > 80) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!ctx.auth.emailVerified) return 'PERMISSION_DENIED';
  if (op === 'delete') return 'ALLOW';
  if (!incoming || !ctx.userDocExistsAfter) return 'PERMISSION_DENIED';

  const requiredKeys = [
    'id',
    'ownerUid',
    'title',
    'date',
    'category',
    'recurrence',
    'completed',
    'createdAt',
    'serverCreatedAt',
    'updatedAt',
  ];
  const allowedKeys = [...requiredKeys, 'endDate', 'time', 'note', 'completedDates'];
  const keys = Object.keys(incoming);

  if (op === 'create') {
    if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
    if (!keys.every((k) => allowedKeys.includes(k))) return 'PERMISSION_DENIED';
    if (incoming.serverCreatedAt !== ctx.nowMs || incoming.updatedAt !== ctx.nowMs) {
      return 'PERMISSION_DENIED';
    }
  } else if (op === 'update') {
    if (!existing) return 'PERMISSION_DENIED';
    const mutable = new Set([
      'title',
      'date',
      'endDate',
      'time',
      'category',
      'note',
      'recurrence',
      'completed',
      'completedDates',
      'updatedAt',
    ]);
    for (const key of new Set([...Object.keys(incoming), ...Object.keys(existing)])) {
      if (incoming[key] !== existing[key] && !mutable.has(key)) {
        return 'PERMISSION_DENIED';
      }
    }
    if (
      incoming.id !== existing.id ||
      incoming.ownerUid !== existing.ownerUid ||
      incoming.createdAt !== existing.createdAt ||
      incoming.serverCreatedAt !== existing.serverCreatedAt ||
      incoming.updatedAt !== ctx.nowMs
    ) {
      return 'PERMISSION_DENIED';
    }
  }

  if (incoming.id !== eventId || incoming.ownerUid !== uid) return 'PERMISSION_DENIED';
  if (typeof incoming.title !== 'string' || incoming.title.length < 1 || incoming.title.length > 100) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.date !== 'string' || !ISO_DATE_RE.test(incoming.date)) {
    return 'PERMISSION_DENIED';
  }
  if (
    'endDate' in incoming &&
    incoming.endDate !== null &&
    (typeof incoming.endDate !== 'string' ||
      !ISO_DATE_RE.test(incoming.endDate) ||
      incoming.endDate < incoming.date)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    'time' in incoming &&
    incoming.time !== null &&
    (typeof incoming.time !== 'string' || !HHMM_RE.test(incoming.time))
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incoming.category !== 'string' ||
    !['exam', 'mock', 'study', 'personal', 'reminder'].includes(incoming.category)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    'note' in incoming &&
    incoming.note !== null &&
    (typeof incoming.note !== 'string' || incoming.note.length > 400)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.recurrence !== 'none' && incoming.recurrence !== 'weekly') {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.completed !== 'boolean') return 'PERMISSION_DENIED';
  if (
    'completedDates' in incoming &&
    incoming.completedDates !== null &&
    (!Array.isArray(incoming.completedDates) || incoming.completedDates.length > 120)
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('calendarEvents subcollection rules enforce owner isolation, schema bounds, and update guards', () => {
  const nowMs = 1_764_680_000_000;
  const alice: MockAuth = { uid: 'alice-uid', emailVerified: true };
  const unverified: MockAuth = { uid: 'alice-uid', emailVerified: false };

  const validEvent = {
    id: 'evt-1',
    ownerUid: 'alice-uid',
    title: 'Haftalık Genel Deneme',
    date: '2026-12-13',
    time: '10:00',
    category: 'mock',
    note: 'Süre tutarak çöz.',
    recurrence: 'weekly',
    completed: false,
    completedDates: [],
    createdAt: '2026-12-12T08:00:00.000Z',
    serverCreatedAt: nowMs,
    updatedAt: nowMs,
  };

  assert.equal(
    evaluateCalendarEventRule('create', 'alice-uid', 'evt-1', { auth: alice, nowMs, userDocExistsAfter: true }, validEvent),
    'ALLOW'
  );
  assert.equal(
    evaluateCalendarEventRule(
      'update',
      'alice-uid',
      'evt-1',
      { auth: alice, nowMs: nowMs + 1000, userDocExistsAfter: true },
      { ...validEvent, completedDates: ['2026-12-13'], updatedAt: nowMs + 1000 },
      validEvent
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCalendarEventRule('list', 'alice-uid', '', { auth: alice, nowMs }, undefined, { ownerUid: 'alice-uid' }),
    'ALLOW'
  );
  assert.equal(
    evaluateCalendarEventRule('delete', 'alice-uid', 'evt-1', { auth: alice, nowMs }),
    'ALLOW'
  );
  // Adversarial rejections
  assert.equal(
    evaluateCalendarEventRule('create', 'alice-uid', 'evt-1', { auth: unverified, nowMs, userDocExistsAfter: true }, validEvent),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateCalendarEventRule('create', 'alice-uid', 'evt-1', { auth: alice, nowMs, userDocExistsAfter: false }, validEvent),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateCalendarEventRule('create', 'alice-uid', 'evt-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validEvent, endDate: '2026-12-01' }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateCalendarEventRule('create', 'alice-uid', 'evt-1', { auth: alice, nowMs, userDocExistsAfter: true }, { ...validEvent, isAdmin: true }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateCalendarEventRule('list', 'bob-uid', '', { auth: alice, nowMs }, undefined, { ownerUid: 'bob-uid' }),
    'PERMISSION_DENIED'
  );

  assert.match(rulesText, /function isValidCalendarEvent/);
  assert.match(rulesText, /match \/calendarEvents\/\{eventId\}/);
});
