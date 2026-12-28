import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canCleanupDeleteRoom,
  classifyMemberPresence,
  DEFAULT_PRESENCE_CONFIG,
  evaluateRoomJoin,
  pickNextHost,
  planRoomLeave,
  shouldSendHeartbeat,
  type PresenceMemberCandidate,
} from './roomPresence';

function makeMember(
  uid: string,
  joinedAtMs: number,
  lastActiveAtMs: number,
  opts: { isHost?: boolean; status?: PresenceMemberCandidate['status'] } = {},
): PresenceMemberCandidate {
  return {
    uid,
    joinedAtMs,
    lastActiveAtMs,
    isHost: opts.isHost ?? false,
    status: opts.status ?? 'active',
  };
}

test('classifyMemberPresence respects active, away grace period, and expiry thresholds', () => {
  const now = 1_000_000;
  assert.equal(classifyMemberPresence(now - 30_000, now, DEFAULT_PRESENCE_CONFIG), 'active');
  assert.equal(
    classifyMemberPresence(now - DEFAULT_PRESENCE_CONFIG.awayGraceMs, now, DEFAULT_PRESENCE_CONFIG),
    'away',
  );
  assert.equal(
    classifyMemberPresence(now - DEFAULT_PRESENCE_CONFIG.inactivityExpiryMs, now, DEFAULT_PRESENCE_CONFIG),
    'inactive',
  );
  // Future timestamps (clock skew) are safely treated as active
  assert.equal(classifyMemberPresence(now + 10_000, now, DEFAULT_PRESENCE_CONFIG), 'active');
});

test('shouldSendHeartbeat gates on room membership, connectivity, interval, and resume gap', () => {
  const now = 500_000;
  assert.equal(shouldSendHeartbeat(false, true, 0, now), false);
  assert.equal(shouldSendHeartbeat(true, false, 0, now), false);
  assert.equal(
    shouldSendHeartbeat(true, true, now - DEFAULT_PRESENCE_CONFIG.heartbeatIntervalMs + 1_000, now, false),
    false,
  );
  assert.equal(
    shouldSendHeartbeat(true, true, now - DEFAULT_PRESENCE_CONFIG.heartbeatIntervalMs, now, false),
    true,
  );
  // Resume after visibilitychange/online respects minimum gap to avoid write bursts
  assert.equal(
    shouldSendHeartbeat(true, true, now - DEFAULT_PRESENCE_CONFIG.minHeartbeatGapMs + 500, now, true),
    false,
  );
  assert.equal(
    shouldSendHeartbeat(true, true, now - DEFAULT_PRESENCE_CONFIG.minHeartbeatGapMs, now, true),
    true,
  );
});

test('pickNextHost prefers active members, then earliest joinedAt, then uid tiebreaker', () => {
  const host = makeMember('host_a', 100, 1000, { isHost: true, status: 'active' });
  const awayOld = makeMember('away_old', 200, 1000, { status: 'away' });
  const activeEarly = makeMember('active_b', 300, 1000, { status: 'active' });
  const activeTie = makeMember('active_a', 300, 1000, { status: 'active' });
  const inactive = makeMember('dead_z', 50, 1000, { status: 'inactive' });

  const winner = pickNextHost([host, awayOld, activeEarly, activeTie, inactive], 'host_a');
  assert.equal(winner?.uid, 'active_a');

  // Falls back to 'away' surviving member if no one is 'active'
  assert.equal(pickNextHost([host, awayOld, inactive], 'host_a')?.uid, 'away_old');
  // Returns null if only excluded or inactive members remain
  assert.equal(pickNextHost([host, inactive], 'host_a'), null);
});

