import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { buildYouTubeEmbedUrl } from '../shared/validation';
import {
  buildYouTubeWatchUrl,
  checkYouTubeOEmbed,
  classifyYouTubeError,
  makeOEmbedDisabledError,
  makeOEmbedNotFoundError,
  makeTimeoutError,
  type YouTubeErrorInfo,
  type YouTubeOEmbedMeta,
  type YouTubePlayerStatus,
} from '../shared/youtube';

export interface YTPlayerHandle {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  getVolume?: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          events?: {
            onReady?: (e: { target: YTPlayerHandle }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerHandle }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayerHandle;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface TvYouTubePlayerProps {
  videoId: string;
  isPlaying: boolean;
  volumePercent: number; // 0..100 effective volume (Master * YouTube)
  shouldMute: boolean; // explicit user mute intent or effective volume === 0
  startSeconds: number;
  seekNonce?: number;
  playGestureNonce?: number;
  interactive: boolean;
  onStatusChange: (status: YouTubePlayerStatus) => void;
  onError: (error: YouTubeErrorInfo | null) => void;
  onMetaLoaded?: (meta: YouTubeOEmbedMeta | null) => void;
  onAutoplayMuted?: (mutedByBrowser: boolean) => void;
  onTryAnotherVideo: () => void;
  onPlayerHandle: (handle: YTPlayerHandle | null) => void;
  onUserPlaybackChange?: (playing: boolean, currentTime: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function ensureYouTubeApiLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const timeout = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube API script timeout'));
    }, 8000);

    const prevCb = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevCb?.();
      resolve();
    };

    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('YouTube API blocked or failed to load'));
      };
      document.head.appendChild(s);
    }
  });

  return ytApiPromise;
}

function safeDestroy(player: YTPlayerHandle | null) {
  if (!player) return;
  try {
    player.destroy();
  } catch {
    // ignore teardown errors from already-unmounted iframes
  }
}

function applyYouTubeAudio(player: YTPlayerHandle, volumePercent: number, shouldMute: boolean): void {
  const safeVol = Math.max(0, Math.min(100, Math.round(volumePercent)));
  if (shouldMute || safeVol <= 0) {
    player.setVolume(0);
    player.mute();
    return;
  }
  // Always unMute FIRST so YouTube accepts the volume level immediately after unmuting
  player.unMute();
  player.setVolume(safeVol);
}

