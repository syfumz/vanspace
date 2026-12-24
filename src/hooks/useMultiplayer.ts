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

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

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

  // Voice Chat & Screen Share state
  const [micEnabled, setMicEnabled] = useState(false);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const targetRoomRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const intentionallyClosedRef = useRef(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const chatOpenRef = useRef(false);

  // WebRTC refs
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const voicePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const sendWs = useCallback((msg: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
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

  const connectToRoom = useCallback((roomCode: string) => {
    intentionallyClosedRef.current = false;
    targetRoomRef.current = roomCode;
    setLastError(null);
    setStatus('connecting');

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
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
      if (intentionallyClosedRef.current) {
        setStatus('idle');
        return;
      }
      if (targetRoomRef.current) {
        setStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          if (targetRoomRef.current && !intentionallyClosedRef.current) {
            connectToRoom(targetRoomRef.current);
          }
        }, 2500);
      }
    };

    ws.onerror = () => {
      setLastError('Connection interrupted. Attempting to reconnect...');
    };
  }, [ensureScreenPeer, ensureVoicePeer, handleSignal, sendWs]);

  const leaveRoom = useCallback(() => {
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

  // Actions
  const toggleMic = useCallback(async () => {
    if (micEnabled) {
      localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
      localAudioStreamRef.current = null;
      setMicEnabled(false);
      sendWs({ type: 'player:voice', isMuted: true, isSpeaking: false });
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
    sendWs({ type: 'screen:status', isSharing: false });
  }, [sendWs]);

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
      sendWs({ type: 'screen:status', isSharing: true });

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => stopScreenShare();
      }

      const currentPlayers = room?.players ?? [];
      for (const p of currentPlayers) {
        if (p.id !== youId) {
          ensureScreenPeer(p.id, true);
        }
      }
    } catch {
      optsRef.current.onError?.('Screen sharing was cancelled or denied.');
    }
  }, [ensureScreenPeer, room?.players, sendWs, stopScreenShare, youId]);

  const setPeerVolume = useCallback((peerId: string, volume: number) => {
    setPeerVolumes((prev) => ({ ...prev, [peerId]: volume }));
  }, []);

  const sendChat = useCallback((text: string) => sendWs({ type: 'chat:send', text }), [sendWs]);
  const sendEmote = useCallback((action: EmoteType) => sendWs({ type: 'player:emote', action }), [sendWs]);
  const sendReaction = useCallback((emoji: string) => sendWs({ type: 'player:reaction', emoji }), [sendWs]);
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
    sendWs({ type: 'player:character', nickname, character });
  }, [sendWs]);

  const updateTv = useCallback((patch: Partial<TVState>) => sendWs({ type: 'tv:update', patch }), [sendWs]);
  const updateRadio = useCallback((patch: Partial<RadioState>) => sendWs({ type: 'radio:update', patch }), [sendWs]);
  const updateLamp = useCallback((patch: Partial<LampState>) => sendWs({ type: 'lamp:update', patch }), [sendWs]);
  const updateWindow = useCallback((patch: Partial<WindowState>) => sendWs({ type: 'window:update', patch }), [sendWs]);
  const wipeWindow = useCallback((x: number, y: number, r = 0.09) => sendWs({ type: 'window:wipe', x, y, r }), [sendWs]);
  const updateTable = useCallback((patch: Partial<TableState>) => sendWs({ type: 'table:update', patch }), [sendWs]);
  const updateTimeOfDay = useCallback((timeOfDay: TimeOfDay) => sendWs({ type: 'time:update', timeOfDay }), [sendWs]);
  const updateSettings = useCallback((patch: Partial<RoomSettings>) => sendWs({ type: 'settings:update', patch }), [sendWs]);

  useEffect(() => {
    return () => {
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
  };
}
