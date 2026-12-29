import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ServicesProvider, createAppServices, type AppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';

vi.mock('../../hooks/useWakeLock', () => ({ useWakeLock: vi.fn(() => ({ supported: true })) }));
// jsdom can't draw; what a picture says is read from its alt text.
vi.mock('../../services/pictures/draw', () => ({ pictureFile: vi.fn(async (_: unknown, name: string) => new File(['x'], name)) }));
import { useWakeLock } from '../../hooks/useWakeLock';
import SessionScreen from './SessionScreen';

const T0 = Date.parse('2026-11-11T10:00:00.000Z');
let now: number;
const clock = () => now;

beforeEach(() => {
  now = T0;
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(useWakeLock).mockClear();
});

afterEach(() => vi.restoreAllMocks());

function newServices() {
  return createAppServices(makeTestDb(), clock);
}

async function mkExercise(s: AppServices, name: string, kind: 'reps' | 'time', photo = false, weight_kg: number | null = null) {
  const ex = await s.exercises.create({ name, kind, notes: '', has_photo: false, weight_kg });
  if (photo) await s.exercises.setPhoto(ex.id, new Blob(['p'], { type: 'image/jpeg' }));
  return ex;
}

const repsItem = (exercise_id: string, target_sets: number, target_reps: number, rest_seconds: number) => ({
  exercise_id, target_sets, target_reps, target_seconds: null, rest_seconds, superset_group: null,
});

// Dips 4x10 rest 90, then Pike 3x8 rest 60; Plank (time) exists for swaps.
async function seedDips() {
  const s = newServices();
  const dips = await mkExercise(s, 'Dips', 'reps', true);
  const pike = await mkExercise(s, 'Pike push-ups', 'reps');
  const plank = await mkExercise(s, 'Plank', 'time');
  const routine = await s.routines.create('Push day');
  await s.routines.addItem(routine.id, repsItem(dips.id, 4, 10, 90));
  await s.routines.addItem(routine.id, repsItem(pike.id, 3, 8, 60));
  await s.session.getState().startRoutine(routine.id);
  return { s, dips, pike, plank, routine };
}

function renderSession(s: AppServices) {
  render(
    <ServicesProvider services={s}>
      <MemoryRouter initialEntries={['/session']}>
        <Routes>
          <Route path="/session" element={<SessionScreen />} />
          <Route path="/" element={<div>home page</div>} />
        </Routes>
      </MemoryRouter>
    </ServicesProvider>,
  );
}

const state = (s: AppServices) => s.session.getState();

describe('SessionScreen — SetView', () => {
  it('shows photo, set, set bars, target, prefilled counter and a text-only Next line; − then Log 9 reps logs 9', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    await state(s).nextSet();
    const completeReps = vi.fn(state(s).completeReps);
    s.session.setState({ completeReps });
    renderSession(s);

    expect(await screen.findByText('Set 2 of 4')).toBeInTheDocument();
    expect(screen.getByText('Target 10 reps · Rest 90s')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 of 4 sets done' })).toBeInTheDocument();
    expect(screen.getByLabelText('Reps')).toHaveTextContent('10');
    expect(screen.getByRole('button', { name: 'Log 10 reps' })).toBeInTheDocument();
    expect(await screen.findByAltText('Dips')).toHaveAttribute('src', 'blob:fake');

    const next = screen.getByTestId('next-line');
    await vi.waitFor(() => expect(next).toHaveTextContent('Next: rest 90s, then Dips 4 × 10'));
    expect(within(next).queryByRole('img')).toBeNull();
    expect(next.querySelector('img')).toBeNull();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Decrease reps' }));
    expect(screen.getByLabelText('Reps')).toHaveTextContent('9');
    await user.click(screen.getByRole('button', { name: 'Log 9 reps' }));
    expect(completeReps).toHaveBeenCalledWith(9);
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    const sets = await s.sessions.setsFor(state(s).sessionId!);
    expect(sets.map((x) => x.reps)).toEqual([10, 9]);
  });

  it('shows "Superset" instead of rest and "Last set" on the final step', async () => {
    const s = newServices();
    const a = await mkExercise(s, 'Pull-ups', 'reps');
    const b = await mkExercise(s, 'Rows', 'reps');
    const routine = await s.routines.create('Pull');
    const i1 = await s.routines.addItem(routine.id, repsItem(a.id, 1, 6, 0));
    const i2 = await s.routines.addItem(routine.id, repsItem(b.id, 1, 8, 60));
    await s.routines.groupSuperset([i1.id, i2.id], 1);
    await state(s).startRoutine(routine.id);
    renderSession(s);
    expect(await screen.findByText('Target 6 reps · Superset')).toBeInTheDocument();
    // No rest between superset partners, so NEXT goes straight to the partner.
    await vi.waitFor(() => expect(screen.getByTestId('next-line')).toHaveTextContent(/^Next: Rows 1 × 8$/));
    await userEvent.setup().click(screen.getByRole('button', { name: /^Log \d+ reps?$/ }));
    expect(await screen.findByText('Target 8 reps')).toBeInTheDocument();
    expect(screen.getByTestId('next-line')).toHaveTextContent('Last set');
  });

  it('swallows a ValidationError from a double-tap (logged at debug, no error shown)', async () => {
    const { s } = await seedDips();
    const debug = vi.spyOn(logger, 'debug');
    s.session.setState({ completeReps: vi.fn().mockRejectedValue(new ValidationError('completeReps() called while completeReps() is still running')) });
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Log \d+ reps?$/ }));
    await vi.waitFor(() => expect(debug).toHaveBeenCalledWith(expect.stringContaining('SetView'), expect.any(String), expect.anything()));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: /^Log \d+ reps?$/ })).toBeEnabled();
  });

  it('shows an inline error for an unexpected failure and logs it', async () => {
    const { s } = await seedDips();
    const error = vi.spyOn(logger, 'error');
    s.session.setState({ completeReps: vi.fn().mockRejectedValue(new Error('disk full')) });
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Log \d+ reps?$/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('disk full');
    expect(error).toHaveBeenCalled();
  });

  it('disables Log reps while its call is pending', async () => {
    const { s } = await seedDips();
    s.session.setState({ completeReps: vi.fn(() => new Promise<void>(() => {})) });
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Log \d+ reps?$/ }));
    expect(screen.getByRole('button', { name: /^Log \d+ reps?$/ })).toBeDisabled();
  });
});

