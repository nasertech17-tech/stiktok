# Stiktok Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Verification**: Every write requires `request.auth != null && request.auth.token.email_verified == true`. Document IDs match `^[a-zA-Z0-9_\\-]+$` and are bounded to 128 characters.
2. **PII Isolation**: User emails and payment settings reside strictly in `/users_private/{userId}` and are readable/writable only by the owner (`request.auth.uid == userId`).
3. **Self-Role Escalation Prevention**: Users creating `/users/{userId}` must set `isVerified: false`, `followersCount: 0`, `followingCount: 0`, `likesCount: 0`, `videosCount: 0`, and `isDeleted: false`.
4. **Immutable Ownership & Timestamps**: `createdAt == request.time` on create; `createdAt` and owner IDs (`creatorId`, `userId`, `subscriberId`, `advertiserId`, `reporterId`, `hostId`) are immutable on update.
5. **Master Gate & Atomicity**: Video likes, comments, and follows enforce parent existence and valid counter updates; notifications and conversations validate participant/recipient identity; reports prevent non-admins from moderating or reading other users' reports.

## 2. Dirty Dozen Adversarial Payloads
1. **Shadow Verification Escalation (`users`)**: Create `/users/u1` with `isVerified: true` -> DENIED.
2. **Unverified Email (`users`)**: Write with `email_verified: false` -> DENIED.
3. **PII Cross-Read (`users_private`)**: User `u2` reads `/users_private/u1` -> DENIED.
4. **Oversized ID Poisoning (`videos`)**: Create `/videos/${'a'.repeat(200)}` -> DENIED.
5. **Spoofed Video Creator (`videos`)**: User `u2` creates video with `creatorId: 'u1'` -> DENIED.
6. **Unauthorized Video Moderation Edit (`videos`)**: Non-admin user updates `moderationStatus: 'removed'` -> DENIED.
7. **Shadow Field Injection (`videos`)**: Create video with ghost field `featuredBoost: true` -> DENIED.
8. **Fake Timestamp (`comments`)**: Create comment with client `createdAt` instead of `request.time` -> DENIED.
9. **Conversation Participant Injection (`conversations`)**: Create conversation where `participantIds` does not contain `request.auth.uid` -> DENIED.
10. **Unauthorized Message Read (`conversations/{id}/messages`)**: Non-participant reads messages -> DENIED.
11. **Self-Escalating Report Resolution (`reports`)**: Non-admin reporter updates `status: 'resolved'` -> DENIED.
12. **Terminal State Bypass (`live_streams`)**: Host updates live stream after `status == 'ended'` -> DENIED.
