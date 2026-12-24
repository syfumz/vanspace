import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RotateCw, X } from 'lucide-react';
import type {
  CameraPreset,
  CharacterConfig,
  InteractiveTarget,
  PlayerState,
  RoomState,
  UserPreferences,
  UserProfile,
} from './shared/types';
import { normalizeRoomCode, SEATS, STANDING_SPOT } from './shared/validation';
import {
  loadLocalProfile,
  loadPreferences,
  savePreferences,
  saveProfileToServer,
  syncProfileFromServer,
  updateProfileCharacter,
} from './utils/storage';
import { VanAudioEngine } from './utils/audioEngine';
import { useMultiplayer } from './hooks/useMultiplayer';
import { VanViewport } from './components/VanViewport';
import { MainMenu } from './components/MainMenu';
import {
  AboutModal,
  CreateRoomModal,
  JoinRoomModal,
  PublicRoomsModal,
  RoomSettingsModal,
} from './components/RoomModals';
import { CharacterEditor } from './components/CharacterEditor';
import { HudDock } from './components/HudDock';
import { ChatDrawer } from './components/ChatDrawer';
import { MediaPanel } from './components/MediaPanel';
import { AtmospherePanel } from './components/AtmospherePanel';
import { SettingsModal } from './components/SettingsModal';

const DEFAULT_PUBLIC_ROOM = 'RAINY1';

type TitleModal = 'none' | 'create' | 'join' | 'public' | 'character' | 'settings' | 'about';
type ActivePanel = 'none' | 'chat' | 'media' | 'atmosphere' | 'character' | 'privacy';

