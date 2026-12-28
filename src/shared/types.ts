export type TimeOfDay = 'day' | 'evening' | 'night';
export type EnvironmentPreset = 'mountain' | 'lakeside' | 'countryside' | 'forest' | 'city';
export type RainPreset = 'off' | 'light' | 'medium' | 'heavy' | 'storm';
export type QualityPreset = 'low' | 'medium' | 'high';
export type CameraPreset = 'lounge' | 'window' | 'cinema' | 'orbit' | 'overview';
export type EmoteType = 'idle' | 'sit' | 'walk' | 'wave' | 'laugh' | 'dance';
export type HairStyle = 'short' | 'wavy' | 'bun' | 'bob' | 'beanie';
export type OutfitStyle = 'hoodie' | 'sweater' | 'jacket' | 'shirt';
export type AccessoryType = 'none' | 'glasses' | 'headphones' | 'scarf' | 'cap';
export type RoomType = 'private' | 'public';

export interface CharacterConfig {
  hairStyle: HairStyle;
  hairColor: string;
  skinColor: string;
  outfitStyle: OutfitStyle;
  outfitColor: string;
  pantsColor: string;
  shoeColor: string;
  accessory: AccessoryType;
}

export interface PlayerState {
  id: string;
  nickname: string;
  character: CharacterConfig;
  seatIndex: number; // -1 = standing, 0..4 = seats
  x: number;
  y: number;
  z: number;
  rotationY: number;
  action: EmoteType;
  isMuted: boolean;
  isSpeaking: boolean;
  isSharingScreen: boolean;
  isHost: boolean;
  joinedAt: number;
  lastReaction?: { emoji: string; timestamp: number };
}

export interface TVState {
  mode: 'idle' | 'youtube' | 'screen' | 'media';
  youtubeUrl: string;
  videoId: string | null;
  title: string;
  isPlaying: boolean;
  currentTime: number; // seconds at updatedAt
  updatedAt: number; // server ms timestamp
  volume: number; // 0..1
  controllerId: string | null;
  screenSharerId: string | null;
  activeMediaId: string | null;
  activeMediaPage: number;
}

export interface RadioState {
  isPlaying: boolean;
  stationIndex: number;
  volume: number; // 0..1
}

export interface LampState {
  isOn: boolean;
  intensity: number; // 0.1..1.5
  warmth: number; // 0 = neutral, 1 = deep amber
}

export interface WindowState {
  fogLevel: number; // 0..1
  rainIntensity: number; // 0..1
  curtainOpen: number; // 0..1
  wipeSeed: number;
  clearedPatches: Array<{ x: number; y: number; r: number }>;
}

export interface TableState {
  lanternOn: boolean;
  mugSteam: boolean;
  bookOpen: boolean;
}

export interface RoomSettings {
  maxPlayers: number;
  isLocked: boolean;
  allowGuestTVControl: boolean;
  allowGuestScreenShare: boolean;
  allowGuestRadio: boolean;
  allowGuestAtmosphere: boolean;
  allowVoiceChat: boolean;
}

export interface RoomState {
  id: string;
  code: string;
  name: string;
  type: RoomType;
  description: string;
  hostId: string;
  createdAt: number;
  timeOfDay: TimeOfDay;
  tv: TVState;
  radio: RadioState;
  lamp: LampState;
  window: WindowState;
  table: TableState;
  settings: RoomSettings;
  players: PlayerState[];
}

export interface PublicRoomSummary {
  code: string;
  name: string;
  description: string;
  playerCount: number;
  maxPlayers: number;
  timeOfDay: TimeOfDay;
  isLocked: boolean;
}

export interface ChatMessage {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  text: string;
  kind: 'chat' | 'system' | 'emote';
  timestamp: number;
}

export interface SharedMediaItem {
  id: string;
  roomCode: string;
  uploaderId: string;
  uploaderName: string;
  fileName: string;
  mimeType: string;
  size: number;
  url: string;
  createdAt: number;
}

