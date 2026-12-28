import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RotateCw, X } from 'lucide-react';
import type {
  AudioSettings,
  CharacterConfig,
  EnvironmentPreset,
  InteractiveTarget,
  PlayerState,
  RainPreset,
  RoomState,
  TimeOfDay,
  UserPreferences,
  UserProfile,
} from './shared/types';
import { computeEffectiveGain, computeYouTubeAudioTarget } from './shared/audioMixer';
import { getRainPresetConfig, inferRainPresetFromIntensity, ENVIRONMENT_OPTIONS } from './shared/environment';
import { getTravelStatusLabel, type TravelPhase } from './shared/travelEngine';
import { getZoneDefinition, type WorldZoneId } from './shared/worldZones';
import type { RoadEventType } from './shared/roadEvents';
import { normalizeRoomCode, SEATS, STANDING_SPOT } from './shared/validation';
import {
  DEFAULT_CABIN_STATE,
  getInteractablePrompt,
  normalizeCabinState,
  toggleCabinTarget,
  type CabinInteractState,
} from './shared/cabinInteractables';
import {
  loadLocalProfile,
  loadPreferences,
  savePreferences,
  saveProfileToServer,
  syncProfileFromServer,
  updateProfileCharacter,
} from './utils/storage';
import { VanAudioEngine } from './utils/audioEngine';
import { useMultiplayer, type ConnectRoomOptions } from './hooks/useMultiplayer';
import { useFirebaseAuth } from './contexts/FirebaseAuthContext';
import {
  TV_OVERLAY_HEIGHT,
  TV_OVERLAY_WIDTH,
  VanViewport,
  type TravelStatusSnapshot,
} from './components/VanViewport';
import { TvYouTubePlayer, type YTPlayerHandle } from './components/TvYouTubePlayer';
import type { YouTubeErrorInfo, YouTubeOEmbedMeta, YouTubePlayerStatus } from './shared/youtube';
import type { PovPresetId } from './shared/cameraBounds';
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
import {
  clampRelaxVolume,
  createInitialRestModeState,
  enterRelaxMode,
  enterSleepMode,
  exitRestMode,
  type RelaxSoundscape,
  type RestModeState,
} from './shared/restMode';
import { AtmospherePanel } from './components/AtmospherePanel';
import { CampingPanel } from './components/CampingPanel';
import { RestModePanel } from './components/RestModePanel';
import { SettingsModal } from './components/SettingsModal';
import {
  beginParking,
  beginReturnToTravel,
  campingTimeToRoomTime,
  createInitialCampingState,
  exitCampingMode,
  finishParking,
  finishReturnToTravel,
  getCampingActivityLabel,
  getCampingLocation,
  getCampingStatusBadge,
  type CampingLocationId,
  type CampingState,
  type CampingTimePreset,
} from './shared/camping';

const DEFAULT_PUBLIC_ROOM = 'RAINY1';

type TitleModal = 'none' | 'create' | 'join' | 'public' | 'character' | 'settings' | 'about';
type ActivePanel = 'none' | 'chat' | 'media' | 'atmosphere' | 'rest' | 'camping' | 'character' | 'privacy';

interface WebKitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface WebKitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export default function App() {
  const { user: authUser, authBusy, signInGoogle, signOut: signOutAuth } = useFirebaseAuth();
  const [profile, setProfile] = useState<UserProfile>(() => loadLocalProfile());
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [mode, setMode] = useState<'title' | 'playing'>('title');
  const [titleModal, setTitleModal] = useState<TitleModal>('none');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [showSettingsInVan, setShowSettingsInVan] = useState(false);
  const [isFocusTv, setIsFocusTv] = useState(false);
  const [activePov, setActivePov] = useState<PovPresetId>('default');
  const [restMode, setRestMode] = useState<RestModeState>(() => createInitialRestModeState());
  const [camping, setCamping] = useState<CampingState>(() => createInitialCampingState());
  const [parkTarget, setParkTarget] = useState<{ destination: EnvironmentPreset; nonce: number }>({
    destination: prefs.environmentPreset,
    nonce: 0,
  });
  const [viewTrigger, setViewTrigger] = useState<{ target: PovPresetId; nonce: number }>({
    target: 'default',
    nonce: 0,
  });
  const [travelTarget, setTravelTarget] = useState<{ destination: EnvironmentPreset; nonce: number }>({
    destination: prefs.environmentPreset,
    nonce: 0,
  });
  const [continuousCruise, setContinuousCruise] = useState(false);
  const [zoneJumpTarget, setZoneJumpTarget] = useState<{ zone: WorldZoneId; nonce: number }>({
    zone: 'mountain',
    nonce: 0,
  });
  const [roadEventTrigger, setRoadEventTrigger] = useState<{ event: RoadEventType; nonce: number }>({
    event: 'none',
    nonce: 0,
  });
  const [travelStatus, setTravelStatus] = useState<{
    phase: TravelPhase;
    destination: EnvironmentPreset;
    activeZone: WorldZoneId;
    eventLabel: string;
    speedKmh: number;
    progress: number;
  }>({
    phase: 'idle',
    destination: prefs.environmentPreset,
    activeZone: 'mountain',
    eventLabel: '',
    speedKmh: 0,
    progress: 0,
  });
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
  const [ytAutoplayMuted, setYtAutoplayMuted] = useState(false);
  const [playGestureNonce, setPlayGestureNonce] = useState(0);
  const [focusUrlNonce, setFocusUrlNonce] = useState(0);
  const [ytPlayerHandle, setYtPlayerHandle] = useState<YTPlayerHandle | null>(null);
  const [tvSeekNonce, setTvSeekNonce] = useState(0);
  const [tvSeekTarget, setTvSeekTarget] = useState(0);

