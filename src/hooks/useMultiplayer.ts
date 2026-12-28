import { useCallback, useEffect, useRef, useState } from 'react';
import { auth, isFirebaseConfigured } from '../firebase';
import {
  deleteFirestoreSignal,
  joinFirestoreRoom,
  leaveFirestoreRoom,
  sendFirestoreChatMessage,
  sendFirestoreSignal,
  sendMemberHeartbeat,
  subscribeToRoomBundle,
  updateMemberFields,
  updateRoomSettingsFirestore,
  updateRoomTimeOfDayFirestore,
  writeRoomGameState,
  type FirestoreSignalDoc,
} from '../services/firestoreMultiplayer';
import {
  DEFAULT_PRESENCE_CONFIG,
  shouldSendHeartbeat,
} from '../shared/roomPresence';
import type {
  CharacterConfig,
  ChatMessage,
  EmoteType,
  LampState,
  PlayerState,
  RadioState,
  RoomSettings,
  RoomState,
  SharedMediaItem,
  TableState,
  TimeOfDay,
  TVState,
  WindowState,
} from '../shared/types';
import {
  ALLOWED_EMOJIS,
  ALLOWED_EMOTES,
  appendClearedPatch,
  clamp,
  normalizeRoomCode,
  sanitizeCharacter,
  sanitizeChatText,
  sanitizeNickname,
  SEATS,
} from '../shared/validation';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'local' | 'reconnecting' | 'error';

export interface ConnectRoomOptions {
  name?: string;
  timeOfDay?: TimeOfDay;
  forceLocal?: boolean;
  /** True right after createFirestoreRoom already created the room + host member doc atomically. */
  skipJoin?: boolean;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const LOCAL_ROOM_PRESETS: Record<string, { name: string; description: string; timeOfDay: TimeOfDay }> = {
  RAINY1: {
    name: 'Rainy Overlook',
    description: 'Local solo session — login Google untuk multiplayer Cloud Firestore.',
    timeOfDay: 'night',
  },
  COAST2: {
    name: 'Dusk Horizon',
    description: 'Local solo session overlooking the rainy coast.',
    timeOfDay: 'evening',
  },
  WOODS3: {
    name: 'Misty Pine Stop',
    description: 'Local solo session parked by misty pines.',
    timeOfDay: 'day',
  },
};

function makeLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildLocalRoom(
  roomCode: string,
  opts: {
    userId: string;
    nickname: string;
    character: CharacterConfig;
    name?: string;
    timeOfDay?: TimeOfDay;
  },
): { room: RoomState; welcomeMsg: ChatMessage } {
  const code = normalizeRoomCode(roomCode) || 'RAINY1';
  const preset = LOCAL_ROOM_PRESETS[code];
  const now = Date.now();
  const you: PlayerState = {
    id: opts.userId,
    nickname: sanitizeNickname(opts.nickname),
    character: sanitizeCharacter(opts.character),
    seatIndex: 1,
    x: SEATS[1].x,
    y: SEATS[1].y,
    z: SEATS[1].z,
    rotationY: SEATS[1].rotationY,
    action: 'sit',
    isMuted: true,
    isSpeaking: false,
    isSharingScreen: false,
    isHost: true,
    joinedAt: now,
  };

  const room: RoomState = {
    id: `local_${code}`,
    code,
    name: opts.name || preset?.name || 'Rainy Overlook',
    type: 'public',
    description: preset?.description || 'Solo local session.',
    hostId: opts.userId,
    createdAt: now,
    timeOfDay: opts.timeOfDay || preset?.timeOfDay || 'night',
    tv: {
      mode: 'idle',
      youtubeUrl: '',
      videoId: null,
      title: 'Standby — Cozy Rain Channel',
      isPlaying: false,
      currentTime: 0,
      updatedAt: now,
      volume: 0.7,
      controllerId: opts.userId,
      screenSharerId: null,
      activeMediaId: null,
      activeMediaPage: 1,
    },
    radio: { isPlaying: false, stationIndex: 0, volume: 0.55 },
    lamp: { isOn: true, intensity: 1.0, warmth: 0.85 },
    window: { fogLevel: 0.48, rainIntensity: 0.72, curtainOpen: 0.85, wipeSeed: 1, clearedPatches: [] },
    table: { lanternOn: true, mugSteam: true, bookOpen: true },
    settings: {
      maxPlayers: 5,
      isLocked: false,
      allowGuestTVControl: true,
      allowGuestScreenShare: true,
      allowGuestRadio: true,
      allowGuestAtmosphere: true,
      allowVoiceChat: true,
    },
    players: [you],
  };

  const welcomeMsg: ChatMessage = {
    id: makeLocalId('sys'),
    roomCode: room.code,
    senderId: 'system',
    senderName: 'VANSPACE',
    text: 'Berjalan dalam mode Solo (Offline). Login Google dari menu utama untuk membuat atau bergabung ke room multiplayer Cloud Firestore.',
    kind: 'system',
    timestamp: now,
  };

  return { room, welcomeMsg };
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      clean[key] = val;
    }
  }
  return clean;
}

