import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { delay, http, HttpResponse } from 'msw';
import { API, server, setupMswServer } from '../../../test/msw';
import { createApiClient } from './apiClient';
import { SyncError } from '../../lib/errors';

setupMswServer();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function caught(p: Promise<unknown>): Promise<SyncError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(SyncError);
    return err as SyncError;
  }
  throw new Error('expected a SyncError');
}

describe('apiClient', () => {
  describe('pairing code', () => {
    const CODE = 'abcdef0123456789abcdef0123456789';
    const auth: (string | null)[] = [];
    beforeEach(() => {
      auth.length = 0;
      const seen = ({ request }: { request: Request }) => { auth.push(request.headers.get('Authorization')); };
      server.use(
        http.post(`${API}/sync`, (info) => { seen(info); return HttpResponse.json({ server_time: '2026-11-11T19:00:00.123Z', changes: {} }); }),
        http.put(`${API}/exercises/:id/photo`, (info) => { seen(info); return new HttpResponse(null, { status: 204 }); }),
        http.get(`${API}/exercises/:id/photo`, (info) => { seen(info); return new HttpResponse(null, { status: 404 }); }),
      );
    });

    it('sends the stored code as a Bearer token on every request', async () => {
      const api = createApiClient(API, undefined, undefined, async () => CODE);
      await api.sync({ last_synced_at: null, changes: {} });
      await api.putPhoto('x', new Blob([new Uint8Array([1])], { type: 'image/jpeg' }));
      await api.getPhoto('x');
      expect(auth).toEqual([`Bearer ${CODE}`, `Bearer ${CODE}`, `Bearer ${CODE}`]);
    });

    it('sends no Authorization header before the phone is paired', async () => {
      await createApiClient(API, undefined, undefined, async () => null).sync({ last_synced_at: null, changes: {} });
      expect(auth).toEqual([null]);
    });
  });

  it('POSTs the sync body as JSON and returns the response', async () => {
    let seen: unknown = null;
    server.use(http.post(`${API}/sync`, async ({ request }) => {
      seen = await request.json();
      return HttpResponse.json({ server_time: '2026-11-11T19:00:00.123Z', changes: {} });
    }));
    const res = await createApiClient(API).sync({ last_synced_at: null, changes: {} });
    expect(seen).toEqual({ last_synced_at: null, changes: {} });
    expect(res.server_time).toBe('2026-11-11T19:00:00.123Z');
  });

  it('throws SyncError with the JSON detail and status on non-2xx', async () => {
    server.use(http.post(`${API}/sync`, () => HttpResponse.json({ detail: 'db down' }, { status: 500 })));
    const err = await caught(createApiClient(API).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('db down');
    expect(err.status).toBe(500);
  });

  it('falls back to status text when the error body is not JSON', async () => {
    server.use(http.post(`${API}/sync`, () => new HttpResponse('oops', { status: 502, statusText: 'Bad Gateway' })));
    const err = await caught(createApiClient(API).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('Bad Gateway');
    expect(err.status).toBe(502);
  });

  it('rejects a 200 whose body is not a sync response', async () => {
    server.use(http.post(`${API}/sync`, () => HttpResponse.json({ hello: 1 })));
    const err = await caught(createApiClient(API).sync({ last_synced_at: null, changes: {} }));
    expect(err.status).toBe(200);
  });

  it('maps a network failure to "Server unreachable" with null status', async () => {
    server.use(http.post(`${API}/sync`, () => HttpResponse.error()));
    const err = await caught(createApiClient(API).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('Server unreachable');
    expect(err.status).toBeNull();
  });

  it('maps a timeout to "Server timed out" with null status', async () => {
    server.use(http.post(`${API}/sync`, async () => {
      await delay('infinite');
      return HttpResponse.json({});
    }));
    const err = await caught(createApiClient(API, undefined, 30).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('Server timed out');
    expect(err.status).toBeNull();
  });

  function stalledBody(status = 200): Response {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"server_'));
      },
    });
    return new HttpResponse(stream, { status, headers: { 'Content-Type': 'application/json' } });
  }

  it('times out when the sync body stalls after headers arrive', async () => {
    server.use(http.post(`${API}/sync`, () => stalledBody()));
    const err = await caught(createApiClient(API, undefined, 50).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('Server timed out');
    expect(err.status).toBeNull();
  });

  it('times out when the photo body stalls after headers arrive', async () => {
    server.use(http.get(`${API}/exercises/e1/photo`, () => stalledBody()));
    const err = await caught(createApiClient(API, undefined, 50).getPhoto('e1'));
    expect(err.message).toBe('Server timed out');
    expect(err.status).toBeNull();
  });

  it('times out when an error body stalls', async () => {
    server.use(http.post(`${API}/sync`, () => stalledBody(500)));
    const err = await caught(createApiClient(API, undefined, 50).sync({ last_synced_at: null, changes: {} }));
    expect(err.message).toBe('Server timed out');
    expect(err.status).toBeNull();
  });

  it('PUTs a photo as raw image/jpeg and expects 204', async () => {
    let type: string | null = null;
    let size = -1;
    server.use(http.put(`${API}/exercises/e1/photo`, async ({ request }) => {
      type = request.headers.get('Content-Type');
      size = (await request.arrayBuffer()).byteLength;
      return new HttpResponse(null, { status: 204 });
    }));
    await createApiClient(API).putPhoto('e1', new Blob(['abcd'], { type: 'image/jpeg' }));
    expect(type).toBe('image/jpeg');
    expect(size).toBe(4);
  });

  it('getPhoto returns a Blob on 200 and null on 404', async () => {
    server.use(
      http.get(`${API}/exercises/e1/photo`, () => new HttpResponse(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } })),
      http.get(`${API}/exercises/e2/photo`, () => HttpResponse.json({ detail: 'No photo' }, { status: 404 })),
    );
    const api = createApiClient(API);
    const blob = await api.getPhoto('e1');
    expect(blob?.size).toBe(3);
    expect(await api.getPhoto('e2')).toBeNull();
  });

  it('getPhoto throws SyncError on other errors', async () => {
    server.use(http.get(`${API}/exercises/e1/photo`, () => HttpResponse.json({ detail: 'disk' }, { status: 500 })));
    const err = await caught(createApiClient(API).getPhoto('e1'));
    expect(err).toMatchObject({ message: 'disk', status: 500 });
  });
});