test('evaluateRoomJoin validates missing, deleting, locked, full, and idempotent rejoin cases', () => {
  assert.equal(
    evaluateRoomJoin({
      exists: false,
      status: 'active',
      isLocked: false,
      playerCount: 0,
      maxPlayers: 5,
      alreadyMember: false,
    }).ok,
    false,
  );

  const deleting = evaluateRoomJoin({
    exists: true,
    status: 'empty_pending_cleanup',
    isLocked: false,
    playerCount: 0,
    maxPlayers: 5,
    alreadyMember: false,
  });
  assert.equal(deleting.ok, false);
  if (!deleting.ok) assert.equal(deleting.code, 'ROOM_DELETING');

  const locked = evaluateRoomJoin({
    exists: true,
    status: 'active',
    isLocked: true,
    playerCount: 1,
    maxPlayers: 5,
    alreadyMember: false,
  });
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.code, 'ROOM_LOCKED');

  const full = evaluateRoomJoin({
    exists: true,
    status: 'active',
    isLocked: false,
    playerCount: 5,
    maxPlayers: 5,
    alreadyMember: false,
  });
  assert.equal(full.ok, false);
  if (!full.ok) assert.equal(full.code, 'ROOM_FULL');

  // Reconnecting existing member can rejoin even if room is full or locked without incrementing count
  const rejoin = evaluateRoomJoin({
    exists: true,
    status: 'active',
    isLocked: true,
    playerCount: 5,
    maxPlayers: 5,
    alreadyMember: true,
  });
  assert.deepEqual(rejoin, { ok: true, incrementCount: false });

  // Normal join increments playerCount
  const fresh = evaluateRoomJoin({
    exists: true,
    status: 'active',
    isLocked: false,
    playerCount: 2,
    maxPlayers: 5,
    alreadyMember: false,
  });
  assert.deepEqual(fresh, { ok: true, incrementCount: true });
});

test('planRoomLeave handles guest leave, host transfer, and last-member cleanup marking', () => {
  const now = 2_000_000;
  const host = makeMember('u_host', 100, now - 10_000, { isHost: true });
  const guest1 = makeMember('u_g1', 200, now - 15_000);
  const guest2 = makeMember('u_g2', 300, now - 5_000);

  // Guest leaves -> host unchanged, room stays active
  const guestLeave = planRoomLeave('u_host', 'u_g2', [host, guest1, guest2], now);
  assert.deepEqual(guestLeave, {
    nextPlayerCount: 2,
    nextStatus: 'active',
    newHostUid: null,
    shouldTransferHost: false,
    shouldMarkForDeletion: false,
  });

  // Host leaves -> longest-staying active guest becomes host
  const hostLeave = planRoomLeave('u_host', 'u_host', [host, guest1, guest2], now);
  assert.deepEqual(hostLeave, {
    nextPlayerCount: 2,
    nextStatus: 'active',
    newHostUid: 'u_g1',
    shouldTransferHost: true,
    shouldMarkForDeletion: false,
  });

  // Last member leaves -> marked empty_pending_cleanup for Cloud Functions deletion
  const lastLeave = planRoomLeave('u_host', 'u_host', [host], now);
  assert.deepEqual(lastLeave, {
    nextPlayerCount: 0,
    nextStatus: 'empty_pending_cleanup',
    newHostUid: null,
    shouldTransferHost: false,
    shouldMarkForDeletion: true,
  });

  // Leaving while only an expired/inactive ghost remains still marks room for deletion
  const staleGhost = makeMember('u_ghost', 50, now - DEFAULT_PRESENCE_CONFIG.inactivityExpiryMs - 1_000);
  const lastActiveLeave = planRoomLeave('u_host', 'u_host', [host, staleGhost], now);
  assert.equal(lastActiveLeave.shouldMarkForDeletion, true);
  assert.equal(lastActiveLeave.nextStatus, 'empty_pending_cleanup');
});

test('canCleanupDeleteRoom aborts deletion if an active member joined during cleanup race', () => {
  const now = 5_000_000;
  const stale = makeMember('u_old', 100, now - DEFAULT_PRESENCE_CONFIG.inactivityExpiryMs - 5_000);
  const freshlyJoined = makeMember('u_new', now - 2_000, now - 1_000);

  const raceResult = canCleanupDeleteRoom([stale, freshlyJoined], now);
  assert.equal(raceResult.canDeleteRoom, false);
  assert.equal(raceResult.staleMembers.length, 1);
  assert.equal(raceResult.activeMembers.length, 1);
  assert.equal(raceResult.activeMembers[0].uid, 'u_new');

  // Empty room or all-stale room is safe to delete
  assert.equal(canCleanupDeleteRoom([], now).canDeleteRoom, true);
  assert.equal(canCleanupDeleteRoom([stale], now).canDeleteRoom, true);
});
