import { useEffect, useRef, useState } from 'react';
import {
  Armchair,
  BedDouble,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Focus,
  LogOut,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  Smile,
  Sofa,
  Tent,
  Tv,
  UserRound,
} from 'lucide-react';
import type { EmoteType, RoomState } from '../shared/types';
import type { PovPresetId } from '../shared/cameraBounds';
import { POV_MENU_ORDER, POV_PRESETS } from '../shared/cameraBounds';
import type { ConnectionStatus } from '../hooks/useMultiplayer';

interface HudDockProps {
  room: RoomState | null;
  status: ConnectionStatus;
  activePov: PovPresetId;
  isSeated: boolean;
  micEnabled: boolean;
  unreadCount: number;
  isFullscreen: boolean;
  hudHidden: boolean;
  restModeActive?: boolean;
  campingActive?: boolean;
  activePanel: 'none' | 'chat' | 'media' | 'atmosphere' | 'rest' | 'camping' | 'character' | 'privacy';
  onToggleHudHidden: () => void;
  onSelectPov: (preset: PovPresetId) => void;
  onToggleSit: () => void;
  onEmote: (action: EmoteType) => void;
  onToggleMic: () => void;
  onOpenPanel: (panel: 'none' | 'chat' | 'media' | 'atmosphere' | 'rest' | 'camping' | 'character' | 'privacy') => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onLeave: () => void;
  onNotify?: (msg: string) => void;
}

const POV_ICONS: Record<'sofa' | 'bed' | 'seat' | 'tv', typeof Sofa> = {
  sofa: Sofa,
  bed: BedDouble,
  seat: Armchair,
  tv: Tv,
};

