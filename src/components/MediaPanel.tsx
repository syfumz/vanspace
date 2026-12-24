import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Minus,
  MonitorUp,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Tv,
  Upload,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import type { AudioSettings, SharedMediaItem, TVState } from '../shared/types';
import { computeYouTubeAudioTarget, stepVolume } from '../shared/audioMixer';
import { extractYouTubeVideoId, formatPlaybackTime, isAllowedMediaMime, MAX_UPLOAD_BYTES } from '../shared/validation';
import { apiUrl } from '../utils/api';
import {
  buildYouTubeSearchUrl,
  buildYouTubeWatchUrl,
  CURATED_YOUTUBE_VIDEOS,
  filterCuratedVideos,
  getYouTubeStatusLabel,
  type CuratedYouTubeVideo,
  type YouTubeErrorInfo,
  type YouTubeOEmbedMeta,
  type YouTubePlayerStatus,
} from '../shared/youtube';
import type { YTPlayerHandle } from './TvYouTubePlayer';

interface MediaPanelProps {
  roomCode: string;
  uploaderId: string;
  uploaderName: string;
  isLocalMode: boolean;
  tv: TVState;
  media: SharedMediaItem[];
  canControlTv: boolean;
  canShareScreen: boolean;
  isSharingScreen: boolean;
  activeScreenStream: MediaStream | null;
  ytStatus: YouTubePlayerStatus;
  ytErrorInfo: YouTubeErrorInfo | null;
  ytMeta: YouTubeOEmbedMeta | null;
  ytAutoplayMuted: boolean;
  ytPlayerHandle: YTPlayerHandle | null;
  audioSettings: AudioSettings;
  focusUrlNonce?: number;
  onChangeAudio: (patch: Partial<AudioSettings>) => void;
  onPlayWithGesture: () => void;
  onTryAnotherVideo: () => void;
  onFocusTvCamera: () => void;
  onClose: () => void;
  onUpdateTv: (patch: Partial<TVState>) => void;
  onSeekTv: (seconds: number) => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onAddLocalMedia: (item: SharedMediaItem) => void;
  onRemoveLocalMedia: (mediaId: string) => void;
  onMediaImageLoaded: (img: HTMLImageElement | null) => void;
  onError: (msg: string) => void;
}

const CATEGORIES: Array<'Semua' | CuratedYouTubeVideo['category']> = ['Semua', 'Lo-Fi', 'Rain', 'Film', 'Demo'];

function getStatusBadgeClass(status: YouTubePlayerStatus): string {
  switch (status) {
    case 'playing':
      return 'bg-[#d98a4e] text-[#14100e]';
    case 'checking':
    case 'loading':
      return 'bg-[#423222] text-[#f2c496]';
    case 'error':
      return 'bg-[#9b3d2f] text-[#fdf4f2]';
    case 'paused':
      return 'bg-[#312721] text-[#e7ddd0]';
    default:
      return 'bg-[#261f1b] text-[#cbbdad]';
  }
}

