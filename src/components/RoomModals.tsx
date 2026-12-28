import { useCallback, useEffect, useState } from 'react';
import { Copy, Check, Lock, Users, X, ArrowRight, RefreshCw, LogIn } from 'lucide-react';
import type { CharacterConfig, PublicRoomSummary, RoomSettings, RoomState, TimeOfDay } from '../shared/types';
import { isValidRoomCode, normalizeRoomCode } from '../shared/validation';
import { isFirebaseConfigured } from '../firebase';
import { useFirebaseAuth } from '../contexts/FirebaseAuthContext';
import {
  checkFirestoreRoom,
  createFirestoreRoom,
  listPublicFirestoreRooms,
} from '../services/firestoreMultiplayer';
import type { ConnectRoomOptions } from '../hooks/useMultiplayer';

interface BaseModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, subtitle, onClose, children }: BaseModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 8, 7, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-[#1b1613] border border-[#f6f0e8]/14 p-5 text-[#f6f0e8] animate-panel-in max-h-[92vh] overflow-y-auto van-scroll">
        <div className="flex items-start justify-between gap-4 mb-3.5">
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight">{title}</h2>
            {subtitle && <p className="text-xs text-[#b2a392] mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AuthGateCard({ note }: { note: string }) {
  const { authBusy, authError, signInGoogle, signInAnonymous, clearAuthError } = useFirebaseAuth();

  return (
    <div className="p-3 rounded-lg bg-[#120f0d] border border-[#e8a468]/25 flex flex-col gap-2">
      <p className="text-[11px] text-[#cbbdad] leading-snug">{note}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={authBusy || !isFirebaseConfigured}
          onClick={() => {
            clearAuthError();
            void signInGoogle();
          }}
          className="min-h-[38px] w-full px-2.5 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-60 text-[#14100e] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
        >
          <LogIn className="w-3.5 h-3.5 shrink-0" />
          {authBusy ? 'Menghubungkan...' : 'Login Google'}
        </button>
        <button
          type="button"
          disabled={authBusy || !isFirebaseConfigured}
          onClick={() => {
            clearAuthError();
            void signInAnonymous();
          }}
          className="min-h-[38px] w-full px-2.5 rounded-lg bg-[#231c18] hover:bg-[#312721] disabled:opacity-60 border border-[#f6f0e8]/12 text-[#e5d9cb] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap"
        >
          Tamu (Anonymous)
        </button>
      </div>
      {authError && <p className="text-[11px] text-[#f28b75] leading-snug">{authError}</p>}
    </div>
  );
}

export function CreateRoomModal({
  username,
  character,
  onClose,
  onRoomCreated,
}: {
  hostId?: string;
  username: string;
  character: CharacterConfig;
  onClose: () => void;
  onRoomCreated: (roomCode: string, localOpts?: ConnectRoomOptions) => void;
}) {
  const { user, authReady } = useFirebaseAuth();
  const [name, setName] = useState('Late Night Van');
  const [description, setDescription] = useState('Rain, lo-fi radio, and good company.');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('night');
  const [roomType, setRoomType] = useState<'private' | 'public'>('private');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Masukkan nama room terlebih dahulu.');
      return;
    }
    if (!user) {
      setError('Silakan login Google atau Tamu terlebih dahulu untuk membuat room online Cloud Firestore.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { roomId } = await createFirestoreRoom({
        roomName: name.trim(),
        description: description.trim(),
        visibility: roomType,
        timeOfDay,
        username,
        character,
      });
      onRoomCreated(roomId, { skipJoin: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat room di Cloud Firestore.';
      setError(msg.includes('permission') ? 'Akses Firestore ditolak. Periksa status login kamu.' : msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Create Room" subtitle="Up to 5 players · Real-time sync & WebRTC voice" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <label htmlFor="room-name" className="block text-xs text-[#cbbdad] mb-1">Room name</label>
          <input
            id="room-name"
            type="text"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] focus:border-[#e8a468] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="room-desc" className="block text-xs text-[#cbbdad] mb-1">Short description</label>
          <input
            id="room-desc"
            type="text"
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] focus:border-[#e8a468] focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-xs text-[#cbbdad] mb-1">Visibility</span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#120f0d]">
            {(['private', 'public'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setRoomType(t)}
                className={`min-h-[34px] rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  roomType === t ? 'bg-[#d98a4e] text-[#14100e]' : 'text-[#b2a392] hover:text-[#f6f0e8]'
                }`}
              >
                {t} room
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs text-[#cbbdad] mb-1">Starting time of day</span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#120f0d]">
            {(['day', 'evening', 'night'] as const).map((tod) => (
              <button
                key={tod}
                type="button"
                onClick={() => setTimeOfDay(tod)}
                className={`min-h-[34px] rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  timeOfDay === tod ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
                }`}
              >
                {tod}
              </button>
            ))}
          </div>
        </div>

        {authReady && !user && (
          <AuthGateCard note="Login untuk membuat room multiplayer Cloud Firestore. Atau masuk Solo offline:" />
        )}

        {error && <p className="text-xs text-[#f28b75]">{error}</p>}

        <button
          type="submit"
          disabled={submitting || !user}
          className="mt-0.5 min-h-[40px] w-full rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-50 text-[#14100e] text-sm font-semibold cursor-pointer transition-colors"
        >
          {submitting ? 'Creating room...' : 'Create & Enter Van'}
        </button>
        <button
          type="button"
          onClick={() => onRoomCreated('SOLO01', { name: name.trim() || 'Solo Van', timeOfDay, forceLocal: true })}
          className="min-h-[38px] w-full rounded-lg bg-[#231c18] hover:bg-[#312721] border border-[#f6f0e8]/14 text-[#e5d9cb] text-xs font-medium cursor-pointer transition-colors"
        >
          Enter Solo Local Van (Offline)
        </button>
      </form>
    </ModalShell>
  );
}

export function JoinRoomModal({
  onClose,
  onJoin,
}: {
  onClose: () => void;
  onJoin: (roomCode: string, localOpts?: ConnectRoomOptions) => void;
}) {
  const { user, authReady } = useFirebaseAuth();
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(code);
    if (!isValidRoomCode(normalized)) {
      setError('Masukkan kode room yang valid (4–8 huruf/angka).');
      return;
    }
    if (!user) {
      setError('Silakan login terlebih dahulu untuk bergabung ke room multiplayer Cloud Firestore.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const info = await checkFirestoreRoom(normalized);
      if (!info.exists) {
        if (info.status === 'empty_pending_cleanup' || info.status === 'deleting') {
          setError('Room ini sudah tidak aktif atau sedang dibersihkan.');
        } else {
          setError('Kode room tidak ditemukan.');
        }
        return;
      }
      if (info.isFull) {
        setError('Room ini sudah penuh (5/5 pemain).');
        return;
      }
      if (info.isLocked) {
        setError('Room ini sedang dikunci oleh host.');
        return;
      }
      onJoin(normalized);
    } catch {
      setError('Gagal memeriksa room Cloud Firestore. Periksa koneksi atau gunakan Solo lokal.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <ModalShell title="Join With Code" subtitle="Enter an invitation code from a friend" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {authReady && !user && (
          <AuthGateCard note="Login untuk bergabung ke room teman melalui Cloud Firestore." />
        )}
        <div>
          <label htmlFor="join-code" className="block text-xs text-[#cbbdad] mb-1.5">Room code</label>
          <input
            id="join-code"
            type="text"
            autoFocus
            value={code}
            maxLength={8}
            placeholder="e.g. RAINY1"
            onChange={(e) => setCode(normalizeRoomCode(e.target.value))}
            className="w-full min-h-[48px] px-4 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-lg font-mono tracking-[0.2em] text-center text-[#f6f0e8] uppercase focus:border-[#e8a468] focus:outline-none"
          />
        </div>
        {error && <p className="text-xs text-[#f28b75]">{error}</p>}
        <button
          type="submit"
          disabled={checking || !user}
          className="min-h-[44px] w-full rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-50 text-[#14100e] text-sm font-semibold cursor-pointer transition-colors"
        >
          {checking ? 'Checking room...' : 'Enter Room'}
        </button>
        <button
          type="button"
          onClick={() => onJoin('SOLO01', { forceLocal: true })}
          className="min-h-[40px] w-full rounded-lg bg-[#231c18] hover:bg-[#312721] border border-[#f6f0e8]/14 text-[#e5d9cb] text-xs font-medium cursor-pointer transition-colors"
        >
          Enter Solo Local Van (Offline)
        </button>
      </form>
    </ModalShell>
  );
}

export function PublicRoomsModal({
  onClose,
  onJoin,
}: {
  onClose: () => void;
  onJoin: (roomCode: string, localOpts?: ConnectRoomOptions) => void;
}) {
  const { user, authReady } = useFirebaseAuth();
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setRooms([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listPublicFirestoreRooms();
      setRooms(list);
    } catch {
      setError('Gagal memuat daftar room publik dari Cloud Firestore.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ModalShell title="Public Rooms" subtitle="Open vans ready to join right now" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {authReady && !user && (
          <div className="flex flex-col gap-3">
            <AuthGateCard note="Login untuk melihat daftar room publik aktif dari Cloud Firestore." />
            <button
              type="button"
              onClick={() => onJoin('RAINY1', { forceLocal: true })}
              className="min-h-[40px] w-full px-4 rounded-lg bg-[#231c18] hover:bg-[#312721] border border-[#f6f0e8]/14 text-[#e5d9cb] text-xs font-medium cursor-pointer"
            >
              Enter Rainy Overlook (Solo Offline)
            </button>
          </div>
        )}

        {user && (
          <>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void load()}
                className="text-xs text-[#cbbdad] hover:text-[#f6f0e8] flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>

            {loading && <p className="text-sm text-[#b2a392] py-6 text-center">Loading open vans...</p>}
            {error && (
              <div className="flex flex-col items-center gap-3 py-4 text-center">
                <p className="text-xs text-[#f28b75]">{error}</p>
                <button
                  type="button"
                  onClick={() => onJoin('RAINY1', { forceLocal: true })}
                  className="min-h-[40px] px-4 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-xs font-semibold cursor-pointer"
                >
                  Enter Rainy Overlook (Solo)
                </button>
              </div>
            )}

            {!loading && !error && rooms.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <p className="text-sm text-[#b2a392]">Belum ada room publik yang aktif.</p>
                <p className="text-[11px] text-[#9c8c7c]">Buat room publik baru atau masuk mode Solo.</p>
              </div>
            )}
          </>
        )}

        {!loading && rooms.map((r) => {
          const isFull = r.playerCount >= r.maxPlayers;
          return (
            <div
              key={r.code}
              className="p-4 rounded-lg bg-[#231c18] border border-[#f6f0e8]/10 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#f6f0e8] truncate">{r.name}</div>
                <div className="text-xs text-[#b2a392] mt-0.5 line-clamp-1">{r.description}</div>
                <div className="text-[11px] text-[#9c8c7c] mt-1.5 flex items-center gap-2 font-mono tabular-nums">
                  <span>{r.code}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{r.timeOfDay}</span>
                  <span aria-hidden="true">·</span>
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {r.playerCount}/{r.maxPlayers}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={isFull || r.isLocked}
                onClick={() => onJoin(r.code)}
                className="min-h-[40px] px-3.5 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:bg-[#3a3029] disabled:text-[#8e7f6f] text-[#14100e] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                {r.isLocked ? <Lock className="w-3.5 h-3.5" /> : isFull ? 'Full' : <>Join <ArrowRight className="w-3.5 h-3.5" /></>}
              </button>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}

export function RoomSettingsModal({
  room,
  isHost,
  isLocalMode,
  onClose,
  onUpdate,
}: {
  room: RoomState;
  isHost: boolean;
  isLocalMode?: boolean;
  onClose: () => void;
  onUpdate: (patch: Partial<RoomSettings>) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const inviteUrl = `${window.location.origin}?room=${room.code}`;

  const copyInvite = async () => {
    setCopyError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = inviteUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } else {
          setCopyError(inviteUrl);
        }
      } catch {
        setCopyError(inviteUrl);
      }
    }
  };

  const toggles: Array<{ key: keyof RoomSettings; label: string; desc: string }> = [
    { key: 'isLocked', label: 'Lock Room', desc: 'Prevent new players from joining with the code' },
    { key: 'allowGuestTVControl', label: 'Guests Control TV', desc: 'Allow friends to change YouTube & playback' },
    { key: 'allowGuestScreenShare', label: 'Guests Share Screen', desc: 'Allow friends to broadcast their screen to TV' },
    { key: 'allowGuestRadio', label: 'Guests Control Radio', desc: 'Allow anyone to change radio station' },
    { key: 'allowGuestAtmosphere', label: 'Guests Control Atmosphere', desc: 'Lights, rain, fog, and time of day' },
    { key: 'allowVoiceChat', label: 'Enable Voice Chat', desc: 'Allow microphone peers inside this room' },
  ];

  return (
    <ModalShell title="Room & Privacy" subtitle={`${room.name} · ${room.players.length}/${room.settings.maxPlayers} players`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="p-3.5 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/10 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-[#9c8c7c]">Invite Code</div>
            <div className="font-mono text-lg tracking-[0.2em] text-[#e8a468]">{room.code}</div>
          </div>
          <button
            type="button"
            onClick={() => void copyInvite()}
            className="min-h-[40px] px-3 rounded-lg bg-[#231c18] hover:bg-[#312721] text-xs font-medium text-[#f6f0e8] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#7c9678]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied link' : 'Copy invite'}
          </button>
        </div>

        <div className="flex flex-col divide-y divide-[#f6f0e8]/8">
          {toggles.map((t) => {
            const val = Boolean(room.settings[t.key]);
            return (
              <label key={t.key} className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="text-sm text-[#f6f0e8]">{t.label}</div>
                  <div className="text-xs text-[#9c8c7c]">{t.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={val}
                  disabled={!isHost}
                  onChange={(e) => onUpdate({ [t.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#d98a4e] shrink-0"
                />
              </label>
            );
          })}
        </div>

        {copyError && (
          <p className="text-[11px] text-[#cbbdad] break-all">
            Copy manually: <span className="font-mono text-[#e8a468]">{copyError}</span>
          </p>
        )}

        {isLocalMode && (
          <p className="text-xs text-[#cbbdad]">
            Solo (Offline) mode: Pengaturan privasi diterapkan untuk sesi lokal ini. Login Google untuk sinkronisasi online Cloud Firestore.
          </p>
        )}

        {!isHost && (
          <p className="text-xs text-[#9c8c7c]">Only the room host can modify privacy permissions.</p>
        )}
      </div>
    </ModalShell>
  );
}

export function AboutModal({ onClose }: { onClose: () => void }) {
  return (
    <ModalShell title="About VANSPACE" subtitle="Your Little Space, Anywhere." onClose={onClose}>
      <div className="flex flex-col gap-4 text-sm text-[#cbbdad] leading-relaxed">
        <p>
          VANSPACE is a calm 3D multiplayer hangout simulator set inside a modern camper van parked above a rainy valley. No timers, no complex missions — just a warm place to gather with friends.
        </p>
        <div className="space-y-2 text-xs text-[#b2a392] border-t border-[#f6f0e8]/10 pt-3">
          <p><strong className="text-[#f6f0e8]">Interactive Cabin:</strong> Click the TV, radio, window glass (drag to wipe condensation), pendant lamp, doors, windows, fridge, cabinets, or table decor.</p>
          <p><strong className="text-[#f6f0e8]">Cloud Firestore Multiplayer:</strong> Up to 5 friends per room synced in real time via Firebase Cloud Firestore & Firebase Auth, with WebRTC voice/screen signaling and scheduled Cloud Functions cleanup for inactive rooms.</p>
          <p><strong className="text-[#f6f0e8]">Offline Solo Mode:</strong> You can always enter the van solo offline without signing in.</p>
        </div>
      </div>
    </ModalShell>
  );
}