export function HudDock({
  room,
  status,
  activePov,
  isSeated,
  micEnabled,
  unreadCount,
  isFullscreen,
  hudHidden,
  restModeActive = false,
  campingActive = false,
  activePanel,
  onToggleHudHidden,
  onSelectPov,
  onToggleSit,
  onEmote,
  onToggleMic,
  onOpenPanel,
  onOpenSettings,
  onToggleFullscreen,
  onLeave,
  onNotify,
}: HudDockProps) {
  const [copied, setCopied] = useState(false);
  const [showEmotes, setShowEmotes] = useState(false);
  const [showPovMenu, setShowPovMenu] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hudHidden || activePanel !== 'none') {
      setShowPovMenu(false);
      setShowEmotes(false);
    }
  }, [hudHidden, activePanel]);

  useEffect(() => {
    if (!showPovMenu && !showEmotes) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setShowPovMenu(false);
        setShowEmotes(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowPovMenu(false);
        setShowEmotes(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [showPovMenu, showEmotes]);

  const povButtonLabel = activePov === 'default' ? 'POV' : POV_PRESETS[activePov].shortLabel;
  const povButtonAriaLabel =
    activePov === 'default'
      ? 'Focus and camera POV menu'
      : `Camera POV menu (active: ${POV_PRESETS[activePov].label})`;

  const copyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}?room=${room.code}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } else {
          onNotify?.(`Copy link manually: ${url}`);
        }
      } catch {
        onNotify?.(`Copy link manually: ${url}`);
      }
    }
  };

  const statusLabelDesktop =
    status === 'reconnecting'
      ? 'Reconnecting...'
      : status === 'connecting'
      ? 'Connecting...'
      : status === 'local'
      ? 'Solo (Offline)'
      : status === 'error'
      ? 'Offline'
      : room
      ? `${room.players.length}/${room.settings.maxPlayers}`
      : 'Solo';

  const statusLabelMobile =
    status === 'reconnecting'
      ? 'Sync...'
      : status === 'connecting'
      ? '...'
      : status === 'local'
      ? 'Solo'
      : status === 'error'
      ? 'Offline'
      : room
      ? `${room.players.length}/${room.settings.maxPlayers}`
      : 'Solo';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-3 sm:p-4"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
      }}
    >
      {/* Top minimal corner bar */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-left compact room info */}
        <div
          className="pointer-events-auto flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[#f6f0e8] min-w-0 overflow-hidden"
          style={{ backgroundColor: 'rgba(22, 17, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.12)' }}
        >
          <span className="font-display text-xs sm:text-sm font-semibold tracking-tight whitespace-nowrap">VANSPACE</span>
          {room && (
            <>
              <span className="hidden sm:inline text-[#f6f0e8]/25" aria-hidden="true">·</span>
              <span className="hidden sm:inline text-xs text-[#e7ddd0] truncate max-w-[160px]">{room.name}</span>
              <span className="hidden sm:inline text-[#f6f0e8]/25" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => void copyInvite()}
                title="Copy invitation link"
                className="hidden sm:flex items-center gap-1 text-[11px] font-mono text-[#e8a468] hover:text-[#f6f0e8] cursor-pointer whitespace-nowrap"
              >
                {room.code}
                {copied ? <Check className="w-3 h-3 text-[#7c9678]" /> : <Copy className="w-3 h-3" />}
              </button>
              <span className="text-[#f6f0e8]/25" aria-hidden="true">·</span>
              <span className="sm:hidden text-[11px] font-mono tabular-nums text-[#b2a392] whitespace-nowrap">{statusLabelMobile}</span>
              <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[#b2a392] whitespace-nowrap">{statusLabelDesktop}</span>
            </>
          )}
        </div>

        {/* Top-right compact utility buttons */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
          {room && (
            <button
              type="button"
              onClick={() => onOpenPanel(activePanel === 'privacy' ? 'none' : 'privacy')}
              aria-label="Room privacy and invite"
              title="Room privacy & invite"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-[#e7ddd0] hover:text-[#f6f0e8] cursor-pointer transition-colors"
              style={{ backgroundColor: 'rgba(22, 17, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.12)' }}
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            title="Settings"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-[#e7ddd0] hover:text-[#f6f0e8] cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.12)' }}
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-[#e7ddd0] hover:text-[#f6f0e8] cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.12)' }}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave van to menu"
            title="Back to main menu"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-[#e7ddd0] hover:text-[#f28b75] cursor-pointer transition-colors"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.86)', border: '1px solid rgba(246, 240, 232, 0.12)' }}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsible bottom unified control dock */}
      <div ref={dockRef} className="flex flex-col items-center gap-1.5">
        {!hudHidden && showPovMenu && (
          <div
            data-testid="pov-popup"
            role="group"
            aria-label="Camera POV positions"
            className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl max-w-[96vw] animate-panel-in"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.94)', border: '1px solid rgba(246, 240, 232, 0.14)' }}
          >
            {POV_MENU_ORDER.map((id) => {
              const preset = POV_PRESETS[id];
              const Icon = POV_ICONS[id];
              const active = activePov === id;
              const mobileLabel = id === 'tv' ? 'TV' : preset.label;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`pov-btn-${id}`}
                  aria-label={preset.label}
                  aria-pressed={active}
                  title={preset.description}
                  onClick={() => {
                    onSelectPov(id);
                    setShowPovMenu(false);
                  }}
                  className={`min-h-[38px] px-2 sm:px-3 rounded-lg flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#d98a4e] text-[#14100e]'
                      : 'text-[#e7ddd0] hover:bg-[#312721] hover:text-[#f6f0e8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{mobileLabel}</span>
                  <span className="hidden sm:inline">{preset.label}</span>
                </button>
              );
            })}

            <div className="w-px h-5 bg-[#f6f0e8]/12 mx-0.5 shrink-0" aria-hidden="true" />

            <button
              type="button"
              data-testid="pov-btn-reset"
              aria-label="Reset View"
              aria-pressed={activePov === 'default'}
              title={POV_PRESETS.default.description}
              onClick={() => {
                onSelectPov('default');
                setShowPovMenu(false);
              }}
              className={`min-h-[38px] px-2 sm:px-2.5 rounded-lg flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                activePov === 'default'
                  ? 'bg-[#312721] text-[#f6f0e8] border border-[#d98a4e]/45'
                  : 'text-[#cbbdad] hover:bg-[#312721] hover:text-[#f6f0e8]'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Reset</span>
              <span className="hidden sm:inline">Reset View</span>
            </button>
          </div>
        )}

        {!hudHidden && showEmotes && (
          <div
            data-testid="emote-popup"
            className="pointer-events-auto flex items-center gap-1 p-1 rounded-lg animate-panel-in"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.94)', border: '1px solid rgba(246, 240, 232, 0.14)' }}
          >
            {(['wave', 'laugh', 'dance'] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => {
                  onEmote(a);
                  setShowEmotes(false);
                }}
                className="px-3 py-1.5 rounded-md text-xs font-medium capitalize text-[#e7ddd0] hover:bg-[#312721] cursor-pointer whitespace-nowrap"
              >
                {a}
              </button>
            ))}
          </div>
        )}

        {/* Hide/Show toggle handle */}
        <button
          type="button"
          onClick={onToggleHudHidden}
          aria-label={hudHidden ? 'Show controls' : 'Hide controls'}
          className="pointer-events-auto px-3 py-1 rounded-t-md text-[11px] font-medium text-[#cbbdad] hover:text-[#f6f0e8] flex items-center gap-1 cursor-pointer"
          style={{ backgroundColor: 'rgba(22, 17, 14, 0.84)', border: '1px solid rgba(246, 240, 232, 0.12)', borderBottom: 'none' }}
        >
          {hudHidden ? <><ChevronUp className="w-3.5 h-3.5" /> Show Controls</> : <><ChevronDown className="w-3.5 h-3.5" /> Hide Controls</>}
        </button>

        {!hudHidden && (
          <nav
            aria-label="Van hangout controls"
            className="pointer-events-auto flex items-center gap-1 p-1.5 rounded-xl max-w-[96vw] overflow-x-auto van-scroll"
            style={{ backgroundColor: 'rgba(22, 17, 14, 0.92)', border: '1px solid rgba(246, 240, 232, 0.14)' }}
          >
            <button
              type="button"
              data-testid="pov-menu-btn"
              onClick={() => {
                setShowEmotes(false);
                setShowPovMenu((s) => !s);
              }}
              aria-label={povButtonAriaLabel}
              aria-expanded={showPovMenu}
              aria-haspopup="true"
              title="Pilih posisi kamera & Focus TV"
              className={`min-h-[40px] px-2 sm:px-2.5 lg:px-3 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                showPovMenu || activePov !== 'default'
                  ? 'bg-[#d98a4e] text-[#14100e]'
                  : 'text-[#e7ddd0] hover:bg-[#312721] hover:text-[#f6f0e8]'
              }`}
            >
              <Focus className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">{povButtonLabel}</span>
            </button>
            <DockButton
              icon={Armchair}
              label={isSeated ? 'Stand' : 'Sit'}
              active={isSeated}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onToggleSit();
              }}
            />
            <DockButton
              icon={Smile}
              label="Emote"
              active={showEmotes}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes((s) => !s);
              }}
            />
            <div className="w-px h-6 bg-[#f6f0e8]/12 mx-0.5 shrink-0" aria-hidden="true" />
            <DockButton
              icon={Tv}
              label="TV"
              active={activePanel === 'media'}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'media' ? 'none' : 'media');
              }}
            />
            <DockButton
              icon={Radio}
              label="Vibe"
              active={activePanel === 'atmosphere'}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'atmosphere' ? 'none' : 'atmosphere');
              }}
            />
            <DockButton
              icon={Moon}
              label="Rest"
              title="Sleep & Relax Mode"
              active={activePanel === 'rest' || restModeActive}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'rest' ? 'none' : 'rest');
              }}
            />
            <DockButton
              icon={Tent}
              label="Park"
              title="Park / Camping Mode"
              active={activePanel === 'camping' || campingActive}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'camping' ? 'none' : 'camping');
              }}
            />
            <DockButton
              icon={MessageSquare}
              label={unreadCount > 0 ? `Chat (${unreadCount})` : 'Chat'}
              active={activePanel === 'chat'}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'chat' ? 'none' : 'chat');
              }}
            />
            <DockButton
              icon={micEnabled ? Mic : MicOff}
              label={micEnabled ? 'Mute' : 'Mic'}
              active={micEnabled}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onToggleMic();
              }}
            />
            <DockButton
              icon={UserRound}
              label="Look"
              active={activePanel === 'character'}
              onClick={() => {
                setShowPovMenu(false);
                setShowEmotes(false);
                onOpenPanel(activePanel === 'character' ? 'none' : 'character');
              }}
            />
          </nav>
        )}
      </div>
    </div>
  );
}

function DockButton({
  icon: Icon,
  label,
  title,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  title?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={title || label}
      className={`min-h-[40px] px-2 sm:px-2.5 lg:px-3 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
        active
          ? 'bg-[#d98a4e] text-[#14100e]'
          : 'text-[#e7ddd0] hover:bg-[#312721] hover:text-[#f6f0e8]'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}