export function MediaPanel({
  roomCode,
  uploaderId,
  uploaderName,
  isLocalMode,
  tv,
  media,
  canControlTv,
  canShareScreen,
  isSharingScreen,
  activeScreenStream,
  ytStatus,
  ytErrorInfo,
  ytMeta,
  ytAutoplayMuted,
  ytPlayerHandle,
  audioSettings,
  focusUrlNonce,
  onChangeAudio,
  onPlayWithGesture,
  onTryAnotherVideo,
  onFocusTvCamera,
  onClose,
  onUpdateTv,
  onSeekTv,
  onStartScreenShare,
  onStopScreenShare,
  onAddLocalMedia,
  onRemoveLocalMedia,
  onMediaImageLoaded,
  onError,
}: MediaPanelProps) {
  const [tab, setTab] = useState<'youtube' | 'screen' | 'files'>(
    tv.mode === 'screen' ? 'screen' : tv.mode === 'media' ? 'files' : 'youtube',
  );
  const [urlInput, setUrlInput] = useState(tv.youtubeUrl || '');
  const [titleInput, setTitleInput] = useState(tv.mode === 'youtube' ? tv.title || '' : '');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | CuratedYouTubeVideo['category']>('Semua');
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const ytAudioTarget = computeYouTubeAudioTarget(audioSettings);

  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const activeMedia = media.find((m) => m.id === tv.activeMediaId) ?? null;

  useEffect(() => {
    setThumbFailed(false);
  }, [tv.videoId]);

  useEffect(() => {
    if (!focusUrlNonce) return;
    setTab('youtube');
    setLocalError(null);
    setUrlInput('');
    setTitleInput('');
    const t = window.setTimeout(() => {
      urlInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusUrlNonce]);

  useEffect(() => {
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = activeScreenStream;
    }
  }, [activeScreenStream, tab]);

  // Keep local image preview synced to 3D TV
  useEffect(() => {
    if (tv.mode === 'media' && activeMedia && activeMedia.mimeType.startsWith('image/')) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => onMediaImageLoaded(img);
      img.onerror = () => onMediaImageLoaded(null);
      img.src = activeMedia.url;
    } else if (tv.mode !== 'media') {
      onMediaImageLoaded(null);
    }
  }, [activeMedia, onMediaImageLoaded, tv.mode]);

  const handleLoadYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractYouTubeVideoId(urlInput);
    if (!id) {
      setLocalError('Masukkan tautan YouTube yang valid (youtube.com, youtu.be, shorts, embed, atau ID 11 karakter).');
      return;
    }
    setLocalError(null);
    onPlayWithGesture();
    onUpdateTv({
      mode: 'youtube',
      youtubeUrl: urlInput.trim(),
      videoId: id,
      title: titleInput.trim() || `YouTube · ${id}`,
      isPlaying: true,
      currentTime: 0,
    });
    onFocusTvCamera();
  };

  const handleTogglePlay = () => {
    if (!tv.videoId) return;
    let current = tv.currentTime;
    try {
      const live = ytPlayerHandle?.getCurrentTime?.();
      if (typeof live === 'number' && Number.isFinite(live)) current = live;
    } catch {
      // ignore
    }
    const nextPlaying = !tv.isPlaying;
    if (nextPlaying) {
      onPlayWithGesture();
    }
    onUpdateTv({ isPlaying: nextPlaying, currentTime: current });
  };

  const handleRestart = () => {
    if (!tv.videoId) return;
    onPlayWithGesture();
    onSeekTv(0);
    onUpdateTv({ currentTime: 0, isPlaying: true });
  };

  const handleClearTv = () => {
    setLocalError(null);
    onUpdateTv({
      mode: 'idle',
      videoId: null,
      youtubeUrl: '',
      title: 'Standby — Cozy Rain Channel',
      isPlaying: false,
      currentTime: 0,
      activeMediaId: null,
    });
  };

  const handleToggleMute = () => {
    const nextMuted = !audioSettings.videoMuted;
    const patch: Partial<AudioSettings> = { videoMuted: nextMuted };
    if (!nextMuted && audioSettings.video <= 0) {
      patch.video = 0.7;
    }
    onChangeAudio(patch);
    if (!nextMuted) {
      onPlayWithGesture();
    }
  };

  const handleVolumeStep = (delta: number) => {
    const nextVal = stepVolume(audioSettings.video, delta);
    const patch: Partial<AudioSettings> = { video: nextVal };
    if (nextVal > 0 && audioSettings.videoMuted) {
      patch.videoMuted = false;
    }
    onChangeAudio(patch);
    if (nextVal > 0) {
      onPlayWithGesture();
    }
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

      if (isLocalMode) {
        if (!file.type.startsWith('image/')) {
          onError('In Solo (Offline) mode, image files can be displayed on the TV. PDF uploads require the live backend server.');
          return;
        }
        const item: SharedMediaItem = {
          id: `local_${Date.now()}`,
          roomCode,
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          url: dataBase64,
          uploaderId,
          uploaderName,
          createdAt: Date.now(),
        };
        onAddLocalMedia(item);
        onUpdateTv({ mode: 'media', activeMediaId: item.id, title: item.fileName, activeMediaPage: 1 });
        onFocusTvCamera();
        return;
      }

      const res = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomCode)}/media`), {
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
      onFocusTvCamera();
    } catch {
      onError('Could not upload file. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteMedia = async (item: SharedMediaItem) => {
    if (isLocalMode || item.id.startsWith('local_')) {
      onRemoveLocalMedia(item.id);
      return;
    }
    try {
      await fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomCode)}/media/${encodeURIComponent(item.id)}`), {
        method: 'DELETE',
      });
    } catch {
      onError('Failed to delete file.');
    }
  };

  const effectiveStatus: YouTubePlayerStatus =
    tv.mode === 'youtube' && tv.videoId ? ytStatus : 'idle';
  const effectiveDisplayTitle =
    ytMeta?.title && (!tv.title || tv.title.startsWith('YouTube · ')) ? ytMeta.title : tv.title || tv.videoId || '';
  const urlLooksLikeSearch = urlInput.trim().length > 0 && !extractYouTubeVideoId(urlInput) && !/^https?:\/\//i.test(urlInput.trim());
  const filteredRecommendations = filterCuratedVideos(searchQuery, CURATED_YOUTUBE_VIDEOS).filter(
    (item) => selectedCategory === 'Semua' || item.category === selectedCategory,
  );
  const handleSelectCurated = (item: CuratedYouTubeVideo) => {
    setUrlInput(item.url);
    setTitleInput(item.title);
    setLocalError(null);
    onPlayWithGesture();
    onUpdateTv({
      mode: 'youtube',
      youtubeUrl: item.url,
      videoId: item.id,
      title: item.title,
      isPlaying: true,
      currentTime: 0,
    });
    onFocusTvCamera();
  };
  const handleTryAnotherClick = () => {
    setLocalError(null);
    setUrlInput('');
    setTitleInput('');
    onTryAnotherVideo();
    window.setTimeout(() => urlInputRef.current?.focus(), 60);
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 w-full max-w-[380px] flex flex-col bg-[#191411] border-l border-[#f6f0e8]/14 text-[#f6f0e8] animate-panel-in"
      role="dialog"
      aria-label="TV, Screen Share, and Presentations"
    >
      {/* Header tabs */}
      <div className="px-4 py-3 border-b border-[#f6f0e8]/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#120f0d] overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('youtube')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              tab === 'youtube' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
            }`}
          >
            <Youtube className="w-3.5 h-3.5" /> YouTube
          </button>
          <button
            type="button"
            onClick={() => setTab('screen')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              tab === 'screen' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
            }`}
          >
            <MonitorUp className="w-3.5 h-3.5" /> Screen
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              tab === 'files' ? 'bg-[#312721] text-[#f6f0e8]' : 'text-[#9c8c7c] hover:text-[#f6f0e8]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Slides
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close TV panel"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b2a392] hover:text-[#f6f0e8] hover:bg-[#f6f0e8]/8 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto van-scroll p-4 flex flex-col gap-4">
        {tab === 'youtube' && (
          <>
            {/* Live status card pointing to the 3D TV inside the van */}
            <div className="shrink-0 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/10 overflow-hidden">
              {tv.mode === 'youtube' && tv.videoId ? (
                <div className="relative aspect-video w-full bg-[#090807]">
                  {!thumbFailed ? (
                    <img
                      src={`https://img.youtube.com/vi/${encodeURIComponent(tv.videoId)}/hqdefault.jpg`}
                      alt={effectiveDisplayTitle || 'Active YouTube video'}
                      referrerPolicy="no-referrer"
                      onError={() => setThumbFailed(true)}
                      className="w-full h-full object-cover opacity-75"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#181310] text-[#9c8c7c]">
                      <Tv className="w-8 h-8 opacity-40" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/35 flex flex-col justify-between p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-testid="yt-status-badge"
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 ${getStatusBadgeClass(effectiveStatus)}`}
                      >
                        {(effectiveStatus === 'checking' || effectiveStatus === 'loading') && (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        )}
                        {getYouTubeStatusLabel(effectiveStatus)}
                      </span>
                      <a
                        href={buildYouTubeWatchUrl(tv.videoId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#f6f0e8] hover:text-[#e8a468] inline-flex items-center gap-1"
                      >
                        YouTube <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#f6f0e8] truncate">{effectiveDisplayTitle}</div>
                        <div className="text-[11px] text-[#cbbdad] truncate">
                          {ytMeta?.author ? `${ytMeta.author} · TV 3D` : 'Diputar pada layar TV 3D di dalam van.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onFocusTvCamera();
                          onClose();
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-[#f6f0e8]/15 hover:bg-[#f6f0e8]/25 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" /> Watch TV
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 text-center">
                  <div className="flex items-center justify-center gap-2 mb-2">
                    <span
                      data-testid="yt-status-badge"
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${getStatusBadgeClass('idle')}`}
                    >
                      {getYouTubeStatusLabel('idle')}
                    </span>
                  </div>
                  <Tv className="w-6 h-6 text-[#e8a468] mx-auto mb-1.5 opacity-80" />
                  <p className="text-sm text-[#e7ddd0]">TV sedang standby</p>
                  <p className="text-xs text-[#9c8c7c] mt-1">
                    Tempel tautan YouTube atau pilih rekomendasi di bawah untuk memutar di layar TV 3D.
                  </p>
                </div>
              )}
            </div>

            {/* Structured Error Card */}
            {(localError || ytErrorInfo) && (
              <div
                role="alert"
                className="shrink-0 p-3 rounded-lg bg-[#2c1916] border border-[#e87058]/45 text-xs text-[#f6d6ce] flex flex-col gap-2.5"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#f28b75] shrink-0 mt-0.5" />
                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="font-semibold text-[#f6f0e8]">
                      {localError ? 'Tautan tidak valid' : ytErrorInfo?.title}
                    </span>
                    <span className="leading-relaxed text-[#ecd0c8]">
                      {localError || ytErrorInfo?.message}
                    </span>
                  </div>
                </div>
                {!localError && ytErrorInfo && (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    {tv.videoId && ytErrorInfo.showOpenOnYouTube && (
                      <a
                        href={buildYouTubeWatchUrl(tv.videoId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-[11px] font-semibold"
                      >
                        Open on YouTube <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleTryAnotherClick}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#3c2622] hover:bg-[#4d302a] border border-[#f6f0e8]/15 text-[#f6f0e8] text-[11px] font-medium cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Coba Video Lain
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleLoadYouTube} className="shrink-0 flex flex-col gap-2">
              <label htmlFor="yt-url-input" className="text-xs text-[#cbbdad]">
                Tautan YouTube atau ID Video
              </label>
              <input
                ref={urlInputRef}
                id="yt-url-input"
                type="text"
                value={urlInput}
                disabled={!canControlTv}
                placeholder="https://www.youtube.com/watch?v=..."
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (localError) setLocalError(null);
                }}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] disabled:opacity-50 focus:border-[#e8a468] focus:outline-none"
              />
              {urlLooksLikeSearch && (
                <a
                  href={buildYouTubeSearchUrl(urlInput)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-[#e8a468] hover:underline inline-flex items-center gap-1"
                >
                  <Search className="w-3 h-3" /> Cari &ldquo;{urlInput.trim().slice(0, 32)}&rdquo; di YouTube{' '}
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={titleInput}
                  disabled={!canControlTv}
                  placeholder="Judul (opsional)"
                  maxLength={60}
                  onChange={(e) => setTitleInput(e.target.value)}
                  className="flex-1 min-h-[40px] px-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/14 text-sm text-[#f6f0e8] disabled:opacity-50 focus:border-[#e8a468] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!canControlTv}
                  className="min-h-[40px] px-4 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-50 text-[#14100e] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Load Video
                </button>
              </div>
            </form>

            {/* Playback & Volume Controls */}
            <div className="shrink-0 flex flex-col gap-3 pt-2 border-t border-[#f6f0e8]/10">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canControlTv || !tv.videoId || effectiveStatus === 'error'}
                  onClick={handleTogglePlay}
                  className="min-h-[38px] px-3 rounded-lg bg-[#231c18] hover:bg-[#312721] disabled:opacity-45 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  {tv.isPlaying ? <><Pause className="w-3.5 h-3.5" /> Pause</> : <><Play className="w-3.5 h-3.5" /> Play</>}
                </button>
                <button
                  type="button"
                  disabled={!canControlTv || !tv.videoId || effectiveStatus === 'error'}
                  onClick={handleRestart}
                  className="min-h-[38px] px-3 rounded-lg bg-[#231c18] hover:bg-[#312721] disabled:opacity-45 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restart
                </button>
                <button
                  type="button"
                  disabled={!canControlTv || tv.mode === 'idle'}
                  onClick={handleClearTv}
                  className="min-h-[38px] px-3 rounded-lg bg-[#231c18] hover:bg-[#3b221e] disabled:opacity-45 text-xs font-medium text-[#e7ddd0] hover:text-[#f28b75] flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3" /> Stop
                </button>
                <button
                  type="button"
                  onClick={onFocusTvCamera}
                  className="ml-auto min-h-[38px] px-2.5 rounded-lg bg-[#231c18] hover:bg-[#312721] text-xs font-medium flex items-center gap-1 cursor-pointer"
                  title="Move camera in front of TV"
                >
                  <Tv className="w-3.5 h-3.5 text-[#e8a468]" /> Focus
                </button>
              </div>

              {ytAutoplayMuted && tv.mode === 'youtube' && tv.videoId && !ytAudioTarget.shouldMute && (
                <div
                  role="status"
                  data-testid="yt-autoplay-muted-banner"
                  className="p-2.5 rounded-lg bg-[#2f2317] border border-[#e8a468]/45 text-[11px] text-[#f5dec3] flex items-center justify-between gap-2"
                >
                  <span>
                    Browser menahan suara otomatis. Tekan Unmute atau tombol suara langsung pada video.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeAudio({ videoMuted: false, masterMuted: false, muted: false });
                      onPlayWithGesture();
                    }}
                    className="px-2.5 py-1 rounded bg-[#d98a4e] text-[#14100e] font-semibold shrink-0 cursor-pointer"
                  >
                    Unmute
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="yt-mute-toggle"
                    onClick={handleToggleMute}
                    aria-label={audioSettings.videoMuted ? 'Unmute YouTube' : 'Mute YouTube'}
                    aria-pressed={audioSettings.videoMuted}
                    className={`w-8 h-8 rounded-md flex items-center justify-center border shrink-0 cursor-pointer ${
                      ytAudioTarget.shouldMute
                        ? 'bg-[#3c221e] border-[#f28b75]/45 text-[#f28b75]'
                        : 'bg-[#231c18] border-[#f6f0e8]/10 text-[#e7ddd0] hover:bg-[#312721]'
                    }`}
                  >
                    {ytAudioTarget.shouldMute ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    data-testid="yt-vol-down"
                    onClick={() => handleVolumeStep(-0.1)}
                    aria-label="YouTube volume down"
                    className="w-8 h-8 rounded-md bg-[#231c18] hover:bg-[#312721] border border-[#f6f0e8]/10 flex items-center justify-center text-[#cbbdad] hover:text-[#f6f0e8] shrink-0 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    data-testid="yt-volume-slider"
                    min={0}
                    max={1}
                    step={0.01}
                    value={audioSettings.video}
                    aria-label="YouTube volume"
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      const patch: Partial<AudioSettings> = { video: nextVal };
                      if (nextVal > 0 && audioSettings.videoMuted) patch.videoMuted = false;
                      onChangeAudio(patch);
                    }}
                    className={`van-slider ${ytAudioTarget.shouldMute ? 'opacity-50' : ''}`}
                  />
                  <button
                    type="button"
                    data-testid="yt-vol-up"
                    onClick={() => handleVolumeStep(0.1)}
                    aria-label="YouTube volume up"
                    className="w-8 h-8 rounded-md bg-[#231c18] hover:bg-[#312721] border border-[#f6f0e8]/10 flex items-center justify-center text-[#cbbdad] hover:text-[#f6f0e8] shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <span
                    data-testid="yt-volume-value"
                    className="text-[11px] font-mono tabular-nums text-[#f2c496] w-10 text-right shrink-0"
                  >
                    {audioSettings.videoMuted ? 'MUTE' : `${Math.round(audioSettings.video * 100)}%`}
                  </span>
                </div>

                {/* Volume level bar */}
                <div className="h-1 w-full rounded-full bg-[#120f0d] overflow-hidden" aria-hidden="true">
                  <div
                    className={`h-full transition-all duration-150 ${
                      ytAudioTarget.shouldMute ? 'bg-[#8b5548]' : 'bg-[#d98a4e]'
                    }`}
                    style={{ width: `${ytAudioTarget.volumePercent}%` }}
                  />
                </div>
                {(audioSettings.masterMuted || audioSettings.muted || audioSettings.master < 0.99) && (
                  <div className="text-[10px] text-[#9c8c7c]">
                    Output efektif (Master × YouTube): {ytAudioTarget.shouldMute ? '0% (Muted)' : `${ytAudioTarget.volumePercent}%`}
                  </div>
                )}
              </div>
              {tv.videoId && (
                <div className="text-[11px] text-[#9c8c7c] font-mono">
                  Position: {formatPlaybackTime(tv.currentTime)}
                </div>
              )}
            </div>

            {/* Search & oEmbed-checked Recommendations */}
            <div className="shrink-0 flex flex-col gap-2.5 pt-2 border-t border-[#f6f0e8]/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#e7ddd0]">Rekomendasi Video</span>
                <span className="text-[10px] text-[#9c8c7c]">oEmbed diizinkan</span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9c8c7c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Cari rekomendasi video YouTube"
                  placeholder="Cari judul, channel, atau kategori..."
                  className="w-full min-h-[36px] pl-8 pr-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/12 text-xs text-[#f6f0e8] focus:border-[#e8a468] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-[#d98a4e] text-[#14100e] font-semibold'
                        : 'bg-[#231c18] text-[#cbbdad] hover:bg-[#312721]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                {filteredRecommendations.map((item) => {
                  const isActive = tv.mode === 'youtube' && tv.videoId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!canControlTv}
                      onClick={() => handleSelectCurated(item)}
                      className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer disabled:opacity-40 ${
                        isActive
                          ? 'bg-[#2b221c] border-[#d98a4e]/55 text-[#f6f0e8]'
                          : 'bg-[#211a16] hover:bg-[#2c231e] border-[#f6f0e8]/8 text-[#e7ddd0]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{item.title}</div>
                        <div className="text-[11px] text-[#9c8c7c] truncate">
                          {item.channel} · {item.category}
                        </div>
                      </div>
                      <Play className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#e8a468]' : 'text-[#9c8c7c]'}`} />
                    </button>
                  );
                })}
                {filteredRecommendations.length === 0 && (
                  <div className="p-3 rounded-lg bg-[#120f0d] border border-[#f6f0e8]/8 text-center flex flex-col gap-2 items-center">
                    <p className="text-xs text-[#9c8c7c]">Tidak ada rekomendasi lokal yang cocok.</p>
                    {searchQuery.trim() && (
                      <a
                        href={buildYouTubeSearchUrl(searchQuery)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#231c18] hover:bg-[#312721] text-xs text-[#e8a468]"
                      >
                        Cari di YouTube <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              <p className="text-[10px] text-[#8b7b6c] leading-relaxed">
                Metadata oEmbed YouTube mengizinkan embed pada daftar ini, namun pemutaran tetap bergantung pada region dan verifikasi browser Anda.
              </p>
            </div>

            {isLocalMode && (
              <p className="text-[11px] text-[#9c8c7c] leading-relaxed border-t border-[#f6f0e8]/10 pt-3">
                Solo (Offline) mode: YouTube plays directly on your 3D van TV. Multi-user playback sync requires the live WebSocket backend.
              </p>
            )}
            {!canControlTv && <p className="text-xs text-[#9c8c7c]">Host has restricted TV control to host only.</p>}
          </>
        )}

        {tab === 'screen' && (
          <div className="flex flex-col gap-4">
            <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#100d0b] border border-[#f6f0e8]/10 flex items-center justify-center">
              {activeScreenStream ? (
                <video ref={screenVideoRef} autoPlay playsInline muted={isSharingScreen} className="w-full h-full object-contain" />
              ) : (
                <div className="text-center p-5">
                  <MonitorUp className="w-7 h-7 text-[#e8a468] mx-auto mb-2 opacity-80" />
                  <p className="text-sm text-[#e7ddd0]">No active screen share</p>
                  <p className="text-xs text-[#9c8c7c] mt-1">Share your screen, window, or browser tab onto the virtual 3D TV.</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-[#9c8c7c]">
                {isLocalMode
                  ? 'Displays on your local 3D TV. Sharing with remote friends requires the live signaling server.'
                  : 'Streamed peer-to-peer with WebRTC directly to everyone inside the room.'}
              </p>
              {isSharingScreen ? (
                <button
                  type="button"
                  onClick={onStopScreenShare}
                  className="min-h-[40px] px-4 rounded-lg bg-[#a84232] hover:bg-[#c04c3a] text-[#f6f0e8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canShareScreen}
                  onClick={() => {
                    onStartScreenShare();
                    onFocusTvCamera();
                  }}
                  className="min-h-[40px] px-4 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] disabled:opacity-45 text-[#14100e] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <MonitorUp className="w-3.5 h-3.5" /> Share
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
                    className="w-full max-h-[220px] object-contain mx-auto"
                  />
                ) : (
                  <iframe
                    title={activeMedia.fileName}
                    src={activeMedia.url}
                    className="w-full h-[220px] bg-white"
                  />
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#9c8c7c]">
                {isLocalMode ? 'PNG, JPEG, WebP (local TV preview)' : 'PNG, JPEG, WebP, or PDF (max 10 MB)'}
              </span>
              <label className="min-h-[38px] px-3 rounded-lg bg-[#d98a4e] hover:bg-[#e89a5e] text-[#14100e] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Upload'}
                <input
                  type="file"
                  accept={isLocalMode ? 'image/png,image/jpeg,image/webp' : 'image/png,image/jpeg,image/webp,application/pdf'}
                  disabled={uploading}
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              {media.length === 0 && (
                <p className="text-xs text-[#9c8c7c] py-4 text-center">No presentations loaded in this room yet.</p>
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
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!canControlTv}
                        onClick={() => {
                          onUpdateTv({ mode: 'media', activeMediaId: item.id, title: item.fileName });
                          onFocusTvCamera();
                        }}
                        className="min-h-[34px] px-2.5 rounded-md bg-[#312721] hover:bg-[#3f322a] text-xs font-medium cursor-pointer disabled:opacity-40"
                      >
                        {isActive ? 'Showing' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMedia(item)}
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
  );
}
