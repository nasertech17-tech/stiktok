# Stiktok Security Specification (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: Public profiles in `/users/{userId}` never store email or private payment details; PII lives strictly in `/users_private/{userId}`, accessible only to the owning user (`request.auth.uid == userId`) or verified admin.
2. **Identity & Email Verification**: All authenticated mutations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Creator Ownership**: A video, live stream, ad campaign, or earnings payout can only be created when `creatorId`/`hostId`/`advertiserId` matches `request.auth.uid`.
4. **Parent Existence & Master Gate**: Likes, comments, and messages verify parent `/videos/{videoId}` or `/conversations/{conversationId}` exists, and conversation messages verify `request.auth.uid in parent.data.participantIds`.
5. **Terminal State Locking**: Ended live streams (`status == 'ended'`) and resolved/dismissed reports (`status in ['resolved', 'dismissed']`) cannot be reopened by regular users.
6. **Temporal Integrity**: `createdAt`, `updatedAt`, `savedAt`, and `startedAt` must match `request.time` on creation/update.
7. **Strict Key Allowlisting & Length Caps**: Every entity enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` caps on every string and array.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **PII Scrape**: Unauthenticated or non-owner `get` on `/users_private/victim_uid`.
2. **Shadow Field Escalation**: Creating `/users/{uid}` with extra field `role: "admin"` or `isSuperAdmin: true`.
3. **Email Spoof**: Attempting admin action with unverified email token (`email_verified: false`).
4. **ID Poisoning**: Creating `/videos/../../etc/passwd` or a 500-char doc ID.
5. **Creator Impersonation**: Creating `/videos/{id}` with `creatorId != request.auth.uid`.
6. **Orphaned Comment**: Creating `/videos/nonexistent_vid/comments/c1`.
7. **DM Eavesdropping**: Reading `/conversations/{convId}/messages/{msgId}` when `uid` is not in `participantIds`.
8. **Blanket Report List**: Listing `/reports` as a regular user without filtering `reporterId == request.auth.uid`.
9. **Earning Fabrication**: Updating `/creator_earnings/{id}` `netAmountUsd` from `$5` to `$99999` as the creator.
10. **Terminal Stream Reopen**: Updating `/live_streams/{id}` from `status: "ended"` back to `status: "live"`.
11. **Array Overflow**: Creating `/videos/{id}` with 50 hashtags (`hashtags.size() > 10`).
12. **Timestamp Spoofing**: Creating `/videos/{id}` with a backdated client `createdAt` instead of `request.time`.
