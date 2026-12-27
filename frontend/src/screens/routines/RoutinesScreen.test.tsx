import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import RoutinesScreen from './RoutinesScreen';

afterEach(() => vi.restoreAllMocks());

function renderScreen(services = createAppServices(makeTestDb())) {
  render(
    <ServicesProvider services={services}>
      <MemoryRouter>
        <RoutinesScreen />
      </MemoryRouter>
    </ServicesProvider>,
  );
  return services;
}

async function seed() {
  const services = createAppServices(makeTestDb());
  const squat = await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
  const plank = await services.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
  const row = await services.exercises.create({ name: 'Row', kind: 'reps', notes: '', has_photo: false });
  const routine = await services.routines.create('Push day');
  const defaults = { target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null };
  const a = await services.routines.addItem(routine.id, { exercise_id: squat.id, ...defaults });
  const b = await services.routines.addItem(routine.id, { exercise_id: row.id, ...defaults });
  const c = await services.routines.addItem(routine.id, { exercise_id: plank.id, ...defaults, target_reps: null, target_seconds: 30 });
  return { services, routine, squat, plank, row, a, b, c };
}

async function openRoutine(name = 'Push day') {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name }));
  await screen.findByLabelText('Routine name');
  await vi.waitFor(() => expect(screen.getByLabelText('Routine name')).toBeEnabled());
  return user;
}

const rowOf = (name: string) => screen.getByRole('listitem', { name });
const names = () => screen.getAllByTestId('item-name').map((n) => n.textContent);