export function TvYouTubePlayer({
  videoId,
  isPlaying,
  volumePercent,
  shouldMute,
  startSeconds,
  seekNonce,
  playGestureNonce,
  interactive,
  onStatusChange,
  onError,
  onMetaLoaded,
  onAutoplayMuted,
  onTryAnotherVideo,
  onPlayerHandle,
  onUserPlaybackChange,
}: TvYouTubePlayerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerHandle | null>(null);
  const readyRef = useRef(false);
  const blockedRef = useRef(false);
  const oembedAllowedRef = useRef<boolean | null>(null);
  const lastPlayerStateRef = useRef<number | null>(null);
  const muteCheckTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<YouTubePlayerStatus>('checking');
  const [errorInfo, setErrorInfo] = useState<YouTubeErrorInfo | null>(null);
  const [iframeAllowed, setIframeAllowed] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  // Keep latest callbacks in refs so effects only re-run when videoId changes
  const cbRef = useRef({
    onStatusChange,
    onError,
    onMetaLoaded,
    onAutoplayMuted,
    onPlayerHandle,
    onUserPlaybackChange,
  });
  cbRef.current = {
    onStatusChange,
    onError,
    onMetaLoaded,
    onAutoplayMuted,
    onPlayerHandle,
    onUserPlaybackChange,
  };

  // Capture initial start/play strictly per videoId so re-renders never rebuild the iframe URL
  const initialStartRef = useRef(startSeconds);
  const initialPlayRef = useRef(isPlaying);
  const embedUrl = useMemo(() => {
    initialStartRef.current = startSeconds;
    initialPlayRef.current = isPlaying;
    return buildYouTubeEmbedUrl(videoId, {
      origin,
      autoplay: isPlaying,
      start: startSeconds,
    });
  }, [origin, videoId]);

  const effectiveVol = Math.max(0, Math.min(100, Math.round(volumePercent)));
  const volRef = useRef(effectiveVol);
  volRef.current = effectiveVol;
  const muteRef = useRef(shouldMute);
  muteRef.current = shouldMute;
  const playRef = useRef(isPlaying);
  playRef.current = isPlaying;

  const scheduleAutoplayMuteCheck = (player: YTPlayerHandle) => {
    if (muteCheckTimerRef.current !== null) {
      window.clearTimeout(muteCheckTimerRef.current);
      muteCheckTimerRef.current = null;
    }
    if (muteRef.current || volRef.current <= 0) {
      cbRef.current.onAutoplayMuted?.(false);
      return;
    }
    muteCheckTimerRef.current = window.setTimeout(() => {
      muteCheckTimerRef.current = null;
      if (blockedRef.current || !readyRef.current || playerRef.current !== player) return;
      if (muteRef.current || volRef.current <= 0) {
        cbRef.current.onAutoplayMuted?.(false);
        return;
      }
      try {
        if (typeof player.isMuted === 'function' && player.isMuted()) {
          // One clean attempt following unMute -> setVolume order
          applyYouTubeAudio(player, volRef.current, false);
          window.setTimeout(() => {
            if (blockedRef.current || playerRef.current !== player) return;
            try {
              const stillMuted = typeof player.isMuted === 'function' && player.isMuted();
              cbRef.current.onAutoplayMuted?.(stillMuted && !muteRef.current && volRef.current > 0);
            } catch {
              // ignore
            }
          }, 260);
        } else {
          cbRef.current.onAutoplayMuted?.(false);
        }
      } catch {
        // ignore cross-origin API check failures
      }
    }, 360);
  };

  // Step 1: Pre-check YouTube oEmbed metadata before mounting the iframe.
  // Owner-disabled embeds (401/403) and missing videos (404) stop immediately with zero iframe mount/reload.
  useEffect(() => {
    blockedRef.current = false;
    readyRef.current = false;
    oembedAllowedRef.current = null;
    lastPlayerStateRef.current = null;
    safeDestroy(playerRef.current);
    playerRef.current = null;
    cbRef.current.onPlayerHandle(null);
    cbRef.current.onMetaLoaded?.(null);
    cbRef.current.onAutoplayMuted?.(false);

    if (!embedUrl) {
      const info = classifyYouTubeError(2, null);
      blockedRef.current = true;
      setIframeAllowed(false);
      setErrorInfo(info);
      setStatus('error');
      cbRef.current.onError(info);
      cbRef.current.onStatusChange('error');
      return;
    }

    const abortController = new AbortController();
    let cancelled = false;

    setIframeAllowed(false);
    setErrorInfo(null);
    setStatus('checking');
    cbRef.current.onError(null);
    cbRef.current.onStatusChange('checking');

    void checkYouTubeOEmbed(videoId, abortController.signal).then((result) => {
      if (cancelled) return;
      if (result.status === 'embed_disabled') {
        const info = makeOEmbedDisabledError();
        blockedRef.current = true;
        oembedAllowedRef.current = false;
        setIframeAllowed(false);
        setErrorInfo(info);
        setStatus('error');
        cbRef.current.onError(info);
        cbRef.current.onStatusChange('error');
        return;
      }
      if (result.status === 'not_found') {
        const info = makeOEmbedNotFoundError();
        blockedRef.current = true;
        oembedAllowedRef.current = false;
        setIframeAllowed(false);
        setErrorInfo(info);
        setStatus('error');
        cbRef.current.onError(info);
        cbRef.current.onStatusChange('error');
        return;
      }
      if (result.status === 'ok') {
        oembedAllowedRef.current = true;
        if (result.title || result.author) {
          cbRef.current.onMetaLoaded?.({ title: result.title, author: result.author });
        }
      } else {
        oembedAllowedRef.current = null;
      }
      setStatus('loading');
      cbRef.current.onStatusChange('loading');
      setIframeAllowed(true);
    });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [embedUrl, videoId]);

  // Step 2: Once oEmbed permits (or is indeterminate), mount ONE imperative iframe inside hostRef
  // (React never owns children of hostRef, so YT.Player.destroy() can never cause removeChild errors).
  useEffect(() => {
    const host = hostRef.current;
    if (!iframeAllowed || !embedUrl || blockedRef.current || !host) return;

    let cancelled = false;
    let loadTimer: number | null = null;
    const clearLoadTimer = () => {
      if (loadTimer !== null) {
        window.clearTimeout(loadTimer);
        loadTimer = null;
      }
    };

    const teardownHost = () => {
      safeDestroy(playerRef.current);
      playerRef.current = null;
      host.replaceChildren();
    };

    const failTerminal = (info: YouTubeErrorInfo) => {
      if (cancelled || blockedRef.current) return;
      clearLoadTimer();
      blockedRef.current = true;
      readyRef.current = false;
      teardownHost();
      cbRef.current.onPlayerHandle(null);
      setIframeAllowed(false);
      setErrorInfo(info);
      setStatus('error');
      cbRef.current.onError(info);
      cbRef.current.onStatusChange('error');
    };

    teardownHost();
    const iframe = document.createElement('iframe');
    iframe.id = `vanspace-tv-yt-${videoId}`;
    iframe.src = embedUrl;
    iframe.title = 'VANSPACE TV YouTube Player';
    iframe.width = '100%';
    iframe.height = '100%';
    iframe.className = 'w-full h-full border-0 block';
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
    );
    host.appendChild(iframe);

    const bind = () => {
      if (cancelled || blockedRef.current || !host.contains(iframe) || !window.YT?.Player) return;
      safeDestroy(playerRef.current);

      // Single load timeout only after YT API binds, so slow connections don't silently hang forever
      loadTimer = window.setTimeout(() => {
        if (!readyRef.current && !blockedRef.current) {
          failTerminal(makeTimeoutError());
        }
      }, 15000);

      playerRef.current = new window.YT.Player(iframe, {
        events: {
          onReady: (e) => {
            if (cancelled || blockedRef.current) return;
            clearLoadTimer();
            readyRef.current = true;
            cbRef.current.onPlayerHandle(e.target);
            try {
              applyYouTubeAudio(e.target, volRef.current, muteRef.current);
              if (playRef.current) {
                e.target.playVideo();
                scheduleAutoplayMuteCheck(e.target);
              } else {
                e.target.pauseVideo();
              }
            } catch {
              // ignore autoplay restriction errors
            }
          },
          onStateChange: (e) => {
            if (cancelled || blockedRef.current) return;
            clearLoadTimer();
            const ytState = Number(e?.data);
            lastPlayerStateRef.current = ytState;
            let currentTime = 0;
            try {
              const t = e.target.getCurrentTime();
              if (typeof t === 'number' && Number.isFinite(t)) currentTime = t;
            } catch {
              // ignore
            }
            if (ytState === 1) {
              setStatus('playing');
              cbRef.current.onStatusChange('playing');
              try {
                if (!muteRef.current && volRef.current > 0) {
                  applyYouTubeAudio(e.target, volRef.current, false);
                  scheduleAutoplayMuteCheck(e.target);
                }
              } catch {
                // ignore
              }
              if (!playRef.current) {
                cbRef.current.onUserPlaybackChange?.(true, currentTime);
              }
            } else if (ytState === 2 || ytState === 0) {
              setStatus('paused');
              cbRef.current.onStatusChange('paused');
              if (playRef.current) {
                cbRef.current.onUserPlaybackChange?.(false, currentTime);
              }
            } else if (ytState === 5) {
              setStatus('paused');
              cbRef.current.onStatusChange('paused');
            } else if (ytState === 3 || ytState === -1) {
              setStatus('loading');
              cbRef.current.onStatusChange('loading');
            }
          },
          onError: (e) => {
            if (cancelled || blockedRef.current) return;
            const info = classifyYouTubeError(Number(e?.data), oembedAllowedRef.current);
            failTerminal(info);
          },
        },
      });
    };

    void ensureYouTubeApiLoaded()
      .then(() => bind())
      .catch(() => {
        // Adblocker or offline blocked iframe_api script; keep native iframe mounted without reload loops.
        if (!cancelled && !blockedRef.current) {
          setStatus('paused');
          cbRef.current.onStatusChange('paused');
        }
      });

    return () => {
      cancelled = true;
      clearLoadTimer();
      if (muteCheckTimerRef.current !== null) {
        window.clearTimeout(muteCheckTimerRef.current);
        muteCheckTimerRef.current = null;
      }
      readyRef.current = false;
      cbRef.current.onPlayerHandle(null);
      teardownHost();
    };
  }, [embedUrl, iframeAllowed, videoId]);

  // Sync play/pause, volume & explicit mute state into the active player
  useEffect(() => {
    const p = playerRef.current;
    if (blockedRef.current || !p || !readyRef.current) return;
    try {
      applyYouTubeAudio(p, effectiveVol, shouldMute);
      if (isPlaying && lastPlayerStateRef.current !== 1) {
        p.playVideo();
        scheduleAutoplayMuteCheck(p);
      } else if (!isPlaying && lastPlayerStateRef.current === 1) {
        p.pauseVideo();
      }
      if (shouldMute || effectiveVol <= 0) {
        cbRef.current.onAutoplayMuted?.(false);
      }
    } catch {
      // ignore player state errors
    }
  }, [effectiveVol, isPlaying, shouldMute]);

  // Explicit user gesture from VANSPACE Play / Unmute controls
  useEffect(() => {
    if (!playGestureNonce || blockedRef.current) return;
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      applyYouTubeAudio(p, volRef.current, muteRef.current);
      if (playRef.current) {
        p.playVideo();
        scheduleAutoplayMuteCheck(p);
      }
    } catch {
      // ignore player state errors
    }
  }, [playGestureNonce]);

  // Explicit restart/seek trigger (never touches blocked videos)
  useEffect(() => {
    if (!seekNonce || blockedRef.current) return;
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.seekTo(startSeconds, true);
    } catch {
      // ignore
    }
  }, [seekNonce, startSeconds]);

  const watchUrl = buildYouTubeWatchUrl(videoId);
  const showLoadingOverlay = !errorInfo && (status === 'checking' || status === 'loading');

  return (
    <div
      className="relative w-full h-full bg-[#090807] overflow-hidden"
      data-yt-status={status}
      style={{ pointerEvents: errorInfo ? 'auto' : interactive ? 'auto' : 'none' }}
    >
      <div ref={hostRef} className="w-full h-full" />

      {showLoadingOverlay && (
        <div
          className="absolute inset-0 bg-[#0f0c0a]/82 text-[#f6f0e8] flex flex-col items-center justify-center gap-2.5 px-6 text-center pointer-events-none"
          aria-live="polite"
        >
          <Loader2 className="w-7 h-7 text-[#e8a468] animate-spin" />
          <p className="text-xs font-medium tracking-wide text-[#e7ddd0]">
            {status === 'checking' ? 'Memeriksa izin embed video...' : 'Memuat pemutar YouTube...'}
          </p>
        </div>
      )}

      {errorInfo && (
        <div
          role="alert"
          className="absolute inset-0 bg-[#140f0d] text-[#f6f0e8] flex flex-col items-center justify-center gap-3 p-6 text-center"
          style={{ pointerEvents: 'auto' }}
        >
          <AlertCircle className="w-9 h-9 text-[#f28b75] shrink-0" />
          <div className="max-w-[420px] flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-[#f6f0e8]">{errorInfo.title}</h3>
            <p className="text-xs text-[#cbbdad] leading-relaxed">{errorInfo.message}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {errorInfo.showOpenOnYouTube && (
              <a
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-xs font-semibold"
              >
                Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onTryAnotherVideo}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2b221c] hover:bg-[#3a2e26] border border-[#f6f0e8]/15 text-[#f6f0e8] text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Coba Video Lain
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
