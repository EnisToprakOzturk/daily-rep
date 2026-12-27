import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import ImportScreen from './ImportScreen';

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function RoutinesProbe() {
  const loc = useLocation();
  return <p>Routines page: {(loc.state as { flash?: string } | null)?.flash}</p>;
}

async function setup() {
  const s: AppServices = createAppServices(makeTestDb(), () => NOW);
  const pull = await s.exercises.create({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: false, weight_kg: 20 });
  render(
    <ServicesProvider services={s}>
      <MemoryRouter initialEntries={['/import']}>
        <Routes>
          <Route path="/import" element={<ImportScreen />} />
          <Route path="/routines" element={<RoutinesProbe />} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
  return { s, pull };
}

const reply = (items: object[], name = 'Pull Day') =>
  `Here you go:\n${JSON.stringify({ format: 'daily-rep/1', routines: [{ name, exercises: items }] })}`;
const item = (exercise: string, extra: object = {}) => ({ exercise, sets: 4, reps: 8, rest_seconds: 90, superset: null, ...extra });

async function paste(text: string) {
  const box = screen.getByRole('textbox', { name: "The AI's reply" });
  await userEvent.click(box);
  await userEvent.paste(text);
  await userEvent.click(screen.getByRole('button', { name: 'Check' }));
}

describe('ImportScreen', () => {
  it('shows parse errors', async () => {
    await setup();
    await paste('no json here');
    expect(await screen.findByRole('alert')).toHaveTextContent("That doesn't look like JSON from an AI chat.");
  });

  it('shows saved name and new exercises, and no weight changes', async () => {
    await setup();
    await paste(reply([item('Pull-up', { weight_kg: 22.5 }), item('Face pull')]));
    expect(await screen.findByText('"Pull Day" → saved as "Pull Day (Dec 19)"')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Match Face pull' })).toHaveValue('');
    expect(screen.queryByRole('heading', { name: /weight/i })).toBeNull();
  });

  it('says when a weight for a bodyweight move is left out, and still imports', async () => {
    const { s } = await setup();
    await s.exercises.create({ name: 'Chin-up', kind: 'reps', notes: '', has_photo: false });
    await paste(reply([item('Chin-up', { weight_kg: 10 })]));
    expect(within(await screen.findByRole('list', { name: 'Weights left out' })).getByRole('listitem'))
      .toHaveTextContent('Chin-up is bodyweight, so 10 kg was left out.');
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
  });

  it('shows the muscles of new moves, and of own moves that had none', async () => {
    const { pull } = await setup();
    await paste(reply([item('Pull-up'), item('Archer pull-up', { main_muscles: ['lats'], helper_muscles: ['biceps'] })]));
    const newList = await screen.findByRole('list', { name: 'New exercises' });
    expect(within(newList).getByText('Main: lats. Also helps: biceps.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Muscles added' })).getByRole('listitem'))
      .toHaveTextContent('Pull-up: Main: lats. Also helps: traps, biceps, forearms.');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Match Archer pull-up' }), pull.id);
    expect(within(newList).queryByText('Main: lats. Also helps: biceps.')).toBeNull();
  });

  it('choosing an existing exercise removes it from new exercises', async () => {
    const { pull } = await setup();
    await paste(reply([item('Pull ups')]));
    const select = await screen.findByRole('combobox', { name: 'Match Pull ups' });
    await userEvent.selectOptions(select, pull.id);
    const newList = screen.getByRole('list', { name: 'New exercises' });
    expect(within(newList).getByText(/Pull ups/)).toBeInTheDocument();
    expect(await screen.findByText('Matched to Pull-up')).toBeInTheDocument();
  });

  it('disables Import when the plan has errors', async () => {
    await setup();
    await paste(reply([item('Pull-up', { reps: undefined, seconds: 30 })]));
    expect(await screen.findByText('"Pull-up" is a reps exercise but the AI gave seconds')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('imports and navigates to Routines with a message', async () => {
    const { s } = await setup();
    await paste(reply([item('Pull-up')]));
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Routines page: Imported 1 routine')).toBeInTheDocument();
    expect((await s.routines.list()).map((r) => r.name)).toEqual(['Pull Day (Dec 19)']);
  });

  it('cancel goes back and keeps the pasted text', async () => {
    await setup();
    const text = reply([item('Pull-up')]);
    await paste(text);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: "The AI's reply" })).toHaveValue(text);
  });
});