describe('SessionScreen — HoldView', () => {
  it('a timed set shows the rest before the next move too', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Holds');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    renderSession(s);
    await vi.waitFor(() => expect(screen.getByTestId('next-line')).toHaveTextContent('Next: rest 60s, then Plank 2 × 20s'));
  });

  it('counts 3-2-1, then up; Stop before the target logs the time held', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Holds');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    const stopHold = vi.fn(state(s).stopHold);
    s.session.setState({ stopHold });
    renderSession(s);

    expect(await screen.findByText('Target 20s · Rest 60s')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start hold' }));
    const timer = await screen.findByRole('timer');
    expect(timer).toHaveTextContent('3');
    now += 1000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('2'));
    now += 1000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('1'));
    now += 1000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:00'));
    now += 5000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:05'));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
    now += 12000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:17'));

    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stopHold).toHaveBeenCalled();
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.duration_seconds).toBe(17);
  });
});

describe('SessionScreen — per side', () => {
  it('a per-side hold shows Left side, then Right side, and the target per side', async () => {
    const s = newServices();
    const side = await s.exercises.create({ name: 'Side plank', kind: 'time', notes: '', has_photo: false, per_side: true });
    const routine = await s.routines.create('Sides');
    await s.routines.addItem(routine.id, { exercise_id: side.id, target_sets: 2, target_reps: null, target_seconds: 30, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    renderSession(s);

    expect(await screen.findByText('Left side')).toBeInTheDocument();
    expect(screen.getByText('Target 30s per side · Rest 60s')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start hold' }));
    expect(screen.getByText('Left side')).toBeInTheDocument();
    now += 3000 + 12_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:12'));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByText('Right side')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start hold' })).toBeInTheDocument();
  });

  it('a normal hold shows no side label', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Holds');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    renderSession(s);
    expect(await screen.findByRole('button', { name: 'Start hold' })).toBeInTheDocument();
    expect(screen.queryByText('Left side')).toBeNull();
  });
});

