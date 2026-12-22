import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { API, server, setupMswServer } from '../../test/msw';
import { makeTestDb } from '../../test/fixtures';
import { createAppServices } from './container';
import type { SyncRequest } from './sync/types';

setupMswServer();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('createAppServices sync wiring', () => {
  it('provides a sync service', () => {
    const s = createAppServices(makeTestDb(), Date.now, { apiBaseUrl: API });
    expect(s.sync).not.toBeNull();
    expect(s.sync!.isSyncing()).toBe(false);
  });

  it('saving a workout triggers a sync that pushes the logged set', async () => {
    const bodies: SyncRequest[] = [];
    server.use(http.post(`${API}/sync`, async ({ request }) => {
      bodies.push((await request.json()) as SyncRequest);
      return HttpResponse.json({ server_time: '2026-11-11T19:00:00.000Z', changes: {} });
    }));
    const s = createAppServices(makeTestDb(), Date.now, { apiBaseUrl: API });
    const ex = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    const st = s.session.getState;
    await st().startQuick();
    await st().pickQuickExercise(ex.id);
    await st().completeReps(8);
    await st().finishQuick();
    await st().save();

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].changes.set_logs).toHaveLength(1);
    await waitFor(() => expect(s.sync!.isSyncing()).toBe(false));
  });
});

describe('createAppServices phone-only mode', () => {
  it('phoneOnly services have no sync', () => {
    const s = createAppServices(makeTestDb(), Date.now, { phoneOnly: true });
    expect(s.phoneOnly).toBe(true);
    expect(s.sync).toBeNull();
  });

  it('PC services keep sync', () => {
    const s = createAppServices(makeTestDb(), Date.now, { apiBaseUrl: API });
    expect(s.phoneOnly).toBe(false);
    expect(s.sync).not.toBeNull();
  });
});
