import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-vanspace-0e6b87ea-cb73-4e7c-86f7-656c4bd55583';

// Configurable inactivity & grace thresholds (must stay aligned with src/shared/roomPresence.ts)
const AWAY_GRACE_MS = Number(process.env.VANSPACE_AWAY_GRACE_MS || 2 * 60_000);
const INACTIVITY_EXPIRY_MS = Number(process.env.VANSPACE_INACTIVITY_EXPIRY_MS || 5 * 60_000);
const CLEANUP_LOCK_MS = Number(process.env.VANSPACE_CLEANUP_LOCK_MS || 60_000);
const MAX_ROOMS_PER_RUN = Number(process.env.VANSPACE_MAX_ROOMS_PER_RUN || 100);

const SUBCOLLECTIONS = ['members', 'gameState', 'messages', 'signals'] as const;

initializeApp();
const db = DATABASE_ID === '(default)' ? getFirestore() : getFirestore(DATABASE_ID);

interface MemberSnapshotRow {
  ref: DocumentReference;
  uid: string;
  joinedAtMs: number;
  lastActiveAtMs: number;
  isHost: boolean;
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  return 0;
}

/**
 * Deletes every document inside a room subcollection in safe batches (Firestore does NOT
 * automatically delete subcollections when deleting a parent document).
 */
async function deleteSubcollection(roomRef: DocumentReference, subName: string): Promise<number> {
  let deleted = 0;
  while (true) {
    const snap = await roomRef.collection(subName).limit(200).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
    if (snap.size < 200) break;
  }
  return deleted;
}

/**
 * Recursively removes a room and all of its subcollections (members, gameState, messages, signals).
 */
async function deleteRoomCompletely(roomRef: DocumentReference): Promise<void> {
  for (const sub of SUBCOLLECTIONS) {
    await deleteSubcollection(roomRef, sub);
  }
  await roomRef.delete();
}

/**
 * Picks the next host deterministically (prefers active members over away, then oldest joinedAt).
 */
function pickSuccessor(surviving: MemberSnapshotRow[], nowMs: number): MemberSnapshotRow {
  const sorted = [...surviving].sort((a, b) => {
    const aAway = nowMs - a.lastActiveAtMs >= AWAY_GRACE_MS ? 1 : 0;
    const bAway = nowMs - b.lastActiveAtMs >= AWAY_GRACE_MS ? 1 : 0;
    if (aAway !== bAway) return aAway - bAway;
    if (a.joinedAtMs !== b.joinedAtMs) return a.joinedAtMs - b.joinedAtMs;
    return a.uid.localeCompare(b.uid);
  });
  return sorted[0];
}

/**
 * Scheduled server-side cleanup running every 5 minutes.
 * Safely uses Firestore transactions + cleanupLockUntil so a player joining concurrently
 * is NEVER caught inside a room deletion race.
 */
export const cleanupInactiveRooms = onSchedule(
  {
    schedule: 'every 5 minutes',
    region: 'asia-northeast1',
    timeoutSeconds: 120,
    maxInstances: 1,
  },
  async () => {
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const lockUntilTs = Timestamp.fromMillis(nowMs + CLEANUP_LOCK_MS);

    const roomsSnap = await db.collection('rooms').limit(MAX_ROOMS_PER_RUN).get();
    if (roomsSnap.empty) {
      logger.info('cleanupInactiveRooms: no rooms found.');
      return;
    }

    let removedMembersCount = 0;
    let transferredHostsCount = 0;
    let deletedRoomsCount = 0;

    for (const roomDoc of roomsSnap.docs) {
      const roomRef = roomDoc.ref;
      let shouldDeleteRoom = false;

      try {
        await db.runTransaction(async (tx) => {
          const freshRoom = await tx.get(roomRef);
          if (!freshRoom.exists) return;

          const roomData = freshRoom.data() ?? {};
          const existingLockMs = toMs(roomData.cleanupLockUntil);
          if (existingLockMs > nowMs) {
            return; // Another cleanup worker holds a valid lock
          }

          // Already flagged 'deleting' on a prior interrupted run -> continue recursive delete
          if (roomData.status === 'deleting') {
            shouldDeleteRoom = true;
            tx.update(roomRef, { cleanupLockUntil: lockUntilTs });
            return;
          }

          const membersSnap = await tx.get(roomRef.collection('members'));
          const allMembers: MemberSnapshotRow[] = membersSnap.docs.map((d) => {
            const m = d.data();
            return {
              ref: d.ref,
              uid: String(m.uid || d.id),
              joinedAtMs: toMs(m.joinedAt),
              lastActiveAtMs: toMs(m.lastActiveAt),
              isHost: Boolean(m.isHost),
            };
          });

          const staleMembers = allMembers.filter((m) => nowMs - m.lastActiveAtMs >= INACTIVITY_EXPIRY_MS);
          const surviving = allMembers.filter((m) => nowMs - m.lastActiveAtMs < INACTIVITY_EXPIRY_MS);

          // If a member joined right before this transaction, surviving.length > 0 -> DO NOT DELETE!
          if (surviving.length === 0) {
            // Re-mark deleting atomically so client join rules immediately reject new joins
            tx.update(roomRef, {
              status: 'deleting',
              playerCount: 0,
              cleanupLockUntil: lockUntilTs,
              updatedAt: nowTs,
            });
            staleMembers.forEach((m) => {
              tx.delete(m.ref);
              removedMembersCount += 1;
            });
            shouldDeleteRoom = true;
            return;
          }

          // Remove stale/inactive members and gently flag away members
          staleMembers.forEach((m) => {
            tx.delete(m.ref);
            removedMembersCount += 1;
          });

          surviving.forEach((m) => {
            const shouldBeAway = nowMs - m.lastActiveAtMs >= AWAY_GRACE_MS;
            if (shouldBeAway) {
              tx.update(m.ref, { status: 'away' });
            }
          });

          // Transfer host cleanly if current host expired or disappeared
          const currentHostUid = String(roomData.hostUid || '');
          const hostStillHere = surviving.some((m) => m.uid === currentHostUid);
          if (!hostStillHere) {
            const successor = pickSuccessor(surviving, nowMs);
            tx.update(successor.ref, { isHost: true });
            tx.update(roomRef, {
              hostUid: successor.uid,
              playerCount: surviving.length,
              status: 'active',
              updatedAt: nowTs,
              cleanupLockUntil: lockUntilTs,
            });
            transferredHostsCount += 1;
          } else if (staleMembers.length > 0 || roomData.playerCount !== surviving.length) {
            tx.update(roomRef, {
              playerCount: surviving.length,
              status: 'active',
              updatedAt: nowTs,
              cleanupLockUntil: lockUntilTs,
            });
          }
        });

        if (shouldDeleteRoom) {
          await deleteRoomCompletely(roomRef);
          deletedRoomsCount += 1;
          logger.info(`cleanupInactiveRooms: deleted empty room ${roomDoc.id} and all subcollections.`);
        }
      } catch (err) {
        logger.error(`cleanupInactiveRooms: failed processing room ${roomDoc.id}`, err);
      }
    }

    logger.info('cleanupInactiveRooms summary', {
      scannedRooms: roomsSnap.size,
      removedMembersCount,
      transferredHostsCount,
      deletedRoomsCount,
    });
  },
);
