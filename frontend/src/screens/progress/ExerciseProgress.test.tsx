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
  const points = () => screen.getAllByTestId('point').map((p) => p.getAttribute('aria-label'));
  const pressed = (name: string) => expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');

  it('a move with weight: the heaviest is the record, over all its workouts', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    expect(await screen.findByRole('heading', { name: 'Weighted pull-up' })).toBeInTheDocument();
    expect(screen.getByTestId('best')).toHaveTextContent('10 kg');
    expect(screen.getByText(/Record from 1 Dec 2026/)).toHaveTextContent('Started at 5 kg on 20 Nov 2026');
    expect(points()).toEqual([
      '20 Nov · 5 kg × 6 reps', '22 Nov · 5 kg × 7 reps', '24 Nov · 5 kg × 8 reps',
      '1 Dec · 10 kg × 2 reps · new record', '3 Dec · 10 kg × 2 reps', '8 Dec · 10 kg × 3 reps',
    ]);
    // One way, one record: nothing to choose, no next weight, and more reps on 8 Dec are not new.
    expect(screen.queryByRole('group', { name: 'Bodyweight or with weight' })).toBeNull();
    expect(screen.queryByText(/^Next/)).toBeNull();
    expect(screen.queryByText('New')).toBeNull();
  });

  it('a hold: opens on the month, and the first workout is where it started', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const plank = await s.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: plank.id, seconds: 60 }]);
    renderDetail(s, plank.id);
    expect(await screen.findByTestId('best')).toHaveTextContent('1:00');
    expect(screen.getByText('Started at 1:00 on 1 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Next 1:05')).toBeInTheDocument();
    pressed('Month');
  });

  it('switches between month, year and all time', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    for (const [d, reps] of [['2024-12-01', 4], ['2026-06-01', 8], ['2026-12-08', 12]] as const) {
      await seedWorkout(s, `${d}T08:00:00.000Z`, [{ exerciseId: dips.id, reps }]);
    }
    renderDetail(s, dips.id);
    const user = userEvent.setup();
    expect(await screen.findAllByTestId('point')).toHaveLength(1);
    expect(screen.getByText('New')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Year' }));
    pressed('Year');
    expect(points()).toEqual(['1 Jun · 8 reps · new record', '8 Dec · 12 reps · new record']);
    await user.click(screen.getByRole('button', { name: 'All time' }));
    expect(points()[0]).toBe('1 Dec 2024 · 4 reps');
    expect(screen.getAllByTestId('point').map((p) => p.textContent)).toEqual(['4', '8', '12']);
  });

  it('opens on the first period that has a workout', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const dips = await s.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-06-01T08:00:00.000Z', [{ exerciseId: dips.id, reps: 8 }]);
    renderDetail(s, dips.id);
    expect(await screen.findByTestId('point')).toBeInTheDocument();
    pressed('Year');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByText('No workouts in this period')).toBeInTheDocument();
  });

  async function seedBothWays() {
    const s = createAppServices(makeTestDb(), () => NOW);
    const pull = await s.exercises.create({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: pull.id, reps: 10 }, { exerciseId: pull.id, reps: 5, kg: 15 }]);
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: pull.id, reps: 12 }, { exerciseId: pull.id, reps: 5, kg: 20 }]);
    return { s, pull };
  }

  it('a move done both ways has a record for each', async () => {
    const { s, pull } = await seedBothWays();
    renderDetail(s, pull.id);
    expect(await screen.findByTestId('best')).toHaveTextContent('20 kg');
    pressed('With weight');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Bodyweight' }));
    pressed('Bodyweight');
    expect(screen.getByTestId('best')).toHaveTextContent('12 reps');
    expect(points()).toEqual(['1 Dec · 10 reps', '8 Dec · 12 reps · new record']);
    expect(screen.getByText('Next 13')).toBeInTheDocument();
  });

  it('opened from a record, shows the way that record is about, and shares the way on screen', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const { s, pull } = await seedBothWays();
    const [event] = (await s.progress.load()).get(pull.id)!.events;
    render(
      <ServicesProvider services={s}>
        <MemoryRouter initialEntries={[{ pathname: `/progress/${pull.id}`, state: { record: { sessionId: event.sessionId, way: 'bodyweight' } } }]}>
          <Routes><Route path="/progress/:exerciseId" element={<ExerciseProgress />} /></Routes>
        </MemoryRouter>
      </ServicesProvider>,
    );
    expect(await screen.findByTestId('best')).toHaveTextContent('12 reps');
    const user = userEvent.setup();
    const firstPicture = async () => {
      await user.click(screen.getByRole('button', { name: 'Share' }));
      const name = (await screen.findAllByRole('img'))[0].getAttribute('alt');
      await user.click(screen.getByRole('button', { name: 'Back' }));
      return name;
    };
    expect(await firstPicture()).toBe('New personal best: Pull-up, 12 reps, 8 December 2026. Before: 10');
    await user.click(await screen.findByRole('button', { name: 'With weight' }));
    expect(await firstPicture()).toBe('Pull-up: 15 to 20 kg. 5 kg heavier in 7 days');
  });

  it('starts on the latest workout; tapping another shows its date and value', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    const all = await screen.findAllByTestId('point');
    expect(all[5]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chart-readout').textContent).toBe('8 Dec · 10 kg × 3 reps');
    await userEvent.setup().click(all[0]);
    expect(all[0]).toHaveAttribute('aria-pressed', 'true');
    expect(all[5]).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('chart-readout').textContent).toBe('20 Nov · 5 kg × 6 reps');
  });

  it('a weight never lifted yet does not break the page', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const bench = await s.exercises.create({ name: 'Bench press', kind: 'reps', notes: '', has_photo: false, weight_kg: 100 });
    await seedWorkout(s, '2026-12-08T08:00:00.000Z', [{ exerciseId: bench.id, reps: 0, kg: 100 }]);
    renderDetail(s, bench.id);
    expect(await screen.findByText('First tried on 8 Dec 2026')).toBeInTheDocument();
    expect(screen.getByTestId('best')).toHaveTextContent('0 kg');
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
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
      'Personal best: Weighted pull-up, 10 kg · 2 reps, 1 December 2026. Started at 5 kg on 20 Nov',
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
