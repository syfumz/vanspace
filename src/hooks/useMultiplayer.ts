import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CharacterConfig,
  ChatMessage,
  ClientWsMessage,
  EmoteType,
  LampState,
  PlayerState,
  RadioState,
  RoomSettings,
  RoomState,
  ServerWsMessage,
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
import { apiUrl, buildWsUrl } from '../utils/api';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'local' | 'reconnecting' | 'error';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const LOCAL_ROOM_PRESETS: Record<string, { name: string; description: string; timeOfDay: TimeOfDay }> = {
  RAINY1: {
    name: 'Rainy Overlook',
    description: 'Local solo session — multiplayer backend not detected on this host.',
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
    text: 'Running in Solo (Offline) mode because no live multiplayer WebSocket server is reachable on this deployment. You can still control YouTube TV, radio, lighting, window rain, character, and local chat.',
    kind: 'system',
    timestamp: now,
  };

  return { room, welcomeMsg };
}

async function probeBackendAvailable(): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(apiUrl('/api/health'), { cache: 'no-store', signal: controller.signal });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return false;
    const data = (await res.json()) as { ok?: boolean; service?: string };
    return Boolean(data && data.ok && data.service === 'vanspace');
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface UseMultiplayerOptions {
  userId: string;
  nickname: string;
  character: CharacterConfig;
  voiceVolume: number;
  onError?: (message: string) => void;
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

  const wsRef = useRef<WebSocket | null>(null);
  const targetRoomRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const intentionallyClosedRef = useRef(false);
  const everConnectedRef = useRef(false);
  const connectAttemptIdRef = useRef(0);
  const isLocalModeRef = useRef(false);
  isLocalModeRef.current = isLocalMode;

  const optsRef = useRef(opts);
  optsRef.current = opts;
  const chatOpenRef = useRef(false);

  // WebRTC refs
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const voicePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const sendWs = useCallback((msg: ClientWsMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const setChatOpen = useCallback((open: boolean) => {
    chatOpenRef.current = open;
    if (open) setUnreadCount(0);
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

  const activateLocalRoom = useCallback((roomCode: string, overrides?: { name?: string; timeOfDay?: TimeOfDay }) => {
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
  }, []);

  const ensureVoicePeer = useCallback((peerId: string, initiate: boolean) => {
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
          sendWs({ type: 'webrtc:signal', targetId: peerId, channel: 'voice', payload: { candidate: e.candidate } });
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
        const perPeer = peerVolumes[peerId] ?? 1;
        el.volume = Math.max(0, Math.min(1, perPeer * optsRef.current.voiceVolume));
      };
    }

    if (initiate) {
      pc.createOffer()
        .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
        .then((offer) => {
          sendWs({ type: 'webrtc:signal', targetId: peerId, channel: 'voice', payload: { sdp: offer } });
        })
        .catch(() => { /* ignore negotiation race */ });
    }
    return pc;
  }, [peerVolumes, sendWs]);

  const ensureScreenPeer = useCallback((peerId: string, initiate: boolean) => {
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
          sendWs({ type: 'webrtc:signal', targetId: peerId, channel: 'screen', payload: { candidate: e.candidate } });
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
          sendWs({ type: 'webrtc:signal', targetId: peerId, channel: 'screen', payload: { sdp: offer } });
        })
        .catch(() => { /* ignore */ });
    }
    return pc;
  }, [sendWs]);

  const handleSignal = useCallback(async (fromId: string, channel: 'voice' | 'screen', payload: unknown) => {
    const data = payload as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    const pc = channel === 'voice' ? ensureVoicePeer(fromId, false) : ensureScreenPeer(fromId, false);
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (data.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({ type: 'webrtc:signal', targetId: fromId, channel, payload: { sdp: answer } });
        }
      } else if (data.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    } catch {
      // ignore stale ICE candidate errors
    }
  }, [ensureScreenPeer, ensureVoicePeer, sendWs]);

  const connectToRoom = useCallback((roomCode: string, localOverrides?: { name?: string; timeOfDay?: TimeOfDay; forceLocal?: boolean }) => {
    const attemptId = ++connectAttemptIdRef.current;
    intentionallyClosedRef.current = false;
    everConnectedRef.current = false;
    targetRoomRef.current = roomCode;
    setLastError(null);

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    if (localOverrides?.forceLocal) {
      activateLocalRoom(roomCode, localOverrides);
      return;
    }

    // Optimistically mount a responsive local room while probing/connecting so buttons never feel dead
    setIsLocalMode(false);
    setStatus('connecting');

    void probeBackendAvailable().then((hasBackend) => {
      if (connectAttemptIdRef.current !== attemptId || intentionallyClosedRef.current) return;

      if (!hasBackend) {
        // Static deployment (e.g. Vercel without WebSocket backend): fall back cleanly without WS error spam
        activateLocalRoom(roomCode, localOverrides);
        return;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(buildWsUrl());
      } catch {
        activateLocalRoom(roomCode, localOverrides);
        return;
      }
      wsRef.current = ws;

      const openTimeout = window.setTimeout(() => {
        if (connectAttemptIdRef.current !== attemptId || everConnectedRef.current || intentionallyClosedRef.current) return;
        ws.close();
        activateLocalRoom(roomCode, localOverrides);
      }, 3500);

      ws.onopen = () => {
        window.clearTimeout(openTimeout);
        if (connectAttemptIdRef.current !== attemptId) {
          ws.close();
          return;
        }
        everConnectedRef.current = true;
        reconnectAttemptRef.current = 0;
        setIsLocalMode(false);
        setStatus('connected');
        sendWs({
          type: 'room:join',
          roomCode,
          userId: optsRef.current.userId,
          nickname: optsRef.current.nickname,
          character: optsRef.current.character,
        });
      };

      ws.onmessage = (event) => {
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerWsMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'room:joined':
            setRoom(msg.room);
            setYouId(msg.youId);
            setMessages(msg.messages);
            setMedia(msg.media);
            setLastError(null);
            break;
          case 'room:error':
            setLastError(msg.message);
            optsRef.current.onError?.(msg.message);
            if (msg.code === 'NOT_FOUND' || msg.code === 'ROOM_FULL' || msg.code === 'ROOM_LOCKED' || msg.code === 'INVALID_CODE') {
              setStatus('error');
            }
            break;
          case 'room:state':
            setRoom(msg.room);
            if (msg.room.tv.mode !== 'screen') {
              setRemoteScreenStream(null);
            }
            break;
          case 'player:joined':
            setRoom((prev) => {
              if (!prev) return prev;
              if (prev.players.some((p) => p.id === msg.player.id)) {
                return { ...prev, players: prev.players.map((p) => (p.id === msg.player.id ? msg.player : p)) };
              }
              return { ...prev, players: [...prev.players, msg.player] };
            });
            if (localAudioStreamRef.current) {
              ensureVoicePeer(msg.player.id, true);
            }
            if (localScreenStreamRef.current) {
              ensureScreenPeer(msg.player.id, true);
            }
            break;
          case 'player:left':
            setRoom((prev) => {
              if (!prev) return prev;
              const players = prev.players
                .filter((p) => p.id !== msg.playerId)
                .map((p) => (msg.newHostId && p.id === msg.newHostId ? { ...p, isHost: true } : p));
              return { ...prev, hostId: msg.newHostId ?? prev.hostId, players };
            });
            voicePeersRef.current.get(msg.playerId)?.close();
            voicePeersRef.current.delete(msg.playerId);
            screenPeersRef.current.get(msg.playerId)?.close();
            screenPeersRef.current.delete(msg.playerId);
            break;
          case 'player:updated':
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                players: prev.players.map((p) => (p.id === msg.player.id ? msg.player : p)),
              };
            });
            break;
          case 'player:reaction':
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                players: prev.players.map((p) =>
                  p.id === msg.playerId ? { ...p, lastReaction: { emoji: msg.emoji, timestamp: msg.timestamp } } : p,
                ),
              };
            });
            break;
          case 'chat:message':
            setMessages((prev) => (prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]));
            if (!chatOpenRef.current && msg.message.senderId !== optsRef.current.userId && msg.message.kind === 'chat') {
              setUnreadCount((c) => c + 1);
            }
            break;
          case 'media:added':
            setMedia((prev) => (prev.some((m) => m.id === msg.item.id) ? prev : [msg.item, ...prev]));
            break;
          case 'media:removed':
            setMedia((prev) => prev.filter((m) => m.id !== msg.mediaId));
            break;
          case 'webrtc:signal':
            void handleSignal(msg.fromId, msg.channel, msg.payload);
            break;
        }
      };

      ws.onclose = () => {
        window.clearTimeout(openTimeout);
        if (connectAttemptIdRef.current !== attemptId) return;
        if (intentionallyClosedRef.current) {
          setStatus('idle');
          return;
        }
        if (!everConnectedRef.current) {
          activateLocalRoom(roomCode, localOverrides);
          return;
        }
        if (targetRoomRef.current) {
          setStatus('reconnecting');
          const delayMs = Math.min(8000, Math.round(1500 * Math.pow(1.6, reconnectAttemptRef.current)));
          reconnectAttemptRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(() => {
            if (targetRoomRef.current && !intentionallyClosedRef.current) {
              connectToRoom(targetRoomRef.current);
            }
          }, delayMs);
        }
      };

      ws.onerror = () => {
        if (!everConnectedRef.current) return;
        setLastError('Connection interrupted. Attempting to reconnect...');
      };
    });
  }, [activateLocalRoom, ensureScreenPeer, ensureVoicePeer, handleSignal, sendWs]);

  const leaveRoom = useCallback(() => {
    connectAttemptIdRef.current += 1;
    reconnectAttemptRef.current = 0;
    intentionallyClosedRef.current = true;
    targetRoomRef.current = null;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    sendWs({ type: 'room:leave' });
    wsRef.current?.close();
    wsRef.current = null;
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
    setStatus('idle');
  }, [cleanupPeerMaps, sendWs]);

  // Apply global & per-peer voice volumes
  useEffect(() => {
    for (const [peerId, el] of audioElsRef.current.entries()) {
      const perPeer = peerVolumes[peerId] ?? 1;
      el.volume = Math.max(0, Math.min(1, perPeer * opts.voiceVolume));
    }
  }, [opts.voiceVolume, peerVolumes]);

  // Actions — online server-authoritative when connected, responsive local state when in Solo (Offline) mode
  const toggleMic = useCallback(async () => {
    if (micEnabled) {
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localAudioStreamRef.current = null;
      setMicEnabled(false);
      if (!sendWs({ type: 'player:voice', isMuted: true, isSpeaking: false })) {
        setRoom((prev) =>
          prev
            ? { ...prev, players: prev.players.map((p) => (p.id === youId ? { ...p, isMuted: true, isSpeaking: false } : p)) }
            : prev,
        );
      }
      return;
    }

    if (isLocalModeRef.current) {
      optsRef.current.onError?.('Voice chat requires a live multiplayer server. Currently running in Solo (Offline) mode.');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      optsRef.current.onError?.('Microphone access is not available in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localAudioStreamRef.current = stream;
      setMicEnabled(true);
      sendWs({ type: 'player:voice', isMuted: false, isSpeaking: false });
      const currentPlayers = room?.players ?? [];
      for (const p of currentPlayers) {
        if (p.id !== youId) {
          ensureVoicePeer(p.id, true);
        }
      }
    } catch {
      optsRef.current.onError?.('Microphone permission was denied. Check browser site settings to use voice chat.');
    }
  }, [ensureVoicePeer, micEnabled, room?.players, sendWs, youId]);

  const stopScreenShare = useCallback(() => {
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setLocalScreenStream(null);
    setIsSharingScreen(false);
    for (const pc of screenPeersRef.current.values()) pc.close();
    screenPeersRef.current.clear();
    if (!sendWs({ type: 'screen:status', isSharing: false })) {
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((p) => (p.id === youId ? { ...p, isSharingScreen: false } : p)),
              tv:
                prev.tv.mode === 'screen'
                  ? { ...prev.tv, mode: 'idle', screenSharerId: null, title: 'Standby — Cozy Rain Channel', isPlaying: false, updatedAt: Date.now() }
                  : prev.tv,
            }
          : prev,
      );
    }
  }, [sendWs, youId]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      optsRef.current.onError?.('Screen sharing is not supported on this device or browser.');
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

      const sent = sendWs({ type: 'screen:status', isSharing: true });
      if (!sent) {
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                players: prev.players.map((p) => (p.id === youId ? { ...p, isSharingScreen: true } : p)),
                tv: { ...prev.tv, mode: 'screen', screenSharerId: youId, title: 'Local Screen Share', isPlaying: true, updatedAt: Date.now() },
              }
            : prev,
        );
      }

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => stopScreenShare();
      }

      if (sent) {
        const currentPlayers = room?.players ?? [];
        for (const p of currentPlayers) {
          if (p.id !== youId) {
            ensureScreenPeer(p.id, true);
          }
        }
      }
    } catch {
      optsRef.current.onError?.('Screen sharing was cancelled or denied.');
    }
  }, [ensureScreenPeer, room?.players, sendWs, stopScreenShare, youId]);

  const setPeerVolume = useCallback((peerId: string, volume: number) => {
    setPeerVolumes((prev) => ({ ...prev, [peerId]: volume }));
  }, []);

  const sendChat = useCallback((text: string) => {
    const clean = sanitizeChatText(text);
    if (!clean) return;
    if (sendWs({ type: 'chat:send', text: clean })) return;
    const msg: ChatMessage = {
      id: makeLocalId('msg'),
      roomCode: room?.code || 'RAINY1',
      senderId: youId,
      senderName: optsRef.current.nickname,
      text: clean,
      kind: 'chat',
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, msg]);
  }, [room?.code, sendWs, youId]);

  const sendEmote = useCallback((action: EmoteType) => {
    if (!ALLOWED_EMOTES.includes(action)) return;
    if (sendWs({ type: 'player:emote', action })) return;
    setRoom((prev) =>
      prev
        ? { ...prev, players: prev.players.map((p) => (p.id === youId ? { ...p, action } : p)) }
        : prev,
    );
  }, [sendWs, youId]);

  const sendReaction = useCallback((emoji: string) => {
    if (!ALLOWED_EMOJIS.includes(emoji)) return;
    if (sendWs({ type: 'player:reaction', emoji })) return;
    const timestamp = Date.now();
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            players: prev.players.map((p) =>
              p.id === youId ? { ...p, lastReaction: { emoji, timestamp } } : p,
            ),
          }
        : prev,
    );
  }, [sendWs, youId]);

  const movePlayer = useCallback((x: number, y: number, z: number, rotationY: number, seatIndex: number, action: EmoteType) => {
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        players: prev.players.map((p) => (p.id === youId ? { ...p, x, y, z, rotationY, seatIndex, action } : p)),
      };
    });
    sendWs({ type: 'player:move', x, y, z, rotationY, seatIndex, action });
  }, [sendWs, youId]);

  const updateCharacter = useCallback((nickname: string, character: CharacterConfig) => {
    const cleanName = sanitizeNickname(nickname);
    const cleanChar = sanitizeCharacter(character);
    if (sendWs({ type: 'player:character', nickname: cleanName, character: cleanChar })) return;
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            players: prev.players.map((p) => (p.id === youId ? { ...p, nickname: cleanName, character: cleanChar } : p)),
          }
        : prev,
    );
  }, [sendWs, youId]);

  const updateTv = useCallback((patch: Partial<TVState>) => {
    if (sendWs({ type: 'tv:update', patch })) return;
    setRoom((prev) => {
      if (!prev) return prev;
      const next: TVState = {
        ...prev.tv,
        ...patch,
        volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : prev.tv.volume,
        updatedAt: Date.now(),
      };
      return { ...prev, tv: next };
    });
  }, [sendWs]);

  const updateRadio = useCallback((patch: Partial<RadioState>) => {
    if (sendWs({ type: 'radio:update', patch })) return;
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        radio: {
          ...prev.radio,
          ...patch,
          volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : prev.radio.volume,
        },
      };
    });
  }, [sendWs]);

  const updateLamp = useCallback((patch: Partial<LampState>) => {
    if (sendWs({ type: 'lamp:update', patch })) return;
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        lamp: {
          ...prev.lamp,
          ...patch,
          intensity: patch.intensity !== undefined ? clamp(patch.intensity, 0.1, 1.8) : prev.lamp.intensity,
          warmth: patch.warmth !== undefined ? clamp(patch.warmth, 0, 1) : prev.lamp.warmth,
        },
      };
    });
  }, [sendWs]);

  const updateWindow = useCallback((patch: Partial<WindowState>) => {
    if (sendWs({ type: 'window:update', patch })) return;
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        window: {
          ...prev.window,
          ...patch,
          fogLevel: patch.fogLevel !== undefined ? clamp(patch.fogLevel, 0, 1) : prev.window.fogLevel,
          rainIntensity: patch.rainIntensity !== undefined ? clamp(patch.rainIntensity, 0, 1) : prev.window.rainIntensity,
          curtainOpen: patch.curtainOpen !== undefined ? clamp(patch.curtainOpen, 0, 1) : prev.window.curtainOpen,
          wipeSeed: prev.window.wipeSeed + 1,
        },
      };
    });
  }, [sendWs]);

  const wipeWindow = useCallback((x: number, y: number, r = 0.09) => {
    if (sendWs({ type: 'window:wipe', x, y, r })) return;
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        window: {
          ...prev.window,
          clearedPatches: appendClearedPatch(prev.window.clearedPatches, x, y, r),
          wipeSeed: prev.window.wipeSeed + 1,
        },
      };
    });
  }, [sendWs]);

  const updateTable = useCallback((patch: Partial<TableState>) => {
    if (sendWs({ type: 'table:update', patch })) return;
    setRoom((prev) => (prev ? { ...prev, table: { ...prev.table, ...patch } } : prev));
  }, [sendWs]);

  const updateTimeOfDay = useCallback((timeOfDay: TimeOfDay) => {
    if (sendWs({ type: 'time:update', timeOfDay })) return;
    setRoom((prev) => (prev ? { ...prev, timeOfDay } : prev));
  }, [sendWs]);

  const updateSettings = useCallback((patch: Partial<RoomSettings>) => {
    if (sendWs({ type: 'settings:update', patch })) return;
    setRoom((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
  }, [sendWs]);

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
      intentionallyClosedRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
      cleanupPeerMaps();
    };
  }, [cleanupPeerMaps]);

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