describe('RoutinesScreen', () => {
  it('creates, renames and deletes a routine (delete asks for confirmation)', async () => {
    const services = renderScreen();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New routine name'), 'Legs');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('button', { name: 'Legs' })).toBeInTheDocument();
    expect((await services.routines.list()).map((r) => r.name)).toEqual(['Legs']);

    await user.click(screen.getByRole('button', { name: 'Legs' }));
    const nameInput = await screen.findByLabelText('Routine name');
    await vi.waitFor(() => expect(nameInput).toBeEnabled());
    await user.clear(nameInput);
    await user.type(nameInput, 'Leg day');
    await user.tab();
    await vi.waitFor(async () => expect((await services.routines.list())[0].name).toBe('Leg day'));

    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await user.click(screen.getByRole('button', { name: 'Delete routine' }));
    expect(await services.routines.list()).toHaveLength(1);

    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Delete routine' }));
    await vi.waitFor(async () => expect(await services.routines.list()).toHaveLength(0));
    expect(await screen.findByLabelText('New routine name')).toBeInTheDocument();
  });

  it('adds an exercise from the library; fields switch between reps and seconds by kind', async () => {
    const services = createAppServices(makeTestDb());
    await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    await services.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    const routine = await services.routines.create('Push day');
    renderScreen(services);
    const user = await openRoutine();

    await user.click(screen.getByRole('button', { name: 'Add exercise' }));
    await user.click(await screen.findByRole('button', { name: /^Squat reps$/ }));
    await user.click(screen.getByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Search exercises'), 'pla');
    expect(screen.queryByRole('button', { name: /^Squat reps$/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Plank time$/ }));

    const squat = await screen.findByRole('listitem', { name: 'Squat' });
    const plank = await screen.findByRole('listitem', { name: 'Plank' });
    expect(within(squat).getByLabelText('Reps')).toHaveValue(10);
    expect(within(squat).queryByLabelText('Seconds')).not.toBeInTheDocument();
    expect(within(plank).getByLabelText('Seconds')).toHaveValue(30);
    expect(within(plank).queryByLabelText('Reps')).not.toBeInTheDocument();
    expect(within(plank).getByLabelText('Sets')).toHaveValue(3);
    expect(within(plank).getByLabelText('Rest (s)')).toHaveValue(90);

    const { items } = await services.routines.get(routine.id);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null });
    expect(items[1]).toMatchObject({ target_reps: null, target_seconds: 30 });
  });

  it('saves edited numbers on blur and clamps invalid input to a stored value', async () => {
    const { services, routine } = await seed();
    renderScreen(services);
    const user = await openRoutine();
    const squat = await screen.findByRole('listitem', { name: 'Squat' });
    const sets = within(squat).getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '0');
    await user.tab();
    await vi.waitFor(() => expect(sets).toHaveValue(1));
    const reps = within(squat).getByLabelText('Reps');
    await user.clear(reps);
    await user.type(reps, '12');
    await user.tab();
    await vi.waitFor(async () => {
      const [first] = (await services.routines.get(routine.id)).items;
      expect(first).toMatchObject({ target_sets: 1, target_reps: 12 });
    });
  });

  it('Move up / Move down reorders', async () => {
    const { services, routine } = await seed();
    renderScreen(services);
    const user = await openRoutine();
    await screen.findByRole('listitem', { name: 'Squat' });
    expect(names()).toEqual(['Squat', 'Row', 'Plank']);
    await user.click(screen.getByRole('button', { name: 'Move Row up' }));
    await vi.waitFor(() => expect(names()).toEqual(['Row', 'Squat', 'Plank']));
    await user.click(screen.getByRole('button', { name: 'Move Row down' }));
    await vi.waitFor(() => expect(names()).toEqual(['Squat', 'Row', 'Plank']));
    await user.click(screen.getByRole('button', { name: 'Move Plank up' }));
    await vi.waitFor(async () => {
      const { items } = await services.routines.get(routine.id);
      expect(items.map((i) => i.exercise_id)).toHaveLength(3);
      expect(names()).toEqual(['Squat', 'Plank', 'Row']);
    });
  });

  it('removes an item', async () => {
    const { services, routine } = await seed();
    renderScreen(services);
    const user = await openRoutine();
    await screen.findByRole('listitem', { name: 'Squat' });
    await user.click(within(rowOf('Squat')).getByRole('button', { name: 'Remove' }));
    await vi.waitFor(async () => expect((await services.routines.get(routine.id)).items).toHaveLength(2));
    await vi.waitFor(() => expect(names()).toEqual(['Row', 'Plank']));
  });

  it('groups two adjacent selected items into "Superset A" with a single sets field, and ungroups', async () => {
    const { services, routine } = await seed();
    renderScreen(services);
    const user = await openRoutine();
    await screen.findByRole('listitem', { name: 'Squat' });
    const groupBtn = screen.getByRole('button', { name: 'Group as superset' });
    expect(groupBtn).toBeDisabled();
    await user.click(within(rowOf('Squat')).getByRole('checkbox'));
    expect(groupBtn).toBeDisabled();
    await user.click(within(rowOf('Row')).getByRole('checkbox'));
    expect(groupBtn).toBeEnabled();
    await user.click(groupBtn);

    const box = await screen.findByRole('group', { name: 'Superset A' });
    expect(within(box).getAllByLabelText('Sets')).toHaveLength(1);
    expect(within(box).getByText('Squat')).toBeInTheDocument();
    expect(within(box).getByText('Row')).toBeInTheDocument();
    expect(within(box).getAllByLabelText('Rest after round (s)')).toHaveLength(1);
    expect(within(box).getByText('No rest (superset)')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Superset B' })).not.toBeInTheDocument();

    const sets = within(box).getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '4');
    await user.tab();
    await vi.waitFor(async () => {
      const { items } = await services.routines.get(routine.id);
      expect(items.slice(0, 2).map((i) => i.target_sets)).toEqual([4, 4]);
      expect(items[0].superset_group).not.toBeNull();
      expect(items[0].superset_group).toBe(items[1].superset_group);
    });

    await user.click(within(box).getByRole('button', { name: 'Ungroup' }));
    await vi.waitFor(() => expect(screen.queryByRole('group', { name: 'Superset A' })).not.toBeInTheDocument());
    const { items } = await services.routines.get(routine.id);
    expect(items.every((i) => i.superset_group === null)).toBe(true);
  });

  it('disables "Group as superset" for non-adjacent selections', async () => {
    const { services } = await seed();
    renderScreen(services);
    const user = await openRoutine();
    await screen.findByRole('listitem', { name: 'Squat' });
    await user.click(within(rowOf('Squat')).getByRole('checkbox'));
    await user.click(within(rowOf('Plank')).getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Group as superset' })).toBeDisabled();
  });

  it('ungroups first when a move would split a superset', async () => {
    const { services, routine, a, b } = await seed();
    await services.routines.groupSuperset([a.id, b.id], 3);
    renderScreen(services);
    const user = await openRoutine();
    await screen.findByRole('group', { name: 'Superset A' });
    // Plank moving up between the two superset members would split them.
    await user.click(screen.getByRole('button', { name: 'Move Plank up' }));
    await vi.waitFor(() => expect(names()).toEqual(['Squat', 'Plank', 'Row']));
    expect(screen.queryByRole('group', { name: 'Superset A' })).not.toBeInTheDocument();
    const { items } = await services.routines.get(routine.id);
    expect(items.every((i) => i.superset_group === null)).toBe(true);
  });

  describe('weight', () => {
    it('a weighted row edits the weight of this routine only (comma decimals too)', async () => {
      const { services, squat, a } = await seed();
      await services.exercises.update(squat.id, { weight_kg: 10 });
      renderScreen(services);
      const user = await openRoutine();
      const row = await screen.findByRole('listitem', { name: 'Squat' });
      const kg = within(row).getByLabelText('Weight (kg)');
      await vi.waitFor(() => expect(kg).toHaveValue('10'));
      await user.clear(kg);
      await user.type(kg, '12,5');
      await user.tab();
      await vi.waitFor(async () => expect((await services.db.routine_exercises.get(a.id))!.weight_kg).toBe(12.5));
      expect((await services.exercises.get(squat.id)).weight_kg).toBe(10);
      expect(within(rowOf('Squat')).getByLabelText('Weight (kg)')).toHaveValue('12.5');
    });

    it('unweighted exercises show no weight field', async () => {
      const { services } = await seed();
      renderScreen(services);
      await openRoutine();
      expect(within(await screen.findByRole('listitem', { name: 'Row' })).queryByLabelText('Weight (kg)')).toBeNull();
    });

    it('the same move twice keeps two weights', async () => {
      const { services, routine, squat, row, plank } = await seed();
      await services.exercises.update(squat.id, { weight_kg: 80 });
      const target = { target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null };
      await services.routines.addItem(routine.id, { exercise_id: squat.id, ...target });
      expect([row.weight_kg, plank.weight_kg]).toEqual([null, null]);
      renderScreen(services);
      const user = await openRoutine();
      const fields = () => screen.getAllByLabelText('Weight (kg)').map((f) => (f as HTMLInputElement).value);
      await vi.waitFor(() => expect(fields()).toEqual(['80', '80']));
      const second = screen.getAllByLabelText('Weight (kg)')[1];
      await user.clear(second);
      await user.type(second, '50');
      await user.tab();
      await vi.waitFor(async () => expect((await services.routines.get(routine.id)).items.map((i) => i.weight_kg)).toEqual([80, null, null, 50]));
      await vi.waitFor(() => expect(fields()).toEqual(['80', '50']));
    });

    it('the first weight typed for a 0 kg move becomes its starting weight', async () => {
      const { services, squat, a } = await seed();
      await services.exercises.update(squat.id, { weight_kg: 0 });
      const legs = await services.routines.create('Legs');
      const otherItem = await services.routines.addItem(legs.id, {
        exercise_id: squat.id, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null,
      });
      renderScreen(services);
      const user = await openRoutine();
      const kg = within(await screen.findByRole('listitem', { name: 'Squat' })).getByLabelText('Weight (kg)');
      await user.clear(kg);
      await user.type(kg, '12');
      await user.tab();
      await vi.waitFor(async () => expect((await services.exercises.get(squat.id)).weight_kg).toBe(12));
      expect((await services.db.routine_exercises.get(a.id))!.weight_kg).toBe(12);
      expect((await services.db.routine_exercises.get(otherItem.id))!.weight_kg).toBe(0);
    });

    it('junk or blank weight reverts to the stored value and saves nothing', async () => {
      const { services, squat, a } = await seed();
      await services.exercises.update(squat.id, { weight_kg: 10 });
      renderScreen(services);
      const user = await openRoutine();
      const kg = within(await screen.findByRole('listitem', { name: 'Squat' })).getByLabelText('Weight (kg)');
      await user.clear(kg);
      await user.type(kg, 'abc');
      await user.tab();
      expect(kg).toHaveValue('10');
      await user.clear(kg);
      await user.tab();
      expect(kg).toHaveValue('10');
      expect((await services.db.routine_exercises.get(a.id))!.weight_kg).toBe(10);
    });
  });
});

