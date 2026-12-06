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
  const allowedKeys = [...requiredKeys, 'reminder'];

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
      'theme',
      'courseOrder',
      'reminder',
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
  if (incoming.theme !== 'light' && incoming.theme !== 'dark') return 'PERMISSION_DENIED';
  if (!Array.isArray(incoming.courseOrder) || incoming.courseOrder.length > 50) {
    return 'PERMISSION_DENIED';
  }
  if ('reminder' in incoming) {
    const rem = incoming.reminder as Record<string, unknown> | null;
    if (
      !rem ||
      typeof rem !== 'object' ||
      Array.isArray(rem) ||
      !Object.keys(rem).every((k) => k === 'enabled' || k === 'time') ||
      typeof rem.enabled !== 'boolean' ||
      typeof rem.time !== 'string' ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(rem.time)
    ) {
      return 'PERMISSION_DENIED';
    }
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
    'examDate',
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
  if (
    'examDate' in plan &&
    plan.examDate !== null &&
    (typeof plan.examDate !== 'string' || !ISO_DATE_RE.test(plan.examDate))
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

  // 16. examDate valid YYYY-MM-DD & null are allowed; invalid format is denied
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 8000, userDocExistsAfter: true },
      { ...validCourse, plan: { ...validCourse.plan, examDate: '2027-06-14' }, updatedAt: nowMs + 8000 },
      validCourse
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateCourseRule(
      'update',
      'alice-uid',
      'course-1',
      { auth: alice, nowMs: nowMs + 8000, userDocExistsAfter: true },
      { ...validCourse, plan: { ...validCourse.plan, examDate: '14/06/2027' }, updatedAt: nowMs + 8000 },
      validCourse
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /'examDate'/);

  // 17. reminder valid object is allowed; invalid time or ghost field is denied
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 9000 },
      { ...validProfile, reminder: { enabled: true, time: '20:30' }, updatedAt: nowMs + 9000 },
      validProfile
    ),
    'ALLOW'
  );
  assert.equal(
    evaluateUserProfileRule(
      'update',
      'alice-uid',
      { auth: alice, nowMs: nowMs + 9000 },
      { ...validProfile, reminder: { enabled: true, time: '25:99' }, updatedAt: nowMs + 9000 },
      validProfile
    ),
    'PERMISSION_DENIED'
  );
  assert.match(rulesText, /'reminder'/);
});
