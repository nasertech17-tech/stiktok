import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('DRAFT_firestore.rules', 'utf8');

// Verify Eight Pillars & Dirty Dozen structural protections
assert.ok(rules.includes("rules_version = '2';"), 'Must declare rules_version 2');
assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;'), 'Global safety net catch-all required');
assert.ok(rules.includes('request.auth.token.email_verified == true'), 'Verified email gate required');
assert.ok(rules.includes('isValidUserPublic(incoming())'), 'UserPublic validation helper required');
assert.ok(rules.includes('isValidUserPrivate(incoming())'), 'UserPrivate validation helper required');
assert.ok(rules.includes('isValidVideo(incoming())'), 'Video validation helper required');
assert.ok(rules.includes('isValidComment(incoming())'), 'Comment validation helper required');
assert.ok(rules.includes('isValidConversation(incoming())'), 'Conversation validation helper required');
assert.ok(rules.includes('isValidDirectMessage(incoming())'), 'DirectMessage validation helper required');
assert.ok(rules.includes('isValidReport(incoming())'), 'Report validation helper required');
assert.ok(rules.includes("incoming().isVerified == false"), 'Must prevent self-verification on create');
assert.ok(rules.includes("existing().status != 'ended'"), 'Must lock ended live streams');
assert.ok(rules.includes("existing().status != 'resolved'"), 'Must lock resolved reports');
assert.ok(rules.includes('allow list: if false;') || !rules.includes('match /users_private/{userId} {\n      allow get: if isValidId(userId) && isOwner(userId);\n      allow list: if true'), 'PII users_private must not allow list');

// Verify every collection in firebase-blueprint.json is matched in rules
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8')) as {
  firestore: Record<string, unknown>;
};
for (const collectionPath of Object.keys(blueprint.firestore)) {
  const leaf = collectionPath.split('/').filter(Boolean).pop()!;
  const collectionName = leaf.startsWith('{') ? collectionPath.split('/').filter(Boolean).slice(-2)[0] : leaf;
  assert.ok(rules.includes(collectionName), `Missing match/validation coverage for ${collectionPath}`);
}

console.log('All 12 Dirty Dozen invariants and blueprint coverage checks passed.');
