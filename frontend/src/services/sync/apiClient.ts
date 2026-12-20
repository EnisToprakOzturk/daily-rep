import { SyncError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { ApiClient, SyncRequest, SyncResponse } from './types';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
// Returns the pairing code from Settings, or null before the phone is paired.
export type TokenSource = () => Promise<string | null>;

const DEFAULT_TIMEOUT_MS = 15_000;

// WHY: resolved at call time, not import time, so a fetch patched later (msw in tests) is picked up.
const globalFetch: FetchFn = (input, init) => fetch(input, init);

function isAbort(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

async function errorFromResponse(res: Response): Promise<SyncError> {
  let detail = res.statusText || `HTTP ${res.status}`;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'detail' in body) {
      const d = (body as { detail: unknown }).detail;
      // FastAPI validation errors put a list in detail; stringify so the user still sees the reason.
      detail = typeof d === 'string' ? d : JSON.stringify(d);
    }
  } catch (err) {
    // A stalled body aborted by the request timeout is not a "non-JSON body"; let request() report it.
    if (isAbort(err)) throw err;
    // Non-JSON error body (proxy page, empty 502): status text is the best we have.
  }
  return new SyncError(detail, res.status);
}

// WHY: bytes rather than the Blob itself, because a fetch from a different realm (undici under jsdom
// in tests) stringifies a foreign Blob to "[object Blob]". FileReader covers Blobs without arrayBuffer().
// Photos are ≤ 2 MB, so the copy is cheap.
function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read photo'));
    reader.readAsArrayBuffer(blob);
  });
}

function isSyncResponse(body: unknown): body is SyncResponse {
  if (!body || typeof body !== 'object') return false;
  const b = body as Record<string, unknown>;
  return typeof b.server_time === 'string' && !!b.changes && typeof b.changes === 'object' && !Array.isArray(b.changes);
}

export function createApiClient(
  baseUrl = '/api',
  fetchFn: FetchFn = globalFetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  getToken: TokenSource = async () => null,
): ApiClient {
  // WHY: the timer is cleared only after `read` has consumed the body. Clearing at response headers left
  // a stalled body hanging forever, which kept syncService's inFlight promise unsettled and blocked every later sync.
  async function request<T>(
    fn: string,
    path: string,
    init: RequestInit,
    read: (res: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      // WHY: read per request, so pairing in Settings takes effect on the very next sync.
      const token = await getToken();
      const headers = new Headers(init.headers);
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const res = await fetchFn(`${baseUrl}${path}`, { ...init, headers, signal: controller.signal });
      // WHY: race the abort explicitly; not every Response (e.g. a mocked or polyfilled one) ties its
      // body stream to the request signal, so relying on res.json() to reject would still hang.
      const aborted = new Promise<never>((_, reject) => {
        const fail = () => reject(new DOMException('Request timed out', 'AbortError'));
        if (controller.signal.aborted) fail();
        else controller.signal.addEventListener('abort', fail, { once: true });
      });
      aborted.catch(() => {}); // avoid an unhandled rejection when read() wins the race
      return await Promise.race([read(res), aborted]);
    } catch (err) {
      if (err instanceof SyncError) throw err;
      // Both cases mean "no answer from the server", so status is null and the UI shows offline.
      logger.error(fn, err, { path, timedOut });
      throw new SyncError(timedOut ? 'Server timed out' : 'Server unreachable', null);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    sync(body: SyncRequest): Promise<SyncResponse> {
      return request('apiClient.sync', '/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }, async (res) => {
        if (!res.ok) throw await errorFromResponse(res);
        let json: unknown;
        try {
          json = await res.json();
        } catch (err) {
          if (isAbort(err)) throw err;
          logger.error('apiClient.sync', err, { status: res.status });
          throw new SyncError('Server sent invalid JSON', res.status);
        }
        if (!isSyncResponse(json)) throw new SyncError('Server sent a malformed sync response', res.status);
        return json;
      });
    },

    async putPhoto(id: string, blob: Blob): Promise<void> {
      const bytes = await readBytes(blob);
      await request('apiClient.putPhoto', `/exercises/${encodeURIComponent(id)}/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: bytes,
      }, async (res) => {
        if (res.status === 204) return;
        if (res.ok) throw new SyncError(`Unexpected status ${res.status} for photo upload`, res.status);
        throw await errorFromResponse(res);
      });
    },

    getPhoto(id: string): Promise<Blob | null> {
      return request('apiClient.getPhoto', `/exercises/${encodeURIComponent(id)}/photo`, { method: 'GET' }, async (res) => {
        // 404 is a normal answer: has_photo is set but the upload from the other device hasn't arrived yet.
        if (res.status === 404) return null;
        if (!res.ok) throw await errorFromResponse(res);
        return res.blob();
      });
    },
  };
}
