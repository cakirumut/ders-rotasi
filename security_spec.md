# Firestore Security Specification (DersRotası)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{uid}` and `/users/{uid}/courses/{courseId}` belongs exclusively to `uid == request.auth.uid`. No user may read, list, create, update, or delete another user's profile or courses.
2. **Default Deny**: Any path outside `/users/{uid}` and `/users/{uid}/courses/{courseId}` is unconditionally denied (`allow read, write: if false`).
3. **Verified Identity on Writes**: All writes require `request.auth != null && request.auth.uid == uid && request.auth.token.email_verified == true`.
4. **Master Gate Relational Integrity**: A course document under `/users/{uid}/courses/{courseId}` can only be created or updated if `/users/{uid}` exists after the transaction (`existsAfter`), preventing orphaned course documents.
5. **Immutable Identity & Timestamps**: `uid`, `ownerUid`, `id`, `createdAt`, and `serverCreatedAt` cannot change after creation; `createdAt` (user profile) / `serverCreatedAt` (course) must equal `request.time` on create; `updatedAt` must equal `request.time` on every create and update.
6. **Strict Schema, Type, and Size Bounds**: Every key is strictly allowlisted (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update). Every string, array, map, and document ID is bounded to prevent Denial-of-Wallet and 1 MB document exhaustion.
7. **Secure List Queries**: `/users` cannot be listed at all (`allow list: if false`). `/users/{uid}/courses` `allow list` explicitly checks `request.auth.uid == uid && resource.data.ownerUid == request.auth.uid` without `get()`/`exists()` calls.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-User Read (`users/other-uid`)**: Authenticated user `alice` attempts `get` on `users/bob`.
2. **User Collection Enumeration (`list users`)**: Authenticated user `alice` attempts `list` on `users`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create `users/alice`.
4. **Identity Spoofing on Profile Create**: `alice` attempts to create `users/alice` with `{ uid: "bob", ... }`.
5. **Shadow / Ghost Field Injection**: `alice` attempts to create or update `users/alice` with extra field `isAdmin: true`.
6. **Immutable Timestamp Tampering**: `alice` attempts to update `users/alice` modifying `createdAt` or setting `updatedAt` to a client timestamp (`!= request.time`).
7. **Resource Poisoning via Oversized Category/Title**: `alice` sends a `title` of 2,000 characters or `categories` with 31 items.
8. **Invalid Document ID Injection**: `alice` attempts to write to `users/alice/courses/bad$id..with/spaces` or a 200-char courseId.
9. **Orphaned Course Write (Master Gate Bypass)**: `alice` creates `users/alice/courses/c1` when `users/alice` does not exist.
10. **Cross-User Course Ownership Spoofing**: `alice` creates `users/alice/courses/c1` with `ownerUid: "bob"` or mismatched `id: "c2"`.
11. **Value Poisoning on Update**: `alice` updates `theme: 12345` or `plan.dailyMinutes: 99999` or `videos: "not-a-list"`.
12. **Unrestricted Course List Bypass**: `alice` attempts to list `users/bob/courses` or query without matching `ownerUid == request.auth.uid`.
