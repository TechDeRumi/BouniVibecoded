function normalizeBackendUrl(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export const BACKEND_BASE_URL = normalizeBackendUrl(
  import.meta.env.VITE_BACKEND_URL as string | undefined
);

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return BACKEND_BASE_URL ? `${BACKEND_BASE_URL}${normalizedPath}` : normalizedPath;
}

export function getEmbedHostUrl(): string {
  if (BACKEND_BASE_URL) return BACKEND_BASE_URL;
  if (typeof window !== 'undefined') return window.location.origin;
  return 'https://your-bouni-host';
}

export function isSplitHostMissingBackend(): boolean {
  if (BACKEND_BASE_URL || typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.vercel.app');
}

export function wsUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (BACKEND_BASE_URL) {
    const parsed = new URL(BACKEND_BASE_URL);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${parsed.host}${normalizedPath}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${normalizedPath}`;
}
