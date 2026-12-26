import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import ProgressScreen from './ProgressScreen';
import { seedWorkout } from './testData';

const NOW = Date.parse('2026-12-10T12:00:00.000Z');
beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

function renderScreen(s: AppServices) {
  render(
    <ServicesProvider services={s}>
      <MemoryRouter initialEntries={['/progress']}>
        <Routes>
          <Route path="/progress" element={<ProgressScreen />} />
          <Route path="/progress/:exerciseId" element={<div>detail page</div>} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
}

const newServices = () => createAppServices(makeTestDb(), () => NOW);

describe('ProgressScreen', () => {
  it('shows the empty state with no workouts', async () => {
    renderScreen(newServices());
    expect(await screen.findByText('Finish a workout to see your progress here.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Progress' })).toBeInTheDocument();
  });

  it('lists exercises with headline, most recent first', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    const plank = await s.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await seedWorkout(s, '2026-11-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 15 }]);
    await seedWorkout(s, '2026-11-02T08:00:00.000Z', [{ exerciseId: plank.id, seconds: 90 }]);
    renderScreen(s);
    const rows = await screen.findAllByTestId('exercise-progress');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Plank'), expect.stringContaining('Dips')]);
    expect(within(rows[0]).getByText('Longest 1:30')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Best 15 reps')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('trend').children).toHaveLength(1);
    expect(screen.queryByText(/improved/)).toBeNull();
    expect(screen.queryByText('Recent records')).toBeNull();
  });

  it('opens with the biggest gains, then recent records with what they beat', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    const pike = await s.exercises.create({ name: 'Pike stretch', kind: 'time', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 10 }, { exerciseId: pike.id, seconds: 20 }]);
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: dips.id, reps: 12 }, { exerciseId: pike.id, seconds: 60 }]);
    renderScreen(s);
    const gains = await screen.findByRole('list', { name: "How far you've come" });
    expect(within(gains).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Pike stretch+40s20s → 1:00 since 1 Dec', 'Dips+2 reps',
    ]);
    expect(within(gains).getByRole('link', { name: /Pike stretch/ })).toHaveAttribute('href', `/progress/${pike.id}`);
    expect(screen.getByText('2 moves improved this week')).toBeInTheDocument();
    const recent = within(screen.getByRole('list', { name: 'Recent records' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(recent).toHaveLength(2);
    expect(recent).toEqual(expect.arrayContaining(['Dips8 Dec10 → 12', 'Pike stretch8 Dec20s → 1:00']));
  });

  it('says "1 move" for one, and names a heavier weight', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 5, kg: 10 }]);
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: dips.id, reps: 3, kg: 12.5 }]);
    renderScreen(s);
    expect(await screen.findByText('1 move improved this week')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Recent records' }).textContent).toBe('DipsHeaviest weight · 8 Dec10 kg → 12.5 kg');
    // Nothing got better at the same weight, so there is no gain to show.
    expect(screen.queryByText("How far you've come")).toBeNull();
  });

  it('tapping an exercise opens its detail', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-11-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 15 }]);
    renderScreen(s);
    await userEvent.setup().click(await screen.findByRole('link', { name: /Dips/ }));
    expect(await screen.findByText('detail page')).toBeInTheDocument();
  });

  it('shows a readable message when progress fails to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = createAppServices(makeTestDb(), () => NOW, { progress: { load: () => Promise.reject(new Error('boom')) } });
    renderScreen(s);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load progress.');
  });
});
