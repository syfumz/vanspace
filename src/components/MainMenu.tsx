import { Compass, Info, KeyRound, Lock, Moon, Play, Settings, UserRound } from 'lucide-react';

interface MainMenuProps {
  nickname: string;
  authUserLabel?: string | null;
  authBusy?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onEnterVan: () => void;
  onEnterSleepMode?: () => void;
  onCreatePrivate: () => void;
  onJoinCode: () => void;
  onExplorePublic: () => void;
  onCustomize: () => void;
  onSettings: () => void;
  onAbout: () => void;
}

export function MainMenu({
  nickname,
  authUserLabel,
  authBusy,
  onSignIn,
  onSignOut,
  onEnterVan,
  onEnterSleepMode,
  onCreatePrivate,
  onJoinCode,
  onExplorePublic,
  onCustomize,
  onSettings,
  onAbout,
}: MainMenuProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center pointer-events-none">
      {/* Asymmetric calm warm scrim on desktop; gentle extra tint on narrow portrait screens so the van stays visible while text stays sharp */}
      <div
        className="absolute inset-0 sm:hidden"
        style={{ background: 'rgba(16, 12, 10, 0.28)' }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(95deg, rgba(16, 12, 10, 0.9) 0%, rgba(16, 12, 10, 0.68) 38%, rgba(16, 12, 10, 0.16) 72%, rgba(16, 12, 10, 0.25) 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-[500px] px-7 sm:px-12 py-8 pointer-events-auto flex flex-col gap-7">
        {/* Custom minimalist VANSPACE wordmark lockup */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <svg width="34" height="24" viewBox="0 0 34 24" fill="none" aria-hidden="true">
              <path
                d="M3 16V8.5C3 5.46 5.46 3 8.5 3H21.2C23.02 3 24.72 3.92 25.72 5.44L30.2 12.2C30.72 12.98 31 13.9 31 14.84V16C31 17.1 30.1 18 29 18H26.5M21 18H12.5M7.5 18H5C3.9 18 3 17.1 3 16Z"
                stroke="#e8a468"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect x="7.5" y="6.8" width="8.5" height="5.2" rx="1.2" fill="#e8a468" fillOpacity="0.32" stroke="#e8a468" strokeWidth="1.4" />
              <circle cx="10" cy="18" r="2.6" stroke="#f6f0e8" strokeWidth="1.7" />
              <circle cx="23.8" cy="18" r="2.6" stroke="#f6f0e8" strokeWidth="1.7" />
            </svg>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#f6f0e8]">
              VANSPACE
            </h1>
          </div>
          <p className="text-sm sm:text-base text-[#cbbdad] tracking-wide">
            Your Little Space, Anywhere.
          </p>
        </div>

        {/* Primary & multiplayer room entry actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onEnterVan}
            className="w-full min-h-[48px] px-5 py-3 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] active:scale-[0.99] text-[#16120f] font-semibold text-sm flex items-center justify-between transition-all cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2.5">
              <Play className="w-4 h-4 fill-current" />
              Enter Van
            </span>
            <span className="text-xs font-medium opacity-80">Rainy Overlook</span>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onCreatePrivate}
              className="min-h-[44px] px-3.5 py-2.5 rounded-lg bg-[#231c18]/95 hover:bg-[#312721] text-[#f3ece2] text-xs sm:text-sm font-medium border border-[#f6f0e8]/12 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-4 h-4 text-[#e8a468] shrink-0" />
              Create Private Room
            </button>
            <button
              type="button"
              onClick={onJoinCode}
              className="min-h-[44px] px-3.5 py-2.5 rounded-lg bg-[#231c18]/95 hover:bg-[#312721] text-[#f3ece2] text-xs sm:text-sm font-medium border border-[#f6f0e8]/12 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <KeyRound className="w-4 h-4 text-[#e8a468] shrink-0" />
              Join With Code
            </button>
          </div>

          <button
            type="button"
            onClick={onExplorePublic}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1d1714]/95 hover:bg-[#2b221d] text-[#e7ddd0] text-sm font-medium border border-[#f6f0e8]/10 flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-4 h-4 text-[#b2a392]" />
            Explore Public Room
          </button>
        </div>

        {/* Quiet secondary navigation strip */}
        <div className="pt-4 border-t border-[#f6f0e8]/15 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#e5d9cb] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
          {onEnterSleepMode && (
            <button
              type="button"
              data-testid="menu-sleep-mode-btn"
              onClick={onEnterSleepMode}
              className="flex items-center gap-1.5 hover:text-[#f6f0e8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Moon className="w-3.5 h-3.5 text-[#e8a468]" />
              Sleep Mode
            </button>
          )}
          <button
            type="button"
            onClick={onCustomize}
            className="flex items-center gap-1.5 hover:text-[#f6f0e8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserRound className="w-3.5 h-3.5 text-[#e8a468]" />
            Character Customization
          </button>
          <button
            type="button"
            onClick={onSettings}
            className="flex items-center gap-1.5 hover:text-[#f6f0e8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5" />
            Settings
          </button>
          <button
            type="button"
            onClick={onAbout}
            className="flex items-center gap-1.5 hover:text-[#f6f0e8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Info className="w-3.5 h-3.5" />
            About
          </button>
        </div>

        {/* Quiet unboxed metadata hint + Cloud Firestore auth control */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#cbbdad] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
          <span>
            {authUserLabel ? (
              <>
                Online as <span className="text-[#f6f0e8]">{authUserLabel}</span>
              </>
            ) : (
              <>
                Solo as <span className="text-[#f6f0e8]">{nickname}</span>
              </>
            )}
          </span>
          {authUserLabel && onSignOut ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignOut}
                className="text-[#e8a468] hover:text-[#f6c493] underline underline-offset-2 cursor-pointer disabled:opacity-60"
              >
                Keluar
              </button>
            </>
          ) : onSignIn ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignIn}
                className="text-[#e8a468] hover:text-[#f6c493] underline underline-offset-2 cursor-pointer disabled:opacity-60"
              >
                {authBusy ? 'Menghubungkan...' : 'Login Google'}
              </button>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>Drag to look · Click objects inside</span>
        </div>
      </div>
    </div>
  );
}
