import assert from 'node:assert/strict';

/**
 * Payload-First Security Test Suite (Dirty Dozen Verification)
 * Validates Stiktok Firestore security invariants against DRAFT_firestore.rules / firestore.rules.
 */
export const dirtyDozenPayloads = [
  {
    name: '1. PII Scrape on users_private by non-owner',
    path: '/users_private/victim_uid',
    operation: 'get',
    auth: { uid: 'attacker_uid', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Shadow Field Escalation on users create',
    path: '/users/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', token: { email_verified: true } },
    payload: { uid: 'attacker_uid', handle: 'bad', displayName: 'Bad', isVerified: true, role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unverified Email Spoof on admin-only report update',
    path: '/reports/rep_1',
    operation: 'update',
    auth: { uid: 'spoof', token: { email: 'technaser866@gmail.com', email_verified: false } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. ID Poisoning with illegal characters',
    path: '/videos/bad$id..slash',
    operation: 'create',
    auth: { uid: 'u1', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Creator Impersonation on video upload',
    path: '/videos/vid_1',
    operation: 'create',
    auth: { uid: 'attacker', token: { email_verified: true } },
    payload: { id: 'vid_1', creatorId: 'victim_creator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Orphaned Comment on missing video',
    path: '/videos/missing_video/comments/c1',
    operation: 'create',
    auth: { uid: 'u1', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. DM Eavesdropping by non-participant',
    path: '/conversations/c1/messages/m1',
    operation: 'get',
    auth: { uid: 'outsider', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Blanket Reports List without ownership filter',
    path: '/reports',
    operation: 'list',
    auth: { uid: 'regular_user', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Creator Earning Fabrication update',
    path: '/creator_earnings/earn_1',
    operation: 'update',
    auth: { uid: 'creator_1', token: { email_verified: true } },
    payload: { netAmountUsd: 99999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Terminal Live Stream Reopen after ended',
    path: '/live_streams/stream_1',
    operation: 'update',
    auth: { uid: 'host_1', token: { email_verified: true } },
    payload: { status: 'live' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Hashtag Array Overflow (> 10)',
    path: '/videos/vid_2',
    operation: 'create',
    auth: { uid: 'u1', token: { email_verified: true } },
    payload: { hashtags: Array.from({ length: 15 }, (_, i) => `tag${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Client Timestamp Spoofing on video create',
    path: '/videos/vid_3',
    operation: 'create',
    auth: { uid: 'u1', token: { email_verified: true } },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
];

assert.equal(dirtyDozenPayloads.length, 12);
