import { ApiError } from './errors';
import type { ApiErrorBody } from './types';

export { ApiError };

type Tokens = { baseUrl: string; get: () => string | null; onUnauthorized: () => void };
let tokens: Tokens = { baseUrl: '', get: () => null, onUnauthorized: () => undefined };
export function configureApi(t: Tokens): void {
  tokens = t;
}

const TIMEOUT_MS = 20_000;

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | undefined>;
  /** false for login/register/etc: a 401 there is a wrong password, not an expired session */
  auth?: boolean;
  token?: string | null;
  signal?: AbortSignal;
}

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const qs = Object.entries(opts.query ?? {})
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  const url = `${tokens.baseUrl}${path}${qs ? `?${qs}` : ''}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = opts.auth === false ? null : (opts.token ?? tokens.get());
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  opts.signal?.addEventListener('abort', () => controller.abort());
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      signal: controller.signal,
    });
  } catch (err) {
    // Not every fetch exception is a connectivity problem: a form part Expo's fetch cannot encode
    // throws a TypeError too. Telling them apart keeps a local bug from looking like "offline" forever.
    const detail = err instanceof Error ? err.message : String(err);
    if (controller.signal.aborted && !opts.signal?.aborted) throw new ApiError(0, 'The server took too long to respond.', 'timeout');
    if (/network request failed|failed to fetch|internet|offline|connection|timed out|econn|enotfound|fetch failed|unreachable/i.test(detail)) {
      throw new ApiError(0, 'Cannot reach the server. Check your connection.', 'network');
    }
    throw new ApiError(0, `The request could not be sent: ${detail}`, 'client');
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // a 2xx that is not JSON is not our API (wrong host/port, a proxy or captive-portal page): say so
    if (res.ok) throw new ApiError(res.status, 'The server sent an unexpected response. Is the API address right and the backend running?', 'bad_response');
    data = null;
  }
  if (!res.ok) {
    const body = data as Partial<ApiErrorBody> | null;
    if (res.status === 401 && opts.auth !== false) tokens.onUnauthorized();
    throw new ApiError(res.status, body?.message ?? `Request failed (${res.status})`, body?.code);
  }
  if (res.ok && data === null && res.status !== 204) throw new ApiError(res.status, 'The server sent an empty response.', 'bad_response');
  return data as T;
}
