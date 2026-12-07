# Hamy Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable strictly by `request.auth.uid == userId`. No `list` queries are permitted on `/users`.
2. **Public Profile Ownership**: `/publicProfiles/{userId}` contains zero PII and can only be created or updated by `request.auth.uid == userId` with verified email.
3. **Chat Membership Gate**: `/chats/{chatId}` can only be read, listed, or updated when `request.auth.uid in participantIds` (`participantIds.size() == 2`).
4. **Message Master Gate**: `/chats/{chatId}/messages/{messageId}` checks the parent `/chats/{chatId}` document so only verified participants can read or send messages, and `senderId` must equal `request.auth.uid`.
5. **Ephemeral Snap Integrity**: A recipient can mark `isOpened: true` or toggle `isSaved`, while `senderId`, `kind`, `mediaUrl`, `text`, and `createdAt` remain immutable.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must match `request.time`.

## 2. Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-user PII Read**: User B attempts `get(/users/userA)` -> DENIED.
2. **Unverified User Write**: Signed-in user with `email_verified: false` creates `/publicProfiles/userA` -> DENIED.
3. **Shadow Field Injection**: User A creates `/publicProfiles/userA` with extra `{ isAdmin: true }` -> DENIED.
4. **UID Spoofing in Profile**: User A creates `/publicProfiles/userB` with `{ uid: "userA" }` -> DENIED.
5. **Oversized ID Poisoning**: Creating `/chats/<200-char-id>` -> DENIED by `isValidId()`.
6. **Non-Participant Chat Snooping**: User C attempts `get(/chats/userA_userB)` -> DENIED.
7. **Unbounded Participant Array**: Creating `/chats/c1` with 3 participants -> DENIED.
8. **Message Sender Spoofing**: User A sends message in `/chats/userA_userB/messages/m1` with `senderId: "userB"` -> DENIED.
9. **Immutable Message Content Tampering**: User B updates `text` or `mediaUrl` on User A's message -> DENIED.
10. **Client Timestamp Forgery**: Creating a story with `createdAt` set to a past timestamp instead of `request.time` -> DENIED.
11. **Story Author Hijack**: User B updates `caption` or deletes `/stories/storyByA` -> DENIED.
12. **Blanket Query Scraping on Chats**: User C lists `/chats` without `participantIds` containing User C -> DENIED.
