import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import ExerciseProgress from './ExerciseProgress';
import { seedWorkout } from './testData';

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
    expect(screen.getByText('Reps at 10 kg')).toBeInTheDocument();
    expect(screen.getAllByTestId('bar')).toHaveLength(3);
    await userEvent.setup().click(screen.getByRole('button', { name: /^5 kg/ }));
    expect(screen.getByRole('button', { name: /^5 kg/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Reps at 5 kg')).toBeInTheDocument();
    expect(screen.getAllByTestId('bar').map((b) => b.getAttribute('aria-label'))).toEqual([
      '20 Nov · 6 reps · 5 kg', '22 Nov · 7 reps · 5 kg', '24 Nov · 8 reps · 5 kg',
    ]);
  });

  it('no cards for a single-weight exercise', async () => {
    const s = createAppServices(makeTestDb(), () => NOW);
    const plank = await s.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await seedWorkout(s, '2026-12-01T08:00:00.000Z', [{ exerciseId: plank.id, seconds: 60 }]);
    renderDetail(s, plank.id);
    expect(await screen.findByText('Hold · bodyweight')).toBeInTheDocument();
    expect(screen.queryByText("Weights you've used")).toBeNull();
  });

  it('tapping a bar shows its date and value', async () => {
    const { s, wp } = await seedWeighted();
    renderDetail(s, wp.id);
    const bars = await screen.findAllByTestId('bar');
    expect(bars[2].querySelector('svg.trophy-icon')).not.toBeNull();
    await userEvent.setup().click(bars[2]);
    expect(screen.getByTestId('bar-readout')).toHaveTextContent('8 Dec · 3 reps · 10 kg');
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
