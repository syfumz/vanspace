export type MemberPresenceStatus = 'active' | 'away' | 'inactive';
export type RoomLifecycleStatus = 'active' | 'empty_pending_cleanup' | 'deleting';

/**
 * Configurable presence & inactivity thresholds shared between client heartbeat
 * and server-side Cloud Functions cleanup logic.
 */
export interface PresenceConfig {
  /** Interval between normal client heartbeats while tab is active (default 45s to stay economical). */
  heartbeatIntervalMs: number;
  /** Minimum delay before sending a resume/reconnect heartbeat after visibilitychange or online event. */
  minHeartbeatGapMs: number;
  /** Grace period after lastActiveAt before a member is treated as 'away' (handles temporary network drops). */
  awayGraceMs: number;
  /** Hard inactivity threshold after which Cloud Functions removes the member and transfers host/deletes room. */
  inactivityExpiryMs: number;
  /** Lock TTL held by scheduled cleanup to avoid races with concurrent joins. */
  cleanupLockMs: number;
  /** Minimum interval between Firestore pose/position updates (never send per-frame). */
  poseWriteThrottleMs: number;
  /** Minimum interval between Firestore window-wipe updates. */
  windowWriteThrottleMs: number;
}

export const DEFAULT_PRESENCE_CONFIG: PresenceConfig = {
  heartbeatIntervalMs: 45_000,
  minHeartbeatGapMs: 8_000,
  awayGraceMs: 2 * 60_000,
  inactivityExpiryMs: 5 * 60_000,
  cleanupLockMs: 60_000,
  poseWriteThrottleMs: 1_200,
  windowWriteThrottleMs: 900,
};

export interface PresenceMemberCandidate {
  uid: string;
  joinedAtMs: number;
  lastActiveAtMs: number;
  isHost: boolean;
  status: MemberPresenceStatus;
}

export function classifyMemberPresence(
  lastActiveAtMs: number,
  nowMs: number,
  cfg: PresenceConfig = DEFAULT_PRESENCE_CONFIG,
): MemberPresenceStatus {
  const age = Math.max(0, nowMs - lastActiveAtMs);
  if (age >= cfg.inactivityExpiryMs) return 'inactive';
  if (age >= cfg.awayGraceMs) return 'away';
  return 'active';
}

export function shouldSendHeartbeat(
  isInRoom: boolean,
  isOnline: boolean,
  lastSentAtMs: number,
  nowMs: number,
  forceResume = false,
  cfg: PresenceConfig = DEFAULT_PRESENCE_CONFIG,
): boolean {
  if (!isInRoom || !isOnline) return false;
  const elapsed = nowMs - lastSentAtMs;
  if (forceResume) return elapsed >= cfg.minHeartbeatGapMs;
  return elapsed >= cfg.heartbeatIntervalMs;
}

/**
 * Picks the next host deterministically: prefers 'active' members over 'away',
 * breaking ties by earliest joinedAtMs (longest-staying member), then lexicographic uid.
 */
export function pickNextHost(
  members: PresenceMemberCandidate[],
  excludeUid?: string,
): PresenceMemberCandidate | null {
  const eligible = members.filter((m) => m.uid !== excludeUid && m.status !== 'inactive');
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const rankA = a.status === 'active' ? 0 : 1;
    const rankB = b.status === 'active' ? 0 : 1;
    if (rankA !== rankB) return rankA - rankB;
    if (a.joinedAtMs !== b.joinedAtMs) return a.joinedAtMs - b.joinedAtMs;
    return a.uid.localeCompare(b.uid);
  });
  return eligible[0];
}

export interface RoomJoinCheckInput {
  exists: boolean;
  status: RoomLifecycleStatus | string;
  isLocked: boolean;
  playerCount: number;
  maxPlayers: number;
  alreadyMember: boolean;
}

