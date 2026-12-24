import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ExternalLink } from 'lucide-react';
import { buildYouTubeEmbedUrl } from '../shared/validation';

export interface YTPlayerHandle {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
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

function describeYouTubeError(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID or link. Please check the URL and try again.';
    case 5:
      return 'This video encountered an HTML5 playback error in your browser.';
    case 100:
      return 'This YouTube video was removed or is set to private.';
    case 101:
    case 150:
      return 'Playback blocked: the owner disabled embedding, or YouTube requested browser verification. Try another video or open directly on YouTube.';
    default:
      return 'Unable to play this YouTube video on the TV screen. It may restrict embedding.';
  }
}

interface TvYouTubePlayerProps {
  videoId: string;
  isPlaying: boolean;
  volume: number; // 0..1 effective volume
  startSeconds: number;
  seekNonce?: number;
  interactive: boolean;
  onError: (message: string | null) => void;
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

export function TvYouTubePlayer({
  videoId,
  isPlaying,
  volume,
  startSeconds,
  seekNonce,
  interactive,
  onError,
  onPlayerHandle,
}: TvYouTubePlayerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<YTPlayerHandle | null>(null);
  const readyRef = useRef(false);
  const [embedError, setEmbedError] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const initialStartRef = useRef(startSeconds);
  const initialPlayRef = useRef(isPlaying);
  // Capture initial start/play only when videoId changes
  const embedUrl = useMemo(() => {
    initialStartRef.current = startSeconds;
    initialPlayRef.current = isPlaying;
    return buildYouTubeEmbedUrl(videoId, {
      origin,
      autoplay: isPlaying,
      start: startSeconds,
    });
  }, [origin, videoId]);

  const effectiveVol = Math.round(Math.max(0, Math.min(1, volume)) * 100);
  const volRef = useRef(effectiveVol);
  volRef.current = effectiveVol;
  const playRef = useRef(isPlaying);
  playRef.current = isPlaying;

  // Bind YouTube IFrame Player API to the EXISTING official iframe element
  useEffect(() => {
    if (!embedUrl) {
      const msg = 'Invalid YouTube video URL.';
      setEmbedError(msg);
      onError(msg);
      return;
    }

    let cancelled = false;
    readyRef.current = false;
    setEmbedError(null);
    onError(null);

    const bind = () => {
      if (cancelled || !iframeRef.current || !window.YT?.Player) return;
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = new window.YT.Player(iframeRef.current, {
        events: {
          onReady: (e) => {
            if (cancelled) return;
            readyRef.current = true;
            onPlayerHandle(e.target);
            try {
              e.target.setVolume(volRef.current);
              if (volRef.current === 0) e.target.mute();
              else e.target.unMute();
              if (playRef.current) e.target.playVideo();
              else e.target.pauseVideo();
            } catch {
              // ignore browser autoplay restriction errors
            }
          },
          onError: (e) => {
            if (cancelled) return;
            const msg = describeYouTubeError(Number(e?.data));
            setEmbedError(msg);
            onError(msg);
          },
        },
      });
    };

    void ensureYouTubeApiLoaded()
      .then(() => bind())
      .catch(() => {
        // Iframe still works natively without JS API (e.g., adblocker on iframe_api)
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      onPlayerHandle(null);
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [embedUrl, videoId]);

  // Sync play/pause & volume changes into the active player
  useEffect(() => {
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.setVolume(effectiveVol);
      if (effectiveVol === 0) p.mute();
      else p.unMute();
      if (isPlaying) p.playVideo();
      else p.pauseVideo();
    } catch {
      // ignore player state errors
    }
  }, [effectiveVol, isPlaying]);

  // Explicit restart/seek trigger
  useEffect(() => {
    if (!seekNonce) return;
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.seekTo(startSeconds, true);
    } catch {
      // ignore
    }
  }, [seekNonce, startSeconds]);

  if (!embedUrl) {
    return null;
  }

  return (
    <div
      className="relative w-full h-full bg-[#090807] overflow-hidden"
      style={{ pointerEvents: interactive ? 'auto' : 'none' }}
    >
      <iframe
        ref={iframeRef}
        id={`vanspace-tv-yt-${videoId}`}
        key={embedUrl}
        src={embedUrl}
        title="VANSPACE TV YouTube Player"
        width="100%"
        height="100%"
        className="w-full h-full border-0 block"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      />

      {embedError && (
        <div
          className="absolute inset-0 bg-[#140f0d] text-[#f6f0e8] flex flex-col items-center justify-center gap-3 p-6 text-center"
          style={{ pointerEvents: 'auto' }}
        >
          <AlertCircle className="w-9 h-9 text-[#f28b75]" />
          <p className="text-sm font-medium max-w-[360px] leading-snug">{embedError}</p>
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-xs font-semibold"
          >
            Open on YouTube <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}
    </div>
  );
}
