import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import ExerciseProgress from './ExerciseProgress';
import ProgressScreen from './ProgressScreen';
import { seedWorkout } from './testData';

// jsdom can't draw; what a picture says is read from its alt text.
vi.mock('../../services/pictures/draw', () => ({ pictureFile: vi.fn(async (_: unknown, name: string) => new File(['x'], name)) }));

const NOW = Date.parse('2026-12-10T12:00:00.000Z');
beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

function renderDetail(s: AppServices, id: string) {
  render(
    <ServicesProvider services={s}>
      <MemoryRouter initialEntries={[`/progress/${id}`]}>
        <Routes>
          <Route path="/progress/:exerciseId" element={<ExerciseProgress />} />
          <Route path="/progress" element={<div>progress page</div>} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
}

// +5 kg 6 → 8 reps (late Nov), then +10 kg 2, 2, 3 (Dec; the 3 lands within the last 7 days).
async function seedWeighted() {
  const s = createAppServices(makeTestDb(), () => NOW);
  const wp = await s.exercises.create({ name: 'Weighted pull-up', kind: 'reps', notes: '', has_photo: false, weight_kg: 10 });
  const plan: [string, number, number][] = [
    ['2026-11-20', 6, 5], ['2026-11-22', 7, 5], ['2026-11-24', 8, 5],
    ['2026-12-01', 2, 10], ['2026-12-03', 2, 10], ['2026-12-08', 3, 10],
  ];
  for (const [d, reps, kg] of plan) await seedWorkout(s, `${d}T08:00:00.000Z`, [{ exerciseId: wp.id, reps, kg }]);
  return { s, wp };
}

describe('ExerciseProgress', () => {
  it('shows records with trophies on recent ones', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    expect(await screen.findByRole('heading', { name: 'Weighted pull-up' })).toBeInTheDocument();
    const rows = within(screen.getByRole('list', { name: 'Records' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Most reps · 5 kg8', 'Most reps · 10 kg3', 'Heaviest weight10 kg', 'Most reps in one workout8',
    ]);
    expect(within(rows[1]).getByRole('img', { name: 'new record' })).toBeInTheDocument();
    expect(within(rows[0]).queryByRole('img', { name: 'new record' })).toBeNull();
  });

  it('weight cards select the current weight and switch the chart', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    const ten = await screen.findByRole('button', { name: /^10 kg/ });
    expect(ten).toHaveAttribute('aria-pressed', 'true');
    expect(ten).toHaveTextContent('best 3 · now');
    expect(screen.getByTestId('best')).toHaveTextContent('3 reps');
    expect(screen.getByText('Started at 2 on 1 Dec')).toBeInTheDocument();
    expect(screen.getByText('Next 4')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getAllByTestId('point')).toHaveLength(3);
    await userEvent.setup().click(screen.getByRole('button', { name: /^5 kg/ }));
    expect(screen.getByRole('button', { name: /^5 kg/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('best')).toHaveTextContent('8 reps');
    expect(screen.getByText('Started at 6 on 20 Nov')).toBeInTheDocument();
    expect(screen.getByText('Next 9')).toBeInTheDocument();
    expect(screen.queryByText('New')).toBeNull();
    // The chart selects the newest workout at the weight just picked.
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('24 Nov · 8 reps · new record');
    expect(screen.getAllByTestId('point').map((b) => b.getAttribute('aria-label'))).toEqual([
      '20 Nov · 6 reps', '22 Nov · 7 reps · new record', '24 Nov · 8 reps · new record',
    ]);
  });

  it('no cards for a single-weight exercise', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const plank = await s.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: plank.id, seconds: 60 }]);
    renderDetail(s, plank.id);
    expect(await screen.findByTestId('best')).toHaveTextContent('1:00');
    expect(screen.getByText('First done on 1 Dec')).toBeInTheDocument();
    expect(screen.getByText('Next 1:05')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: "Weights you've used" })).toBeNull();
  });

  it('starts on the latest workout; tapping another shows its date and value', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    const points = await screen.findAllByTestId('point');
    expect(points[2]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('8 Dec · 3 reps · new record');
    await userEvent.setup().click(points[0]);
    expect(points[0]).toHaveAttribute('aria-pressed', 'true');
    expect(points[2]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('chart-readout').textContent).toBe('1 Dec · 2 reps');
  });

  it('unknown exercise shows a message and a way back', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    renderDetail(s, 'nope');
    expect(await screen.findByText('This exercise no longer exists.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('link', { name: /Progress/ }));
    expect(await screen.findByText('progress page')).toBeInTheDocument();
  });

  it('Back is the shared thumb-sized back button', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    const back = await screen.findByRole('link', { name: /Progress/ });
    expect(back).toHaveClass('back-btn');
  });
});

describe('sharing progress on a move', () => {
  async function share(list: string) {
    const { s, wp } = await seedWeighted();
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(
      <ServicesProvider services={s}>
        <MemoryRouter initialEntries={['/progress']}>
          <Routes>
            <Route path="/progress/:exerciseId" element={<ExerciseProgress />} />
            <Route path="/progress" element={<ProgressScreen />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>,
    );
    const user = userEvent.setup();
    const links = within(await screen.findByRole('list', { name: list })).getAllByRole('link');
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    await user.click(links[0]);
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    return { user, wp, names: (await screen.findAllByRole('img')).map((i) => i.getAttribute('alt')) };
  }

  it('from Recent records: that record first', async () => {
    const { names } = await share('Recent records');
    expect(names).toEqual([
      'New personal best: Weighted pull-up, 3 reps · 10 kg, 8 December 2026. Before: 2',
      'Weighted pull-up: 5 to 10 kg. 5 kg heavier in 11 days',
      'Weighted pull-up, every workout: 5 to 10 kg. 5 kg heavier in 11 days. 4 workouts · 1 new best',
    ]);
  });

  it.each(['All moves', "How far you've come"])('from %s: the way up first, and Back returns to the move', async (list) => {
    const { user, names } = await share(list);
    expect(names[0]).toBe('Weighted pull-up: 5 to 10 kg. 5 kg heavier in 11 days');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Weighted pull-up' })).toBeInTheDocument();
  });

  it('a move that is gone has no Share', async () => {
    renderDetail(createAppServices(makeTestDb(), () => NOW), 'nope');
    await screen.findByText('This exercise no longer exists.');
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});