export interface AudioSettings {
  master: number; // 0..1 — multiplies all audio channels
  masterMuted: boolean;
  video: number; // 0..1 — YouTube TV volume
  videoMuted: boolean;
  rain: number; // 0..1 — Rain sound volume
  rainMuted: boolean;
  radio: number; // 0..1 — Radio / Music volume
  radioMuted: boolean;
  ambient: number; // 0..1 — Wind & interior ambient tone
  ambientMuted: boolean;
  sfx: number; // 0..1 — Button / interaction / notification SFX
  sfxMuted: boolean;
  voice: number; // 0..1 — Voice chat volume
  voiceMuted: boolean;
  muted: boolean; // Kept synced with masterMuted for backward compatibility
}

export interface UserPreferences {
  quality: QualityPreset;
  cameraSensitivity: number; // 0.3..2
  showPlayerLabels: boolean;
  autoLandscapeHint: boolean;
  environmentPreset: EnvironmentPreset;
  rainPreset: RainPreset;
  audio: AudioSettings;
}

export interface UserProfile {
  id: string;
  nickname: string;
  character: CharacterConfig;
  updatedAt: number;
}

export interface RadioStation {
  id: string;
  name: string;
  genre: string;
  frequency: string;
  bpm: number;
  baseMidi: number;
}

export type InteractiveTarget =
  | 'tv'
  | 'radio'
  | 'window'
  | 'leftWindow'
  | 'rightWindow'
  | 'cabWindow'
  | 'sideDoor'
  | 'lamp'
  | 'ac'
  | 'fridge'
  | 'consoleDoor'
  | 'overheadCab0'
  | 'overheadCab1'
  | 'overheadCab2'
  | 'sofaDrawer0'
  | 'sofaDrawer1'
  | 'sofaDrawer2'
  | 'glovebox'
  | 'cupHolder'
  | 'controlPanel'
  | 'sofa'
  | 'table'
  | 'passengerSeat'
  | 'driverSeat';

export interface SeatDefinition {
  index: number;
  label: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  isSitting: boolean;
}

// Client -> Server WebSocket messages
export type ClientWsMessage =
  | { type: 'room:join'; roomCode: string; userId: string; nickname: string; character: CharacterConfig }
  | { type: 'room:leave' }
  | { type: 'player:move'; x: number; y: number; z: number; rotationY: number; seatIndex: number; action: EmoteType }
  | { type: 'player:character'; nickname: string; character: CharacterConfig }
  | { type: 'player:emote'; action: EmoteType }
  | { type: 'player:reaction'; emoji: string }
  | { type: 'player:voice'; isMuted: boolean; isSpeaking?: boolean }
  | { type: 'chat:send'; text: string }
  | { type: 'tv:update'; patch: Partial<TVState> }
  | { type: 'radio:update'; patch: Partial<RadioState> }
  | { type: 'lamp:update'; patch: Partial<LampState> }
  | { type: 'window:update'; patch: Partial<WindowState> }
  | { type: 'window:wipe'; x: number; y: number; r: number }
  | { type: 'table:update'; patch: Partial<TableState> }
  | { type: 'time:update'; timeOfDay: TimeOfDay }
  | { type: 'settings:update'; patch: Partial<RoomSettings> }
  | { type: 'screen:status'; isSharing: boolean }
  | { type: 'webrtc:signal'; targetId: string; channel: 'voice' | 'screen'; payload: unknown }
  | { type: 'ping' };

// Server -> Client WebSocket messages
export type ServerWsMessage =
  | { type: 'room:joined'; room: RoomState; youId: string; messages: ChatMessage[]; media: SharedMediaItem[] }
  | { type: 'room:error'; code: string; message: string }
  | { type: 'room:state'; room: RoomState }
  | { type: 'player:joined'; player: PlayerState }
  | { type: 'player:left'; playerId: string; newHostId?: string }
  | { type: 'player:updated'; player: PlayerState }
  | { type: 'player:reaction'; playerId: string; emoji: string; timestamp: number }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'media:added'; item: SharedMediaItem }
  | { type: 'media:removed'; mediaId: string }
  | { type: 'webrtc:signal'; fromId: string; channel: 'voice' | 'screen'; payload: unknown }
  | { type: 'pong'; serverTime: number };
