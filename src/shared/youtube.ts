export type YouTubePlayerStatus = 'idle' | 'checking' | 'loading' | 'playing' | 'paused' | 'error';

export type YouTubeErrorKind =
  | 'invalid_url'
  | 'embed_disabled'
  | 'verification_or_restricted'
  | 'not_found'
  | 'html5_error'
  | 'timeout'
  | 'unknown';

export interface YouTubeErrorInfo {
  kind: YouTubeErrorKind;
  code?: number;
  title: string;
  message: string;
  showOpenOnYouTube: boolean;
}

export interface YouTubeOEmbedMeta {
  title?: string;
  author?: string;
}

export interface YouTubeOEmbedResult {
  status: 'ok' | 'embed_disabled' | 'not_found' | 'unknown';
  title?: string;
  author?: string;
}

export interface CuratedYouTubeVideo {
  id: string;
  title: string;
  channel: string;
  category: 'Lo-Fi' | 'Rain' | 'Film' | 'Demo';
  url: string;
}

/**
 * Curated videos whose official YouTube oEmbed endpoint returned HTTP 200 with metadata
 * (embedding permitted by owner metadata). Actual in-browser playback may still depend on
 * regional policies or YouTube browser/bot verification.
 */
export const CURATED_YOUTUBE_VIDEOS: CuratedYouTubeVideo[] = [
  {
    id: 'lTRiuFIWV54',
    title: '1 A.M Study Session [lofi hip hop]',
    channel: 'Lofi Girl',
    category: 'Lo-Fi',
    url: 'https://www.youtube.com/watch?v=lTRiuFIWV54',
  },
  {
    id: '5yx6BWlEVcY',
    title: 'Chillhop Radio — jazzy & lofi hip hop beats',
    channel: 'Chillhop Music',
    category: 'Lo-Fi',
    url: 'https://www.youtube.com/watch?v=5yx6BWlEVcY',
  },
  {
    id: 'n61ULEU7CO0',
    title: 'Best of lofi hip hop 2021',
    channel: 'Lofi Girl',
    category: 'Lo-Fi',
    url: 'https://www.youtube.com/watch?v=n61ULEU7CO0',
  },
  {
    id: 'mPZkdNFkNps',
    title: 'Rain Sound On Window with Thunder Sounds',
    channel: 'Relaxing Ambience ASMR',
    category: 'Rain',
    url: 'https://www.youtube.com/watch?v=mPZkdNFkNps',
  },
  {
    id: 'q76bMs-NwRk',
    title: '3 Hours of Gentle Night Rain',
    channel: 'The Relaxed Guy',
    category: 'Rain',
    url: 'https://www.youtube.com/watch?v=q76bMs-NwRk',
  },
  {
    id: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K (Blender Short Film)',
    channel: 'Blender',
    category: 'Film',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    id: 'M7lc1UVf-VE',
    title: 'YouTube Developers Live: Embedded Web Player',
    channel: 'Google for Developers',
    category: 'Demo',
    url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
  },
];

export function buildYouTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(String(videoId || '').trim())}`;
}

export function buildYouTubeSearchUrl(query: string): string {
  const clean = String(query || '').trim();
  if (!clean) return 'https://www.youtube.com/';
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`;
}

export function filterCuratedVideos(
  query: string,
  list: CuratedYouTubeVideo[] = CURATED_YOUTUBE_VIDEOS,
): CuratedYouTubeVideo[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.channel.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q),
  );
}

/**
 * Classifies official YouTube IFrame API error codes (and optional oEmbed pre-check result)
 * into clear Indonesian user-facing messages without bypassing any YouTube policy.
 */
