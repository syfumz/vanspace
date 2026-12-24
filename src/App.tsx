import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RotateCw, X } from 'lucide-react';
import type {
  CameraPreset,
  CharacterConfig,
  InteractiveTarget,
  PlayerState,
  RoomState,
  TimeOfDay,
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
import { TV_OVERLAY_HEIGHT, TV_OVERLAY_WIDTH, VanViewport } from './components/VanViewport';
import { TvYouTubePlayer, type YTPlayerHandle } from './components/TvYouTubePlayer';
import type { YouTubeErrorInfo, YouTubeOEmbedMeta, YouTubePlayerStatus } from './shared/youtube';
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

interface WebKitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface WebKitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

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
  const [screenVideoEl, setScreenVideoEl] = useState<HTMLVideoElement | null>(null);

  // Persistent YouTube TV state so playback continues when MediaPanel is closed
  const [ytStatus, setYtStatus] = useState<YouTubePlayerStatus>('idle');
  const [ytErrorInfo, setYtErrorInfo] = useState<YouTubeErrorInfo | null>(null);
  const [ytMeta, setYtMeta] = useState<YouTubeOEmbedMeta | null>(null);
  const [focusUrlNonce, setFocusUrlNonce] = useState(0);
  const [ytPlayerHandle, setYtPlayerHandle] = useState<YTPlayerHandle | null>(null);
  const [tvSeekNonce, setTvSeekNonce] = useState(0);
  const [tvSeekTarget, setTvSeekTarget] = useState(0);

  const audioRef = useRef<VanAudioEngine | null>(null);
  const tvOverlayRef = useRef<HTMLDivElement | null>(null);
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
    if (mp.activeScreenStream) {
      let el = screenVideoEl;
      if (!el) {
        el = document.createElement('video');
        el.autoplay = true;
        el.playsInline = true;
        el.muted = true;
        setScreenVideoEl(el);
      }
      el.srcObject = mp.activeScreenStream;
      void el.play().catch(() => {});
    } else if (screenVideoEl) {
      screenVideoEl.srcObject = null;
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

  // Clear stale YouTube status/error when TV returns to standby / switches away from YouTube
  useEffect(() => {
    if (!mp.room || mp.room.tv.mode !== 'youtube' || !mp.room.tv.videoId) {
      setYtStatus('idle');
      setYtErrorInfo(null);
      setYtMeta(null);
    }
  }, [mp.room?.tv.mode, mp.room?.tv.videoId]);

  // Enter room helper
  const enterRoom = useCallback(
    (code: string, fromUserGesture = true, localOpts?: { name?: string; timeOfDay?: TimeOfDay; forceLocal?: boolean }) => {
      if (fromUserGesture) {
        audioRef.current?.unlock();
        audioRef.current?.playSfx('soft');
      }
      setTitleModal('none');
      setActivePanel('none');
      setMode('playing');
      mp.connectToRoom(normalizeRoomCode(code), localOpts);
    },
    [mp.connectToRoom],
  );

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

  // Keyboard shortcuts (Enter/Space on title, H to toggle HUD in van, Escape closes modals/panels)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        if (titleModal !== 'none') {
          setPreviewChar(null);
          setTitleModal('none');
          return;
        }
        if (showSettingsInVan) {
          setShowSettingsInVan(false);
          return;
        }
        if (activePanel !== 'none') {
          setPreviewChar(null);
          setActivePanel('none');
          return;
        }
      }

      if (mode === 'title' && titleModal === 'none' && !inInput && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        enterRoom(DEFAULT_PUBLIC_ROOM);
        return;
      }

      if (mode === 'playing' && !inInput && (e.key === 'h' || e.key === 'H')) {
        setHudHidden((h) => !h);
        return;
      }

      if (mode === 'playing' && !inInput && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, enterRoom, mode, showSettingsInVan, titleModal]);

  // Fullscreen listener (standard + WebKit prefix)
  useEffect(() => {
    const wkDoc = document as WebKitDocument;
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement || wkDoc.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);

  const toggleFullscreen = async () => {
    const wkDoc = document as WebKitDocument;
    const wkRoot = document.documentElement as WebKitElement;
    try {
      if (!document.fullscreenElement && !wkDoc.webkitFullscreenElement) {
        if (wkRoot.requestFullscreen) {
          await wkRoot.requestFullscreen();
        } else if (wkRoot.webkitRequestFullscreen) {
          await wkRoot.webkitRequestFullscreen();
        } else {
          showError('Fullscreen mode is not supported by this browser.');
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (wkDoc.webkitExitFullscreen) {
          await wkDoc.webkitExitFullscreen();
        }
      }
    } catch {
      showError('Fullscreen could not be toggled in this browser or embedded window.');
    }
  };

  const leaveToMenu = () => {
    mp.leaveRoom();
    setActivePanel('none');
    setShowSettingsInVan(false);
    setHudHidden(false);
    setYtStatus('idle');
    setYtErrorInfo(null);
    setYtMeta(null);
    setMediaImageEl(null);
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

  // Fallback preview room & character shown while on Title screen or during initial connect handshake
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

  const youPlayer = displayedRoom.players.find((p) => p.id === mp.youId) ?? null;
  const isHost = Boolean(youPlayer?.isHost || displayedRoom.hostId === mp.youId);
  const isSeated = (youPlayer?.seatIndex ?? -1) >= 0;

  const canControlTv = !mp.room || isHost || mp.room.settings.allowGuestTVControl;
  const canShareScreen = !mp.room || isHost || mp.room.settings.allowGuestScreenShare;
  const canControlRadio = !mp.room || isHost || mp.room.settings.allowGuestRadio;
  const canControlAtmosphere = !mp.room || isHost || mp.room.settings.allowGuestAtmosphere;

  const toggleSit = useCallback((preferredSeat?: number) => {
    audioRef.current?.unlock();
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
      if (canControlRadio) {
        mp.updateRadio({ isPlaying: !displayedRoom.radio.isPlaying });
      }
      setActivePanel('atmosphere');
    } else if (target === 'lamp') {
      audioRef.current?.playSfx('switch');
      if (canControlAtmosphere) {
        mp.updateLamp({ isOn: !displayedRoom.lamp.isOn });
      }
    } else if (target === 'sofa') {
      if (isSeated) toggleSit();
      else toggleSit(seatCycleRef.current++ % 3);
    } else if (target === 'passengerSeat') {
      toggleSit(3);
    } else if (target === 'table') {
      audioRef.current?.playSfx('mug');
      mp.updateTable({
        lanternOn: !displayedRoom.table.lanternOn,
        mugSteam: !displayedRoom.table.mugSteam,
      });
    } else if (target === 'window' && uv) {
      audioRef.current?.playSfx('wipe');
      mp.wipeWindow(uv.x, uv.y, 0.1);
    }
  }, [canControlAtmosphere, canControlRadio, displayedRoom.lamp.isOn, displayedRoom.radio.isPlaying, displayedRoom.table.lanternOn, displayedRoom.table.mugSteam, isSeated, mp, toggleSit]);

  const handleSeekTv = useCallback((seconds: number) => {
    setTvSeekTarget(seconds);
    setTvSeekNonce((n) => n + 1);
  }, []);

  const handleTryAnotherVideo = useCallback(() => {
    setYtStatus('idle');
    setYtErrorInfo(null);
    setYtMeta(null);
    setActivePanel('media');
    setFocusUrlNonce((n) => n + 1);
    mp.updateTv({
      mode: 'idle',
      videoId: null,
      youtubeUrl: '',
      title: 'Standby — Cozy Rain Channel',
      isPlaying: false,
      currentTime: 0,
      activeMediaId: null,
    });
  }, [mp.updateTv]);

  const handleUserPlaybackChange = useCallback(
    (playing: boolean, currentTime: number) => {
      mp.updateTv({ isPlaying: playing, currentTime });
    },
    [mp.updateTv],
  );

  const showYoutubePlayer = mode === 'playing' && displayedRoom.tv.mode === 'youtube' && Boolean(displayedRoom.tv.videoId);
  const tvInteractive = !showSettingsInVan && activePanel !== 'privacy' && activePanel !== 'character';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#14100e]">
      {/* Isolated Full-Bleed 3D Camper Van Viewport */}
      <VanViewport
        room={displayedRoom}
        players={previewPlayers}
        youId={mp.youId}
        cameraPreset={cameraPreset}
        isTitleMode={mode === 'title'}
        isSeated={isSeated}
        hudHidden={hudHidden}
        quality={prefs.quality}
        cameraSensitivity={prefs.cameraSensitivity}
        showPlayerLabels={prefs.showPlayerLabels}
        screenVideoEl={screenVideoEl}
        mediaImageEl={mediaImageEl}
        tvOverlayRef={tvOverlayRef}
        onInteract={handleSceneInteract}
        onWipeWindow={(uv) => mp.wipeWindow(uv.x, uv.y, 0.085)}
      />

      {/* Persistent live YouTube player mapped pixel-accurately onto the 3D TV screen inside the van */}
      <div
        ref={tvOverlayRef}
        data-testid="tv-youtube-overlay"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: `${TV_OVERLAY_WIDTH}px`,
          height: `${TV_OVERLAY_HEIGHT}px`,
          transformOrigin: '0 0',
          visibility: 'hidden',
          opacity: 0,
          zIndex: 10,
          pointerEvents: showYoutubePlayer && tvInteractive ? 'auto' : 'none',
          willChange: 'transform',
          overflow: 'hidden',
          borderRadius: '2px',
          backgroundColor: '#090807',
        }}
      >
        {showYoutubePlayer && displayedRoom.tv.videoId && (
          <TvYouTubePlayer
            videoId={displayedRoom.tv.videoId}
            isPlaying={displayedRoom.tv.isPlaying}
            volume={prefs.audio.muted ? 0 : displayedRoom.tv.volume * prefs.audio.video}
            startSeconds={
              tvSeekNonce > 0
                ? tvSeekTarget
                : Math.floor(
                    displayedRoom.tv.currentTime +
                      (displayedRoom.tv.isPlaying ? Math.max(0, (Date.now() - displayedRoom.tv.updatedAt) / 1000) : 0),
                  )
            }
            seekNonce={tvSeekNonce}
            interactive={tvInteractive}
            onStatusChange={setYtStatus}
            onError={setYtErrorInfo}
            onMetaLoaded={setYtMeta}
            onTryAnotherVideo={handleTryAnotherVideo}
            onPlayerHandle={setYtPlayerHandle}
            onUserPlaybackChange={handleUserPlaybackChange}
          />
        )}
      </div>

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
        <CreateRoomModal
          hostId={profile.id}
          onClose={() => setTitleModal('none')}
          onRoomCreated={(code, localOpts) => enterRoom(code, true, localOpts)}
        />
      )}
      {mode === 'title' && titleModal === 'join' && (
        <JoinRoomModal onClose={() => setTitleModal('none')} onJoin={(code) => enterRoom(code, true)} />
      )}
      {mode === 'title' && titleModal === 'public' && (
        <PublicRoomsModal onClose={() => setTitleModal('none')} onJoin={(code) => enterRoom(code, true)} />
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
            room={displayedRoom}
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
            onToggleFullscreen={() => void toggleFullscreen()}
            onLeave={leaveToMenu}
            onNotify={showError}
          />

          {activePanel === 'chat' && (
            <ChatDrawer
              messages={mp.messages}
              players={displayedRoom.players}
              youId={mp.youId}
              peerVolumes={mp.peerVolumes}
              onClose={() => setActivePanel('none')}
              onSendChat={mp.sendChat}
              onEmote={mp.sendEmote}
              onReaction={mp.sendReaction}
              onPeerVolume={mp.setPeerVolume}
            />
          )}

          {activePanel === 'media' && (
            <MediaPanel
              roomCode={displayedRoom.code}
              uploaderId={mp.youId}
              uploaderName={profile.nickname}
              isLocalMode={mp.isLocalMode}
              tv={displayedRoom.tv}
              media={mp.media}
              canControlTv={canControlTv}
              canShareScreen={canShareScreen}
              isSharingScreen={mp.isSharingScreen}
              activeScreenStream={mp.activeScreenStream}
              ytStatus={ytStatus}
              ytErrorInfo={ytErrorInfo}
              ytMeta={ytMeta}
              ytPlayerHandle={ytPlayerHandle}
              focusUrlNonce={focusUrlNonce}
              onTryAnotherVideo={handleTryAnotherVideo}
              onFocusTvCamera={() => setCameraPreset('cinema')}
              onClose={() => setActivePanel('none')}
              onUpdateTv={mp.updateTv}
              onSeekTv={handleSeekTv}
              onStartScreenShare={() => void mp.startScreenShare()}
              onStopScreenShare={mp.stopScreenShare}
              onAddLocalMedia={mp.addLocalMedia}
              onRemoveLocalMedia={mp.removeLocalMedia}
              onMediaImageLoaded={setMediaImageEl}
              onError={showError}
            />
          )}

          {activePanel === 'atmosphere' && (
            <AtmospherePanel
              timeOfDay={displayedRoom.timeOfDay}
              lamp={displayedRoom.lamp}
              radio={displayedRoom.radio}
              windowState={displayedRoom.window}
              table={displayedRoom.table}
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

          {activePanel === 'privacy' && (
            <RoomSettingsModal
              room={displayedRoom}
              isHost={isHost}
              isLocalMode={mp.isLocalMode}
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
