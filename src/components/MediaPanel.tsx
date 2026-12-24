import { useEffect, useRef, useState } from 'react';
import { MonitorUp, Pause, Play, Trash2, Upload, Volume2, X, Youtube, FileText, Square } from 'lucide-react';
import type { SharedMediaItem, TVState } from '../shared/types';
import { extractYouTubeVideoId, formatPlaybackTime, isAllowedMediaMime, MAX_UPLOAD_BYTES } from '../shared/validation';

interface YTPlayer {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  getCurrentTime: () => number;
  loadVideoById: (id: string, startSeconds?: number) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number; target: YTPlayer }) => void;
            onError?: () => void;
          };
        },
      ) => YTPlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface MediaPanelProps {
  roomCode: string;
  uploaderId: string;
  uploaderName: string;
  tv: TVState;
  media: SharedMediaItem[];
  canControlTv: boolean;
  canShareScreen: boolean;
  videoMasterVolume: number;
  isSharingScreen: boolean;
  activeScreenStream: MediaStream | null;
  onClose: () => void;
  onUpdateTv: (patch: Partial<TVState>) => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onMediaImageLoaded: (img: HTMLImageElement | null) => void;
  onError: (msg: string) => void;
}

const PRESET_VIDEOS = [
  { label: 'Lofi Girl Rain', url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk' },
  { label: 'Cozy Jazz Cafe', url: 'https://www.youtube.com/watch?v=lTRiuFIWV54' },
];

export function MediaPanel({
  roomCode,
  uploaderId,
  uploaderName,
  tv,
  media,
  canControlTv,
  canShareScreen,
  videoMasterVolume,
  isSharingScreen,
  activeScreenStream,
  onClose,
  onUpdateTv,
  onStartScreenShare,
  onStopScreenShare,
  onMediaImageLoaded,
  onError,
}: MediaPanelProps) {
  const [tab, setTab] = useState<'youtube' | 'screen' | 'files'>(
    tv.mode === 'screen' ? 'screen' : tv.mode === 'media' ? 'files' : 'youtube',
  );
  const [urlInput, setUrlInput] = useState(tv.youtubeUrl || '');
  const [titleInput, setTitleInput] = useState(tv.title || '');
  const [uploading, setUploading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  const ytContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);

  const activeMedia = media.find((m) => m.id === tv.activeMediaId) ?? null;

  // Bind WebRTC screen share stream to preview element
  useEffect(() => {
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = activeScreenStream;
    }
  }, [activeScreenStream, tab]);

  // Load image into an offscreen HTMLImageElement for the 3D TV canvas texture
  useEffect(() => {
    if (tv.mode === 'media' && activeMedia && activeMedia.mimeType.startsWith('image/')) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => onMediaImageLoaded(img);
      img.onerror = () => onMediaImageLoaded(null);
      img.src = activeMedia.url;
    } else {
      onMediaImageLoaded(null);
    }
  }, [activeMedia, onMediaImageLoaded, tv.mode]);

  // YouTube IFrame API loader & synced player
  useEffect(() => {
    if (tab !== 'youtube' || tv.mode !== 'youtube' || !tv.videoId || !ytContainerRef.current) return;

    let cancelled = false;
    setYtError(null);

    const mountPlayer = () => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch { /* ignore */ }
        ytPlayerRef.current = null;
      }

      const elapsed = tv.isPlaying ? Math.max(0, (Date.now() - tv.updatedAt) / 1000) : 0;
      const startSec = Math.floor(tv.currentTime + elapsed);

      ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
        videoId: tv.videoId!,
        playerVars: {
          autoplay: tv.isPlaying ? 1 : 0,
          start: startSec,
          rel: 0,
          modestbranding: 1,
          controls: 1,
        },
        events: {
          onReady: (e) => {
            e.target.setVolume(Math.round(tv.volume * videoMasterVolume * 100));
            if (tv.isPlaying) e.target.playVideo();
            else e.target.pauseVideo();
          },
          onError: () => {
            setYtError('This YouTube video could not be embedded. Try another video link.');
          },
        },
      });
    };

    if (window.YT?.Player) {
      mountPlayer();
    } else {
      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!existing) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(s);
      }
      const prevCb = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevCb?.();
        mountPlayer();
      };
    }

    return () => {
      cancelled = true;
    };
  }, [tab, tv.mode, tv.videoId]);

  // Sync play/pause & volume updates to active YouTube player
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p) return;
    try {
      p.setVolume(Math.round(tv.volume * videoMasterVolume * 100));
      if (tv.isPlaying) p.playVideo();
      else p.pauseVideo();
    } catch { /* player not ready yet */ }
  }, [tv.isPlaying, tv.volume, videoMasterVolume]);

  useEffect(() => {
    return () => {
      try { ytPlayerRef.current?.destroy(); } catch { /* ignore */ }
    };
  }, []);

  const handleLoadYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractYouTubeVideoId(urlInput);
    if (!id) {
      setYtError('Please enter a valid YouTube link (youtube.com or youtu.be).');
      return;
    }
    setYtError(null);
    onUpdateTv({
      mode: 'youtube',
      youtubeUrl: urlInput.trim(),
      videoId: id,
      title: titleInput.trim() || `YouTube · ${id}`,
      isPlaying: true,
      currentTime: 0,
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isAllowedMediaMime(file.type)) {
      onError('Please choose a PNG, JPEG, WebP image, or PDF file.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onError('Maximum upload size is 10 MB.');
      return;
    }

    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(file);
      });

      const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          dataBase64,
          uploaderId,
          uploaderName,
        }),
      });
      const data = (await res.json()) as { item?: SharedMediaItem; error?: string };
      if (!res.ok || !data.item) {
        onError(data.error || 'Upload failed.');
        return;
      }
      onUpdateTv({ mode: 'media', activeMediaId: data.item.id, title: data.item.fileName, activeMediaPage: 1 });
    } catch {
      onError('Could not upload file. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    try {
      await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/media/${encodeURIComponent(mediaId)}`, {
        method: 'DELETE',
      });
    } catch {
      onError('Failed to delete file.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none"
      role="dialog"
      aria-label="TV, Screen Share, and Presentations"
    >
      <div className="pointer-events-auto w-full max-w-2xl rounded-xl bg-[#191411] border border-[#f6f0e8]/14 text-[#f6f0e8] flex flex-col max-h-[88vh] overflow-hidden animate-panel-in">
        <div className="px-5 py-3.5 border-b border-[#f6f0e8]/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#120f0d]">
            <button
              type="button"
              onClick={() => setTab('youtube')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                tab === 'youtube' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
              }`}
            >
              <Youtube className="w-3.5 h-3.5" /> Watch Together
            </button>
            <button
              type="button"
              onClick={() => setTab('screen')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                tab === 'screen' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
              }`}
            >
              <MonitorUp className="w-3.5 h-3.5" /> Screen Share
            </button>
            <button
              type="button"
              onClick={() => setTab('files')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                tab === 'files' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> Presentations
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close TV panel"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto van-scroll p-5 flex flex-col gap-4">
          {tab === 'youtube' && (
            <>
              <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#100d0b] border border-[#f6f0e8]/10 relative flex items-center justify-center">
                {tv.mode === 'youtube' && tv.videoId ? (
                  <div ref={ytContainerRef} className="w-full h-full" />
                ) : (
                  <div className="text-center p-6">
                    <Youtube className="w-8 h-8 text-[#e8a468] mx-auto mb-2 opacity-80" />
                    <p className="text-sm text-[#e7ddd0]">No video loaded yet</p>
                    <p className="text-xs text-[#9c8c7c] mt-1">Paste a YouTube URL below to watch together in sync.</p>
                  </div>
                )}
              </div>

              {ytError && <p className="text-xs text-[#f28b75]">{ytError}</p>}

              <form onSubmit={handleLoadYouTube} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={urlInput}
                  disabled={!canControlTv}
                  placeholder="Paste YouTube URL..."
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] disabled:opacity-50 focus:border-[#e8a468] focus:outline-none"
                />
                <input
                  type="text"
                  value={titleInput}
                  disabled={!canControlTv}
                  placeholder="Title (optional)"
                  maxLength={60}
                  onChange={(e) => setTitleInput(e.target.value)}
                  className="sm:w-40 min-h-[40px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] disabled:opacity-50 focus:border-[#e8a468] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!canControlTv}
                  className="min-h-[40px] px-4 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-50 text-[#14100e] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Load Video
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canControlTv || !tv.videoId}
                    onClick={() => {
                      const t = ytPlayerRef.current?.getCurrentTime?.() ?? tv.currentTime;
                      onUpdateTv({ isPlaying: !tv.isPlaying, currentTime: t });
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#231c18] hover:bg-[#312721] disabled:opacity-45 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    {tv.isPlaying ? <><Pause className="w-3.5 h-3.5" /> Pause</> : <><Play className="w-3.5 h-3.5" /> Play</>}
                  </button>
                  <button
                    type="button"
                    disabled={!canControlTv || !tv.videoId}
                    onClick={() => {
                      ytPlayerRef.current?.seekTo?.(0, true);
                      onUpdateTv({ currentTime: 0 });
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#231c18] hover:bg-[#312721] disabled:opacity-45 text-xs font-medium cursor-pointer"
                  >
                    Restart
                  </button>
                  <span className="text-xs font-mono tabular-nums text-[#9c8c7c]">
                    {formatPlaybackTime(tv.currentTime)}
                  </span>
                </div>

                <div className="flex items-center gap-2 min-w-[150px]">
                  <Volume2 className="w-4 h-4 text-[#9c8c7c]" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={tv.volume}
                    aria-label="Room TV volume"
                    onChange={(e) => onUpdateTv({ volume: Number(e.target.value) })}
                    className="van-slider"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9c8c7c]">
                <span>Quick pick:</span>
                {PRESET_VIDEOS.map((pv) => (
                  <button
                    key={pv.url}
                    type="button"
                    disabled={!canControlTv}
                    onClick={() => {
                      setUrlInput(pv.url);
                      setTitleInput(pv.label);
                      const id = extractYouTubeVideoId(pv.url);
                      if (id) onUpdateTv({ mode: 'youtube', youtubeUrl: pv.url, videoId: id, title: pv.label, isPlaying: true, currentTime: 0 });
                    }}
                    className="px-2.5 py-1 rounded-md bg-[#231c18] hover:bg-[#312721] text-[#e7ddd0] disabled:opacity-40 cursor-pointer"
                  >
                    {pv.label}
                  </button>
                ))}
              </div>
              {!canControlTv && <p className="text-xs text-[#9c8c7c]">Host has restricted TV control to host only.</p>}
            </>
          )}

          {tab === 'screen' && (
            <div className="flex flex-col gap-4">
              <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#100d0b] border border-[#f6f0e8]/10 flex items-center justify-center">
                {activeScreenStream ? (
                  <video ref={screenVideoRef} autoPlay playsInline muted={isSharingScreen} className="w-full h-full object-contain" />
                ) : (
                  <div className="text-center p-6">
                    <MonitorUp className="w-8 h-8 text-[#e8a468] mx-auto mb-2 opacity-80" />
                    <p className="text-sm text-[#e7ddd0]">No active screen share</p>
                    <p className="text-xs text-[#9c8c7c] mt-1">Share your screen, window, or browser tab onto the virtual 3D TV.</p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-[#9c8c7c]">
                  Streamed peer-to-peer with WebRTC directly to everyone inside the room.
                </p>
                {isSharingScreen ? (
                  <button
                    type="button"
                    onClick={onStopScreenShare}
                    className="min-h-[40px] px-4 rounded-lg bg-[#a84232] hover:bg-[#c04c3a] text-[#f6f0e8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" /> Stop Sharing
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canShareScreen}
                    onClick={onStartScreenShare}
                    className="min-h-[40px] px-4 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-45 text-[#14100e] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <MonitorUp className="w-3.5 h-3.5" /> Share Screen
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'files' && (
            <div className="flex flex-col gap-4">
              {activeMedia && tv.mode === 'media' && (
                <div className="rounded-lg overflow-hidden bg-[#100d0b] border border-[#f6f0e8]/10">
                  {activeMedia.mimeType.startsWith('image/') ? (
                    <img
                      src={activeMedia.url}
                      alt={activeMedia.fileName}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[280px] object-contain mx-auto"
                    />
                  ) : (
                    <iframe
                      title={activeMedia.fileName}
                      src={activeMedia.url}
                      className="w-full h-[280px] bg-white"
                    />
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#9c8c7c]">Upload PNG, JPEG, WebP, or PDF (max 10 MB)</span>
                <label className="min-h-[38px] px-3.5 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Uploading...' : 'Upload File'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    disabled={uploading}
                    onChange={(e) => void handleFileUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-2">
                {media.length === 0 && (
                  <p className="text-xs text-[#9c8c7c] py-4 text-center">No presentations uploaded in this room yet.</p>
                )}
                {media.map((item) => {
                  const isActive = tv.mode === 'media' && tv.activeMediaId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                        isActive ? 'bg-[#2b221c] border-[#d98a4e]/50' : 'bg-[#231c18] border-[#f6f0e8]/8'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm text-[#f6f0e8] truncate">{item.fileName}</div>
                        <div className="text-[11px] text-[#9c8c7c]">
                          {item.uploaderName} · {(item.size / 1024).toFixed(0)} KB
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={!canControlTv}
                          onClick={() => onUpdateTv({ mode: 'media', activeMediaId: item.id, title: item.fileName })}
                          className="min-h-[34px] px-3 rounded-md bg-[#312721] hover:bg-[#3f322a] text-xs font-medium cursor-pointer disabled:opacity-40"
                        >
                          {isActive ? 'Showing' : 'Present'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMedia(item.id)}
                          aria-label={`Delete ${item.fileName}`}
                          className="w-8 h-8 rounded-md text-[#b2a392] hover:text-[#f28b75] hover:bg-[#f6f0e8]/8 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