describe('SessionScreen — holds end at the target', () => {
  async function seedPlank(visibility: DocumentVisibilityState = 'visible') {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
    const done = vi.fn();
    const s = createAppServices(makeTestDb(), clock, { beeper: { unlock: vi.fn(), prepare: vi.fn(), beep: vi.fn(), done } });
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Holds');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start hold' }));
    return { s, done, plank };
  }

  it('the hold ends itself at the target with the done sound', async () => {
    const { s, done } = await seedPlank();
    now += 3000 + 19_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:19'));
    expect(done).not.toHaveBeenCalled();
    now += 1000;
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    expect(done).toHaveBeenCalledTimes(1);
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('auto-end does not fire while paused', async () => {
    const { s } = await seedPlank();
    now += 3000 + 10_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:10'));
    await act(() => state(s).pause());
    now += 30_000;
    await new Promise((r) => setTimeout(r, 600));
    expect(state(s).mode).toBe('hold');
    await act(() => state(s).unpause());
    now += 10_000;
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('locked phone: completes on wake with the target and no sound', async () => {
    const { s, done } = await seedPlank('hidden');
    now += 3000 + 45_000;
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    expect(done).not.toHaveBeenCalled();
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('target passing while the End dialog is open: no chime, and Cancel ends the hold at the target', async () => {
    const { s, done } = await seedPlank();
    now += 3000 + 15_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:15'));
    act(() => state(s).requestEnd());
    now += 10_000;
    await new Promise((r) => setTimeout(r, 600));
    expect(done).not.toHaveBeenCalled();
    expect(state(s).mode).toBe('confirm-end');
    act(() => state(s).cancelEnd());
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    expect(done).toHaveBeenCalledTimes(1);
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.duration_seconds).toBe(20);
  });

  it('a quick-workout hold has no target and keeps counting', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    await state(s).startQuick();
    await state(s).pickQuickExercise(plank.id);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start hold' }));
    now += 3000 + 60_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('1:00'));
    expect(state(s).mode).toBe('hold');
  });
});

describe('SessionScreen — RestView', () => {
  it('a fast double-tap on Undo set does not undo', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Undo set' }));
    now += 200;
    await user.click(screen.getByRole('button', { name: 'Tap again to undo' }));
    expect(await s.sessions.setsFor(state(s).sessionId!)).toHaveLength(1);
    expect(screen.getByTestId('rest-view')).toBeInTheDocument();
  });

  it('Undo set needs a second tap within 3 seconds', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Undo set' }));
    expect(screen.getByRole('button', { name: 'Tap again to undo' })).toBeInTheDocument();
    expect(await s.sessions.setsFor(state(s).sessionId!)).toHaveLength(1);
    now += 3_000;
    expect(await screen.findByRole('button', { name: 'Undo set' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo set' }));
    now += 600;
    await user.click(screen.getByRole('button', { name: 'Tap again to undo' }));
    expect(await screen.findByText('Set 1 of 4')).toBeInTheDocument();
    expect(await s.sessions.setsFor(state(s).sessionId!)).toHaveLength(0);
  });

  it('counts down, shows a large next photo, +15s extends, and opens the next set by itself at 0', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    await state(s).nextSet();
    await state(s).completeReps(10);
    renderSession(s);

    expect(await screen.findByTestId('rest-view')).toBeInTheDocument();
    expect(screen.getByText('Rest')).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('1:30');
    expect(screen.getByText('Up next')).toBeInTheDocument();
    const photo = await screen.findByAltText('Dips');
    expect(photo).toHaveClass('rest-photo');
    expect(screen.getByText('Set 3 of 4 · 10 reps')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start next set' })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '+15s' }));
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('1:45'));

    now += 104_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:01'));
    now += 1_000;
    expect(await screen.findByText('Set 3 of 4')).toBeInTheDocument();
    expect(screen.queryByTestId('rest-view')).not.toBeInTheDocument();
    expect(state(s).mode).toBe('set');
  });

  it('a timed next exercise starts its 3-2-1 countdown when rest ends', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Core');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 30, superset_group: null });
    await state(s).startRoutine(routine.id);
    state(s).startHold();
    now += 23_000;
    await state(s).stopHold();
    renderSession(s);
    expect(await screen.findByTestId('rest-view')).toBeInTheDocument();
    now += 30_000;
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent(/^3$/));
    expect(state(s).mode).toBe('hold');
  });

  it('Show remaining lists each move left with sets × target; Close hides it', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    // Everything left, up-next set included: Dips 2–4 and Pike 1–3 = 6 sets.
    const toggle = await screen.findByRole('button', { name: 'Show remaining (2 moves · 6 sets)' });
    expect(screen.queryByTestId('coming-up')).not.toBeInTheDocument();
    await user.click(toggle);
    const rows = () => within(screen.getByTestId('coming-up')).getAllByRole('listitem').map((li) => li.textContent);
    await vi.waitFor(() => expect(rows()).toEqual(['Dips3 × 10', 'Pike push-ups3 × 8']));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('coming-up')).not.toBeInTheDocument();
  });

  // The list used to open inside the page: the photo shrank, the page scrolled and the button jumped away from
  // the thumb, so a second tap hit something else. It now opens over the page, which must not change at all.
  it('opening Show remaining leaves the page and its button as they were', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: /Show remaining/ });
    const upNext = screen.getByRole('region', { name: 'Up next' });
    await vi.waitFor(() => expect(upNext).toHaveTextContent('Dips'));
    const before = upNext.innerHTML;
    await user.click(button);
    const sheet = screen.getByRole('dialog', { name: 'Remaining' });
    expect(within(sheet).getByTestId('coming-up')).toBeInTheDocument();
    expect(upNext.innerHTML).toBe(before);
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toBeInTheDocument();
  });

  // The photo and the name change height from move to move, so anything after them moves too.
  it('Show remaining comes before the photo and the name', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const button = await screen.findByRole('button', { name: /Show remaining/ });
    const name = await screen.findByRole('heading', { name: 'Dips' });
    expect(button.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the workout moves on when the rest ends with the list open', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Show remaining/ }));
    now += 600_000;
    await vi.waitFor(() => expect(state(s).mode).toBe('set'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a superset shows the same sets left for both moves after a round', async () => {
    const s = newServices();
    const a = await mkExercise(s, 'Pull-ups', 'reps');
    const b = await mkExercise(s, 'Squat', 'reps');
    const routine = await s.routines.create('Pull and squat');
    const i1 = await s.routines.addItem(routine.id, repsItem(a.id, 3, 8, 0));
    const i2 = await s.routines.addItem(routine.id, repsItem(b.id, 3, 10, 90));
    await s.routines.groupSuperset([i1.id, i2.id], 3);
    await state(s).startRoutine(routine.id);
    await state(s).completeReps(8);
    await state(s).completeReps(10); // round 1 done → rest
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Show remaining (2 moves · 4 sets)' }));
    const block = within(screen.getByTestId('coming-up')).getByTestId('superset-block');
    await vi.waitFor(() =>
      expect(within(block).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Pull-ups2 × 8', 'Squat2 × 10']),
    );
    expect(block).toHaveTextContent(/^Superset/);
  });

  it('How to shows the notes of the move; without notes there is no button', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'reps');
    await s.exercises.update(plank.id, { notes: 'Keep your back straight.' });
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('Two');
    await s.routines.addItem(routine.id, repsItem(plank.id, 1, 10, 0));
    await s.routines.addItem(routine.id, repsItem(dips.id, 1, 10, 0));
    await state(s).startRoutine(routine.id);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'How to' }));
    const sheet = screen.getByRole('dialog', { name: 'How to: Plank' });
    expect(sheet).toHaveTextContent('Keep your back straight.');
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Log/ }));
    expect(await screen.findByRole('heading', { name: 'Dips' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'How to' })).not.toBeInTheDocument();
  });

  it('Show remaining boxes the superset moves together, solo moves stay outside', async () => {
    const s = newServices();
    const push = await mkExercise(s, 'Pushups', 'reps');
    const a = await mkExercise(s, 'Pull-ups', 'reps');
    const b = await mkExercise(s, 'Squat', 'reps');
    const routine = await s.routines.create('Mixed');
    await s.routines.addItem(routine.id, repsItem(push.id, 2, 10, 60));
    const i1 = await s.routines.addItem(routine.id, repsItem(a.id, 2, 8, 0));
    const i2 = await s.routines.addItem(routine.id, repsItem(b.id, 2, 10, 90));
    await s.routines.groupSuperset([i1.id, i2.id], 2);
    await state(s).startRoutine(routine.id);
    await state(s).completeReps(10);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: /Show remaining/ }));
    const list = screen.getByTestId('coming-up');
    await vi.waitFor(() => expect(list).toHaveTextContent('Pushups1 × 10'));
    const block = within(list).getByTestId('superset-block');
    expect(within(block).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Pull-ups2 × 8', 'Squat2 × 10']);
    expect(block).not.toHaveTextContent('Pushups');
  });

  it('no Show remaining when the next set is the last one', async () => {
    const s = newServices();
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('Two');
    await s.routines.addItem(routine.id, repsItem(dips.id, 2, 10, 90));
    await state(s).startRoutine(routine.id);
    await state(s).completeReps(10);
    renderSession(s);
    expect(await screen.findByText('Up next')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show remaining/ })).not.toBeInTheDocument();
  });

  it('waits while the swap sheet is open at the end of rest, then moves on once it closes', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Swap exercise' }));
    const sheet = await screen.findByRole('dialog', { name: 'Swap exercise' });
    now += 95_000;
    await new Promise((r) => setTimeout(r, 600));
    expect(state(s).mode).toBe('rest');
    expect(sheet).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Set 2 of 4')).toBeInTheDocument();
    expect(state(s).mode).toBe('set');
  });

  it('Skip calls nextSet before the rest is over', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Skip' }));
    expect(await screen.findByText('Set 2 of 4')).toBeInTheDocument();
    expect(state(s).mode).toBe('set');
  });
});