export function classifyYouTubeError(
  code: number,
  oembedAllowed: boolean | null = null,
): YouTubeErrorInfo {
  switch (code) {
    case 2:
      return {
        kind: 'invalid_url',
        code: 2,
        title: 'Tautan YouTube tidak valid',
        message:
          'Parameter video tidak dikenali oleh YouTube. Periksa kembali tautan atau ID video (11 karakter) lalu coba lagi.',
        showOpenOnYouTube: false,
      };
    case 5:
      return {
        kind: 'html5_error',
        code: 5,
        title: 'Pemutaran HTML5 bermasalah',
        message:
          'Video ini mengalami kendala pemutaran HTML5 di browser Anda. Coba video lain atau buka langsung di YouTube.',
        showOpenOnYouTube: true,
      };
    case 100:
      return {
        kind: 'not_found',
        code: 100,
        title: 'Video tidak ditemukan',
        message:
          'Video YouTube ini telah dihapus atau diatur sebagai privat oleh pemiliknya.',
        showOpenOnYouTube: false,
      };
    case 101:
      return {
        kind: 'embed_disabled',
        code: 101,
        title: 'Embedding dinonaktifkan oleh pemilik',
        message:
          'Pemilik video ini tidak mengizinkan pemutaran di dalam VANSPACE (embed dinonaktifkan). Silakan pilih video lain atau tonton langsung di YouTube.',
        showOpenOnYouTube: true,
      };
    case 150:
      if (oembedAllowed === false) {
        return {
          kind: 'embed_disabled',
          code: 150,
          title: 'Embedding dinonaktifkan oleh pemilik',
          message:
            'Pemilik video ini membatasi pemutaran di situs lain sehingga tidak bisa diputar di VANSPACE. Pilih video lain atau buka langsung di YouTube.',
          showOpenOnYouTube: true,
        };
      }
      if (oembedAllowed === true) {
        return {
          kind: 'verification_or_restricted',
          code: 150,
          title: 'Perlu verifikasi browser di YouTube',
          message:
            'Metadata video mengizinkan embed, tetapi YouTube memblokir pemutaran di sini (kemungkinan meminta verifikasi browser/login atau pembatasan region). Buka langsung di YouTube atau coba video lain.',
          showOpenOnYouTube: true,
        };
      }
      return {
        kind: 'verification_or_restricted',
        code: 150,
        title: 'Pemutaran diblokir oleh YouTube',
        message:
          'Video tidak dapat diputar di VANSPACE karena pemilik menonaktifkan embedding, pembatasan region, atau YouTube meminta verifikasi browser.',
        showOpenOnYouTube: true,
      };
    default:
      return {
        kind: 'unknown',
        code: Number.isFinite(code) ? code : undefined,
        title: 'Video tidak dapat diputar',
        message:
          'YouTube menolak memutar video ini di layar TV VANSPACE. Coba video lain atau buka langsung di YouTube.',
        showOpenOnYouTube: true,
      };
  }
}

export function makeOEmbedDisabledError(): YouTubeErrorInfo {
  return {
    kind: 'embed_disabled',
    code: 101,
    title: 'Embedding dinonaktifkan oleh pemilik',
    message:
      'Pemeriksaan metadata YouTube menunjukkan pemilik video menonaktifkan embedding, sehingga video ini tidak dapat diputar di dalam VANSPACE.',
    showOpenOnYouTube: true,
  };
}

export function makeOEmbedNotFoundError(): YouTubeErrorInfo {
  return {
    kind: 'not_found',
    code: 100,
    title: 'Video tidak ditemukan atau privat',
    message:
      'Video YouTube ini tidak tersedia, telah dihapus, atau diatur sebagai privat.',
    showOpenOnYouTube: false,
  };
}

export function makeTimeoutError(): YouTubeErrorInfo {
  return {
    kind: 'timeout',
    title: 'Pemutar YouTube tidak merespons',
    message:
      'Koneksi ke pemutar YouTube terlalu lama atau diblokir oleh ekstensi browser. Coba video lain atau buka langsung di YouTube.',
    showOpenOnYouTube: true,
  };
}

/**
 * Checks YouTube's official public oEmbed endpoint to distinguish owner-disabled embedding
 * (HTTP 401/403) and removed/private videos (HTTP 404) from later browser-verification blocks (error 150).
 * Never attempts to bypass any restriction.
 */
export async function checkYouTubeOEmbed(
  videoId: string,
  signal?: AbortSignal,
): Promise<YouTubeOEmbedResult> {
  const cleanId = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(cleanId)) {
    return { status: 'not_found' };
  }

  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}`;
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => timeoutController.abort(), 5000);
  const onAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: timeoutController.signal,
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'embed_disabled' };
    }
    if (res.status === 404) {
      return { status: 'not_found' };
    }
    if (!res.ok) {
      return { status: 'unknown' };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { status: 'unknown' };
    }
    const data = (await res.json()) as { title?: unknown; author_name?: unknown };
    return {
      status: 'ok',
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined,
      author: typeof data.author_name === 'string' && data.author_name.trim() ? data.author_name.trim() : undefined,
    };
  } catch {
    return { status: 'unknown' };
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function getYouTubeStatusLabel(status: YouTubePlayerStatus): string {
  switch (status) {
    case 'checking':
      return 'Memeriksa';
    case 'loading':
      return 'Memuat';
    case 'playing':
      return 'Diputar';
    case 'paused':
      return 'Dijeda';
    case 'error':
      return 'Error';
    default:
      return 'Standby';
  }
}