export default function App() {
  const [profile, setProfile] = useState<UserProfile>(() => loadLocalProfile());
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [mode, setMode] = useState<'title' | 'playing'>('title');
  const [titleModal, setTitleModal] = useState<TitleModal>('none');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [showSettingsInVan, setShowSettingsInVan] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('lounge');
  const [hudHidden, setHudHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);
  const [dismissLandscape, setDismissLandscape] = useState(false);
  const [previewChar, setPreviewChar] = useState<CharacterConfig | null>(null);
  const [mediaImageEl, setMediaImageEl] = useState<HTMLImageElement | null>(null);

  const audioRef = useRef<VanAudioEngine | null>(null);
  const screenVideoElRef = useRef<HTMLVideoElement | null>(null);
  const seatCycleRef = useRef(0);

  if (!audioRef.current) {
    audioRef.current = new VanAudioEngine();
  }

  const showError = useCallback((msg: string) => {
    setToastError(msg);
  }, []);

  const mp = useMultiplayer({
    userId: profile.id,
    nickname: profile.nickname,
    character: profile.character,
    voiceVolume: prefs.audio.muted ? 0 : prefs.audio.voice,
    onError: showError,
  });

  // Sync profile from backend once on boot
  useEffect(() => {
    let active = true;
    void syncProfileFromServer(profile).then((synced) => {
      if (active) setProfile(synced);
    });
    return () => {
      active = false;
      audioRef.current?.dispose();
    };
  }, []);

  // Sync document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = mode;
  }, [mode]);

  // Keep audio engine synced to preferences & room state
  useEffect(() => {
    audioRef.current?.setSettings(prefs.audio);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    if (mp.room) {
      audioRef.current?.setEnvironment(mp.room.window.rainIntensity, mp.room.timeOfDay);
      audioRef.current?.setRadio(mp.room.radio.isPlaying, mp.room.radio.stationIndex, mp.room.radio.volume);
    }
  }, [mp.room?.window.rainIntensity, mp.room?.timeOfDay, mp.room?.radio.isPlaying, mp.room?.radio.stationIndex, mp.room?.radio.volume]);

  // Keep hidden video element fed for 3D TV screen-share WebGL VideoTexture
  useEffect(() => {
    if (!screenVideoElRef.current) {
      const el = document.createElement('video');
      el.autoplay = true;
      el.playsInline = true;
      el.muted = true;
      screenVideoElRef.current = el;
    }
    if (mp.activeScreenStream) {
      screenVideoElRef.current.srcObject = mp.activeScreenStream;
      void screenVideoElRef.current.play().catch(() => {});
    } else {
      screenVideoElRef.current.srcObject = null;
    }
  }, [mp.activeScreenStream]);

  // Tell multiplayer hook whether chat drawer is open (for unread count)
  useEffect(() => {
    mp.setChatOpen(activePanel === 'chat');
  }, [activePanel, mp.setChatOpen]);

  // Auto-dismiss error toast after 5.5s
  useEffect(() => {
    if (!toastError) return;
    const t = window.setTimeout(() => setToastError(null), 5500);
    return () => clearTimeout(t);
  }, [toastError]);

  // Enter room helper
  const enterRoom = useCallback((code: string, fromUserGesture = true) => {
    if (fromUserGesture) {
      audioRef.current?.unlock();
      audioRef.current?.playSfx('soft');
    }
    setTitleModal('none');
    setActivePanel('none');
    setMode('playing');
    mp.connectToRoom(normalizeRoomCode(code));
  }, [mp.connectToRoom]);

  // Handle ?autostart=1 or ?room=CODE invite links on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get('room');
    const auto = params.get('autostart');
    if (inviteRoom) {
      enterRoom(inviteRoom, false);
    } else if (auto === '1') {
      enterRoom(DEFAULT_PUBLIC_ROOM, false);
    }
  }, []);

  // Keyboard shortcuts (Enter/Space on title, H to toggle HUD in van, Escape closes panel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (mode === 'title' && titleModal === 'none' && !inInput && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        enterRoom(DEFAULT_PUBLIC_ROOM);
        return;
      }

      if (mode === 'playing' && !inInput) {
        if (e.key === 'h' || e.key === 'H') {
          setHudHidden((h) => !h);
        } else if (e.key === 'Escape') {
          if (showSettingsInVan) setShowSettingsInVan(false);
          else if (activePanel !== 'none') setActivePanel('none');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, enterRoom, mode, showSettingsInVan, titleModal]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  const leaveToMenu = () => {
    mp.leaveRoom();
    setActivePanel('none');
    setShowSettingsInVan(false);
    setHudHidden(false);
    setMode('title');
  };

  const handleSaveCharacter = useCallback((nickname: string, config: CharacterConfig) => {
    setPreviewChar(null);
    const updated = updateProfileCharacter(profile, nickname, config);
    setProfile(updated);
    void saveProfileToServer(updated);
    if (mode === 'playing') {
      mp.updateCharacter(updated.nickname, updated.character);
    }
  }, [mode, mp.updateCharacter, profile]);

  const youPlayer = mp.room?.players.find((p) => p.id === mp.youId) ?? null;
  const isHost = Boolean(youPlayer?.isHost || (mp.room && mp.room.hostId === mp.youId));
  const isSeated = (youPlayer?.seatIndex ?? -1) >= 0;

  const canControlTv = !mp.room || isHost || mp.room.settings.allowGuestTVControl;
  const canShareScreen = !mp.room || isHost || mp.room.settings.allowGuestScreenShare;
  const canControlRadio = !mp.room || isHost || mp.room.settings.allowGuestRadio;
  const canControlAtmosphere = !mp.room || isHost || mp.room.settings.allowGuestAtmosphere;

  const toggleSit = useCallback((preferredSeat?: number) => {
    audioRef.current?.playSfx('sit');
    if (isSeated && preferredSeat === undefined) {
      mp.movePlayer(STANDING_SPOT.x, 0, STANDING_SPOT.z, STANDING_SPOT.rotationY, -1, 'idle');
      return;
    }
    const idx = preferredSeat !== undefined ? preferredSeat : (seatCycleRef.current++ % 3);
    const seat = SEATS[idx] ?? SEATS[0];
    mp.movePlayer(seat.x, seat.y, seat.z, seat.rotationY, seat.index, 'sit');
  }, [isSeated, mp.movePlayer]);

  // Interactive 3D object handler
  const handleSceneInteract = useCallback((target: InteractiveTarget, uv?: { x: number; y: number }) => {
    audioRef.current?.unlock();
    if (target === 'tv') {
      audioRef.current?.playSfx('soft');
      setActivePanel('media');
    } else if (target === 'radio') {
      audioRef.current?.playSfx('switch');
      if (mp.room && canControlRadio) {
        mp.updateRadio({ isPlaying: !mp.room.radio.isPlaying });
      }
      setActivePanel('atmosphere');
    } else if (target === 'lamp') {
      audioRef.current?.playSfx('switch');
      if (mp.room && canControlAtmosphere) {
        mp.updateLamp({ isOn: !mp.room.lamp.isOn });
      }
    } else if (target === 'sofa') {
      if (isSeated) toggleSit();
      else toggleSit(seatCycleRef.current++ % 3);
    } else if (target === 'passengerSeat') {
      toggleSit(3);
    } else if (target === 'table') {
      audioRef.current?.playSfx('mug');
      if (mp.room) {
        mp.updateTable({
          lanternOn: !mp.room.table.lanternOn,
          mugSteam: !mp.room.table.mugSteam || true,
        });
      }
    } else if (target === 'window' && uv) {
      audioRef.current?.playSfx('wipe');
      mp.wipeWindow(uv.x, uv.y, 0.1);
    }
  }, [canControlAtmosphere, canControlRadio, isSeated, mp, toggleSit]);

  // Fallback preview room & character shown while on Title screen so the 3D van always feels alive
  const previewPlayers = useMemo<PlayerState[]>(() => {
    if (mode === 'playing' && mp.room) {
      return mp.room.players.map((p) =>
        p.id === mp.youId && previewChar ? { ...p, character: previewChar } : p,
      );
    }
    return [
      {
        id: profile.id,
        nickname: profile.nickname,
        character: previewChar ?? profile.character,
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
        joinedAt: 0,
      },
    ];
  }, [mode, mp.room, mp.youId, previewChar, profile]);

  const fallbackRoom: RoomState = useMemo(
    () => ({
      id: 'preview',
      code: DEFAULT_PUBLIC_ROOM,
      name: 'Rainy Overlook',
      type: 'public',
      description: '',
      hostId: profile.id,
      createdAt: 0,
      timeOfDay: 'night',
      tv: {
        mode: 'idle',
        youtubeUrl: '',
        videoId: null,
        title: 'Rainy Overlook',
        isPlaying: false,
        currentTime: 0,
        updatedAt: 0,
        volume: 0.7,
        controllerId: null,
        screenSharerId: null,
        activeMediaId: null,
        activeMediaPage: 1,
      },
      radio: { isPlaying: false, stationIndex: 0, volume: 0.55 },
      lamp: { isOn: true, intensity: 1.0, warmth: 0.85 },
      window: { fogLevel: 0.48, rainIntensity: 0.76, curtainOpen: 0.86, wipeSeed: 1, clearedPatches: [] },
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
      players: previewPlayers,
    }),
    [previewPlayers, profile.id],
  );

  const displayedRoom = mode === 'playing' && mp.room ? mp.room : fallbackRoom;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#14100e]">
      {/* Isolated Full-Bleed 3D Camper Van Viewport */}
      <VanViewport
        room={displayedRoom}
        players={previewPlayers}
        youId={mp.youId}
        cameraPreset={cameraPreset}
        isTitleMode={mode === 'title'}
        quality={prefs.quality}
        cameraSensitivity={prefs.cameraSensitivity}
        showPlayerLabels={prefs.showPlayerLabels}
        screenVideoEl={screenVideoElRef.current}
        mediaImageEl={mediaImageEl}
        onInteract={handleSceneInteract}
        onWipeWindow={(uv) => mp.wipeWindow(uv.x, uv.y, 0.085)}
      />

      {/* Title / Main Menu Overlay */}
      {mode === 'title' && (
        <MainMenu
          nickname={profile.nickname}
          onEnterVan={() => enterRoom(DEFAULT_PUBLIC_ROOM)}
          onCreatePrivate={() => setTitleModal('create')}
          onJoinCode={() => setTitleModal('join')}
          onExplorePublic={() => setTitleModal('public')}
          onCustomize={() => setTitleModal('character')}
          onSettings={() => setTitleModal('settings')}
          onAbout={() => setTitleModal('about')}
        />
      )}

      {/* Title Modals */}
      {mode === 'title' && titleModal === 'create' && (
        <CreateRoomModal hostId={profile.id} onClose={() => setTitleModal('none')} onRoomCreated={enterRoom} />
      )}
      {mode === 'title' && titleModal === 'join' && (
        <JoinRoomModal onClose={() => setTitleModal('none')} onJoin={enterRoom} />
      )}
      {mode === 'title' && titleModal === 'public' && (
        <PublicRoomsModal onClose={() => setTitleModal('none')} onJoin={enterRoom} />
      )}
      {mode === 'title' && titleModal === 'character' && (
        <CharacterEditor
          initialNickname={profile.nickname}
          initialConfig={profile.character}
          onLivePreview={(c) => setPreviewChar(c)}
          onClose={() => {
            setPreviewChar(null);
            setTitleModal('none');
          }}
          onSave={handleSaveCharacter}
        />
      )}
      {mode === 'title' && titleModal === 'settings' && (
        <SettingsModal prefs={prefs} onChange={setPrefs} onClose={() => setTitleModal('none')} />
      )}
      {mode === 'title' && titleModal === 'about' && (
        <AboutModal onClose={() => setTitleModal('none')} />
      )}

      {/* In-Van Playing HUD & Panels */}
      {mode === 'playing' && (
        <>
          <HudDock
            room={mp.room}
            status={mp.status}
            cameraPreset={cameraPreset}
            isSeated={isSeated}
            micEnabled={mp.micEnabled}
            unreadCount={mp.unreadCount}
            isFullscreen={isFullscreen}
            hudHidden={hudHidden}
            activePanel={activePanel}
            onToggleHudHidden={() => setHudHidden((h) => !h)}
            onCameraPreset={(p) => {
              audioRef.current?.playSfx('soft');
              setCameraPreset(p);
            }}
            onToggleSit={() => toggleSit()}
            onEmote={(a) => {
              audioRef.current?.playSfx('soft');
              mp.sendEmote(a);
            }}
            onToggleMic={() => {
              audioRef.current?.unlock();
              void mp.toggleMic();
            }}
            onOpenPanel={(panel) => {
              audioRef.current?.unlock();
              setActivePanel(panel);
            }}
            onOpenSettings={() => setShowSettingsInVan(true)}
            onToggleFullscreen={toggleFullscreen}
            onLeave={leaveToMenu}
          />

          {activePanel === 'chat' && (
            <ChatDrawer
              messages={mp.messages}
              players={mp.room?.players ?? []}
              youId={mp.youId}
              peerVolumes={mp.peerVolumes}
              onClose={() => setActivePanel('none')}
              onSendChat={mp.sendChat}
              onEmote={mp.sendEmote}
              onReaction={mp.sendReaction}
              onPeerVolume={mp.setPeerVolume}
            />
          )}

          {activePanel === 'media' && mp.room && (
            <MediaPanel
              roomCode={mp.room.code}
              uploaderId={mp.youId}
              uploaderName={profile.nickname}
              tv={mp.room.tv}
              media={mp.media}
              canControlTv={canControlTv}
              canShareScreen={canShareScreen}
              videoMasterVolume={prefs.audio.muted ? 0 : prefs.audio.video}
              isSharingScreen={mp.isSharingScreen}
              activeScreenStream={mp.activeScreenStream}
              onClose={() => setActivePanel('none')}
              onUpdateTv={mp.updateTv}
              onStartScreenShare={() => void mp.startScreenShare()}
              onStopScreenShare={mp.stopScreenShare}
              onMediaImageLoaded={setMediaImageEl}
              onError={showError}
            />
          )}

          {activePanel === 'atmosphere' && mp.room && (
            <AtmospherePanel
              timeOfDay={mp.room.timeOfDay}
              lamp={mp.room.lamp}
              radio={mp.room.radio}
              windowState={mp.room.window}
              table={mp.room.table}
              canControlRadio={canControlRadio}
              canControlAtmosphere={canControlAtmosphere}
              onClose={() => setActivePanel('none')}
              onUpdateTime={mp.updateTimeOfDay}
              onUpdateLamp={mp.updateLamp}
              onUpdateRadio={mp.updateRadio}
              onUpdateWindow={mp.updateWindow}
              onUpdateTable={mp.updateTable}
            />
          )}

          {activePanel === 'character' && (
            <CharacterEditor
              initialNickname={profile.nickname}
              initialConfig={profile.character}
              onLivePreview={(c) => setPreviewChar(c)}
              onClose={() => {
                setPreviewChar(null);
                setActivePanel('none');
              }}
              onSave={handleSaveCharacter}
            />
          )}

          {activePanel === 'privacy' && mp.room && (
            <RoomSettingsModal
              room={mp.room}
              isHost={isHost}
              onClose={() => setActivePanel('none')}
              onUpdate={mp.updateSettings}
            />
          )}

          {showSettingsInVan && (
            <SettingsModal prefs={prefs} onChange={setPrefs} onClose={() => setShowSettingsInVan(false)} />
          )}

          {/* Subtle mobile portrait landscape suggestion (dismissible, non-blocking) */}
          {prefs.autoLandscapeHint && !dismissLandscape && (
            <div className="sm:hidden portrait:flex hidden fixed top-16 left-1/2 -translate-x-1/2 z-30 items-center gap-2 px-3 py-1.5 rounded-lg bg-[#1b1613] border border-[#e8a468]/30 text-[11px] text-[#e7ddd0] whitespace-nowrap">
              <RotateCw className="w-3.5 h-3.5 text-[#e8a468]" />
              Rotate to landscape for the best view
              <button
                type="button"
                aria-label="Dismiss rotate suggestion"
                onClick={() => setDismissLandscape(true)}
                className="ml-1 text-[#9c8c7c] hover:text-[#f6f0e8] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </>
      )}

      {/* Clear, plain-language error banner */}
      {toastError && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[92vw] px-4 py-2.5 rounded-lg bg-[#2c1916] border border-[#e87058]/50 text-[#f6f0e8] text-xs flex items-center gap-2.5 animate-panel-in"
        >
          <AlertCircle className="w-4 h-4 text-[#f28b75] shrink-0" />
          <span>{toastError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setToastError(null)}
            className="text-[#cbbdad] hover:text-[#f6f0e8] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
