import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, createDefaultRoomRecord, UPLOADS_DIR } from './server/db.ts';
import type {
  ChatMessage,
  ClientWsMessage,
  PlayerState,
  PublicRoomSummary,
  RoomState,
  ServerWsMessage,
  SharedMediaItem,
  TimeOfDay,
} from './src/shared/types.ts';
import {
  ALLOWED_EMOJIS,
  ALLOWED_EMOTES,
  appendClearedPatch,
  canJoinRoom,
  clamp,
  extractYouTubeVideoId,
  generateRoomCode,
  isAllowedMediaMime,
  isValidRoomCode,
  MAX_ROOM_PLAYERS,
  MAX_UPLOAD_BYTES,
  normalizeRoomCode,
  RADIO_STATIONS,
  sanitizeCharacter,
  sanitizeChatText,
  sanitizeNickname,
  STANDING_SPOT,
} from './src/shared/validation.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Active real-time presence map: roomCode -> Map<playerId, { ws, player }>
interface ConnectedClient {
  ws: WebSocket;
  player: PlayerState;
  roomCode: string;
  ip: string;
  msgWindowStart: number;
  msgCount: number;
}

const roomPresence = new Map<string, Map<string, ConnectedClient>>();
const socketMeta = new WeakMap<WebSocket, ConnectedClient>();

