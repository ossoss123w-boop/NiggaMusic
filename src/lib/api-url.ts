const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (!RAW_API_BASE) return path;
  if (/^https?:\/\//i.test(path)) return path;
  return `${RAW_API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}
