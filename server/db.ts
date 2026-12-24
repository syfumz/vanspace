import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CharacterConfig,
  ChatMessage,
  RoomSettings,
  RoomState,
  RoomType,
  SharedMediaItem,
  TimeOfDay,
  UserProfile,
} from '../src/shared/types.ts';
import {
  DEFAULT_CHARACTER,
  MAX_ROOM_PLAYERS,
  normalizeRoomCode,
  sanitizeCharacter,
  sanitizeNickname,
} from '../src/shared/validation.ts';

export interface DbUserRecord {
  id: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface DbRoomActivityRecord {
  id: string;
  roomCode: string;
  actorId: string;
  actorName: string;
  action: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface DbSchema {
  users: Record<string, DbUserRecord>;
  profiles: Record<string, UserProfile>;
  characters: Record<string, { userId: string; config: CharacterConfig; updatedAt: number }>;
  rooms: Record<string, Omit<RoomState, 'players'>>;
  room_members: Record<string, Array<{ userId: string; nickname: string; joinedAt: number }>>;
  room_settings: Record<string, RoomSettings>;
  room_activities: DbRoomActivityRecord[];
  shared_media: Record<string, SharedMediaItem>;
  messages: Record<string, ChatMessage[]>;
}

const DATA_DIR = path.resolve(process.cwd(), '.vanspace-data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function createDefaultRoomRecord(params: {
  code: string;
  name: string;
  type: RoomType;
  description: string;
  hostId: string;
  timeOfDay?: TimeOfDay;
}): Omit<RoomState, 'players'> {
  const code = normalizeRoomCode(params.code);
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    code,
    name: params.name.slice(0, 40),
    type: params.type,
    description: params.description.slice(0, 140),
    hostId: params.hostId,
    createdAt: now,
    timeOfDay: params.timeOfDay ?? 'night',
    tv: {
      mode: 'idle',
      youtubeUrl: '',
      videoId: null,
      title: 'Standby — Cozy Rain Channel',
      isPlaying: false,
      currentTime: 0,
      updatedAt: now,
      volume: 0.7,
      controllerId: null,
      screenSharerId: null,
      activeMediaId: null,
      activeMediaPage: 1,
    },
    radio: {
      isPlaying: false,
      stationIndex: 0,
      volume: 0.55,
    },
    lamp: {
      isOn: true,
      intensity: 1.0,
      warmth: 0.85,
    },
    window: {
      fogLevel: 0.52,
      rainIntensity: 0.72,
      curtainOpen: 0.85,
      wipeSeed: 1,
      clearedPatches: [],
    },
    table: {
      lanternOn: true,
      mugSteam: true,
      bookOpen: true,
    },
    settings: {
      maxPlayers: MAX_ROOM_PLAYERS,
      isLocked: false,
      allowGuestTVControl: true,
      allowGuestScreenShare: true,
      allowGuestRadio: true,
      allowGuestAtmosphere: true,
      allowVoiceChat: true,
    },
  };
}

function createInitialDb(): DbSchema {
  const db: DbSchema = {
    users: {},
    profiles: {},
    characters: {},
    rooms: {},
    room_members: {},
    room_settings: {},
    room_activities: [],
    shared_media: {},
    messages: {},
  };

  const seeds: Array<{ code: string; name: string; description: string; timeOfDay: TimeOfDay }> = [
    {
      code: 'RAINY1',
      name: 'Rainy Overlook',
      description: 'Parked above the city valley under warm pendant light and steady evening rain.',
      timeOfDay: 'night',
    },
    {
      code: 'COAST2',
      name: 'Dusk Horizon',
      description: 'Quiet coastal pullout at amber twilight with soft wind and lo-fi vinyl.',
      timeOfDay: 'evening',
    },
    {
      code: 'WOODS3',
      name: 'Misty Pine Stop',
      description: 'Slow overcast afternoon overlooking pine ridges with hot coffee by the window.',
      timeOfDay: 'day',
    },
  ];

  for (const seed of seeds) {
    const room = createDefaultRoomRecord({
      code: seed.code,
      name: seed.name,
      type: 'public',
      description: seed.description,
      hostId: 'system',
      timeOfDay: seed.timeOfDay,
    });
    db.rooms[room.code] = room;
    db.room_settings[room.code] = { ...room.settings };
    db.room_members[room.code] = [];
    db.messages[room.code] = [
      {
        id: crypto.randomUUID(),
        roomCode: room.code,
        senderId: 'system',
        senderName: 'VANSPACE',
        text: `Welcome to ${room.name}. Pull up a seat, click any object inside the van, or invite a friend with code ${room.code}.`,
        kind: 'system',
        timestamp: Date.now(),
      },
    ];
  }

  return db;
}