describe('SessionScreen — quick mode', () => {
  async function seedQuick() {
    const s = newServices();
    const push = await mkExercise(s, 'Pushups', 'reps');
    await mkExercise(s, 'Squats', 'reps');
    await state(s).startQuick();
    return { s, push };
  }

  it('picker → set (counter starts at 0) → rest with Next set / Next exercise / Finish', async () => {
    const { s, push } = await seedQuick();
    renderSession(s);
    const user = userEvent.setup();
    expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Pushups' }));
    await vi.waitFor(() => expect(state(s).mode).toBe('set'));
    expect(await screen.findByLabelText('Reps')).toHaveTextContent('0');
    await user.click(screen.getByRole('button', { name: 'Increase reps' }));
    await user.click(screen.getByRole('button', { name: /^Log \d+ reps?$/ }));
    await screen.findByTestId('rest-view');
    expect(screen.queryByText('Up next')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Next set' }));
    expect(await screen.findByText('Set 2')).toBeInTheDocument();
    expect(state(s).steps[state(s).index].exerciseId).toBe(push.id);
    await user.click(screen.getByRole('button', { name: /^Log \d+ reps?$/ }));
    await user.click(await screen.findByRole('button', { name: 'Next exercise' }));
    expect(await screen.findByLabelText('Search exercises')).toBeInTheDocument();
    expect(state(s).mode).toBe('pick-exercise');
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await vi.waitFor(() => expect(state(s).mode).toBe('summary'));
  });

  it('Finish on the quick rest screen goes to the summary', async () => {
    const { s, push } = await seedQuick();
    await state(s).pickQuickExercise(push.id);
    await state(s).completeReps(5);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(state(s).mode).toBe('summary');
  });

  it('summary shows the weight next to a weighted set', async () => {
    const { s, push } = await seedQuick();
    await s.exercises.update(push.id, { weight_kg: 10 });
    await state(s).pickQuickExercise(push.id);
    await state(s).completeReps(5);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('5 reps @ 10 kg')).toBeInTheDocument();
  });

  it('summary lists one row per move with every set, superset moves boxed together', async () => {
    const s = newServices();
    const push = await mkExercise(s, 'Pushups', 'reps');
    const a = await mkExercise(s, 'Pull-ups', 'reps');
    const b = await mkExercise(s, 'Squat', 'reps');
    const routine = await s.routines.create('Mixed');
    await s.routines.addItem(routine.id, repsItem(push.id, 2, 10, 60));
    const i1 = await s.routines.addItem(routine.id, repsItem(a.id, 2, 8, 0));
    const i2 = await s.routines.addItem(routine.id, repsItem(b.id, 2, 10, 90));
    await s.routines.groupSuperset([i1.id, i2.id], 2);
    await state(s).startRoutine(routine.id);
    const tick = async (reps: number) => { now += 1_000; await state(s).completeReps(reps); };
    await tick(10); await state(s).nextSet(); await tick(9); await state(s).nextSet();
    await tick(8); await tick(10); await state(s).nextSet(); await tick(7); await tick(12);
    expect(state(s).mode).toBe('summary');
    renderSession(s);
    const list = await screen.findByTestId('summary-list');
    await vi.waitFor(() => expect(list).toHaveTextContent('Pushups'));
    const block = within(list).getByTestId('superset-block');
    expect(within(block).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Pull-ups8 · 7 reps', 'Squat10 · 12 reps',
    ]);
    expect(list).toHaveTextContent('Pushups10 · 9 reps');
    expect(block).not.toHaveTextContent('Pushups');
  });

  it('EndDialog in quick mode says "X sets done", singular for one', async () => {
    const { s, push } = await seedQuick();
    await state(s).pickQuickExercise(push.id);
    await state(s).completeReps(5);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'End workout' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('End workout? 1 set done');
  });
});

