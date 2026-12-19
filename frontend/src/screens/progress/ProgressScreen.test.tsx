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
    expect(screen.queryByText(/new record/)).toBeNull();
  });

  it('shows recent records and the weekly banner', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 11 }]);
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: dips.id, reps: 12 }]);
    renderScreen(s);
    expect(await screen.findByText('🏆 2 new records this week')).toBeInTheDocument();
    const recent = screen.getByRole('list', { name: 'Recent records' });
    expect(within(recent).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('12 reps · bodyweight'), expect.stringContaining('12 reps in one workout'),
    ]);
    expect(within(recent).getAllByRole('listitem')[0]).toHaveTextContent('8 Dec');
  });

  it('says "1 new record" for a single one', async () => {
    const s = newServices();
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 11 }, { exerciseId: dips.id, reps: 5 }]);
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: dips.id, reps: 12 }]);
    renderScreen(s);
    expect(await screen.findByText('🏆 1 new record this week')).toBeInTheDocument();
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