class VanSpaceDb {
  public data: DbSchema;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    ensureDirs();
    this.data = this.load();
  }

  private load(): DbSchema {
    try {
      if (!fs.existsSync(DB_PATH)) {
        const fresh = createInitialDb();
        this.writeAtomic(fresh);
        return fresh;
      }
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DbSchema>;
      const fallback = createInitialDb();
      return {
        users: parsed.users ?? {},
        profiles: parsed.profiles ?? {},
        characters: parsed.characters ?? {},
        rooms: Object.keys(parsed.rooms ?? {}).length > 0 ? { ...fallback.rooms, ...parsed.rooms } : fallback.rooms,
        room_members: parsed.room_members ?? fallback.room_members,
        room_settings: parsed.room_settings ?? fallback.room_settings,
        room_activities: Array.isArray(parsed.room_activities) ? parsed.room_activities.slice(-300) : [],
        shared_media: parsed.shared_media ?? {},
        messages: parsed.messages ?? fallback.messages,
      };
    } catch {
      const fresh = createInitialDb();
      this.writeAtomic(fresh);
      return fresh;
    }
  }

  private writeAtomic(data: DbSchema): void {
    const tmp = `${DB_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  }

  public scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.writeAtomic(this.data);
      } catch (err) {
        console.error('[VANSPACE DB] Failed to persist state:', err);
      }
    }, 250);
  }

  public flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      this.writeAtomic(this.data);
    } catch (err) {
      console.error('[VANSPACE DB] Failed to flush state:', err);
    }
  }

  public upsertUserAndProfile(userId: string, nickname?: string, character?: Partial<CharacterConfig>): UserProfile {
    const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || crypto.randomUUID();
    const now = Date.now();
    if (!this.data.users[safeId]) {
      this.data.users[safeId] = { id: safeId, createdAt: now, lastSeenAt: now };
    } else {
      this.data.users[safeId].lastSeenAt = now;
    }

    const existing = this.data.profiles[safeId];
    const nextChar = character
      ? sanitizeCharacter(character)
      : existing?.character ?? this.data.characters[safeId]?.config ?? { ...DEFAULT_CHARACTER };
    const nextNick = nickname !== undefined ? sanitizeNickname(nickname) : existing?.nickname ?? 'Traveler';

    const profile: UserProfile = {
      id: safeId,
      nickname: nextNick,
      character: nextChar,
      updatedAt: now,
    };

    this.data.profiles[safeId] = profile;
    this.data.characters[safeId] = { userId: safeId, config: nextChar, updatedAt: now };
    this.scheduleSave();
    return profile;
  }

  public getProfile(userId: string): UserProfile | null {
    return this.data.profiles[userId] ?? null;
  }

  public recordActivity(roomCode: string, actorId: string, actorName: string, action: string, payload: Record<string, unknown> = {}): void {
    this.data.room_activities.push({
      id: crypto.randomUUID(),
      roomCode,
      actorId,
      actorName,
      action,
      payload,
      createdAt: Date.now(),
    });
    if (this.data.room_activities.length > 400) {
      this.data.room_activities = this.data.room_activities.slice(-300);
    }
    this.scheduleSave();
  }

  public pushMessage(msg: ChatMessage): void {
    if (!this.data.messages[msg.roomCode]) {
      this.data.messages[msg.roomCode] = [];
    }
    this.data.messages[msg.roomCode].push(msg);
    if (this.data.messages[msg.roomCode].length > 100) {
      this.data.messages[msg.roomCode] = this.data.messages[msg.roomCode].slice(-100);
    }
    this.scheduleSave();
  }

  public getRoomMessages(roomCode: string): ChatMessage[] {
    return (this.data.messages[roomCode] ?? []).slice(-60);
  }

  public getRoomMedia(roomCode: string): SharedMediaItem[] {
    return Object.values(this.data.shared_media)
      .filter((m) => m.roomCode === roomCode)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public addMedia(item: SharedMediaItem): void {
    this.data.shared_media[item.id] = item;
    this.scheduleSave();
  }

  public removeMedia(id: string): SharedMediaItem | null {
    const item = this.data.shared_media[id];
    if (!item) return null;
    delete this.data.shared_media[id];
    this.scheduleSave();
    return item;
  }
}

export const db = new VanSpaceDb();