describe('SessionScreen — EndDialog', () => {
  it('shows progress, Continue and backdrop keep the mode, End & save leads to the summary', async () => {
    const s = newServices();
    const ids = [await mkExercise(s, 'A', 'reps'), await mkExercise(s, 'B', 'reps'), await mkExercise(s, 'C', 'reps')];
    const routine = await s.routines.create('Big');
    for (const ex of ids) await s.routines.addItem(routine.id, repsItem(ex.id, 5, 10, 90));
    await state(s).startRoutine(routine.id);
    for (let i = 0; i < 7; i++) {
      await state(s).completeReps(10);
      await state(s).nextSet();
    }
    renderSession(s);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'End workout' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('End workout? 7 of 15 sets done');
    expect(screen.getByRole('button', { name: 'Continue workout' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Continue workout' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state(s).mode).toBe('set');

    await user.click(screen.getByRole('button', { name: 'End workout' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByTestId('end-backdrop'));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state(s).mode).toBe('set');

    await user.click(screen.getByRole('button', { name: 'End workout' }));
    await user.click(await screen.findByRole('button', { name: 'End & save' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(state(s).mode).toBe('summary');
  });

  it('Discard workout with nothing logged exits straight to Today without saving', async () => {
    const { s } = await seedDips();
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'End workout' }));
    await user.click(await screen.findByRole('button', { name: 'Discard workout' }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(state(s).mode).toBe('idle');
    expect(await s.sessions.list()).toEqual([]);
  });

  it('Discard workout with sets logged asks again; Back returns to the end dialog', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'End workout' }));
    await user.click(await screen.findByRole('button', { name: 'Discard workout' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Discard 1 set? It will not be saved.');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('End workout?');
    expect(await s.sessions.list()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Discard workout' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, discard' }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(await s.sessions.list()).toEqual([]);
    expect(await s.db.habit_logs.count()).toBe(0);
  });

  it('keeps the view underneath while confirming', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'End workout' }));
    await screen.findByRole('dialog');
    expect(screen.getByTestId('rest-view')).toBeInTheDocument();
  });
});

describe('SessionScreen — Skip set and Swap placement', () => {
  const follows = (a: HTMLElement, b: HTMLElement) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('Swap and Skip set sit above the rep counter, far from Log reps', async () => {
    const { s } = await seedDips();
    renderSession(s);
    const swap = await screen.findByRole('button', { name: 'Swap exercise' });
    const skip = screen.getByRole('button', { name: 'Skip set' });
    const minus = screen.getByRole('button', { name: 'Decrease reps' });
    const done = screen.getByRole('button', { name: /^Log \d+ reps?$/ });
    expect(follows(swap, minus)).toBe(true);
    expect(follows(skip, minus)).toBe(true);
    expect(follows(minus, done)).toBe(true);
  });

  it('Skip set moves to the next set without logging one', async () => {
    const { s } = await seedDips();
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Skip set' }));
    expect(await screen.findByText('Set 2 of 4')).toBeInTheDocument();
    expect(state(s).loggedSetCount).toBe(0);
  });

  it('a timed set shows Swap and Skip set above Start', async () => {
    const s = newServices();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Core');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 30, superset_group: null });
    await state(s).startRoutine(routine.id);
    renderSession(s);
    const start = await screen.findByRole('button', { name: 'Start hold' });
    expect(follows(screen.getByRole('button', { name: 'Swap exercise' }), start)).toBe(true);
    expect(follows(screen.getByRole('button', { name: 'Skip set' }), start)).toBe(true);
  });

  it('a quick workout has no Skip set', async () => {
    const s = newServices();
    const dips = await mkExercise(s, 'Dips', 'reps');
    await state(s).startQuick();
    await state(s).pickQuickExercise(dips.id);
    renderSession(s);
    expect(await screen.findByRole('button', { name: /^Log \d+ reps?$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip set' })).not.toBeInTheDocument();
  });
});

describe('SessionScreen — countdown beeps', () => {
  function withBeeper() {
    const beep = vi.fn();
    const s = createAppServices(makeTestDb(), clock, { beeper: { unlock: vi.fn(), prepare: vi.fn(), beep, done: vi.fn() } });
    return { s, beep };
  }

  async function restOn(s: AppServices) {
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('Push');
    await s.routines.addItem(routine.id, repsItem(dips.id, 3, 10, 10));
    await state(s).startRoutine(routine.id);
    await state(s).completeReps(10);
  }

  it('beeps once each at 3, 2 and 1 seconds left of rest', async () => {
    const { s, beep } = withBeeper();
    await restOn(s);
    now += 6_000;
    renderSession(s);
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:04'));
    expect(beep).not.toHaveBeenCalled();
    for (const left of [3, 2, 1]) {
      now += 1_000;
      await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent(`0:0${left}`));
    }
    await new Promise((r) => setTimeout(r, 600)); // several more ticks within the same second
    expect(beep).toHaveBeenCalledTimes(3);
  });

  it('checks the sound once shortly before the beeps, not at the start of the rest', async () => {
    const prepare = vi.fn();
    const s = createAppServices(makeTestDb(), clock, { beeper: { unlock: vi.fn(), prepare, beep: vi.fn(), done: vi.fn() } });
    await restOn(s);
    renderSession(s);
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:10'));
    expect(prepare).not.toHaveBeenCalled();
    for (const left of [8, 7]) {
      now = now + (left === 8 ? 2_000 : 1_000);
      await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent(`0:0${left}`));
    }
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  });

  it('checks the sound before the chime at the end of a hold', async () => {
    const prepare = vi.fn();
    const s = createAppServices(makeTestDb(), clock, { beeper: { unlock: vi.fn(), prepare, beep: vi.fn(), done: vi.fn() } });
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Core');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 1, target_reps: null, target_seconds: 20, rest_seconds: 0, superset_group: null });
    await state(s).startRoutine(routine.id);
    state(s).startHold();
    now += 4_000; // past the 3 s countdown
    renderSession(s);
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('0:01'));
    expect(prepare).not.toHaveBeenCalled();
    now += 12_000;
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  });

  it('does not beep while paused', async () => {
    const { s, beep } = withBeeper();
    await restOn(s);
    now += 6_500;
    await state(s).pause();
    renderSession(s);
    now += 10_000;
    await new Promise((r) => setTimeout(r, 600));
    expect(beep).not.toHaveBeenCalled();
  });

  it('beeps for the 3-2-1 before a hold', async () => {
    const { s, beep } = withBeeper();
    const plank = await mkExercise(s, 'Plank', 'time');
    const routine = await s.routines.create('Core');
    await s.routines.addItem(routine.id, { exercise_id: plank.id, target_sets: 1, target_reps: null, target_seconds: 20, rest_seconds: 0, superset_group: null });
    await state(s).startRoutine(routine.id);
    state(s).startHold();
    renderSession(s);
    for (const left of [2, 1]) {
      now += 1_000;
      await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent(new RegExp(`^${left}$`)));
    }
    // The beep is a passive effect that can flush just after the "1" paints.
    await vi.waitFor(() => expect(beep).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 600));
    expect(beep).toHaveBeenCalledTimes(3);
  });

  it('a tap in the workout unlocks audio', async () => {
    const unlock = vi.fn();
    const s = createAppServices(makeTestDb(), clock, { beeper: { unlock, prepare: vi.fn(), beep: vi.fn(), done: vi.fn() } });
    await restOn(s);
    renderSession(s);
    await userEvent.setup().click(await screen.findByRole('button', { name: '+15s' }));
    expect(unlock).toHaveBeenCalled();
  });
});

