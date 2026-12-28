# VANSPACE Cloud Firestore Security Specification

## 1. Data Invariants
1. Only authenticated users (`request.auth != null`) may read or write any Firestore room data.
   - Primary authentication uses Google Sign-In (`signInWithPopup`) provisioned by AI Studio. Optional Anonymous Auth can be enabled manually in Firebase Console.
2. Top-level room documents (`/rooms/{roomId}`) may NEVER be deleted by client SDKs; deletion of rooms and all subcollections (`members`, `gameState`, `messages`, `signals`) is strictly reserved for the server-side Firebase Cloud Functions Admin SDK (`cleanupInactiveRooms`).
3. A room cannot be created without atomically creating its host member document (`/rooms/{roomId}/members/{request.auth.uid}`) in the same transaction/batch (`existsAfter`).
4. A player can only create, update, or delete their own member document (`/rooms/{roomId}/members/{uid}` where `uid == request.auth.uid`), with one atomic exception: an outgoing host leaving the room may set `isHost: true` on the selected surviving member in the same transaction that transfers `room.hostUid` and deletes the outgoing host's member document.
5. `hostUid` cannot be arbitrarily hijacked; it can only change when the current host atomically transfers ownership to an existing surviving member while leaving.
6. All timestamps (`createdAt`, `updatedAt`, `joinedAt`, `lastActiveAt`, `timestamp`) must equal `request.time` (serverTimestamp). Client-forged clocks are rejected.
7. Room listing (`allow list` on `/rooms`) is strictly restricted to `resource.data.visibility == 'public' && resource.data.status == 'active'` so private or deleting rooms cannot be scraped.
8. Every subcollection write verifies parent room existence / active membership via `exists()` / `get()` (`Master Gate`).
9. System-only field `cleanupLockUntil` cannot be created or modified by client SDKs.
10. Joining a room whose `status != 'active'` (e.g., `empty_pending_cleanup` or `deleting`) is strictly rejected to prevent join/cleanup races.

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated room create/read**: `auth = null`, `get /rooms/RAINY1` -> DENIED.
2. **Host hijacking on room update**: Guest sends `update /rooms/RAINY1 { hostUid: attackerUid, updatedAt: serverTimestamp }` -> DENIED.
3. **Client room deletion**: Host sends `delete /rooms/RAINY1` -> DENIED (`allow delete: if false`).
4. **Shadow/Ghost field injection on room create**: `{ ..., isAdmin: true, verified: true }` -> DENIED (`hasOnly` check).
5. **Client-forged heartbeat timestamp**: Member updates `{ lastActiveAt: "2099-01-01T00:00:00Z" }` -> DENIED (`lastActiveAt == request.time`).
6. **Deleting another member**: Guest sends `delete /rooms/RAINY1/members/otherUid` -> DENIED (`memberId == request.auth.uid`).
7. **Self-promoting to host**: Guest updates `/rooms/RAINY1/members/guestUid { isHost: true, lastActiveAt: request.time }` -> DENIED (`incoming().isHost == existing().isHost`).
8. **Private room scraping via list**: Query `rooms` without `visibility == 'public'` -> DENIED (`resource.data.visibility == 'public' && resource.data.status == 'active'`).
9. **Joining a deleting/locked/full room**: Guest increments `playerCount` while `room.status == 'deleting'` or `room.isLocked == true` or `playerCount >= maxPlayers` -> DENIED.
10. **ID poisoning**: Creating room/member with 300-char or invalid ID `../admin` -> DENIED (`isValidId`).
11. **GameState unauthorized write by non-member**: Non-member writes `/rooms/RAINY1/gameState/tv` -> DENIED (`isRoomMember`).
12. **Chat sender spoofing / oversized text**: Member creates message with `senderId: otherUid` or 1000-char `text` -> DENIED (`senderId == request.auth.uid` and `size() <= 400`).

## 3. Verification Note
- Rules static analysis is verified with ESLint (`@firebase/eslint-plugin-security-rules`).
- Pure client-side validation, state transitions, heartbeat policy, host selection, and race-condition guards are verified with Node unit tests (`src/shared/firestoreRulesLogic.test.ts` and `src/shared/roomPresence.test.ts`).
- Live Firebase Emulator tests require `firebase-tools` + Java emulator runtime if executed locally.