// Simple per-IP REST rate limiter
const ipHits = new Map<string, { start: number; count: number }>();
function checkRateLimit(ip: string, limit = 90, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now - entry.start > windowMs) {
    ipHits.set(ip, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function getPresenceMap(roomCode: string): Map<string, ConnectedClient> {
  let map = roomPresence.get(roomCode);
  if (!map) {
    map = new Map();
    roomPresence.set(roomCode, map);
  }
  return map;
}

function buildFullRoomState(roomCode: string): RoomState | null {
  const rec = db.data.rooms[roomCode];
  if (!rec) return null;
  const presence = roomPresence.get(roomCode);
  const players = presence ? Array.from(presence.values()).map((c) => c.player) : [];
  return {
    ...rec,
    settings: db.data.room_settings[roomCode] ?? rec.settings,
    players,
  };
}

function send(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(roomCode: string, msg: ServerWsMessage, excludeId?: string): void {
  const presence = roomPresence.get(roomCode);
  if (!presence) return;
  const encoded = JSON.stringify(msg);
  for (const [id, client] of presence.entries()) {
    if (excludeId && id === excludeId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded);
    }
  }
}

function syncDbMembers(roomCode: string): void {
  const presence = roomPresence.get(roomCode);
  db.data.room_members[roomCode] = presence
    ? Array.from(presence.values()).map((c) => ({
        userId: c.player.id,
        nickname: c.player.nickname,
        joinedAt: c.player.joinedAt,
      }))
    : [];
  db.scheduleSave();
}

function leaveCurrentRoom(ws: WebSocket): void {
  const client = socketMeta.get(ws);
  if (!client) return;
  socketMeta.delete(ws);

  const { roomCode, player } = client;
  const presence = roomPresence.get(roomCode);
  if (!presence) return;

  presence.delete(player.id);
  const rec = db.data.rooms[roomCode];

  // Clear screen share if departing player was sharing
  if (rec && rec.tv.screenSharerId === player.id) {
    rec.tv.screenSharerId = null;
    if (rec.tv.mode === 'screen') {
      rec.tv.mode = rec.tv.videoId ? 'youtube' : 'idle';
    }
    broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
  }

  let newHostId: string | undefined;
  if (rec && rec.hostId === player.id && presence.size > 0) {
    const nextHost = Array.from(presence.values())[0];
    rec.hostId = nextHost.player.id;
    nextHost.player.isHost = true;
    newHostId = nextHost.player.id;
    broadcastRoom(roomCode, { type: 'player:updated', player: nextHost.player });
  } else if (rec && presence.size === 0 && rec.type === 'public') {
    rec.hostId = 'system';
  }

  broadcastRoom(roomCode, { type: 'player:left', playerId: player.id, newHostId });

  const sysMsg: ChatMessage = {
    id: crypto.randomUUID(),
    roomCode,
    senderId: 'system',
    senderName: 'VANSPACE',
    text: `${player.nickname} stepped out of the van.`,
    kind: 'system',
    timestamp: Date.now(),
  };
  db.pushMessage(sysMsg);
  broadcastRoom(roomCode, { type: 'chat:message', message: sysMsg });
  syncDbMembers(roomCode);
  db.recordActivity(roomCode, player.id, player.nickname, 'player:left');
}

function hasRoomPermission(roomCode: string, player: PlayerState, key: keyof RoomState['settings']): boolean {
  const rec = db.data.rooms[roomCode];
  if (!rec) return false;
  if (player.isHost || rec.hostId === player.id) return true;
  const settings = db.data.room_settings[roomCode] ?? rec.settings;
  return Boolean(settings[key]);
}

function verifyFileMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  if (mimeType === 'application/pdf') {
    return buffer.toString('ascii', 0, 4) === '%PDF';
  }
  return false;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Basic security headers (keep compatible with AI Studio iframe embedding)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Rate limit middleware for /api
  app.use('/api', (req, res, next) => {
    if (!checkRateLimit(getClientIp(req), 120, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please pause for a moment.' });
      return;
    }
    next();
  });

  // Optional CORS support for split Vercel frontend + Render backend deployments
  const corsOrigin = (process.env.ALLOWED_ORIGIN || '').trim();
  if (corsOrigin) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && (corsOrigin === '*' || corsOrigin.split(',').map((s) => s.trim()).includes(origin))) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'vanspace', time: Date.now() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'vanspace', time: Date.now() });
  });

  // User profile & character customization persistence
  app.get('/api/profile/:userId', (req, res) => {
    const userId = String(req.params.userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!userId) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const profile = db.getProfile(userId);
    res.json({ profile: profile ?? null });
  });

  app.put('/api/profile/:userId', (req, res) => {
    const userId = String(req.params.userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!userId || userId.length < 4) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const { nickname, character } = req.body ?? {};
    const profile = db.upsertUserAndProfile(userId, nickname, character);
    res.json({ profile });
  });

  // Public rooms list
  app.get('/api/rooms/public', (_req, res) => {
    const summaries: PublicRoomSummary[] = Object.values(db.data.rooms)
      .filter((r) => r.type === 'public')
      .map((r) => ({
        code: r.code,
        name: r.name,
        description: r.description,
        playerCount: roomPresence.get(r.code)?.size ?? 0,
        maxPlayers: Math.min(db.data.room_settings[r.code]?.maxPlayers ?? MAX_ROOM_PLAYERS, MAX_ROOM_PLAYERS),
        timeOfDay: r.timeOfDay,
        isLocked: Boolean(db.data.room_settings[r.code]?.isLocked),
      }))
      .sort((a, b) => b.playerCount - a.playerCount);
    res.json({ rooms: summaries });
  });

  // Create a room (private or public)
  app.post('/api/rooms', (req, res) => {
    const { name, type, description, hostId, timeOfDay } = req.body ?? {};
    const roomType = type === 'public' ? 'public' : 'private';
    const safeHost = String(hostId || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const safeName = String(name || (roomType === 'private' ? 'Cozy Private Van' : 'Open Hangout Van'))
      .replace(/[\r\n\t<>]/g, '')
      .trim()
      .slice(0, 40) || 'Cozy Van';
    const safeDesc = String(description || (roomType === 'private' ? 'Invite-only rainy hangout.' : 'Everyone welcome inside.'))
      .replace(/[\r\n\t<>]/g, '')
      .trim()
      .slice(0, 140);
    const safeTime: TimeOfDay = timeOfDay === 'day' || timeOfDay === 'evening' || timeOfDay === 'night' ? timeOfDay : 'night';

    let code = generateRoomCode(6);
    let attempts = 0;
    while (db.data.rooms[code] && attempts < 20) {
      code = generateRoomCode(6);
      attempts += 1;
    }

    const room = createDefaultRoomRecord({
      code,
      name: safeName,
      type: roomType,
      description: safeDesc,
      hostId: safeHost,
      timeOfDay: safeTime,
    });

    db.data.rooms[room.code] = room;
    db.data.room_settings[room.code] = { ...room.settings };
    db.data.room_members[room.code] = [];
    db.data.messages[room.code] = [
      {
        id: crypto.randomUUID(),
        roomCode: room.code,
        senderId: 'system',
        senderName: 'VANSPACE',
        text: `Room ${room.code} created. Share the invite link to bring friends aboard (up to ${MAX_ROOM_PLAYERS} players).`,
        kind: 'system',
        timestamp: Date.now(),
      },
    ];
    db.scheduleSave();

    res.status(201).json({ room: buildFullRoomState(room.code) });
  });

  // Validate room availability
  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeRoomCode(String(req.params.code || ''));
    if (!isValidRoomCode(code)) {
      res.status(400).json({ error: 'Please enter a valid 4-8 character room code.' });
      return;
    }
    const full = buildFullRoomState(code);
    if (!full) {
      res.status(404).json({ error: `Room "${code}" was not found.` });
      return;
    }
    res.json({
      room: full,
      canJoin: canJoinRoom(full.players.length, full.settings.maxPlayers),
      isFull: full.players.length >= Math.min(full.settings.maxPlayers, MAX_ROOM_PLAYERS),
    });
  });

  // Upload presentation image or PDF for a room (never sent directly over WS)
  app.post('/api/rooms/:code/media', (req, res) => {
    const code = normalizeRoomCode(String(req.params.code || ''));
    const room = db.data.rooms[code];
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const { fileName, mimeType, dataBase64, uploaderId, uploaderName } = req.body ?? {};
    const safeMime = String(mimeType || '').toLowerCase();
    if (!isAllowedMediaMime(safeMime)) {
      res.status(400).json({ error: 'Only PNG, JPEG, WebP images and PDF files are supported.' });
      return;
    }
    if (typeof dataBase64 !== 'string' || !dataBase64.length) {
      res.status(400).json({ error: 'Missing file payload.' });
      return;
    }

    const cleanedB64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    let buffer: Buffer;
    try {
      buffer = Buffer.from(cleanedB64, 'base64');
    } catch {
      res.status(400).json({ error: 'Could not decode uploaded file.' });
      return;
    }

    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({ error: 'File must be between 1 byte and 10 MB.' });
      return;
    }
    if (!verifyFileMagicBytes(buffer, safeMime)) {
      res.status(400).json({ error: 'File contents do not match the declared file type.' });
      return;
    }

    const extMap: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'application/pdf': '.pdf',
    };
    const id = crypto.randomUUID();
    const safeExt = extMap[safeMime];
    const targetPath = path.resolve(UPLOADS_DIR, `${id}${safeExt}`);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid storage path.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);

    const safeFileName = path.basename(String(fileName || `presentation${safeExt}`))
      .replace(/[^\w.\- ]/g, '_')
      .slice(0, 80);

    const item: SharedMediaItem = {
      id,
      roomCode: code,
      uploaderId: String(uploaderId || 'guest').slice(0, 64),
      uploaderName: sanitizeNickname(String(uploaderName || 'Traveler')),
      fileName: safeFileName,
      mimeType: safeMime,
      size: buffer.length,
      url: `/api/media/${id}`,
      createdAt: Date.now(),
    };

    db.addMedia(item);
    broadcastRoom(code, { type: 'media:added', item });
    db.recordActivity(code, item.uploaderId, item.uploaderName, 'media:added', { fileName: safeFileName });

    res.status(201).json({ item });
  });

  // Delete shared media
  app.delete('/api/rooms/:code/media/:mediaId', (req, res) => {
    const code = normalizeRoomCode(String(req.params.code || ''));
    const mediaId = String(req.params.mediaId || '').replace(/[^a-zA-Z0-9-]/g, '');
    const item = db.data.shared_media[mediaId];
    if (!item || item.roomCode !== code) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    const removed = db.removeMedia(mediaId);
    if (removed) {
      const ext = path.extname(removed.fileName).toLowerCase() || (removed.mimeType === 'application/pdf' ? '.pdf' : '.png');
      const candidates = ['.png', '.jpg', '.webp', '.pdf', ext];
      for (const c of candidates) {
        const candidatePath = path.resolve(UPLOADS_DIR, `${mediaId}${c}`);
        if (candidatePath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(candidatePath)) {
          try { fs.unlinkSync(candidatePath); } catch { /* ignore */ }
        }
      }
      broadcastRoom(code, { type: 'media:removed', mediaId });
      const rec = db.data.rooms[code];
      if (rec && rec.tv.activeMediaId === mediaId) {
        rec.tv.activeMediaId = null;
        if (rec.tv.mode === 'media') rec.tv.mode = 'idle';
        broadcastRoom(code, { type: 'room:state', room: buildFullRoomState(code)! });
      }
    }
    res.json({ ok: true });
  });

  // Serve uploaded media safely with strict path confinement
  app.get('/api/media/:id', (req, res) => {
    const id = String(req.params.id || '').replace(/[^a-zA-Z0-9-]/g, '');
    const item = db.data.shared_media[id];
    if (!item) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const extMap: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'application/pdf': '.pdf',
    };
    const safeExt = extMap[item.mimeType];
    if (!safeExt) {
      res.status(403).json({ error: 'Unsupported media type.' });
      return;
    }
    const filePath = path.resolve(UPLOADS_DIR, `${id}${safeExt}`);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file missing.' });
      return;
    }
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${item.fileName}"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(filePath);
  });

  // Serve Vite in dev or dist/ in production
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 128 * 1024 });

  wss.on('connection', (ws, req) => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientWsMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        send(ws, { type: 'pong', serverTime: Date.now() });
        return;
      }

      if (msg.type === 'room:join') {
        const code = normalizeRoomCode(msg.roomCode);
        if (!isValidRoomCode(code)) {
          send(ws, { type: 'room:error', code: 'INVALID_CODE', message: 'Invalid room code format.' });
          return;
        }
        const rec = db.data.rooms[code];
        if (!rec) {
          send(ws, { type: 'room:error', code: 'NOT_FOUND', message: `Room "${code}" does not exist.` });
          return;
        }

        // Leave previous room if any
        leaveCurrentRoom(ws);

        const presence = getPresenceMap(code);
        const settings = db.data.room_settings[code] ?? rec.settings;
        const safeUserId = String(msg.userId || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);

        // Allow reconnect of existing userId in same room
        const existingSameUser = presence.get(safeUserId);
        if (!existingSameUser) {
          if (settings.isLocked && rec.hostId !== safeUserId && rec.hostId !== 'system') {
            send(ws, { type: 'room:error', code: 'ROOM_LOCKED', message: 'This room is currently locked by the host.' });
            return;
          }
          if (!canJoinRoom(presence.size, settings.maxPlayers)) {
            send(ws, { type: 'room:error', code: 'ROOM_FULL', message: `This room is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS} players).` });
            return;
          }
        } else if (existingSameUser.ws !== ws) {
          try { existingSameUser.ws.close(1000, 'Reconnected in another tab'); } catch { /* ignore */ }
        }

        const safeNick = sanitizeNickname(msg.nickname);
        const safeChar = sanitizeCharacter(msg.character);
        db.upsertUserAndProfile(safeUserId, safeNick, safeChar);

        if (rec.hostId === 'system') {
          rec.hostId = safeUserId;
        }

        const player: PlayerState = {
          id: safeUserId,
          nickname: safeNick,
          character: safeChar,
          seatIndex: -1,
          x: STANDING_SPOT.x + (Math.random() - 0.5) * 0.25,
          y: 0,
          z: STANDING_SPOT.z + (Math.random() - 0.5) * 0.2,
          rotationY: STANDING_SPOT.rotationY,
          action: 'idle',
          isMuted: true,
          isSpeaking: false,
          isSharingScreen: false,
          isHost: rec.hostId === safeUserId,
          joinedAt: Date.now(),
        };

        const client: ConnectedClient = {
          ws,
          player,
          roomCode: code,
          ip,
          msgWindowStart: Date.now(),
          msgCount: 0,
        };
        presence.set(safeUserId, client);
        socketMeta.set(ws, client);

        syncDbMembers(code);
        db.recordActivity(code, safeUserId, safeNick, 'player:joined');

        const fullRoom = buildFullRoomState(code)!;
        send(ws, {
          type: 'room:joined',
          room: fullRoom,
          youId: safeUserId,
          messages: db.getRoomMessages(code),
          media: db.getRoomMedia(code),
        });

        broadcastRoom(code, { type: 'player:joined', player }, safeUserId);

        const sysMsg: ChatMessage = {
          id: crypto.randomUUID(),
          roomCode: code,
          senderId: 'system',
          senderName: 'VANSPACE',
          text: `${safeNick} hopped into the van.`,
          kind: 'system',
          timestamp: Date.now(),
        };
        db.pushMessage(sysMsg);
        broadcastRoom(code, { type: 'chat:message', message: sysMsg });
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom(ws);
        return;
      }

      const client = socketMeta.get(ws);
      if (!client) return;
      const { roomCode, player } = client;
      const rec = db.data.rooms[roomCode];
      if (!rec) return;

      // Per-socket flood protection (allow 60 messages per 10 seconds for smooth sync)
      const now = Date.now();
      if (now - client.msgWindowStart > 10_000) {
        client.msgWindowStart = now;
        client.msgCount = 0;
      }
      client.msgCount += 1;
      if (client.msgCount > 120) return;

      switch (msg.type) {
        case 'player:move': {
          player.x = clamp(msg.x, -1.7, 1.9);
          player.y = clamp(msg.y, 0, 1.0);
          player.z = clamp(msg.z, -1.1, 1.1);
          player.rotationY = Number.isFinite(msg.rotationY) ? msg.rotationY : 0;
          player.seatIndex = clamp(Math.round(msg.seatIndex), -1, 4);
          if (ALLOWED_EMOTES.includes(msg.action)) {
            player.action = msg.action;
          }
          broadcastRoom(roomCode, { type: 'player:updated', player }, player.id);
          break;
        }
        case 'player:character': {
          player.nickname = sanitizeNickname(msg.nickname);
          player.character = sanitizeCharacter(msg.character);
          db.upsertUserAndProfile(player.id, player.nickname, player.character);
          broadcastRoom(roomCode, { type: 'player:updated', player });
          break;
        }
        case 'player:emote': {
          if (ALLOWED_EMOTES.includes(msg.action)) {
            player.action = msg.action;
            broadcastRoom(roomCode, { type: 'player:updated', player });
          }
          break;
        }
        case 'player:reaction': {
          const emoji = ALLOWED_EMOJIS.includes(msg.emoji) ? msg.emoji : '👋';
          const ts = Date.now();
          player.lastReaction = { emoji, timestamp: ts };
          broadcastRoom(roomCode, { type: 'player:reaction', playerId: player.id, emoji, timestamp: ts });
          break;
        }
        case 'player:voice': {
          player.isMuted = Boolean(msg.isMuted);
          player.isSpeaking = !player.isMuted && Boolean(msg.isSpeaking);
          broadcastRoom(roomCode, { type: 'player:updated', player }, player.id);
          break;
        }
        case 'chat:send': {
          const text = sanitizeChatText(msg.text);
          if (!text) return;
          const chatMsg: ChatMessage = {
            id: crypto.randomUUID(),
            roomCode,
            senderId: player.id,
            senderName: player.nickname,
            text,
            kind: 'chat',
            timestamp: Date.now(),
          };
          db.pushMessage(chatMsg);
          broadcastRoom(roomCode, { type: 'chat:message', message: chatMsg });
          break;
        }
        case 'tv:update': {
          if (!hasRoomPermission(roomCode, player, 'allowGuestTVControl')) {
            send(ws, { type: 'room:error', code: 'NO_PERMISSION', message: 'Only the host can control the TV right now.' });
            return;
          }
          const patch = msg.patch ?? {};
          if (patch.mode && ['idle', 'youtube', 'screen', 'media'].includes(patch.mode)) {
            rec.tv.mode = patch.mode;
          }
          if (typeof patch.youtubeUrl === 'string') {
            const vid = extractYouTubeVideoId(patch.youtubeUrl);
            if (patch.youtubeUrl === '' || vid) {
              rec.tv.youtubeUrl = patch.youtubeUrl.slice(0, 300);
              rec.tv.videoId = vid;
            }
          }
          if (typeof patch.videoId === 'string' && extractYouTubeVideoId(patch.videoId)) {
            rec.tv.videoId = extractYouTubeVideoId(patch.videoId);
          } else if (patch.videoId === null) {
            rec.tv.videoId = null;
          }
          if (typeof patch.title === 'string') {
            rec.tv.title = sanitizeChatText(patch.title).slice(0, 100);
          }
          if (typeof patch.isPlaying === 'boolean') rec.tv.isPlaying = patch.isPlaying;
          if (typeof patch.currentTime === 'number' && Number.isFinite(patch.currentTime)) {
            rec.tv.currentTime = Math.max(0, patch.currentTime);
          }
          if (typeof patch.volume === 'number') rec.tv.volume = clamp(patch.volume, 0, 1);
          if (typeof patch.activeMediaId === 'string' || patch.activeMediaId === null) {
            rec.tv.activeMediaId = patch.activeMediaId;
          }
          if (typeof patch.activeMediaPage === 'number') {
            rec.tv.activeMediaPage = Math.max(1, Math.round(patch.activeMediaPage));
          }
          rec.tv.updatedAt = Date.now();
          rec.tv.controllerId = player.id;
          db.scheduleSave();
          db.recordActivity(roomCode, player.id, player.nickname, 'tv:update', { mode: rec.tv.mode, isPlaying: rec.tv.isPlaying });
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'radio:update': {
          if (!hasRoomPermission(roomCode, player, 'allowGuestRadio')) {
            send(ws, { type: 'room:error', code: 'NO_PERMISSION', message: 'Only the host can change the radio.' });
            return;
          }
          if (typeof msg.patch?.isPlaying === 'boolean') rec.radio.isPlaying = msg.patch.isPlaying;
          if (typeof msg.patch?.stationIndex === 'number') {
            rec.radio.stationIndex = clamp(Math.round(msg.patch.stationIndex), 0, RADIO_STATIONS.length - 1);
          }
          if (typeof msg.patch?.volume === 'number') rec.radio.volume = clamp(msg.patch.volume, 0, 1);
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'lamp:update': {
          if (!hasRoomPermission(roomCode, player, 'allowGuestAtmosphere')) return;
          if (typeof msg.patch?.isOn === 'boolean') rec.lamp.isOn = msg.patch.isOn;
          if (typeof msg.patch?.intensity === 'number') rec.lamp.intensity = clamp(msg.patch.intensity, 0.1, 1.5);
          if (typeof msg.patch?.warmth === 'number') rec.lamp.warmth = clamp(msg.patch.warmth, 0, 1);
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'window:update': {
          if (!hasRoomPermission(roomCode, player, 'allowGuestAtmosphere')) return;
          if (typeof msg.patch?.fogLevel === 'number') rec.window.fogLevel = clamp(msg.patch.fogLevel, 0, 1);
          if (typeof msg.patch?.rainIntensity === 'number') rec.window.rainIntensity = clamp(msg.patch.rainIntensity, 0, 1);
          if (typeof msg.patch?.curtainOpen === 'number') rec.window.curtainOpen = clamp(msg.patch.curtainOpen, 0, 1);
          if (Array.isArray(msg.patch?.clearedPatches)) {
            rec.window.clearedPatches = msg.patch.clearedPatches.slice(-40);
            rec.window.wipeSeed += 1;
          }
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'window:wipe': {
          rec.window.clearedPatches = appendClearedPatch(rec.window.clearedPatches, msg.x, msg.y, msg.r);
          rec.window.wipeSeed += 1;
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'table:update': {
          if (typeof msg.patch?.lanternOn === 'boolean') rec.table.lanternOn = msg.patch.lanternOn;
          if (typeof msg.patch?.mugSteam === 'boolean') rec.table.mugSteam = msg.patch.mugSteam;
          if (typeof msg.patch?.bookOpen === 'boolean') rec.table.bookOpen = msg.patch.bookOpen;
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'time:update': {
          if (!hasRoomPermission(roomCode, player, 'allowGuestAtmosphere')) return;
          if (msg.timeOfDay === 'day' || msg.timeOfDay === 'evening' || msg.timeOfDay === 'night') {
            rec.timeOfDay = msg.timeOfDay;
            db.scheduleSave();
            broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          }
          break;
        }
        case 'settings:update': {
          if (!player.isHost && rec.hostId !== player.id) {
            send(ws, { type: 'room:error', code: 'NO_PERMISSION', message: 'Only the room host can update room privacy settings.' });
            return;
          }
          const s = db.data.room_settings[roomCode] ?? { ...rec.settings };
          if (typeof msg.patch?.isLocked === 'boolean') s.isLocked = msg.patch.isLocked;
          if (typeof msg.patch?.allowGuestTVControl === 'boolean') s.allowGuestTVControl = msg.patch.allowGuestTVControl;
          if (typeof msg.patch?.allowGuestScreenShare === 'boolean') s.allowGuestScreenShare = msg.patch.allowGuestScreenShare;
          if (typeof msg.patch?.allowGuestRadio === 'boolean') s.allowGuestRadio = msg.patch.allowGuestRadio;
          if (typeof msg.patch?.allowGuestAtmosphere === 'boolean') s.allowGuestAtmosphere = msg.patch.allowGuestAtmosphere;
          if (typeof msg.patch?.allowVoiceChat === 'boolean') s.allowVoiceChat = msg.patch.allowVoiceChat;
          if (typeof msg.patch?.maxPlayers === 'number') s.maxPlayers = clamp(Math.round(msg.patch.maxPlayers), 2, MAX_ROOM_PLAYERS);
          db.data.room_settings[roomCode] = s;
          rec.settings = s;
          db.scheduleSave();
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'screen:status': {
          if (msg.isSharing && !hasRoomPermission(roomCode, player, 'allowGuestScreenShare')) {
            send(ws, { type: 'room:error', code: 'NO_PERMISSION', message: 'Screen sharing is restricted by the host.' });
            return;
          }
          player.isSharingScreen = Boolean(msg.isSharing);
          if (msg.isSharing) {
            rec.tv.mode = 'screen';
            rec.tv.screenSharerId = player.id;
            rec.tv.title = `${player.nickname}'s Screen`;
          } else if (rec.tv.screenSharerId === player.id) {
            rec.tv.screenSharerId = null;
            rec.tv.mode = rec.tv.videoId ? 'youtube' : 'idle';
          }
          broadcastRoom(roomCode, { type: 'player:updated', player });
          broadcastRoom(roomCode, { type: 'room:state', room: buildFullRoomState(roomCode)! });
          break;
        }
        case 'webrtc:signal': {
          const presence = roomPresence.get(roomCode);
          const target = presence?.get(String(msg.targetId || ''));
          if (target && (msg.channel === 'voice' || msg.channel === 'screen')) {
            send(target.ws, {
              type: 'webrtc:signal',
              fromId: player.id,
              channel: msg.channel,
              payload: msg.payload,
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => leaveCurrentRoom(ws));
    ws.on('error', () => leaveCurrentRoom(ws));
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[VANSPACE] Server listening on port ${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[VANSPACE] Received ${signal}, shutting down cleanly...`);
    db.flush();
    for (const ws of wss.clients) {
      try { ws.close(1001, 'Server restarting'); } catch { /* ignore */ }
    }
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[VANSPACE] Fatal startup error:', err);
  process.exit(1);
});
