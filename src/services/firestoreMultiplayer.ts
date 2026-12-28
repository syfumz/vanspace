import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CharacterConfig,
  ChatMessage,
  EmoteType,
  LampState,
  PlayerState,
  PublicRoomSummary,
  RadioState,
  RoomSettings,
  RoomState,
  RoomType,
  TableState,
  TimeOfDay,
  TVState,
  WindowState,
} from '../shared/types';
import {
  appendClearedPatch,
  clamp,
  generateRoomCode,
  normalizeRoomCode,
  sanitizeCharacter,
  sanitizeChatText,
  sanitizeNickname,
  SEATS,
} from '../shared/validation';
import {
  DEFAULT_PRESENCE_CONFIG,
  evaluateRoomJoin,
  planRoomLeave,
  type MemberPresenceStatus,
  type PresenceMemberCandidate,
  type RoomLifecycleStatus,
} from '../shared/roomPresence';

export type GameStateKey = 'tv' | 'radio' | 'lamp' | 'window' | 'table';

export interface FirestoreRoomDoc {
  roomId: string;
  roomName: string;
  description: string;
  visibility: RoomType;
  hostUid: string;
  status: RoomLifecycleStatus;
  playerCount: number;
  maxPlayers: number;
  isLocked: boolean;
  timeOfDay: TimeOfDay;
  settings: RoomSettings;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface FirestoreMemberDoc {
  uid: string;
  roomId: string;
  username: string;
  character: CharacterConfig;
  seatIndex: number;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  action: EmoteType;
  isMuted: boolean;
  isSpeaking: boolean;
  isSharingScreen: boolean;
  isHost: boolean;
  status: MemberPresenceStatus;
  lastReaction?: { emoji: string; timestamp: number };
  joinedAt: Timestamp | null;
  lastActiveAt: Timestamp | null;
}

export interface FirestoreSignalDoc {
  id: string;
  roomId: string;
  fromUid: string;
  toUid: string;
  channel: 'voice' | 'screen';
  kind: 'offer' | 'answer' | 'candidate';
  payload: Record<string, unknown>;
  createdAt: number;
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: unknown }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Date.now();
}

function defaultSettings(isLocked = false): RoomSettings {
  return {
    maxPlayers: 5,
    isLocked,
    allowGuestTVControl: true,
    allowGuestScreenShare: true,
    allowGuestRadio: true,
    allowGuestAtmosphere: true,
    allowVoiceChat: true,
  };
}

function defaultTv(controllerId: string): TVState {
  return {
    mode: 'idle',
    youtubeUrl: '',
    videoId: null,
    title: 'Standby — Cozy Rain Channel',
    isPlaying: false,
    currentTime: 0,
    updatedAt: Date.now(),
    volume: 0.7,
    controllerId,
    screenSharerId: null,
    activeMediaId: null,
    activeMediaPage: 1,
  };
}

const DEFAULT_RADIO: RadioState = { isPlaying: false, stationIndex: 0, volume: 0.55 };
const DEFAULT_LAMP: LampState = { isOn: true, intensity: 1.0, warmth: 0.85 };
const DEFAULT_WINDOW: WindowState = {
  fogLevel: 0.48,
  rainIntensity: 0.72,
  curtainOpen: 0.85,
  wipeSeed: 1,
  clearedPatches: [],
};
const DEFAULT_TABLE: TableState = { lanternOn: true, mugSteam: true, bookOpen: true };

function memberDocToPlayer(m: FirestoreMemberDoc): PlayerState {
  const player: PlayerState = {
    id: m.uid,
    nickname: m.username,
    character: sanitizeCharacter(m.character),
    seatIndex: m.seatIndex,
    x: m.x,
    y: m.y,
    z: m.z,
    rotationY: m.rotationY,
    action: m.action,
    isMuted: m.isMuted,
    isSpeaking: m.isSpeaking,
    isSharingScreen: m.isSharingScreen,
    isHost: m.isHost,
    joinedAt: tsToMs(m.joinedAt),
  };
  if (m.lastReaction) {
    player.lastReaction = m.lastReaction;
  }
  return player;
}