export interface UseMultiplayerOptions {
  userId: string;
  nickname: string;
  character: CharacterConfig;
  voiceVolume: number;
  onError?: (message: string) => void;
  onRoomRemoved?: (reason: string) => void;
}

export function useMultiplayer(opts: UseMultiplayerOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [media, setMedia] = useState<SharedMediaItem[]>([]);
  const [youId, setYouId] = useState<string>(opts.userId);
  const [lastError, setLastError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLocalMode, setIsLocalMode] = useState(false);

  // Voice Chat & Screen Share state
  const [micEnabled, setMicEnabled] = useState(false);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});

  const roomRef = useRef<RoomState | null>(null);
  roomRef.current = room;
  const activeFirestoreRoomRef = useRef<string | null>(null);
  const unsubBundleRef = useRef<(() => void) | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const lastHeartbeatSentRef = useRef<number>(0);
  const connectAttemptIdRef = useRef(0);
  const isLocalModeRef = useRef(false);
  isLocalModeRef.current = isLocalMode;
  const prevPlayerIdsRef = useRef<Set<string>>(new Set());
  const prevMessageIdsRef = useRef<Set<string>>(new Set());
  const initialMessagesLoadedRef = useRef(false);

  // Throttled write timers so continuous interactions never spam Firestore
  const poseTimerRef = useRef<number | null>(null);
  const pendingPoseRef = useRef<{
    x: number;
    y: number;
    z: number;
    rotationY: number;
    seatIndex: number;
    action: EmoteType;
  } | null>(null);
  const lastPoseWriteRef = useRef(0);

  const windowTimerRef = useRef<number | null>(null);
  const pendingWindowRef = useRef<WindowState | null>(null);
  const lastWindowWriteRef = useRef(0);

  const optsRef = useRef(opts);
  optsRef.current = opts;
  const chatOpenRef = useRef(false);
  const peerVolumesRef = useRef(peerVolumes);
  peerVolumesRef.current = peerVolumes;

  // WebRTC refs
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const voicePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const setChatOpen = useCallback((open: boolean) => {
    chatOpenRef.current = open;
    if (open) setUnreadCount(0);
  }, []);

  const clearThrottleTimers = useCallback(() => {
    if (poseTimerRef.current !== null) {
      window.clearTimeout(poseTimerRef.current);
      poseTimerRef.current = null;
    }
    pendingPoseRef.current = null;
    if (windowTimerRef.current !== null) {
      window.clearTimeout(windowTimerRef.current);
      windowTimerRef.current = null;
    }
    pendingWindowRef.current = null;
  }, []);

  const stopHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const cleanupPeerMaps = useCallback(() => {
    for (const pc of voicePeersRef.current.values()) pc.close();
    voicePeersRef.current.clear();
    for (const pc of screenPeersRef.current.values()) pc.close();
    screenPeersRef.current.clear();
    for (const el of audioElsRef.current.values()) {
      el.srcObject = null;
      el.remove();
    }
    audioElsRef.current.clear();
  }, []);

  const teardownFirestoreSession = useCallback(() => {
    stopHeartbeat();
    clearThrottleTimers();
    if (unsubBundleRef.current) {
      unsubBundleRef.current();
      unsubBundleRef.current = null;
    }
    activeFirestoreRoomRef.current = null;
    prevPlayerIdsRef.current.clear();
    prevMessageIdsRef.current.clear();
    initialMessagesLoadedRef.current = false;
  }, [clearThrottleTimers, stopHeartbeat]);

  const sendSignalSafe = useCallback(
    (peerId: string, channel: 'voice' | 'screen', kind: 'offer' | 'answer' | 'candidate', payload: Record<string, unknown>) => {
      const roomCode = activeFirestoreRoomRef.current;
      if (!roomCode || !auth.currentUser) return;
      void sendFirestoreSignal(roomCode, peerId, channel, kind, payload).catch(() => {
        // Ignore transient signaling errors
      });
    },
    [],
  );

  const ensureVoicePeer = useCallback(
    (peerId: string, initiate: boolean) => {
      let pc = voicePeersRef.current.get(peerId);
      if (!pc) {
        pc = new RTCPeerConnection(ICE_CONFIG);
        voicePeersRef.current.set(peerId, pc);

        if (localAudioStreamRef.current) {
          for (const track of localAudioStreamRef.current.getTracks()) {
            pc.addTrack(track, localAudioStreamRef.current);
          }
        }

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendSignalSafe(peerId, 'voice', 'candidate', { candidate: e.candidate.toJSON() });
          }
        };

        pc.ontrack = (e) => {
          let el = audioElsRef.current.get(peerId);
          if (!el) {
            el = document.createElement('audio');
            el.autoplay = true;
            el.dataset.peerId = peerId;
            document.body.appendChild(el);
            audioElsRef.current.set(peerId, el);
          }
          el.srcObject = e.streams[0];
          const perPeer = peerVolumesRef.current[peerId] ?? 1;
          el.volume = Math.max(0, Math.min(1, perPeer * optsRef.current.voiceVolume));
        };
      }

      if (initiate) {
        pc.createOffer()
          .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendSignalSafe(peerId, 'voice', 'offer', {
              sdp: { type: offer.type, sdp: offer.sdp ?? '' },
            });
          })
          .catch(() => {
            /* ignore negotiation race */
          });
      }
      return pc;
    },
    [sendSignalSafe],
  );

  const ensureScreenPeer = useCallback(
    (peerId: string, initiate: boolean) => {
      let pc = screenPeersRef.current.get(peerId);
      if (!pc) {
        pc = new RTCPeerConnection(ICE_CONFIG);
        screenPeersRef.current.set(peerId, pc);

        if (localScreenStreamRef.current) {
          for (const track of localScreenStreamRef.current.getTracks()) {
            pc.addTrack(track, localScreenStreamRef.current);
          }
        }

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendSignalSafe(peerId, 'screen', 'candidate', { candidate: e.candidate.toJSON() });
          }
        };

        pc.ontrack = (e) => {
          if (e.streams[0]) {
            setRemoteScreenStream(e.streams[0]);
          }
        };
      }

      if (initiate) {
        pc.createOffer()
          .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendSignalSafe(peerId, 'screen', 'offer', {
              sdp: { type: offer.type, sdp: offer.sdp ?? '' },
            });
          })
          .catch(() => {
            /* ignore negotiation race */
          });
      }
      return pc;
    },
    [sendSignalSafe],
  );

  const handleIncomingSignal = useCallback(
    async (signal: FirestoreSignalDoc) => {
      const roomCode = activeFirestoreRoomRef.current;
      const pc =
        signal.channel === 'voice'
          ? ensureVoicePeer(signal.fromUid, false)
          : ensureScreenPeer(signal.fromUid, false);
      try {
        const sdp = signal.payload.sdp as RTCSessionDescriptionInit | undefined;
        const candidate = signal.payload.candidate as RTCIceCandidateInit | undefined;
        if (sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          if (sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignalSafe(signal.fromUid, signal.channel, 'answer', {
              sdp: { type: answer.type, sdp: answer.sdp ?? '' },
            });
          }
        } else if (candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      } catch {
        // Ignore stale ICE / SDP negotiation races
      } finally {
        if (roomCode) {
          void deleteFirestoreSignal(roomCode, signal.id);
        }
      }
    },
    [ensureScreenPeer, ensureVoicePeer, sendSignalSafe],
  );

  const activateLocalRoom = useCallback((roomCode: string, overrides?: { name?: string; timeOfDay?: TimeOfDay }) => {
    teardownFirestoreSession();
    cleanupPeerMaps();
    const built = buildLocalRoom(roomCode, {
      userId: optsRef.current.userId,
      nickname: optsRef.current.nickname,
      character: optsRef.current.character,
      name: overrides?.name,
      timeOfDay: overrides?.timeOfDay,
    });
    setIsLocalMode(true);
    setStatus('local');
    setYouId(optsRef.current.userId);
    setRoom(built.room);
    setMessages([built.welcomeMsg]);
    setMedia([]);
    setLastError(null);
  }, [cleanupPeerMaps, teardownFirestoreSession]);

  const startHeartbeat = useCallback((roomCode: string) => {
    stopHeartbeat();
    lastHeartbeatSentRef.current = Date.now();
    heartbeatTimerRef.current = window.setInterval(() => {
      if (activeFirestoreRoomRef.current !== roomCode || !auth.currentUser) return;
      const now = Date.now();
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!shouldSendHeartbeat(true, online, lastHeartbeatSentRef.current, now, false, DEFAULT_PRESENCE_CONFIG)) {
        return;
      }
      lastHeartbeatSentRef.current = now;
      const presence = typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 'away' : 'active';
      void sendMemberHeartbeat(roomCode, presence);
    }, DEFAULT_PRESENCE_CONFIG.heartbeatIntervalMs);
  }, [stopHeartbeat]);

  const flushPendingPose = useCallback(() => {
    poseTimerRef.current = null;
    const roomCode = activeFirestoreRoomRef.current;
    const pose = pendingPoseRef.current;
    if (!roomCode || !pose || !auth.currentUser) return;
    pendingPoseRef.current = null;
    lastPoseWriteRef.current = Date.now();
    void updateMemberFields(roomCode, pose).catch(() => {
      // Ignore transient pose write errors
    });
  }, []);

  const flushPendingWindow = useCallback(() => {
    windowTimerRef.current = null;
    const roomCode = activeFirestoreRoomRef.current;
    const winState = pendingWindowRef.current;
    if (!roomCode || !winState || !auth.currentUser) return;
    pendingWindowRef.current = null;
    lastWindowWriteRef.current = Date.now();
    void writeRoomGameState(roomCode, 'window', stripUndefined(winState as unknown as Record<string, unknown>)).catch(() => {
      // Ignore transient window write errors
    });
  }, []);

  const handleRoomRemovedInternal = useCallback((reason: string) => {
    teardownFirestoreSession();
    localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
    localAudioStreamRef.current = null;
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setLocalScreenStream(null);
    setRemoteScreenStream(null);
    setMicEnabled(false);
    setIsSharingScreen(false);
    cleanupPeerMaps();
    setRoom(null);
    setMessages([]);
    setMedia([]);
    setLastError(reason);
    setStatus('error');
    optsRef.current.onError?.(reason);
    optsRef.current.onRoomRemoved?.(reason);
  }, [cleanupPeerMaps, teardownFirestoreSession]);

  const connectToRoom = useCallback(
    (roomCode: string, localOverrides?: ConnectRoomOptions) => {
      const attemptId = ++connectAttemptIdRef.current;
      const code = normalizeRoomCode(roomCode) || 'RAINY1';
      setLastError(null);

      // Clean up any previous room session first
      const prevRoom = activeFirestoreRoomRef.current;
      teardownFirestoreSession();
      cleanupPeerMaps();
      if (prevRoom && prevRoom !== code && auth.currentUser) {
        void leaveFirestoreRoom(prevRoom);
      }

      if (localOverrides?.forceLocal || !isFirebaseConfigured || !auth.currentUser) {
        activateLocalRoom(code, localOverrides);
        return;
      }

      const myUid = auth.currentUser.uid;
      setIsLocalMode(false);
      setStatus('connecting');
      setYouId(myUid);

      const joinPromise = localOverrides?.skipJoin
        ? Promise.resolve({ ok: true as const, roomId: code })
        : joinFirestoreRoom({
            roomCode: code,
            username: optsRef.current.nickname,
            character: optsRef.current.character,
          });

      void joinPromise
        .then((res) => {
          if (connectAttemptIdRef.current !== attemptId) return;
          if (!res.ok) {
            setLastError(res.message);
            setStatus('error');
            optsRef.current.onError?.(res.message);
            optsRef.current.onRoomRemoved?.(res.message);
            return;
          }

          activeFirestoreRoomRef.current = res.roomId;
          setStatus('connected');
          setYouId(myUid);
          startHeartbeat(res.roomId);

          unsubBundleRef.current = subscribeToRoomBundle(res.roomId, myUid, {
            onUpdate: (nextRoom) => {
              if (connectAttemptIdRef.current !== attemptId) return;
              setRoom(nextRoom);
              setStatus('connected');
              setLastError(null);
              if (nextRoom.tv.mode !== 'screen') {
                setRemoteScreenStream(null);
              }

              // Track peer arrivals/departures for WebRTC voice & screen sharing
              const nextIds = new Set(nextRoom.players.map((p) => p.id));
              for (const p of nextRoom.players) {
                if (p.id === myUid) continue;
                if (!prevPlayerIdsRef.current.has(p.id)) {
                  if (localAudioStreamRef.current) ensureVoicePeer(p.id, true);
                  if (localScreenStreamRef.current) ensureScreenPeer(p.id, true);
                }
              }
              for (const oldId of prevPlayerIdsRef.current) {
                if (!nextIds.has(oldId)) {
                  voicePeersRef.current.get(oldId)?.close();
                  voicePeersRef.current.delete(oldId);
                  screenPeersRef.current.get(oldId)?.close();
                  screenPeersRef.current.delete(oldId);
                  const audioEl = audioElsRef.current.get(oldId);
                  if (audioEl) {
                    audioEl.srcObject = null;
                    audioEl.remove();
                    audioElsRef.current.delete(oldId);
                  }
                }
              }
              prevPlayerIdsRef.current = nextIds;
            },
            onMessages: (nextMessages) => {
              if (connectAttemptIdRef.current !== attemptId) return;
              if (initialMessagesLoadedRef.current && !chatOpenRef.current) {
                let added = 0;
                for (const m of nextMessages) {
                  if (!prevMessageIdsRef.current.has(m.id) && m.senderId !== myUid && m.kind === 'chat') {
                    added += 1;
                  }
                }
                if (added > 0) setUnreadCount((c) => c + added);
              }
              initialMessagesLoadedRef.current = true;
              prevMessageIdsRef.current = new Set(nextMessages.map((m) => m.id));
              setMessages(nextMessages);
            },
            onSignal: (signal) => {
              if (connectAttemptIdRef.current !== attemptId) return;
              void handleIncomingSignal(signal);
            },
            onRoomRemoved: (reason) => {
              if (connectAttemptIdRef.current !== attemptId) return;
              handleRoomRemovedInternal(reason);
            },
            onError: (msg) => {
              if (connectAttemptIdRef.current !== attemptId) return;
              setLastError(msg);
              setStatus('reconnecting');
            },
          });
        })
        .catch((err) => {
          if (connectAttemptIdRef.current !== attemptId) return;
          const message =
            err instanceof Error && err.message.includes('permission')
              ? 'Akses Cloud Firestore ditolak. Pastikan kamu sudah login.'
              : 'Gagal terhubung ke room Firestore. Memasuki mode Solo lokal.';
          setLastError(message);
          optsRef.current.onError?.(message);
          activateLocalRoom(code, localOverrides);
        });
    },
    [
      activateLocalRoom,
      cleanupPeerMaps,
      ensureScreenPeer,
      ensureVoicePeer,
      handleIncomingSignal,
      handleRoomRemovedInternal,
      startHeartbeat,
      teardownFirestoreSession,
    ],
  );

  const leaveRoom = useCallback(() => {
    connectAttemptIdRef.current += 1;
    const roomToLeave = activeFirestoreRoomRef.current;
    teardownFirestoreSession();
    localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
    localAudioStreamRef.current = null;
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setLocalScreenStream(null);
    setRemoteScreenStream(null);
    setMicEnabled(false);
    setIsSharingScreen(false);
    setIsLocalMode(false);
    cleanupPeerMaps();
    setRoom(null);
    setMessages([]);
    setMedia([]);
    setUnreadCount(0);
    setStatus('idle');
    if (roomToLeave && auth.currentUser) {
      void leaveFirestoreRoom(roomToLeave);
    }
  }, [cleanupPeerMaps, teardownFirestoreSession]);

  // Refresh heartbeat on visibilitychange and browser online/offline transitions
  useEffect(() => {
    const onVisibility = () => {
      const roomCode = activeFirestoreRoomRef.current;
      if (!roomCode || !auth.currentUser) return;
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (shouldSendHeartbeat(true, navigator.onLine, lastHeartbeatSentRef.current, now, true, DEFAULT_PRESENCE_CONFIG)) {
          lastHeartbeatSentRef.current = now;
          void sendMemberHeartbeat(roomCode, 'active');
        }
      } else {
        void sendMemberHeartbeat(roomCode, 'away');
      }
    };

    const onOnline = () => {
      const roomCode = activeFirestoreRoomRef.current;
      if (!roomCode || !auth.currentUser) return;
      setStatus('connected');
      const now = Date.now();
      if (shouldSendHeartbeat(true, true, lastHeartbeatSentRef.current, now, true, DEFAULT_PRESENCE_CONFIG)) {
        lastHeartbeatSentRef.current = now;
        void sendMemberHeartbeat(roomCode, 'active');
      }
    };

    const onOffline = () => {
      if (activeFirestoreRoomRef.current) {
        setStatus('reconnecting');
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Apply global & per-peer voice volumes
  useEffect(() => {
    for (const [peerId, el] of audioElsRef.current.entries()) {
      const perPeer = peerVolumes[peerId] ?? 1;
      el.volume = Math.max(0, Math.min(1, perPeer * opts.voiceVolume));
    }
  }, [opts.voiceVolume, peerVolumes]);

  // Actions — sync to Cloud Firestore when in an online room, instant local state in Solo mode
  const toggleMic = useCallback(async () => {
    const roomCode = activeFirestoreRoomRef.current;
    if (micEnabled) {
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localAudioStreamRef.current = null;
      setMicEnabled(false);
      setRoom((prev) =>
        prev
          ? { ...prev, players: prev.players.map((p) => (p.id === youId ? { ...p, isMuted: true, isSpeaking: false } : p)) }
          : prev,
      );
      if (roomCode && auth.currentUser) {
        void updateMemberFields(roomCode, { isMuted: true, isSpeaking: false }).catch(() => {});
      }
      return;
    }

    if (isLocalModeRef.current || !roomCode) {
      optsRef.current.onError?.('Voice chat memerlukan room online Cloud Firestore. Login Google untuk mengaktifkan multiplayer.');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      optsRef.current.onError?.('Akses mikrofon tidak tersedia di browser ini.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localAudioStreamRef.current = stream;
      setMicEnabled(true);
      void updateMemberFields(roomCode, { isMuted: false, isSpeaking: false }).catch(() => {});
      const currentPlayers = roomRef.current?.players ?? [];
      for (const p of currentPlayers) {
        if (p.id !== youId) {
          ensureVoicePeer(p.id, true);
        }
      }
    } catch {
      optsRef.current.onError?.('Izin mikrofon ditolak. Periksa pengaturan izin browser untuk menggunakan voice chat.');
    }
  }, [ensureVoicePeer, micEnabled, youId]);

  const stopScreenShare = useCallback(() => {
    const roomCode = activeFirestoreRoomRef.current;
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setLocalScreenStream(null);
    setIsSharingScreen(false);
    for (const pc of screenPeersRef.current.values()) pc.close();
    screenPeersRef.current.clear();

    const prevRoom = roomRef.current;
    if (prevRoom) {
      const nextTv: TVState =
        prevRoom.tv.mode === 'screen'
          ? {
              ...prevRoom.tv,
              mode: 'idle',
              screenSharerId: null,
              title: 'Standby — Cozy Rain Channel',
              isPlaying: false,
              updatedAt: Date.now(),
            }
          : prevRoom.tv;
      setRoom({
        ...prevRoom,
        players: prevRoom.players.map((p) => (p.id === youId ? { ...p, isSharingScreen: false } : p)),
        tv: nextTv,
      });
      if (roomCode && auth.currentUser) {
        void updateMemberFields(roomCode, { isSharingScreen: false }).catch(() => {});
        if (prevRoom.tv.mode === 'screen') {
          void writeRoomGameState(roomCode, 'tv', stripUndefined(nextTv as unknown as Record<string, unknown>)).catch(() => {});
        }
      }
    }
  }, [youId]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      optsRef.current.onError?.('Berbagi layar tidak didukung di perangkat atau browser ini.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 24 },
        audio: false,
      });
      localScreenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setIsSharingScreen(true);

      const roomCode = activeFirestoreRoomRef.current;
      const prevRoom = roomRef.current;
      if (prevRoom) {
        const nextTv: TVState = {
          ...prevRoom.tv,
          mode: 'screen',
          screenSharerId: youId,
          title: roomCode ? `${optsRef.current.nickname}'s Screen` : 'Local Screen Share',
          isPlaying: true,
          updatedAt: Date.now(),
        };
        setRoom({
          ...prevRoom,
          players: prevRoom.players.map((p) => (p.id === youId ? { ...p, isSharingScreen: true } : p)),
          tv: nextTv,
        });
        if (roomCode && auth.currentUser) {
          void updateMemberFields(roomCode, { isSharingScreen: true }).catch(() => {});
          void writeRoomGameState(roomCode, 'tv', stripUndefined(nextTv as unknown as Record<string, unknown>)).catch(() => {});
        }
      }

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => stopScreenShare();
      }

      if (roomCode && auth.currentUser) {
        const currentPlayers = roomRef.current?.players ?? [];
        for (const p of currentPlayers) {
          if (p.id !== youId) {
            ensureScreenPeer(p.id, true);
          }
        }
      }
    } catch {
      optsRef.current.onError?.('Berbagi layar dibatalkan atau ditolak.');
    }
  }, [ensureScreenPeer, stopScreenShare, youId]);

  const setPeerVolume = useCallback((peerId: string, volume: number) => {
    setPeerVolumes((prev) => ({ ...prev, [peerId]: volume }));
  }, []);

  const sendChat = useCallback((text: string) => {
    const clean = sanitizeChatText(text);
    if (!clean) return;
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser) {
      void sendFirestoreChatMessage(roomCode, optsRef.current.nickname, clean, 'chat').catch(() => {
        optsRef.current.onError?.('Gagal mengirim pesan chat.');
      });
      return;
    }
    const msg: ChatMessage = {
      id: makeLocalId('msg'),
      roomCode: roomRef.current?.code || 'RAINY1',
      senderId: youId,
      senderName: optsRef.current.nickname,
      text: clean,
      kind: 'chat',
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, msg]);
  }, [youId]);

  const sendEmote = useCallback((action: EmoteType) => {
    if (!ALLOWED_EMOTES.includes(action)) return;
    setRoom((prev) =>
      prev ? { ...prev, players: prev.players.map((p) => (p.id === youId ? { ...p, action } : p)) } : prev,
    );
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser) {
      void updateMemberFields(roomCode, { action }).catch(() => {});
    }
  }, [youId]);

  const sendReaction = useCallback((emoji: string) => {
    if (!ALLOWED_EMOJIS.includes(emoji)) return;
    const reaction = { emoji, timestamp: Date.now() };
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            players: prev.players.map((p) => (p.id === youId ? { ...p, lastReaction: reaction } : p)),
          }
        : prev,
    );
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser) {
      void updateMemberFields(roomCode, { lastReaction: reaction }).catch(() => {});
    }
  }, [youId]);

  const movePlayer = useCallback(
    (x: number, y: number, z: number, rotationY: number, seatIndex: number, action: EmoteType) => {
      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          players: prev.players.map((p) => (p.id === youId ? { ...p, x, y, z, rotationY, seatIndex, action } : p)),
        };
      });

      const roomCode = activeFirestoreRoomRef.current;
      if (!roomCode || !auth.currentUser) return;
      pendingPoseRef.current = { x, y, z, rotationY, seatIndex, action };
      const elapsed = Date.now() - lastPoseWriteRef.current;
      if (elapsed >= DEFAULT_PRESENCE_CONFIG.poseWriteThrottleMs && poseTimerRef.current === null) {
        flushPendingPose();
      } else if (poseTimerRef.current === null) {
        poseTimerRef.current = window.setTimeout(
          flushPendingPose,
          Math.max(120, DEFAULT_PRESENCE_CONFIG.poseWriteThrottleMs - elapsed),
        );
      }
    },
    [flushPendingPose, youId],
  );

  const updateCharacter = useCallback((nickname: string, character: CharacterConfig) => {
    const cleanName = sanitizeNickname(nickname);
    const cleanChar = sanitizeCharacter(character);
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            players: prev.players.map((p) => (p.id === youId ? { ...p, nickname: cleanName, character: cleanChar } : p)),
          }
        : prev,
    );
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser) {
      void updateMemberFields(roomCode, { username: cleanName, character: cleanChar }).catch(() => {});
    }
  }, [youId]);

  const updateTv = useCallback((patch: Partial<TVState>) => {
    let nextTv: TVState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextTv = {
        ...prev.tv,
        ...patch,
        volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : prev.tv.volume,
        updatedAt: Date.now(),
      };
      return { ...prev, tv: nextTv };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextTv) {
      void writeRoomGameState(roomCode, 'tv', stripUndefined(nextTv as unknown as Record<string, unknown>)).catch(() => {});
    }
  }, []);

  const updateRadio = useCallback((patch: Partial<RadioState>) => {
    let nextRadio: RadioState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextRadio = {
        ...prev.radio,
        ...patch,
        volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : prev.radio.volume,
      };
      return { ...prev, radio: nextRadio };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextRadio) {
      void writeRoomGameState(roomCode, 'radio', stripUndefined(nextRadio as unknown as Record<string, unknown>)).catch(() => {});
    }
  }, []);

  const updateLamp = useCallback((patch: Partial<LampState>) => {
    let nextLamp: LampState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextLamp = {
        ...prev.lamp,
        ...patch,
        intensity: patch.intensity !== undefined ? clamp(patch.intensity, 0.1, 1.8) : prev.lamp.intensity,
        warmth: patch.warmth !== undefined ? clamp(patch.warmth, 0, 1) : prev.lamp.warmth,
      };
      return { ...prev, lamp: nextLamp };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextLamp) {
      void writeRoomGameState(roomCode, 'lamp', stripUndefined(nextLamp as unknown as Record<string, unknown>)).catch(() => {});
    }
  }, []);

  const updateWindow = useCallback((patch: Partial<WindowState>) => {
    let nextWin: WindowState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextWin = {
        ...prev.window,
        ...patch,
        fogLevel: patch.fogLevel !== undefined ? clamp(patch.fogLevel, 0, 1) : prev.window.fogLevel,
        rainIntensity: patch.rainIntensity !== undefined ? clamp(patch.rainIntensity, 0, 1) : prev.window.rainIntensity,
        curtainOpen: patch.curtainOpen !== undefined ? clamp(patch.curtainOpen, 0, 1) : prev.window.curtainOpen,
        wipeSeed: prev.window.wipeSeed + 1,
      };
      return { ...prev, window: nextWin };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextWin) {
      pendingWindowRef.current = nextWin;
      const elapsed = Date.now() - lastWindowWriteRef.current;
      if (elapsed >= DEFAULT_PRESENCE_CONFIG.windowWriteThrottleMs && windowTimerRef.current === null) {
        flushPendingWindow();
      } else if (windowTimerRef.current === null) {
        windowTimerRef.current = window.setTimeout(
          flushPendingWindow,
          Math.max(120, DEFAULT_PRESENCE_CONFIG.windowWriteThrottleMs - elapsed),
        );
      }
    }
  }, [flushPendingWindow]);

  const wipeWindow = useCallback((x: number, y: number, r = 0.09) => {
    let nextWin: WindowState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextWin = {
        ...prev.window,
        clearedPatches: appendClearedPatch(prev.window.clearedPatches, x, y, r),
        wipeSeed: prev.window.wipeSeed + 1,
      };
      return { ...prev, window: nextWin };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextWin) {
      pendingWindowRef.current = nextWin;
      const elapsed = Date.now() - lastWindowWriteRef.current;
      if (elapsed >= DEFAULT_PRESENCE_CONFIG.windowWriteThrottleMs && windowTimerRef.current === null) {
        flushPendingWindow();
      } else if (windowTimerRef.current === null) {
        windowTimerRef.current = window.setTimeout(
          flushPendingWindow,
          Math.max(120, DEFAULT_PRESENCE_CONFIG.windowWriteThrottleMs - elapsed),
        );
      }
    }
  }, [flushPendingWindow]);

  const updateTable = useCallback((patch: Partial<TableState>) => {
    let nextTable: TableState | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextTable = { ...prev.table, ...patch };
      return { ...prev, table: nextTable };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextTable) {
      void writeRoomGameState(roomCode, 'table', stripUndefined(nextTable as unknown as Record<string, unknown>)).catch(() => {});
    }
  }, []);

  const updateTimeOfDay = useCallback((timeOfDay: TimeOfDay) => {
    setRoom((prev) => (prev ? { ...prev, timeOfDay } : prev));
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser) {
      void updateRoomTimeOfDayFirestore(roomCode, timeOfDay).catch(() => {});
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<RoomSettings>) => {
    let nextSettings: RoomSettings | null = null;
    setRoom((prev) => {
      if (!prev) return prev;
      nextSettings = { ...prev.settings, ...patch };
      return { ...prev, settings: nextSettings };
    });
    const roomCode = activeFirestoreRoomRef.current;
    if (roomCode && auth.currentUser && nextSettings) {
      void updateRoomSettingsFirestore(roomCode, nextSettings).catch(() => {
        optsRef.current.onError?.('Hanya host room yang dapat mengubah pengaturan privasi.');
      });
    }
  }, []);

  const addLocalMedia = useCallback((item: SharedMediaItem) => {
    setMedia((prev) => (prev.some((m) => m.id === item.id) ? prev : [item, ...prev]));
  }, []);

  const removeLocalMedia = useCallback((mediaId: string) => {
    setMedia((prev) => prev.filter((m) => m.id !== mediaId));
    setRoom((prev) =>
      prev && prev.tv.activeMediaId === mediaId
        ? { ...prev, tv: { ...prev.tv, mode: 'idle', activeMediaId: null, title: 'Standby — Cozy Rain Channel' } }
        : prev,
    );
  }, []);

  useEffect(() => {
    return () => {
      connectAttemptIdRef.current += 1;
      teardownFirestoreSession();
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
      cleanupPeerMaps();
    };
  }, [cleanupPeerMaps, teardownFirestoreSession]);

  return {
    status,
    isLocalMode,
    room,
    messages,
    media,
    youId,
    lastError,
    clearError: () => setLastError(null),
    unreadCount,
    setChatOpen,
    micEnabled,
    isSharingScreen,
    activeScreenStream: localScreenStream ?? remoteScreenStream,
    peerVolumes,
    connectToRoom,
    leaveRoom,
    toggleMic,
    startScreenShare,
    stopScreenShare,
    setPeerVolume,
    sendChat,
    sendEmote,
    sendReaction,
    movePlayer,
    updateCharacter,
    updateTv,
    updateRadio,
    updateLamp,
    updateWindow,
    wipeWindow,
    updateTable,
    updateTimeOfDay,
    updateSettings,
    addLocalMedia,
    removeLocalMedia,
  };
}