  // Persistent interactive cabin state (doors, windows, AC, fridge, cabinets, drawers, cup holder, TV power)
  const [cabinState, setCabinState] = useState<CabinInteractState>(() => {
    try {
      const raw = localStorage.getItem('vanspace.cabinState.v1');
      if (raw) return normalizeCabinState(JSON.parse(raw));
    } catch {
      // ignore storage errors
    }
    return normalizeCabinState(DEFAULT_CABIN_STATE);
  });
  const [selectedTarget, setSelectedTarget] = useState<InteractiveTarget | null>(null);
  const [selectedUv, setSelectedUv] = useState<{ x: number; y: number } | undefined>(undefined);

  useEffect(() => {
    try {
      localStorage.setItem('vanspace.cabinState.v1', JSON.stringify(cabinState));
    } catch {
      // ignore storage errors
    }
  }, [cabinState]);

  const audioRef = useRef<VanAudioEngine | null>(null);
  const tvOverlayRef = useRef<HTMLDivElement | null>(null);
  const seatCycleRef = useRef(0);
  const departTimerRef = useRef<number | null>(null);

  if (!audioRef.current) {
    audioRef.current = new VanAudioEngine();
  }

  const updateAudioPrefs = useCallback((patch: Partial<AudioSettings>) => {
    setPrefs((prev) => {
      const nextAudio: AudioSettings = { ...prev.audio, ...patch };
      if (typeof patch.masterMuted === 'boolean') {
        nextAudio.muted = patch.masterMuted;
      } else if (typeof patch.muted === 'boolean') {
        nextAudio.masterMuted = patch.muted;
      }
      return { ...prev, audio: nextAudio };
    });
  }, []);