export function buildRoomState(
  roomDoc: FirestoreRoomDoc,
  memberDocs: FirestoreMemberDoc[],
  gameStates: Partial<Record<GameStateKey, Record<string, unknown>>>,
): RoomState {
  const tvRaw = gameStates.tv as Partial<TVState> | undefined;
  const radioRaw = gameStates.radio as Partial<RadioState> | undefined;
  const lampRaw = gameStates.lamp as Partial<LampState> | undefined;
  const windowRaw = gameStates.window as Partial<WindowState> | undefined;
  const tableRaw = gameStates.table as Partial<TableState> | undefined;

  const players = memberDocs
    .map(memberDocToPlayer)
    .sort((a, b) => a.joinedAt - b.joinedAt);

  return {
    id: roomDoc.roomId,
    code: roomDoc.roomId,
    name: roomDoc.roomName,
    type: roomDoc.visibility,
    description: roomDoc.description,
    hostId: roomDoc.hostUid,
    createdAt: tsToMs(roomDoc.createdAt),
    timeOfDay: roomDoc.timeOfDay,
    tv: { ...defaultTv(roomDoc.hostUid), ...(tvRaw ?? {}) },
    radio: { ...DEFAULT_RADIO, ...(radioRaw ?? {}) },
    lamp: { ...DEFAULT_LAMP, ...(lampRaw ?? {}) },
    window: {
      ...DEFAULT_WINDOW,
      ...(windowRaw ?? {}),
      clearedPatches: Array.isArray(windowRaw?.clearedPatches) ? windowRaw.clearedPatches : [],
    },
    table: { ...DEFAULT_TABLE, ...(tableRaw ?? {}) },
    settings: { ...defaultSettings(roomDoc.isLocked), ...(roomDoc.settings ?? {}), isLocked: roomDoc.isLocked },
    players,
  };
}

function getAuthenticatedUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Silakan login dengan Google terlebih dahulu untuk menggunakan multiplayer Cloud Firestore.');
  }
  return uid;
}

function cleanRoomName(raw: string): string {
  const trimmed = raw.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40);
  return trimmed || 'VANSPACE Room';
}

function cleanRoomDesc(raw: string): string {
  return raw.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
}

/**
 * Creates a room atomically along with the creator's host member document
 * and modular initial gameState documents (tv, radio, lamp, window, table).
 */