export type RoomJoinCheckResult =
  | { ok: true; incrementCount: boolean }
  | { ok: false; code: 'NOT_FOUND' | 'ROOM_DELETING' | 'ROOM_LOCKED' | 'ROOM_FULL'; message: string };

export function evaluateRoomJoin(input: RoomJoinCheckInput): RoomJoinCheckResult {
  if (!input.exists) {
    return { ok: false, code: 'NOT_FOUND', message: 'Room tidak ditemukan atau sudah dihapus.' };
  }
  if (input.status !== 'active') {
    return { ok: false, code: 'ROOM_DELETING', message: 'Room sedang dibersihkan atau sudah tidak aktif.' };
  }
  if (input.alreadyMember) {
    return { ok: true, incrementCount: false };
  }
  if (input.isLocked) {
    return { ok: false, code: 'ROOM_LOCKED', message: 'Room sedang dikunci oleh host.' };
  }
  if (input.playerCount >= input.maxPlayers) {
    return { ok: false, code: 'ROOM_FULL', message: `Room sudah penuh (${input.playerCount}/${input.maxPlayers}).` };
  }
  return { ok: true, incrementCount: true };
}

export interface RoomLeavePlan {
  nextPlayerCount: number;
  nextStatus: RoomLifecycleStatus;
  newHostUid: string | null;
  shouldTransferHost: boolean;
  shouldMarkForDeletion: boolean;
}

/**
 * Pure transaction planner for leaveRoom / host transfer / last-player room cleanup.
 */
export function planRoomLeave(
  currentHostUid: string,
  leavingUid: string,
  members: PresenceMemberCandidate[],
  nowMs: number,
  cfg: PresenceConfig = DEFAULT_PRESENCE_CONFIG,
): RoomLeavePlan {
  const remaining = members
    .filter((m) => m.uid !== leavingUid)
    .map((m) => ({
      ...m,
      status: m.status === 'inactive' ? 'inactive' : classifyMemberPresence(m.lastActiveAtMs, nowMs, cfg),
    }));
  const surviving = remaining.filter((m) => m.status !== 'inactive');

  if (remaining.length === 0 || surviving.length === 0) {
    return {
      nextPlayerCount: 0,
      nextStatus: 'empty_pending_cleanup',
      newHostUid: null,
      shouldTransferHost: false,
      shouldMarkForDeletion: true,
    };
  }

  const nextPlayerCount = remaining.length;
  if (currentHostUid === leavingUid) {
    const successor = pickNextHost(surviving);
    return {
      nextPlayerCount,
      nextStatus: 'active',
      newHostUid: successor?.uid ?? surviving[0].uid,
      shouldTransferHost: true,
      shouldMarkForDeletion: false,
    };
  }

  return {
    nextPlayerCount,
    nextStatus: 'active',
    newHostUid: null,
    shouldTransferHost: false,
    shouldMarkForDeletion: false,
  };
}

/**
 * Safe room lifecycle check used by scheduled Cloud Functions cleanup before deleting.
 * Aborts deletion if a new active member joined while cleanup was preparing.
 */
export function canCleanupDeleteRoom(
  members: PresenceMemberCandidate[],
  nowMs: number,
  cfg: PresenceConfig = DEFAULT_PRESENCE_CONFIG,
): { activeMembers: PresenceMemberCandidate[]; staleMembers: PresenceMemberCandidate[]; canDeleteRoom: boolean } {
  const activeMembers: PresenceMemberCandidate[] = [];
  const staleMembers: PresenceMemberCandidate[] = [];
  for (const m of members) {
    const effective = classifyMemberPresence(m.lastActiveAtMs, nowMs, cfg);
    if (effective === 'inactive') {
      staleMembers.push({ ...m, status: 'inactive' });
    } else {
      activeMembers.push({ ...m, status: effective });
    }
  }
  return {
    activeMembers,
    staleMembers,
    canDeleteRoom: activeMembers.length === 0,
  };
}