describe('RoutinesScreen flash', () => {
  it('shows a message passed in navigation state', async () => {
    render(
      <ServicesProvider services={createAppServices(makeTestDb())}>
        <MemoryRouter initialEntries={[{ pathname: '/routines', state: { flash: 'Imported 2 routines' } }]}>
          <RoutinesScreen />
        </MemoryRouter>
      </ServicesProvider>,
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Imported 2 routines');
  });

  it('shows no message without navigation state', async () => {
    renderScreen();
    await screen.findByRole('heading', { name: 'Routines' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  describe('what a routine covers', () => {
    const ALL = 'traps,shoulders,chest,biceps,triceps,forearms,abs,obliques,lats,lower_back,glutes,quads,hamstrings,calves';
    const map = () => screen.queryByRole('img', { name: /^Main: / });

    async function openWith(muscles: [name: string, main: string, helper?: string][]) {
      const services = createAppServices(makeTestDb());
      const routine = await services.routines.create('Push day');
      const moves = [];
      for (const [name, main_muscles, helper_muscles = ''] of muscles) {
        const ex = await services.exercises.create({ name, kind: 'reps', notes: '', has_photo: false, main_muscles, helper_muscles });
        await services.routines.addItem(routine.id, { exercise_id: ex.id, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null });
        moves.push(ex);
      }
      return { services, moves, open: () => { renderScreen(services); return openRoutine(); } };
    }

    it('shows the muscles and what is missing, and updates as moves are added', async () => {
      const { services, open } = await openWith([['Push-up', 'chest', 'triceps']]);
      await services.exercises.create({ name: 'Rest of it', kind: 'reps', notes: '', has_photo: false, main_muscles: ALL });
      const user = await open();
      expect(map()).toHaveAccessibleName('Main: chest. Also helps: triceps.');
      expect(screen.getByText('Not covered: traps, shoulders, biceps, forearms, abs, obliques, lats, lower back, glutes, quads, hamstrings, calves')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Add exercise' }));
      await user.click(screen.getByRole('button', { name: /^Rest of it/ }));
      await vi.waitFor(() => expect(map()?.getAttribute('aria-label')).toMatch(/^Main: traps, /));
      expect(screen.queryByText(/^Not covered/)).toBeNull();
    });

    it('is hidden while no move has muscles', async () => {
      const { open } = await openWith([['Mystery', '']]);
      await open();
      expect(document.querySelector('.muscle-map')).toBeNull();
      expect(screen.queryByText(/^Not covered/)).toBeNull();
    });

    it('ignores a deleted exercise still in the routine', async () => {
      const { services, moves, open } = await openWith([['Push-up', 'chest'], ['Squat', 'quads']]);
      await services.exercises.remove(moves[1].id);
      await open();
      expect(map()).toHaveAccessibleName('Main: chest.');
    });
  });
});

describe('RoutinesScreen — change the order', () => {
  async function three() {
    const services = createAppServices(makeTestDb());
    const made = [];
    for (const n of ['Push', 'Pull', 'Legs']) made.push(await services.routines.create(n));
    const s = await services.sessions.create(made[0].id, new Date().toISOString());
    await services.sessions.end(s.id, new Date().toISOString());
    renderScreen(services);
    await screen.findByRole('button', { name: 'Start: Pull' });
    return services;
  }
  async function hold(name: string) {
    fireEvent.pointerDown(screen.getByRole('button', { name }));
    await screen.findByRole('button', { name: 'Done' }, { timeout: 2000 });
    fireEvent.pointerUp(document.body);
  }

  it('hold, move, Done: the order is saved and the suggestion follows it', async () => {
    const services = await three();
    const user = userEvent.setup();
    await hold('Legs');
    expect(screen.queryByLabelText('New routine name')).not.toBeInTheDocument();
    // Two quick taps: Push, Pull, Legs → Pull, Legs, Push. Push was last, so the list starts over.
    await user.click(screen.getByRole('button', { name: 'Move Push down' }));
    await user.click(screen.getByRole('button', { name: 'Move Push down' }));
    expect(screen.getByRole('button', { name: 'Move Push down' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Move Legs up' }));
    expect(await screen.findByRole('button', { name: 'Start: Legs' })).toBeInTheDocument();
    await vi.waitFor(async () => expect((await services.routines.list()).map((r) => r.name)).toEqual(['Legs', 'Pull', 'Push']));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('button', { name: 'Move Push up' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Legs' })).toBeInTheDocument();
  });

  it('holding Start does not open reordering', async () => {
    await three();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Start Legs' }));
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
  });

  it('screen readers get a Reorder button', async () => {
    await three();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reorder routines' }));
    expect(screen.getByRole('button', { name: 'Move Legs up' })).toBeInTheDocument();
  });

  it('a failed save says so and shows the saved order again', async () => {
    const services = await three();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(services.routines, 'reorderRoutines').mockRejectedValue(new Error('disk full'));
    await hold('Legs');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Push down' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the new order');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Move Push up' })).toBeDisabled());
  });

  it('one routine has nothing to reorder', async () => {
    const services = createAppServices(makeTestDb());
    await services.routines.create('Push');
    renderScreen(services);
    expect(await screen.findByText('Tap to edit.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reorder routines' })).not.toBeInTheDocument();
  });
});