  const handlePlayWithGesture = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    setYtAutoplayMuted(false);
    setPlayGestureNonce((n) => n + 1);
  }, []);

  const handleChangeEnvironment = useCallback((environmentPreset: EnvironmentPreset) => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    if (departTimerRef.current !== null) {
      window.clearTimeout(departTimerRef.current);
      departTimerRef.current = null;
    }
    setCamping((prev) => (prev.active ? exitCampingMode(prev) : prev));
    setContinuousCruise(false);
    setPrefs((prev) => ({ ...prev, environmentPreset }));
    if (mode === 'playing') {
      setTravelTarget((prev) => ({ destination: environmentPreset, nonce: prev.nonce + 1 }));
    }
  }, [mode]);

  const handleToggleContinuousCruise = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    if (departTimerRef.current !== null) {
      window.clearTimeout(departTimerRef.current);
      departTimerRef.current = null;
    }
    setCamping((prev) => (prev.active ? exitCampingMode(prev) : prev));
    setContinuousCruise((prev) => !prev);
  }, []);

  const handleJumpToZone = useCallback((zone: WorldZoneId) => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    setCamping((prev) => (prev.active ? exitCampingMode(prev) : prev));
    const def = getZoneDefinition(zone);
    setPrefs((prev) => ({ ...prev, environmentPreset: def.atmospherePreset }));
    setZoneJumpTarget((prev) => ({ zone, nonce: prev.nonce + 1 }));
  }, []);

  const handleTriggerRoadEvent = useCallback((event: RoadEventType) => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('switch');
    setContinuousCruise(true);
    setRoadEventTrigger((prev) => ({ event, nonce: prev.nonce + 1 }));
  }, []);

  const handleTravelUpdate = useCallback((snap: TravelStatusSnapshot) => {
    setTravelStatus((prev) => {
      if (
        prev.phase === snap.phase &&
        prev.destination === snap.destination &&
        prev.activeZone === snap.activeZone &&
        prev.eventLabel === snap.eventLabel &&
        prev.speedKmh === snap.speedKmh &&
        Math.abs(prev.progress - snap.progress) < 0.015
      ) {
        return prev;
      }
      return {
        phase: snap.phase,
        destination: snap.destination,
        activeZone: snap.activeZone,
        eventLabel: snap.eventLabel,
        speedKmh: snap.speedKmh,
        progress: snap.progress,
      };
    });
  }, []);

  const handleThunder = useCallback((delayMs: number) => {
    audioRef.current?.scheduleThunder(delayMs, 0.9);
  }, []);

  const showError = useCallback((msg: string) => {
    setToastError(msg);
    audioRef.current?.playSfx('notify');
  }, []);

  const effectiveUserId = authUser?.uid ?? profile.id;
  const effectiveNickname = profile.nickname || authUser?.displayName || 'Traveler';

  const handleRoomRemoved = useCallback((reason: string) => {
    setToastError(reason);
    setActivePanel('none');
    setShowSettingsInVan(false);
    setMode('title');
  }, []);

  const mp = useMultiplayer({
    userId: effectiveUserId,
    nickname: effectiveNickname,
    character: profile.character,
    voiceVolume: computeEffectiveGain(prefs.audio, 'voice'),
    onError: showError,
    onRoomRemoved: handleRoomRemoved,
  });

  const handleChangeRainPreset = useCallback((rainPreset: RainPreset) => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    const cfg = getRainPresetConfig(rainPreset);
    setPrefs((prev) => ({ ...prev, rainPreset }));
    mp.updateWindow({ rainIntensity: cfg.rainIntensity, fogLevel: cfg.targetFogGlass });
  }, [mp.updateWindow]);

  // Sync profile from backend once on boot
  useEffect(() => {
    let active = true;
    void syncProfileFromServer(profile).then((synced) => {
      if (active) setProfile(synced);
    });
    return () => {
      active = false;
      if (departTimerRef.current !== null) {
        window.clearTimeout(departTimerRef.current);
        departTimerRef.current = null;
      }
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
      audioRef.current?.setRadio(mp.room.radio.isPlaying, mp.room.radio.stationIndex);
    }
  }, [mp.room?.window.rainIntensity, mp.room?.timeOfDay, mp.room?.radio.isPlaying, mp.room?.radio.stationIndex]);

  // Keep Sleep & Relax single-track procedural soundscape synced cleanly with master audio engine
  useEffect(() => {
    if (mode !== 'playing') {
      audioRef.current?.setRelaxSound(false, restMode.relaxSoundscape, restMode.relaxVolume);
      return;
    }
    audioRef.current?.setRelaxSound(restMode.relaxSoundsOn, restMode.relaxSoundscape, restMode.relaxVolume);
  }, [mode, restMode.relaxSoundsOn, restMode.relaxSoundscape, restMode.relaxVolume]);

  // Keep Camping location bed + campfire crackle strictly single-active and synced to master audio engine
  useEffect(() => {
    const active = mode === 'playing' && camping.active && camping.phase === 'parked';
    const track = getCampingLocation(camping.locationId).audioTrack;
    audioRef.current?.setCampingAudio(active, track, active && camping.campfireOn);
  }, [mode, camping.active, camping.phase, camping.locationId, camping.campfireOn]);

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
      setYtAutoplayMuted(false);
    }
  }, [mp.room?.tv.mode, mp.room?.tv.videoId]);

  // Enter room helper
  const enterRoom = useCallback(
    (code: string, fromUserGesture = true, localOpts?: ConnectRoomOptions) => {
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
        if (selectedTarget !== null) {
          setSelectedTarget(null);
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
  }, [activePanel, enterRoom, mode, selectedTarget, showSettingsInVan, titleModal]);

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

  const handleSelectPov = useCallback((preset: PovPresetId) => {
    audioRef.current?.playSfx('soft');
    setActivePov(preset);
    setIsFocusTv(preset === 'tv');
    setViewTrigger((prev) => ({ target: preset, nonce: prev.nonce + 1 }));
  }, []);

  const handleFocusTv = useCallback(() => {
    handleSelectPov('tv');
  }, [handleSelectPov]);

  const leaveToMenu = () => {
    mp.leaveRoom();
    setActivePanel('none');
    setShowSettingsInVan(false);
    setHudHidden(false);
    setActivePov('default');
    setIsFocusTv(false);
    setRestMode(createInitialRestModeState());
    if (departTimerRef.current !== null) {
      window.clearTimeout(departTimerRef.current);
      departTimerRef.current = null;
    }
    setCamping(createInitialCampingState());
    setContinuousCruise(false);
    setViewTrigger({ target: 'default', nonce: 0 });
    setTravelStatus({
      phase: 'idle',
      destination: prefs.environmentPreset,
      activeZone: 'mountain',
      eventLabel: '',
      speedKmh: 0,
      progress: 0,
    });
    setYtStatus('idle');
    setYtErrorInfo(null);
    setYtMeta(null);
    setMediaImageEl(null);
    setSelectedTarget(null);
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

  const captureRestSnapshot = useCallback(() => ({
    lamp: { ...displayedRoom.lamp },
    table: { ...displayedRoom.table },
    curtainOpen: displayedRoom.window.curtainOpen,
    tvPowerOn: cabinState.tvPowerOn,
  }), [displayedRoom.lamp, displayedRoom.table, displayedRoom.window.curtainOpen, cabinState.tvPowerOn]);

  const handleExitRestMode = useCallback(() => {
    audioRef.current?.playSfx('soft');
    setRestMode((prev) => {
      const { nextState, restoreSnapshot } = exitRestMode(prev);
      if (restoreSnapshot) {
        mp.updateLamp(restoreSnapshot.lamp);
        mp.updateTable(restoreSnapshot.table);
        setCabinState((c) => ({ ...c, tvPowerOn: restoreSnapshot.tvPowerOn }));
      }
      return nextState;
    });
  }, [mp.updateLamp, mp.updateTable]);

  const handleToggleSleepMode = useCallback(() => {
    audioRef.current?.unlock();
    if (restMode.mode === 'sleep') {
      handleExitRestMode();
      return;
    }
    const snap = captureRestSnapshot();
    audioRef.current?.playSfx('soft');
    setRestMode((prev) =>
      enterSleepMode(prev, snap, prefs.environmentPreset, displayedRoom.window.rainIntensity),
    );
    // Smoothly move camera to existing Bed POV (never teleports, preserves First-Person Look Only!)
    handleSelectPov('bed');
  }, [
    restMode.mode,
    handleExitRestMode,
    captureRestSnapshot,
    prefs.environmentPreset,
    displayedRoom.window.rainIntensity,
    handleSelectPov,
  ]);

  const handleToggleRelaxMode = useCallback(() => {
    audioRef.current?.unlock();
    if (restMode.mode === 'relax') {
      handleExitRestMode();
      return;
    }
    const snap = captureRestSnapshot();
    audioRef.current?.playSfx('soft');
    setRestMode((prev) =>
      enterRelaxMode(prev, snap, prefs.environmentPreset, displayedRoom.window.rainIntensity),
    );
  }, [
    restMode.mode,
    handleExitRestMode,
    captureRestSnapshot,
    prefs.environmentPreset,
    displayedRoom.window.rainIntensity,
  ]);

  const handleToggleAmbientLight = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('switch');
    setRestMode((prev) => ({ ...prev, ambientLightOn: !prev.ambientLightOn }));
  }, []);

  const handleToggleRelaxSounds = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('switch');
    setRestMode((prev) => ({ ...prev, relaxSoundsOn: !prev.relaxSoundsOn }));
  }, []);

  const handleSelectSoundscape = useCallback((track: RelaxSoundscape) => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('button');
    setRestMode((prev) => ({
      ...prev,
      relaxSoundscape: track,
      relaxSoundsOn: true,
    }));
  }, []);

  const handleChangeRelaxVolume = useCallback((vol: number) => {
    audioRef.current?.unlock();
    const clamped = clampRelaxVolume(vol);
    setRestMode((prev) => ({
      ...prev,
      relaxVolume: clamped,
      relaxSoundsOn: clamped > 0 ? prev.relaxSoundsOn : false,
    }));
  }, []);

  const handleEnterSleepFromMenu = useCallback(() => {
    const snap = {
      lamp: { ...fallbackRoom.lamp },
      table: { ...fallbackRoom.table },
      curtainOpen: fallbackRoom.window.curtainOpen,
      tvPowerOn: cabinState.tvPowerOn,
    };
    enterRoom(DEFAULT_PUBLIC_ROOM, true, { forceLocal: true });
    setRestMode((prev) =>
      enterSleepMode(prev, snap, prefs.environmentPreset, fallbackRoom.window.rainIntensity),
    );
    window.setTimeout(() => {
      handleSelectPov('bed');
      setActivePanel('rest');
    }, 80);
  }, [cabinState.tvPowerOn, enterRoom, fallbackRoom, handleSelectPov, prefs.environmentPreset]);

  // Camping & Parking Mode handlers (decoupled from interior design, POV, and YouTube audio)
  const handleSelectCampingLocation = useCallback(
    (locationId: CampingLocationId) => {
      audioRef.current?.unlock();
      audioRef.current?.playSfx('button');
      if (departTimerRef.current !== null) {
        window.clearTimeout(departTimerRef.current);
        departTimerRef.current = null;
      }
      const loc = getCampingLocation(locationId);
      const nextTime = camping.active ? camping.timePreset : loc.defaultTimePreset;
      setContinuousCruise(false);
      setPrefs((prev) => ({ ...prev, environmentPreset: loc.environmentPreset }));
      mp.updateTimeOfDay(campingTimeToRoomTime(nextTime));
      setCamping((prev) => beginParking(prev, locationId, displayedRoom.timeOfDay));
      setParkTarget((prev) => ({ destination: loc.environmentPreset, nonce: prev.nonce + 1 }));
    },
    [camping.active, camping.timePreset, displayedRoom.timeOfDay, mp.updateTimeOfDay],
  );

  const handleParkingArrived = useCallback(() => {
    setCamping((prev) => {
      if (!prev.active || prev.phase !== 'parking') return prev;
      audioRef.current?.playSfx('engineStop');
      return finishParking(prev);
    });
  }, []);

  const handleSelectCampingTime = useCallback(
    (preset: CampingTimePreset) => {
      audioRef.current?.unlock();
      audioRef.current?.playSfx('button');
      setCamping((prev) => ({ ...prev, timePreset: preset }));
      mp.updateTimeOfDay(campingTimeToRoomTime(preset));
    },
    [mp.updateTimeOfDay],
  );

  const handleToggleExteriorLights = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('switch');
    setCamping((prev) => ({ ...prev, exteriorLightsOn: !prev.exteriorLightsOn }));
  }, []);

  const handleToggleEngine = useCallback(() => {
    audioRef.current?.unlock();
    setCamping((prev) => {
      const nextOn = !prev.engineOn;
      audioRef.current?.playSfx(nextOn ? 'engineStart' : 'engineStop');
      return { ...prev, engineOn: nextOn };
    });
  }, []);

  const handleToggleCampingChairs = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('campGear');
    setCamping((prev) => ({ ...prev, campingChairsOpen: !prev.campingChairsOpen }));
  }, []);

  const handleToggleCampingTable = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('campGear');
    setCamping((prev) => ({ ...prev, campingTableOpen: !prev.campingTableOpen }));
  }, []);

  const handleToggleCampingLantern = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('switch');
    setCamping((prev) => ({ ...prev, campingLanternOn: !prev.campingLanternOn }));
  }, []);

  const handleToggleCampfire = useCallback(() => {
    audioRef.current?.unlock();
    setCamping((prev) => {
      const next = !prev.campfireOn;
      audioRef.current?.playSfx(next ? 'campfireIgnite' : 'soft');
      return { ...prev, campfireOn: next };
    });
  }, []);

  const handleToggleRelaxOutside = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('soft');
    setCamping((prev) => ({ ...prev, relaxingOutside: !prev.relaxingOutside }));
  }, []);

  const handleReturnToTravel = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('engineStart');
    if (departTimerRef.current !== null) {
      window.clearTimeout(departTimerRef.current);
    }
    setCabinState((prev) => (prev.sideDoorOpen ? { ...prev, sideDoorOpen: false } : prev));
    setCamping((prev) => beginReturnToTravel(prev));
    departTimerRef.current = window.setTimeout(() => {
      departTimerRef.current = null;
      setCamping((prev) => finishReturnToTravel(prev));
      setContinuousCruise(true);
      setActivePanel('none');
    }, 1400);
  }, []);

  const handleExitCamping = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.playSfx('soft');
    if (departTimerRef.current !== null) {
      window.clearTimeout(departTimerRef.current);
      departTimerRef.current = null;
    }
    if (camping.savedTimeOfDay) {
      mp.updateTimeOfDay(camping.savedTimeOfDay);
    }
    setCamping((prev) => exitCampingMode(prev));
    setActivePanel('none');
  }, [camping.savedTimeOfDay, mp.updateTimeOfDay]);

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

  // Unified interactive 3D object handler (plays SFX strictly once per state change)
  const handleSceneInteract = useCallback(
    (target: InteractiveTarget, uv?: { x: number; y: number }) => {
      audioRef.current?.unlock();
      // Check pure cabin mechanisms first (doors, windows, AC, TV power, fridge, drawers, cabinets, glovebox, cup holder)
      const res = toggleCabinTarget(cabinState, target);
      if (res.changed) {
        setCabinState(res.next);
        if (res.sfx) audioRef.current?.playSfx(res.sfx);
        return;
      }

      if (target === 'radio') {
        audioRef.current?.playSfx('switch');
        if (canControlRadio) {
          mp.updateRadio({ isPlaying: !displayedRoom.radio.isPlaying });
        }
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
      } else if (target === 'driverSeat') {
        toggleSit(4);
      } else if (target === 'table') {
        audioRef.current?.playSfx('mug');
        mp.updateTable({
          lanternOn: !displayedRoom.table.lanternOn,
          mugSteam: !displayedRoom.table.mugSteam,
        });
      } else if (target === 'window' && uv) {
        audioRef.current?.playSfx('wipe');
        mp.wipeWindow(uv.x, uv.y, 0.1);
      } else if (target === 'controlPanel') {
        audioRef.current?.playSfx('button');
        setActivePanel('atmosphere');
      }
    },
    [
      cabinState,
      canControlAtmosphere,
      canControlRadio,
      displayedRoom.lamp.isOn,
      displayedRoom.radio.isPlaying,
      displayedRoom.table.lanternOn,
      displayedRoom.table.mugSteam,
      isSeated,
      mp,
      toggleSit,
    ],
  );

  const handleSelectTarget = useCallback((target: InteractiveTarget | null, uv?: { x: number; y: number }) => {
    setSelectedTarget(target);
    setSelectedUv(uv);
    if (target) {
      audioRef.current?.unlock();
      audioRef.current?.playSfx('button');
    }
  }, []);

  const handlePromptAction = useCallback(
    (target: InteractiveTarget, actionId: string) => {
      if (actionId === 'openMedia') {
        audioRef.current?.playSfx('soft');
        setSelectedTarget(null);
        setActivePanel('media');
        return;
      }
      if (actionId === 'openAtmosphere') {
        audioRef.current?.playSfx('soft');
        setSelectedTarget(null);
        setActivePanel('atmosphere');
        return;
      }
      if (actionId === 'toggleLamp') {
        handleSceneInteract('lamp');
        return;
      }
      if (actionId === 'toggleAc') {
        handleSceneInteract('ac');
        return;
      }
      if (actionId === 'slideWindow') {
        handleSceneInteract('leftWindow');
        return;
      }
      if (actionId === 'wipe') {
        handleSceneInteract('window', selectedUv ?? { x: 0.5, y: 0.5 });
        return;
      }
      handleSceneInteract(target, selectedUv);
    },
    [handleSceneInteract, selectedUv],
  );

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

  const ytAudioTarget = useMemo(() => computeYouTubeAudioTarget(prefs.audio), [prefs.audio]);
  const showYoutubePlayer =
    mode === 'playing' && cabinState.tvPowerOn && displayedRoom.tv.mode === 'youtube' && Boolean(displayedRoom.tv.videoId);
  const tvInteractive = !showSettingsInVan && activePanel !== 'privacy' && activePanel !== 'character';

  const activePrompt = useMemo(() => {
    if (!selectedTarget || mode !== 'playing') return null;
    return getInteractablePrompt(selectedTarget, cabinState, {
      lamp: displayedRoom.lamp,
      radio: displayedRoom.radio,
      table: displayedRoom.table,
      tv: displayedRoom.tv,
      isSeated,
    });
  }, [cabinState, displayedRoom.lamp, displayedRoom.radio, displayedRoom.table, displayedRoom.tv, isSeated, mode, selectedTarget]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#14100e]">
      {/* Isolated Full-Bleed 3D Camper Van Viewport */}
      <VanViewport
        room={displayedRoom}
        players={previewPlayers}
        youId={mp.youId}
        viewTrigger={viewTrigger}
        travelTarget={travelTarget}
        continuousCruise={continuousCruise}
        zoneJumpTarget={zoneJumpTarget}
        roadEventTrigger={roadEventTrigger}
        activePov={activePov}
        isFocusTv={isFocusTv}
        isTitleMode={mode === 'title'}
        isSeated={isSeated}
        hudHidden={hudHidden}
        quality={prefs.quality}
        environmentPreset={prefs.environmentPreset}
        rainPreset={prefs.rainPreset}
        cameraSensitivity={prefs.cameraSensitivity}
        showPlayerLabels={prefs.showPlayerLabels}
        screenVideoEl={screenVideoEl}
        mediaImageEl={mediaImageEl}
        tvOverlayRef={tvOverlayRef}
        cabinState={cabinState}
        restMode={restMode}
        camping={camping}
        parkTarget={parkTarget}
        selectedTarget={selectedTarget}
        onThunder={handleThunder}
        onTunnelFactor={(f) => audioRef.current?.setTunnelAcoustic(f)}
        onTravelUpdate={handleTravelUpdate}
        onParkingArrived={handleParkingArrived}
        onManualLook={() => setIsFocusTv(false)}
        onSelectTarget={handleSelectTarget}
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
            volumePercent={ytAudioTarget.volumePercent}
            shouldMute={ytAudioTarget.shouldMute}
            startSeconds={
              tvSeekNonce > 0
                ? tvSeekTarget
                : Math.floor(
                    displayedRoom.tv.currentTime +
                      (displayedRoom.tv.isPlaying ? Math.max(0, (Date.now() - displayedRoom.tv.updatedAt) / 1000) : 0),
                  )
            }
            seekNonce={tvSeekNonce}
            playGestureNonce={playGestureNonce}
            interactive={tvInteractive}
            onStatusChange={setYtStatus}
            onError={setYtErrorInfo}
            onMetaLoaded={setYtMeta}
            onAutoplayMuted={setYtAutoplayMuted}
            onTryAnotherVideo={handleTryAnotherVideo}
            onPlayerHandle={setYtPlayerHandle}
            onUserPlaybackChange={handleUserPlaybackChange}
          />
        )}
      </div>

      {/* Gentle soft twilight edge veil during Sleep Mode (keeps Bed POV & outside scenery visible) */}
      <div
        data-testid="sleep-mode-veil"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-[1400ms] ease-in-out"
        style={{
          opacity: mode === 'playing' && restMode.mode === 'sleep' ? 1 : 0,
          background:
            'radial-gradient(ellipse at center, rgba(16, 12, 10, 0.08) 28%, rgba(8, 6, 6, 0.56) 100%)',
        }}
      />

      {/* Title / Main Menu Overlay */}
      {mode === 'title' && (
        <MainMenu
          nickname={effectiveNickname}
          authUserLabel={authUser ? (authUser.displayName || authUser.email || 'Tamu Online') : null}
          authBusy={authBusy}
          onSignIn={() => void signInGoogle()}
          onSignOut={() => void signOutAuth()}
          onEnterVan={() => enterRoom(DEFAULT_PUBLIC_ROOM, true, { forceLocal: true })}
          onEnterSleepMode={handleEnterSleepFromMenu}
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
          hostId={effectiveUserId}
          username={effectiveNickname}
          character={profile.character}
          onClose={() => setTitleModal('none')}
          onRoomCreated={(code, localOpts) => enterRoom(code, true, localOpts)}
        />
      )}
      {mode === 'title' && titleModal === 'join' && (
        <JoinRoomModal onClose={() => setTitleModal('none')} onJoin={(code, localOpts) => enterRoom(code, true, localOpts)} />
      )}
      {mode === 'title' && titleModal === 'public' && (
        <PublicRoomsModal onClose={() => setTitleModal('none')} onJoin={(code, localOpts) => enterRoom(code, true, localOpts)} />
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
        <SettingsModal
          prefs={prefs}
          onChange={setPrefs}
          onResetAudio={() => audioRef.current?.playSfx('button')}
          onTestSfx={() => audioRef.current?.playSfx('notify')}
          onClose={() => setTitleModal('none')}
        />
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
            activePov={activePov}
            isSeated={isSeated}
            micEnabled={mp.micEnabled}
            unreadCount={mp.unreadCount}
            isFullscreen={isFullscreen}
            hudHidden={hudHidden}
            restModeActive={restMode.mode !== 'off'}
            campingActive={camping.active}
            activePanel={activePanel}
            onToggleHudHidden={() => setHudHidden((h) => !h)}
            onSelectPov={handleSelectPov}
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
              audioRef.current?.playSfx('button');
              setActivePanel(panel);
            }}
            onOpenSettings={() => {
              audioRef.current?.unlock();
              audioRef.current?.playSfx('button');
              setShowSettingsInVan(true);
            }}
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
              ytAutoplayMuted={ytAutoplayMuted}
              ytPlayerHandle={ytPlayerHandle}
              audioSettings={prefs.audio}
              focusUrlNonce={focusUrlNonce}
              onChangeAudio={updateAudioPrefs}
              onPlayWithGesture={handlePlayWithGesture}
              onTryAnotherVideo={handleTryAnotherVideo}
              onFocusTvCamera={handleFocusTv}
              onClose={() => setActivePanel('none')}
              onUpdateTv={(patch) => {
                if (patch.mode && patch.mode !== 'idle' && !cabinState.tvPowerOn) {
                  setCabinState((prev) => ({ ...prev, tvPowerOn: true }));
                }
                mp.updateTv(patch);
              }}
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
              environmentPreset={prefs.environmentPreset}
              travelPhase={travelStatus.phase}
              travelDestination={travelStatus.destination}
              activeZone={travelStatus.activeZone}
              continuousCruise={continuousCruise}
              rainPreset={prefs.rainPreset}
              timeOfDay={displayedRoom.timeOfDay}
              lamp={displayedRoom.lamp}
              radio={displayedRoom.radio}
              windowState={displayedRoom.window}
              table={displayedRoom.table}
              audioSettings={prefs.audio}
              canControlRadio={canControlRadio}
              canControlAtmosphere={canControlAtmosphere}
              onClose={() => setActivePanel('none')}
              onChangeAudio={updateAudioPrefs}
              onChangeEnvironment={handleChangeEnvironment}
              onToggleContinuousCruise={handleToggleContinuousCruise}
              onJumpToZone={handleJumpToZone}
              onTriggerRoadEvent={handleTriggerRoadEvent}
              onChangeRainPreset={handleChangeRainPreset}
              onUpdateTime={mp.updateTimeOfDay}
              onUpdateLamp={mp.updateLamp}
              onUpdateRadio={(patch) => {
                audioRef.current?.unlock();
                if (typeof patch.isPlaying === 'boolean' || typeof patch.stationIndex === 'number') {
                  audioRef.current?.playSfx('switch');
                }
                mp.updateRadio(patch);
              }}
              onUpdateWindow={(patch) => {
                if (typeof patch.rainIntensity === 'number') {
                  const inferred = inferRainPresetFromIntensity(patch.rainIntensity);
                  setPrefs((prev) => (prev.rainPreset === inferred ? prev : { ...prev, rainPreset: inferred }));
                }
                mp.updateWindow(patch);
              }}
              onUpdateTable={mp.updateTable}
            />
          )}

          {activePanel === 'rest' && (
            <RestModePanel
              restMode={restMode}
              masterMuted={prefs.audio.masterMuted || prefs.audio.muted || prefs.audio.master <= 0}
              onToggleSleep={handleToggleSleepMode}
              onToggleRelax={handleToggleRelaxMode}
              onToggleAmbientLight={handleToggleAmbientLight}
              onToggleRelaxSounds={handleToggleRelaxSounds}
              onSelectSoundscape={handleSelectSoundscape}
              onChangeVolume={handleChangeRelaxVolume}
              onExitMode={handleExitRestMode}
              onClose={() => setActivePanel('none')}
            />
          )}

          {activePanel === 'camping' && (
            <CampingPanel
              camping={camping}
              sideDoorOpen={cabinState.sideDoorOpen}
              rightWindowOpen={cabinState.rightWindowOpen}
              ambientLightOn={restMode.ambientLightOn}
              onSelectLocation={handleSelectCampingLocation}
              onSelectTime={handleSelectCampingTime}
              onToggleExteriorLights={handleToggleExteriorLights}
              onToggleEngine={handleToggleEngine}
              onToggleSideDoor={() => handleSceneInteract('sideDoor')}
              onToggleRightWindow={() => handleSceneInteract('rightWindow')}
              onToggleAmbientLight={handleToggleAmbientLight}
              onToggleChairs={handleToggleCampingChairs}
              onToggleTable={handleToggleCampingTable}
              onToggleLantern={handleToggleCampingLantern}
              onToggleCampfire={handleToggleCampfire}
              onToggleRelaxOutside={handleToggleRelaxOutside}
              onOpenMusic={() => {
                audioRef.current?.playSfx('button');
                setActivePanel('media');
              }}
              onToggleRelaxMode={() => {
                handleToggleRelaxMode();
                setActivePanel('rest');
              }}
              onToggleSleepMode={() => {
                handleToggleSleepMode();
                setActivePanel('rest');
              }}
              onReturnToTravel={handleReturnToTravel}
              onExitCamping={handleExitCamping}
              onClose={() => setActivePanel('none')}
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
            <SettingsModal
              prefs={prefs}
              onChange={setPrefs}
              onResetAudio={() => audioRef.current?.playSfx('button')}
              onTestSfx={() => audioRef.current?.playSfx('notify')}
              onClose={() => setShowSettingsInVan(false)}
            />
          )}

          {/* Subtle active Focus TV indicator */}
          {(travelStatus.phase !== 'idle' && (continuousCruise || travelStatus.eventLabel)) && (
            <div
              data-testid="living-road-badge"
              className={`pointer-events-none fixed ${
                !continuousCruise ? 'top-[106px] sm:top-16 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0' : 'top-14 sm:top-16'
              } sm:right-4 z-20 flex flex-col items-center sm:items-end gap-0.5 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#f6f0e8] whitespace-nowrap`}
              style={{ backgroundColor: 'rgba(20, 16, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.14)' }}
            >
              {continuousCruise && (
                <span>
                  {getZoneDefinition(travelStatus.activeZone).label} · {travelStatus.speedKmh} km/j
                </span>
              )}
              {travelStatus.eventLabel && (
                <span className="text-[10px] text-[#e8a468]">{travelStatus.eventLabel}</span>
              )}
            </div>
          )}

          {isFocusTv && (
            <div
              data-testid="focus-tv-indicator"
              className="pointer-events-none fixed top-14 sm:top-16 left-3 sm:left-4 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#f6f0e8]"
              style={{
                backgroundColor: 'rgba(22, 17, 14, 0.84)',
                border: '1px solid rgba(217, 138, 78, 0.5)',
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#e8a468]" aria-hidden="true" />
              Focus TV
            </div>
          )}

          {/* Non-blocking Camping Status Badge (visible when parked/parking/departing and panel is closed) */}
          {camping.active && activePanel !== 'camping' && !hudHidden && (
            <button
              type="button"
              data-testid="camping-hud-badge"
              onClick={() => setActivePanel('camping')}
              className="fixed top-14 sm:top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-medium text-[#f6f0e8] cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'rgba(22, 17, 14, 0.9)',
                border: '1px solid rgba(232, 164, 104, 0.45)',
              }}
            >
              <span className="font-mono text-[10px] font-semibold tracking-wide text-[#f0b47c]">
                {getCampingStatusBadge(camping)}
              </span>
              <span aria-hidden="true" className="text-[#9c8c7c]">·</span>
              <span>{getCampingActivityLabel(camping)}</span>
            </button>
          )}

          {/* Non-blocking Road-Trip Travel HUD Badge (static indicator, zero pulsing dots) */}
          {travelStatus.phase !== 'idle' && !continuousCruise && !camping.active && (
            <div
              data-testid="travel-hud-badge"
              className="pointer-events-none fixed top-14 sm:top-4 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-1.5 px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-medium text-[#f6f0e8] min-w-[210px] max-w-[88vw]"
              style={{
                backgroundColor: 'rgba(22, 17, 14, 0.9)',
                border: '1px solid rgba(232, 164, 104, 0.45)',
              }}
            >
              <div className="flex items-center justify-between gap-3 whitespace-nowrap">
                <span>
                  {getTravelStatusLabel(
                    travelStatus.phase,
                    ENVIRONMENT_OPTIONS.find((e) => e.id === travelStatus.destination)?.shortLabel ??
                      travelStatus.destination,
                    travelStatus.speedKmh,
                  )}
                </span>
              </div>
              <div className="w-full h-1 rounded-full bg-[#f6f0e8]/12 overflow-hidden">
                <div
                  className="h-full bg-[#e8a468] transition-[width] duration-150 ease-linear"
                  style={{ width: `${Math.round(Math.min(1, Math.max(0, travelStatus.progress)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Compact Floating Selection Action Prompt for clicked/tapped 3D camper van objects */}
          {activePrompt && activePanel === 'none' && !showSettingsInVan && (
            <div
              data-testid="interact-prompt"
              className="fixed bottom-28 sm:bottom-24 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs text-[#f6f0e8] max-w-[92vw]"
              style={{
                backgroundColor: 'rgba(20, 16, 14, 0.92)',
                border: '1px solid rgba(232, 164, 104, 0.45)',
              }}
            >
              <div className="flex flex-col leading-tight pr-1">
                <span className="font-semibold text-[12px] text-[#f6f0e8]">{activePrompt.title}</span>
                <span className="text-[10px] text-[#c7b7a5]">{activePrompt.status}</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                {activePrompt.actions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    data-testid={`interact-action-${act.id}`}
                    onClick={() => handlePromptAction(activePrompt.target, act.id)}
                    className={
                      act.primary
                        ? 'px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-md text-[12px] sm:text-[11px] font-medium bg-[#d98a4e] text-[#17120e] hover:bg-[#e8a468] cursor-pointer whitespace-nowrap'
                        : 'px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-md text-[12px] sm:text-[11px] font-medium bg-[#2e2520] text-[#f2e8dc] border border-[#f6f0e8]/15 hover:bg-[#3d312a] cursor-pointer whitespace-nowrap'
                    }
                  >
                    {act.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Tutup panel objek"
                  onClick={() => setSelectedTarget(null)}
                  className="p-1.5 sm:p-1 text-[#9c8c7c] hover:text-[#f6f0e8] cursor-pointer"
                >
                  <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Subtle mobile portrait landscape suggestion (dismissible, non-blocking) */}
          {prefs.autoLandscapeHint && !dismissLandscape && travelStatus.phase === 'idle' && (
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