export async function createFirestoreRoom(opts: {
  roomName: string;
  description: string;
  visibility: RoomType;
  timeOfDay: TimeOfDay;
  username: string;
  character: CharacterConfig;
  preferredCode?: string;
}): Promise<{ roomId: string }> {
  const uid = getAuthenticatedUid();
  const roomId = normalizeRoomCode(opts.preferredCode || '') || generateRoomCode(6);
  const safeName = cleanRoomName(opts.roomName);
  const safeDesc = cleanRoomDesc(opts.description);
  const safeUsername = sanitizeNickname(opts.username);
  const safeCharacter = sanitizeCharacter(opts.character);
  const seat = SEATS[1] ?? SEATS[0];
  const settings = defaultSettings(false);

  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(roomRef);
      if (existing.exists()) {
        throw new Error('ROOM_CODE_EXISTS');
      }
      tx.set(roomRef, {
        roomId,
        roomName: safeName,
        description: safeDesc,
        visibility: opts.visibility,
        hostUid: uid,
        status: 'active',
        playerCount: 1,
        maxPlayers: 5,
        isLocked: false,
        timeOfDay: opts.timeOfDay,
        settings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(memberRef, {
        uid,
        roomId,
        username: safeUsername,
        character: safeCharacter,
        seatIndex: seat.index,
        x: seat.x,
        y: seat.y,
        z: seat.z,
        rotationY: seat.rotationY,
        action: 'sit',
        isMuted: true,
        isSpeaking: false,
        isSharingScreen: false,
        isHost: true,
        status: 'active',
        joinedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    });

    // Write initial modular gameState documents after room + host member are committed
    // so Firestore rules checks (isRoomMember / get(roomPath)) see the live records.
    await Promise.all([
      setDoc(doc(db, 'rooms', roomId, 'gameState', 'tv'), {
        roomId,
        stateId: 'tv',
        payload: { ...defaultTv(uid) },
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'rooms', roomId, 'gameState', 'radio'), {
        roomId,
        stateId: 'radio',
        payload: { ...DEFAULT_RADIO },
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'rooms', roomId, 'gameState', 'lamp'), {
        roomId,
        stateId: 'lamp',
        payload: { ...DEFAULT_LAMP },
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'rooms', roomId, 'gameState', 'window'), {
        roomId,
        stateId: 'window',
        payload: { ...DEFAULT_WINDOW },
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'rooms', roomId, 'gameState', 'table'), {
        roomId,
        stateId: 'table',
        payload: { ...DEFAULT_TABLE },
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      }),
    ]);

    return { roomId };
  } catch (error) {
    if (error instanceof Error && error.message === 'ROOM_CODE_EXISTS') {
      throw new Error('Kode room sudah digunakan. Silakan coba lagi.');
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }
}

/**
 * Joins an existing room safely using a Firestore transaction so concurrent joins
 * and scheduled Cloud Functions cleanup can never corrupt playerCount or delete an active room.
 */
export async function joinFirestoreRoom(opts: {
  roomCode: string;
  username: string;
  character: CharacterConfig;
}): Promise<{ ok: true; roomId: string } | { ok: false; code: string; message: string }> {
  const uid = getAuthenticatedUid();
  const roomId = normalizeRoomCode(opts.roomCode);
  if (roomId.length < 4 || roomId.length > 16) {
    return { ok: false, code: 'INVALID_CODE', message: 'Kode room tidak valid (4–16 huruf/angka).' };
  }

  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  const safeUsername = sanitizeNickname(opts.username);
  const safeCharacter = sanitizeCharacter(opts.character);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [roomSnap, memberSnap] = await Promise.all([tx.get(roomRef), tx.get(memberRef)]);
      const roomData = roomSnap.exists() ? (roomSnap.data() as FirestoreRoomDoc) : null;
      const decision = evaluateRoomJoin({
        exists: roomSnap.exists(),
        status: roomData?.status ?? 'deleting',
        isLocked: Boolean(roomData?.isLocked),
        playerCount: roomData?.playerCount ?? 0,
        maxPlayers: roomData?.maxPlayers ?? 5,
        alreadyMember: memberSnap.exists(),
      });
      if (!decision.ok) {
        return decision;
      }

      if (memberSnap.exists()) {
        // Reconnecting member: refresh heartbeat & profile without double-counting playerCount
        tx.update(memberRef, {
          username: safeUsername,
          character: safeCharacter,
          status: 'active',
          lastActiveAt: serverTimestamp(),
        });
        return { ok: true as const, roomId };
      }

      const seatIdx = Math.min(SEATS.length - 1, Math.max(0, roomData!.playerCount));
      const seat = SEATS[seatIdx] ?? SEATS[0];
      tx.set(memberRef, {
        uid,
        roomId,
        username: safeUsername,
        character: safeCharacter,
        seatIndex: seat.index,
        x: seat.x,
        y: seat.y,
        z: seat.z,
        rotationY: seat.rotationY,
        action: 'sit',
        isMuted: true,
        isSpeaking: false,
        isSharingScreen: false,
        isHost: false,
        status: 'active',
        joinedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
      tx.update(roomRef, {
        playerCount: roomData!.playerCount + 1,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      return { ok: true as const, roomId };
    });
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }
}

/**
 * Checks a single room document before joining (read-only).
 */
export async function checkFirestoreRoom(roomCode: string): Promise<{
  exists: boolean;
  isFull: boolean;
  isLocked: boolean;
  status?: RoomLifecycleStatus;
  roomName?: string;
}> {
  const roomId = normalizeRoomCode(roomCode);
  if (!roomId || roomId.length < 4) {
    return { exists: false, isFull: false, isLocked: false };
  }
  const path = `rooms/${roomId}`;
  try {
    const snap = await getDoc(doc(db, 'rooms', roomId));
    if (!snap.exists()) return { exists: false, isFull: false, isLocked: false };
    const data = snap.data() as FirestoreRoomDoc;
    return {
      exists: data.status === 'active',
      isFull: data.playerCount >= data.maxPlayers,
      isLocked: data.isLocked,
      status: data.status,
      roomName: data.roomName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Efficient bounded query for active public rooms.
 */
export async function listPublicFirestoreRooms(): Promise<PublicRoomSummary[]> {
  if (!auth.currentUser) return [];
  const path = 'rooms';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      where('status', '==', 'active'),
      limit(20),
    );
    const snap = await getDocs(q);
    const rows: Array<PublicRoomSummary & { updatedMs: number }> = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as FirestoreRoomDoc;
      rows.push({
        code: d.roomId,
        name: d.roomName,
        description: d.description,
        playerCount: d.playerCount,
        maxPlayers: d.maxPlayers,
        timeOfDay: d.timeOfDay,
        isLocked: d.isLocked,
        updatedMs: tsToMs(d.updatedAt),
      });
    });
    rows.sort((a, b) => b.updatedMs - a.updatedMs);
    return rows.map(({ updatedMs: _omit, ...summary }) => summary);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Atomically leaves a room:
 * - Removes only the caller's member document.
 * - Transfers hostUid + isHost to the longest-staying active surviving member if the host leaves.
 * - Marks status='empty_pending_cleanup' when the last active member leaves (actual room deletion is handled by Cloud Functions).
 */
export async function leaveFirestoreRoom(roomCode: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const roomId = normalizeRoomCode(roomCode);
  if (!roomId) return;

  const roomRef = doc(db, 'rooms', roomId);
  const myMemberRef = doc(db, 'rooms', roomId, 'members', uid);

  // Snapshot candidate members just before entering transaction so we can read/verify inside tx
  let memberIds: string[] = [];
  try {
    const memSnap = await getDocs(
      query(collection(db, 'rooms', roomId, 'members'), where('roomId', '==', roomId), limit(10)),
    );
    memberIds = memSnap.docs.map((d) => d.id);
  } catch {
    memberIds = [uid];
  }

  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return;
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      if (roomData.status === 'deleting') return;

      const mySnap = await tx.get(myMemberRef);
      if (!mySnap.exists()) return;

      const candidates: PresenceMemberCandidate[] = [];
      for (const mId of memberIds) {
        if (mId === uid) continue;
        const cSnap = await tx.get(doc(db, 'rooms', roomId, 'members', mId));
        if (!cSnap.exists()) continue;
        const cData = cSnap.data() as FirestoreMemberDoc;
        candidates.push({
          uid: cData.uid,
          joinedAtMs: tsToMs(cData.joinedAt),
          lastActiveAtMs: tsToMs(cData.lastActiveAt),
          isHost: cData.isHost,
          status: cData.status,
        });
      }

      const plan = planRoomLeave(roomData.hostUid, uid, candidates, Date.now(), DEFAULT_PRESENCE_CONFIG);
      tx.delete(myMemberRef);

      if (plan.shouldMarkForDeletion) {
        tx.update(roomRef, {
          playerCount: 0,
          status: 'empty_pending_cleanup',
          updatedAt: serverTimestamp(),
        });
      } else if (plan.shouldTransferHost && plan.newHostUid) {
        tx.update(doc(db, 'rooms', roomId, 'members', plan.newHostUid), {
          isHost: true,
        });
        tx.update(roomRef, {
          hostUid: plan.newHostUid,
          playerCount: plan.nextPlayerCount,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(roomRef, {
          playerCount: plan.nextPlayerCount,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    console.warn('leaveFirestoreRoom warning:', error instanceof Error ? error.message : String(error));
  }
}

export async function sendMemberHeartbeat(
  roomCode: string,
  status: MemberPresenceStatus = 'active',
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const roomId = normalizeRoomCode(roomCode);
  const path = `rooms/${roomId}/members/${uid}`;
  try {
    await updateDoc(doc(db, path), {
      status,
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // Heartbeat failures during brief offline drops must not kick the player out locally.
  }
}

export async function updateMemberFields(
  roomCode: string,
  patch: Partial<
    Pick<
      FirestoreMemberDoc,
      | 'username'
      | 'character'
      | 'seatIndex'
      | 'x'
      | 'y'
      | 'z'
      | 'rotationY'
      | 'action'
      | 'isMuted'
      | 'isSpeaking'
      | 'isSharingScreen'
      | 'lastReaction'
      | 'status'
    >
  >,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const roomId = normalizeRoomCode(roomCode);
  const path = `rooms/${roomId}/members/${uid}`;
  try {
    await updateDoc(doc(db, path), {
      ...patch,
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function writeRoomGameState(
  roomCode: string,
  stateId: GameStateKey,
  payload: Record<string, unknown>,
): Promise<void> {
  const uid = getAuthenticatedUid();
  const roomId = normalizeRoomCode(roomCode);
  const path = `rooms/${roomId}/gameState/${stateId}`;
  try {
    await setDoc(doc(db, path), {
      roomId,
      stateId,
      payload,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateRoomWindowWipe(
  roomCode: string,
  currentWindow: WindowState,
  x: number,
  y: number,
  r: number,
): Promise<WindowState> {
  const nextWindow: WindowState = {
    ...currentWindow,
    clearedPatches: appendClearedPatch(currentWindow.clearedPatches, x, y, r),
    wipeSeed: currentWindow.wipeSeed + 1,
  };
  await writeRoomGameState(roomCode, 'window', nextWindow as unknown as Record<string, unknown>);
  return nextWindow;
}

export async function updateRoomSettingsFirestore(
  roomCode: string,
  nextSettings: RoomSettings,
): Promise<void> {
  const roomId = normalizeRoomCode(roomCode);
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, path), {
      isLocked: Boolean(nextSettings.isLocked),
      settings: {
        maxPlayers: clamp(Math.round(nextSettings.maxPlayers), 1, 5),
        isLocked: Boolean(nextSettings.isLocked),
        allowGuestTVControl: Boolean(nextSettings.allowGuestTVControl),
        allowGuestScreenShare: Boolean(nextSettings.allowGuestScreenShare),
        allowGuestRadio: Boolean(nextSettings.allowGuestRadio),
        allowGuestAtmosphere: Boolean(nextSettings.allowGuestAtmosphere),
        allowVoiceChat: Boolean(nextSettings.allowVoiceChat),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRoomTimeOfDayFirestore(
  roomCode: string,
  timeOfDay: TimeOfDay,
): Promise<void> {
  const roomId = normalizeRoomCode(roomCode);
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, path), {
      timeOfDay,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendFirestoreChatMessage(
  roomCode: string,
  senderName: string,
  text: string,
  kind: 'chat' | 'system' | 'emote' = 'chat',
): Promise<void> {
  const uid = getAuthenticatedUid();
  const roomId = normalizeRoomCode(roomCode);
  const cleanText = sanitizeChatText(text).slice(0, 400);
  if (!cleanText) return;
  const path = `rooms/${roomId}/messages`;
  try {
    await addDoc(collection(db, path), {
      roomId,
      senderId: uid,
      senderName: sanitizeNickname(senderName),
      text: cleanText,
      kind,
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendFirestoreSignal(
  roomCode: string,
  toUid: string,
  channel: 'voice' | 'screen',
  kind: 'offer' | 'answer' | 'candidate',
  payload: Record<string, unknown>,
): Promise<void> {
  const fromUid = getAuthenticatedUid();
  const roomId = normalizeRoomCode(roomCode);
  if (!toUid || toUid === fromUid) return;
  const path = `rooms/${roomId}/signals`;
  try {
    await addDoc(collection(db, path), {
      roomId,
      fromUid,
      toUid,
      channel,
      kind,
      payload,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteFirestoreSignal(roomCode: string, signalId: string): Promise<void> {
  const roomId = normalizeRoomCode(roomCode);
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'signals', signalId));
  } catch {
    // ignore already-deleted signal
  }
}

export interface RoomBundleCallbacks {
  onUpdate: (room: RoomState) => void;
  onMessages: (messages: ChatMessage[]) => void;
  onSignal: (signal: FirestoreSignalDoc) => void;
  onRoomRemoved: (reason: string) => void;
  onError: (message: string) => void;
}

/**
 * Attaches real-time onSnapshot listeners for room metadata, members, modular gameState,
 * recent messages, and targeted WebRTC signals. Returns a single unsubscribeAll cleanup function.
 */
export function subscribeToRoomBundle(
  roomCode: string,
  myUid: string,
  cb: RoomBundleCallbacks,
): () => void {
  const roomId = normalizeRoomCode(roomCode);
  let roomDoc: FirestoreRoomDoc | null = null;
  let memberDocs: FirestoreMemberDoc[] = [];
  const gameStates: Partial<Record<GameStateKey, Record<string, unknown>>> = {};
  const unsubs: Unsubscribe[] = [];
  let active = true;

  const emitRoom = () => {
    if (!active || !roomDoc) return;
    cb.onUpdate(buildRoomState(roomDoc, memberDocs, gameStates));
  };

  unsubs.push(
    onSnapshot(
      doc(db, 'rooms', roomId),
      (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          cb.onRoomRemoved('Room ini sudah dihapus karena tidak ada pemain aktif.');
          return;
        }
        const data = snap.data() as FirestoreRoomDoc;
        if (data.status === 'deleting') {
          cb.onRoomRemoved('Room sedang dibersihkan karena semua anggota tidak aktif.');
          return;
        }
        roomDoc = data;
        emitRoom();
      },
      (err) => {
        if (!active) return;
        cb.onError(err.message || 'Koneksi room Firestore terputus.');
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'rooms', roomId, 'members'), where('roomId', '==', roomId), limit(10)),
      (snap) => {
        if (!active) return;
        memberDocs = snap.docs.map((d) => d.data() as FirestoreMemberDoc);
        emitRoom();
      },
      (err) => {
        if (!active) return;
        cb.onError(err.message || 'Gagal menyinkronkan anggota room.');
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'rooms', roomId, 'gameState'), where('roomId', '==', roomId), limit(10)),
      (snap) => {
        if (!active) return;
        snap.docs.forEach((d) => {
          const data = d.data() as { stateId?: GameStateKey; payload?: Record<string, unknown> };
          if (data.stateId && data.payload) {
            gameStates[data.stateId] = data.payload;
          }
        });
        emitRoom();
      },
      (err) => {
        if (!active) return;
        cb.onError(err.message || 'Gagal menyinkronkan status ruang.');
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'rooms', roomId, 'messages'), where('roomId', '==', roomId), limit(50)),
      (snap) => {
        if (!active) return;
        const msgs: ChatMessage[] = snap.docs
          .map((d) => {
            const m = d.data() as {
              roomId: string;
              senderId: string;
              senderName: string;
              text: string;
              kind: 'chat' | 'system' | 'emote';
              timestamp: unknown;
            };
            return {
              id: d.id,
              roomCode: m.roomId,
              senderId: m.senderId,
              senderName: m.senderName,
              text: m.text,
              kind: m.kind,
              timestamp: tsToMs(m.timestamp),
            };
          })
          .sort((a, b) => a.timestamp - b.timestamp);
        cb.onMessages(msgs);
      },
      () => {
        // Non-fatal; chat reconnects automatically when network recovers
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'rooms', roomId, 'signals'),
        where('roomId', '==', roomId),
        where('toUid', '==', myUid),
        limit(25),
      ),
      (snap) => {
        if (!active) return;
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const s = change.doc.data() as Omit<FirestoreSignalDoc, 'id' | 'createdAt'> & { createdAt: unknown };
          cb.onSignal({
            id: change.doc.id,
            roomId: s.roomId,
            fromUid: s.fromUid,
            toUid: s.toUid,
            channel: s.channel,
            kind: s.kind,
            payload: s.payload,
            createdAt: tsToMs(s.createdAt),
          });
        });
      },
      () => {
        // Non-fatal signal listener error
      },
    ),
  );

  return () => {
    active = false;
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // ignore unsubscribe error
      }
    }
  };
}