describe('SessionScreen — pause', () => {
  it('Pause shows a Paused screen that freezes the rest timer; Resume continues from the same time', async () => {
    const { s } = await seedDips();
    await state(s).completeReps(10);
    now += 30_000;
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pause workout' }));

    const dialog = await screen.findByRole('dialog', { name: 'Paused' });
    now += 120_000;
    await vi.waitFor(() => expect(within(dialog).getByRole('timer')).toHaveTextContent('2:00'));
    expect(screen.getByTestId('rest-view').querySelector('.rest-timer')).toHaveTextContent('1:00');

    await user.click(within(dialog).getByRole('button', { name: 'Resume' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Paused' })).not.toBeInTheDocument());
    expect(state(s).pausedAt).toBeNull();
    expect(screen.getByTestId('rest-view').querySelector('.rest-timer')).toHaveTextContent('1:00');
  });

  it('Pause works during a rep set, and End workout from the Paused screen opens the end dialog', async () => {
    const { s } = await seedDips();
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pause workout' }));
    const dialog = await screen.findByRole('dialog', { name: 'Paused' });
    await user.click(within(dialog).getByRole('button', { name: 'End workout' }));
    expect(await screen.findByRole('dialog', { name: /End workout\?/ })).toBeInTheDocument();
    expect(state(s).pausedAt).toBeNull();
  });
});

describe('SessionScreen — SummaryView', () => {
  it('shows duration, sets done, planned vs actual reps; Save saves and navigates home', async () => {
    const s = newServices();
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('Short');
    await s.routines.addItem(routine.id, repsItem(dips.id, 2, 10, 90));
    await state(s).startRoutine(routine.id);
    now += 60_000;
    await state(s).completeReps(8);
    now += 90_000;
    await state(s).nextSet();
    now += 60_000;
    await state(s).completeReps(10);
    // The final set ended the workout at 3:30; the summary then sat open for a while.
    now = T0 + 25 * 60_000;
    const sessionId = state(s).sessionId!;
    const save = vi.fn(state(s).save);
    s.session.setState({ save });
    renderSession(s);

    expect(await screen.findByText('3:30')).toBeInTheDocument();
    expect(screen.getByTestId('summary-sets')).toHaveTextContent('2');
    expect(screen.getByTestId('summary-reps')).toHaveTextContent('18 / 20');
    // Both sets of one move share a row.
    expect(screen.getAllByText('Dips')).toHaveLength(1);
    expect(screen.getByText('8 · 10 reps')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalled();
    expect(await screen.findByText('home page')).toBeInTheDocument();
    const [session] = await s.sessions.list();
    expect(session.id).toBe(sessionId);
    expect(session.ended_at).toBe(new Date(T0 + 210_000).toISOString());
  });

  it('hold totals count both sides of a per-side set', async () => {
    const s = newServices();
    const side = await s.exercises.create({ name: 'Side plank', kind: 'time', notes: '', has_photo: false, per_side: true });
    const routine = await s.routines.create('Sides');
    await s.routines.addItem(routine.id, { exercise_id: side.id, target_sets: 1, target_reps: null, target_seconds: 30, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    for (const held of [25, 28]) {
      state(s).startHold();
      now += 3000 + held * 1000;
      await state(s).stopHold();
    }
    renderSession(s);
    expect(await screen.findByTestId('summary-holds')).toHaveTextContent('53 / 60');
    expect(screen.getByText('25s / 28s')).toBeInTheDocument();
  });

  // An earlier finished workout with Dips sets of the given reps, a day before T0.
  async function earlierDips(s: AppServices, dipsId: string, reps: number[]) {
    const at = new Date(T0 - 86_400_000).toISOString();
    const earlier = await s.sessions.create(null, at);
    for (const [i, r] of reps.entries()) {
      await s.sessions.addSet({
        session_id: earlier.id, exercise_id: dipsId, routine_exercise_id: null, set_number: i + 1, target_reps: null,
        target_seconds: null, reps: r, duration_seconds: null, right_duration_seconds: null, rest_taken_seconds: null,
        completed_at: at, weight_kg: null,
      });
    }
    await s.sessions.end(earlier.id, at);
  }

  async function oneSetOfDips(s: AppServices, reps: number) {
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('One');
    await s.routines.addItem(routine.id, repsItem(dips.id, 1, 10, 90));
    return { dips, finish: async () => { await state(s).startRoutine(routine.id); await state(s).completeReps(reps); } };
  }

  it('summary shows new records with what they beat', async () => {
    const s = newServices();
    const { dips, finish } = await oneSetOfDips(s, 12);
    await earlierDips(s, dips.id, [11]);
    await finish();
    renderSession(s);
    expect(await screen.findByText('1 new record')).toBeInTheDocument();
    expect(screen.getByTestId('summary-records')).toHaveTextContent('Dips: 12 reps (was 11)');
    expect(within(screen.getByTestId('summary-list')).getByRole('img', { name: 'new record' })).toBeInTheDocument();
  });

  it('a single record says "1 new record"', async () => {
    const s = newServices();
    const { dips, finish } = await oneSetOfDips(s, 12);
    await earlierDips(s, dips.id, [11, 5]); // best set 11, workout total 16: only the best set is beaten
    await finish();
    renderSession(s);
    expect(await screen.findByText('1 new record')).toBeInTheDocument();
    expect(screen.getByTestId('summary-records')).toHaveTextContent('Dips: 12 reps (was 11)');
  });

  it('first workout shows no records', async () => {
    const s = newServices();
    const { finish } = await oneSetOfDips(s, 12);
    await finish();
    renderSession(s);
    expect(await screen.findByTestId('summary-list')).toBeInTheDocument();
    expect(screen.queryByText(/new record/)).toBeNull();
    expect(screen.queryByTestId('summary-records')).toBeNull();
  });

  it('a records failure still shows the summary', async () => {
    const s = createAppServices(makeTestDb(), clock, { progress: { load: () => Promise.reject(new Error('boom')) } });
    const { finish } = await oneSetOfDips(s, 12);
    await finish();
    renderSession(s);
    expect(await screen.findByText('12 reps')).toBeInTheDocument();
    expect(screen.queryByText(/new record/)).toBeNull();
  });

  describe('muscles', () => {
    // Pull-up 1 set, then Row 2 sets, all done.
    async function trained(s: AppServices, pullMuscles = 'lats') {
      const make = (name: string, main_muscles: string) =>
        s.exercises.create({ name, kind: 'reps', notes: '', has_photo: false, main_muscles, helper_muscles: main_muscles && 'biceps' });
      const routine = await s.routines.create('Pull day');
      await s.routines.addItem(routine.id, repsItem((await make('Pull-up', pullMuscles)).id, 1, 5, 60));
      await s.routines.addItem(routine.id, repsItem((await make('Row', pullMuscles && 'lats,traps')).id, 2, 8, 60));
      await state(s).startRoutine(routine.id);
      for (let i = 0; i < 3; i++) {
        now += 60_000; // sets are listed by time, so equal times would give a random order
        await state(s).completeReps(5);
        if (i < 2) await state(s).nextSet();
      }
      renderSession(s);
      await screen.findByTestId('summary-list');
    }

    it('shows the muscles trained most, with their moves and sets', async () => {
      const s = newServices();
      await trained(s);
      expect(await screen.findByRole('heading', { name: 'Muscles you trained most' })).toBeInTheDocument();
      const rows = within(screen.getByTestId('summary-muscles')).getAllByRole('listitem').map((li) => li.textContent);
      expect(rows).toEqual(['LatsPull-up, Row3 sets', 'TrapsRow2 sets']);
      expect(screen.getByRole('img', { name: 'Main: traps, lats. Also helps: biceps.' })).toBeInTheDocument();
    });

    it('says "1 set" for one', async () => {
      const s = newServices();
      const { finish, dips } = await oneSetOfDips(s, 12);
      await s.exercises.update(dips.id, { main_muscles: 'chest' });
      await finish();
      renderSession(s);
      expect((await screen.findByTestId('summary-muscles')).textContent).toBe('ChestDips1 set');
    });

    it('is hidden when no move done has muscles', async () => {
      const s = newServices();
      await trained(s, '');
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(screen.queryByText('Muscles you trained most')).toBeNull();
    });

    it('a muscle failure still shows the summary, and Save works', async () => {
      const s = newServices();
      vi.spyOn(s.exercises, 'listEver').mockRejectedValue(new Error('boom'));
      await trained(s);
      expect(screen.queryByText('Muscles you trained most')).toBeNull();
      await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('home page')).toBeInTheDocument();
      expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('MuscleSummary.load');
    });
  });

  it('duration leaves out paused time', async () => {
    const s = newServices();
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('One');
    await s.routines.addItem(routine.id, repsItem(dips.id, 1, 10, 90));
    await state(s).startRoutine(routine.id);
    await state(s).pause();
    now += 120_000;
    await state(s).unpause();
    now += 60_000;
    await state(s).completeReps(10);
    renderSession(s);
    expect(await screen.findByText('1:00')).toBeInTheDocument();
  });

  it('marks a set whose exercise was swapped from the routine slot', async () => {
    const { s, pike } = await seedDips();
    await state(s).swap(pike.id, 'set');
    await state(s).completeReps(7);
    state(s).requestEnd();
    await state(s).confirmEnd();
    renderSession(s);
    const item = await screen.findByText('Pike push-ups');
    expect(item.closest('li')).toHaveTextContent('swapped');
  });
});

describe('SessionScreen — SwapSheet', () => {
  it('has a Back button at the top that closes the sheet', async () => {
    const { s } = await seedDips();
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Swap exercise' }));
    const sheet = await screen.findByRole('dialog', { name: 'Swap exercise' });
    const buttons = within(sheet).getAllByRole('button');
    expect(buttons[0]).toHaveAccessibleName('Back');
    await user.click(buttons[0]);
    expect(screen.queryByRole('dialog', { name: 'Swap exercise' })).not.toBeInTheDocument();
  });

  it('searches, picks a different-kind exercise, asks for target seconds and swaps', async () => {
    const { s, plank } = await seedDips();
    const realSwap = state(s).swap;
    const swap = vi.fn(realSwap);
    s.session.setState({ swap });
    renderSession(s);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Swap exercise' }));
    const sheet = await screen.findByRole('dialog', { name: 'Swap exercise' });
    await user.type(within(sheet).getByLabelText('Search exercises'), 'pla');
    await vi.waitFor(() => expect(within(sheet).queryByRole('button', { name: 'Pike push-ups' })).toBeNull());
    expect(within(sheet).queryByRole('button', { name: 'Dips' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Plank' }));
    const target = within(sheet).getByLabelText('Target seconds');
    await user.type(target, '30');
    expect(within(sheet).getByLabelText('This set')).toBeChecked();
    await user.click(within(sheet).getByRole('button', { name: 'Confirm' }));

    expect(swap).toHaveBeenCalledWith(plank.id, 'set', { seconds: 30 });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state(s).steps[0]).toMatchObject({ exerciseId: plank.id, kind: 'time', targetSeconds: 30 });
    expect(await screen.findByRole('button', { name: 'Start hold' })).toBeInTheDocument();
  });

  it('rejects an empty target and hides the exercise scope in quick mode', async () => {
    const s = newServices();
    const push = await mkExercise(s, 'Pushups', 'reps');
    await mkExercise(s, 'Plank', 'time');
    await state(s).startQuick();
    await state(s).pickQuickExercise(push.id);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Swap exercise' }));
    const sheet = await screen.findByRole('dialog', { name: 'Swap exercise' });
    expect(within(sheet).queryByLabelText('Rest of this exercise')).toBeNull();
    await user.click(await within(sheet).findByRole('button', { name: 'Plank' }));
    await user.click(within(sheet).getByRole('button', { name: 'Confirm' }));
    expect(await within(sheet).findByText('Enter a whole number above 0')).toBeInTheDocument();
    expect(state(s).steps[0].exerciseId).toBe(push.id);
  });
});

describe('SessionScreen — routing and wake lock', () => {
  it('redirects to / when idle', async () => {
    renderSession(newServices());
    expect(await screen.findByText('home page')).toBeInTheDocument();
  });

  it('holds the wake lock while active and releases it on the summary', async () => {
    const { s } = await seedDips();
    renderSession(s);
    await screen.findByText('Set 1 of 4');
    expect(vi.mocked(useWakeLock)).toHaveBeenLastCalledWith(true);
    state(s).requestEnd();
    await state(s).confirmEnd();
    await screen.findByRole('button', { name: 'Save' });
    expect(vi.mocked(useWakeLock)).toHaveBeenLastCalledWith(false);
  });
});

describe('SessionScreen — weight', () => {
  async function seedWeighted(kind: 'reps' | 'time', weight: number | null) {
    const s = newServices();
    const ex = await mkExercise(s, 'Weighted pull-ups', kind, false, weight);
    const routine = await s.routines.create('Pull day');
    const item = await s.routines.addItem(routine.id, kind === 'reps'
      ? repsItem(ex.id, 3, 8, 90)
      : { exercise_id: ex.id, target_sets: 2, target_reps: null, target_seconds: 20, rest_seconds: 60, superset_group: null });
    await state(s).startRoutine(routine.id);
    const rowKg = async () => (await s.db.routine_exercises.get(item.id))!.weight_kg;
    return { s, ex, item, rowKg };
  }

  it('weighted set shows the weight; + then Log reps logs 12.5 and the next set starts at 12.5', async () => {
    const { s, rowKg } = await seedWeighted('reps', 10);
    renderSession(s);
    const group = await screen.findByRole('group', { name: 'Weight' });
    expect(group).toHaveTextContent('10 kg');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Increase weight' }));
    expect(group).toHaveTextContent('12.5 kg');
    await user.click(screen.getByRole('button', { name: /^Log \d+ reps?$/ }));
    await vi.waitFor(() => expect(state(s).mode).toBe('rest'));
    await user.click(screen.getByRole('button', { name: /skip/i }));
    expect(await screen.findByRole('group', { name: 'Weight' })).toHaveTextContent('12.5 kg');
    const [set] = await s.sessions.setsFor(state(s).sessionId!);
    expect(set.weight_kg).toBe(12.5);
    expect(await rowKg()).toBe(12.5);
  });

  it('− stops at 0 kg', async () => {
    const { s, rowKg } = await seedWeighted('reps', 2.5);
    renderSession(s);
    const group = await screen.findByRole('group', { name: 'Weight' });
    const user = userEvent.setup();
    const minus = screen.getByRole('button', { name: 'Decrease weight' });
    await user.click(minus);
    expect(group).toHaveTextContent('0 kg');
    expect(minus).toBeDisabled();
    await vi.waitFor(async () => expect(await rowKg()).toBe(0));
  });

  it('tap the weight to type a value; invalid input reverts', async () => {
    const { s, rowKg } = await seedWeighted('reps', 12.5);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /12\.5 kg/ }));
    const input = screen.getByRole('textbox', { name: 'Weight in kg' });
    await user.clear(input);
    await user.type(input, '17.5{Enter}');
    expect(screen.getByRole('group', { name: 'Weight' })).toHaveTextContent('17.5 kg');
    await vi.waitFor(async () => expect(await rowKg()).toBe(17.5));

    await user.click(screen.getByRole('button', { name: /17\.5 kg/ }));
    const again = screen.getByRole('textbox', { name: 'Weight in kg' });
    await user.clear(again);
    await user.type(again, 'abc{Enter}');
    expect(screen.getByRole('group', { name: 'Weight' })).toHaveTextContent('17.5 kg');
    expect(await rowKg()).toBe(17.5);
  });

  it('unweighted exercise shows no weight control', async () => {
    const { s } = await seedWeighted('reps', null);
    renderSession(s);
    expect(await screen.findByText('Set 1 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Weight' })).toBeNull();
  });

  it('weighted timed exercise shows the control before and during the hold', async () => {
    const { s } = await seedWeighted('time', 5);
    renderSession(s);
    expect(await screen.findByRole('group', { name: 'Weight' })).toHaveTextContent('5 kg');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start hold' }));
    await screen.findByRole('timer');
    expect(screen.getByRole('group', { name: 'Weight' })).toHaveTextContent('5 kg');
  });

  it('shows the routine weight, not the starting weight', async () => {
    const { s, item } = await seedWeighted('reps', 80);
    await s.routines.updateItem(item.id, { weight_kg: 60 });
    renderSession(s);
    expect(await screen.findByRole('group', { name: 'Weight' })).toHaveTextContent('60 kg');
  });

  it('a bodyweight move shows no weight even when its row holds one', async () => {
    const { s, item } = await seedWeighted('reps', null);
    await s.routines.updateItem(item.id, { weight_kg: 60 });
    renderSession(s);
    expect(await screen.findByRole('heading', { name: 'Weighted pull-ups' })).toBeInTheDocument();
    await vi.waitFor(() => expect(state(s).weight?.kg).toBeNull());
    expect(screen.queryByRole('group', { name: 'Weight' })).toBeNull();
  });

  it('says so when the weight cannot be loaded', async () => {
    const { s } = await seedWeighted('reps', 80);
    vi.spyOn(s.exercises, 'get').mockRejectedValue(new Error('disk full'));
    renderSession(s);
    expect(await screen.findByText('Could not load weight')).toBeInTheDocument();
  });

  it('a half-typed weight does not move to the next move of a superset', async () => {
    const s = newServices();
    const ex = await mkExercise(s, 'Bench', 'reps', false, 80);
    const routine = await s.routines.create('Heavy and light');
    const heavy = await s.routines.addItem(routine.id, repsItem(ex.id, 2, 8, 90));
    const light = await s.routines.addItem(routine.id, { ...repsItem(ex.id, 2, 8, 90), weight_kg: 50 });
    await s.routines.groupSuperset([heavy.id, light.id], 2);
    await state(s).startRoutine(routine.id);
    renderSession(s);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /80 kg/ }));
    const input = screen.getByRole('textbox', { name: 'Weight in kg' });
    await user.clear(input);
    await user.type(input, '85');
    // The set ends without the box losing focus, as a hold that reaches its target does.
    await act(() => state(s).completeReps(8));
    expect(await screen.findByRole('button', { name: /50 kg/ })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Weight in kg' })).toBeNull();
    expect((await s.db.routine_exercises.get(light.id))!.weight_kg).toBe(50);
  });
});

describe('SessionScreen — sharing the finished workout', () => {
  async function finished(reps: number) {
    const s = newServices();
    const dips = await mkExercise(s, 'Dips', 'reps');
    const routine = await s.routines.create('Push day');
    await s.routines.addItem(routine.id, repsItem(dips.id, 1, 10, 0));
    const old = await s.sessions.create(routine.id, new Date(T0 - 86_400_000).toISOString());
    await s.sessions.addSet({
      session_id: old.id, exercise_id: dips.id, routine_exercise_id: null, set_number: 1, target_reps: 10, target_seconds: null, reps: 8,
      duration_seconds: null, rest_taken_seconds: null, completed_at: old.started_at, weight_kg: null, right_duration_seconds: null,
    });
    await s.sessions.end(old.id, old.started_at);
    await s.session.getState().startRoutine(routine.id);
    now = T0 + 12 * 60_000;
    await state(s).completeReps(reps);
    renderSession(s);
    await screen.findByTestId('summary-list');
    return { s, user: userEvent.setup() };
  }

  it('shows the pictures, and coming back leaves the workout as it was: unsaved, and Save works', async () => {
    const { s, user } = await finished(9);
    const { sessionId } = state(s);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    const pictures = await screen.findAllByRole('img');
    // A new record: the workout on screen counts although it isn't saved yet.
    expect(pictures[0]).toHaveAccessibleName('Push day, 11 Nov. 12 min time, 1 set, 1 new record. Dips 1 × 9');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Workout complete' })).toBeInTheDocument();
    expect(screen.getByTestId('summary-sets')).toHaveTextContent('1');
    expect(state(s)).toMatchObject({ mode: 'summary', sessionId });
    expect((await s.sessions.list()).find((x) => x.id === sessionId)!.ended_at).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect((await s.sessions.list()).find((x) => x.id === sessionId)!.ended_at).not.toBeNull();
  });

  it('still shares when the records cannot be loaded, without any', async () => {
    const { s, user } = await finished(9);
    vi.spyOn(s.progress, 'load').mockRejectedValue(new Error('boom'));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect((await screen.findAllByRole('img'))[0]).toHaveAccessibleName('Push day, 11 Nov. 12 min time, 1 set. Dips 1 × 9');
  });

  it('a double tap on Share makes the pictures once', async () => {
    const { s, user } = await finished(9);
    const listEver = s.exercises.listEver.bind(s.exercises);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    vi.spyOn(s.exercises, 'listEver').mockImplementation(async () => { await held; return listEver(); });
    // Not listEver: the muscle map on this screen calls that too, sometimes only after the spy is in place.
    const made = vi.spyOn(s.routines, 'namesEver');
    await user.click(screen.getByRole('button', { name: 'Share' }));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    release();
    await screen.findAllByRole('img');
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('says so when the pictures cannot be prepared', async () => {
    const { s, user } = await finished(9);
    vi.spyOn(s.exercises, 'listEver').mockRejectedValue(new Error('boom'));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't make the picture. Try again.");
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
