import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import RoutinesScreen from './RoutinesScreen';

type Services = ReturnType<typeof createAppServices>;

function renderRoutines(services: Services) {
  render(
    <ServicesProvider services={services}>
      <MemoryRouter initialEntries={['/routines']}>
        <Routes>
          <Route path="/routines" element={<RoutinesScreen />} />
          <Route path="/session" element={<div>session page</div>} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
}

describe('Routines: starting a workout', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => vi.restoreAllMocks());

  it('starts the next routine in rotation and navigates to /session', async () => {
    const services = createAppServices(makeTestDb());
    const a = await services.routines.create('Push');
    const startRoutine = vi.fn().mockResolvedValue(undefined);
    services.session.setState({ startRoutine, startQuick: vi.fn() });
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start: Push' }));
    expect(startRoutine).toHaveBeenCalledWith(a.id);
    expect(await screen.findByText('session page')).toBeInTheDocument();
  });

  it('ignores quick workouts when picking the next routine in rotation', async () => {
    const services = createAppServices(makeTestDb());
    const push = await services.routines.create('Push');
    await services.routines.create('Pull');
    await services.sessions.create(push.id, '2026-11-10T10:00:00.000Z');
    await services.sessions.create(null, '2026-11-11T10:00:00.000Z');
    renderRoutines(services);
    expect(await screen.findByRole('button', { name: 'Start: Pull' })).toBeInTheDocument();
  });

  it('each routine row starts that routine; tapping the name still opens it', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    const pull = await services.routines.create('Pull');
    const startRoutine = vi.fn().mockResolvedValue(undefined);
    services.session.setState({ startRoutine, startQuick: vi.fn() });
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start Pull' }));
    expect(startRoutine).toHaveBeenCalledWith(pull.id);
    expect(screen.queryByRole('button', { name: 'Choose another routine' })).toBeNull();
  });

  it('Quick workout starts a quick workout, even with no routines', async () => {
    const services = createAppServices(makeTestDb());
    const startQuick = vi.fn().mockResolvedValue(undefined);
    services.session.setState({ startRoutine: vi.fn(), startQuick });
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Quick workout' }));
    expect(startQuick).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Start:/ })).toBeNull();
  });

  it('shows Resume workout and disables starting while a session is active', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    await services.session.getState().startQuick();
    renderRoutines(services);
    expect(await screen.findByRole('link', { name: 'Resume workout' })).toHaveAttribute('href', '/session');
    expect(await screen.findByRole('button', { name: 'Start: Push' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quick workout' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start Push' })).toBeDisabled();
  });

  it('explains that an empty routine needs editing', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start: Push' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This routine has no exercises — tap it below to add some');
    expect(screen.queryByText('session page')).toBeNull();
    expect(services.session.getState().mode).toBe('idle');
  });

  it('explains that a routine using a deleted exercise needs editing', async () => {
    const services = createAppServices(makeTestDb());
    const dips = await services.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    const push = await services.routines.create('Push');
    await services.routines.addItem(push.id, {
      exercise_id: dips.id, target_sets: 2, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null,
    });
    await services.exercises.remove(dips.id);
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start: Push' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This routine uses a deleted exercise — tap it below to fix it');
  });

  it('shows a generic message for unexpected failures', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    services.session.setState({ startRoutine: vi.fn().mockRejectedValue(new Error('disk full')), startQuick: vi.fn() });
    renderRoutines(services);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start: Push' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not start the workout. Try again.');
    expect(console.error).toHaveBeenCalledWith('%s', expect.stringContaining('disk full'), expect.anything());
  });
});
