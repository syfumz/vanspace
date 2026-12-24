const BACKEND_BASE = String(import.meta.env.VITE_BACKEND_URL || '')
  .trim()
  .replace(/\/+$/, '');

/**
 * Resolves a REST API path against the optional VITE_BACKEND_URL when the
 * frontend (e.g. Vercel) is deployed separately from the Node/WS backend (e.g. Render).
 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return BACKEND_BASE ? `${BACKEND_BASE}${normalized}` : normalized;
}

/**
 * Builds the WebSocket URL matching either VITE_BACKEND_URL or the current origin
 * (automatically upgrading to wss:// when served over HTTPS).
 */
export function buildWsUrl(): string {
  if (BACKEND_BASE) {
    try {
      const parsed = new URL(BACKEND_BASE);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws`;
    } catch {
      // fall through to same-origin
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
