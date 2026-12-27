import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { ValidationError } from '../../lib/errors';

vi.mock('../../lib/image', () => ({ resizeImage: vi.fn() }));
import { resizeImage } from '../../lib/image';
import type { SyncStatusListener } from '../../services/sync/types';
import ExercisesScreen from './ExercisesScreen';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  vi.mocked(resizeImage).mockReset();
});

function renderScreen(services = createAppServices(makeTestDb())) {
  render(
    <ServicesProvider services={services}>
      <MemoryRouter>
        <ExercisesScreen />
      </MemoryRouter>
    </ServicesProvider>,
  );
  return services;
}

const png = () => new File(['raw'], 'a.png', { type: 'image/png' });

describe('ExercisesScreen', () => {
  it('lists exercises with thumbnails and filters by search', async () => {
    const services = createAppServices(makeTestDb());
    const squat = await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    await services.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await services.exercises.setPhoto(squat.id, new Blob(['p'], { type: 'image/jpeg' }));
    renderScreen(services);
    expect(await screen.findByText('Squat')).toBeInTheDocument();
    expect(screen.getByText('Plank')).toBeInTheDocument();
    expect(await screen.findByAltText('Squat')).toHaveAttribute('src', 'blob:fake');
    await userEvent.setup().type(screen.getByLabelText('Search exercises'), 'pla');
    await vi.waitFor(() => expect(screen.queryByText('Squat')).not.toBeInTheDocument());
    expect(screen.getByText('Plank')).toBeInTheDocument();
  });

  it('creates an exercise with name, kind and notes', async () => {
    const services = renderScreen();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Plank');
    await user.click(screen.getByLabelText('Time'));
    await user.type(screen.getByLabelText('Notes'), 'keep tight');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(async () => {
      const [ex] = await services.exercises.list();
      expect(ex).toMatchObject({ name: 'Plank', kind: 'time', notes: 'keep tight' });
    });
  });

  it('shows "Name is required" and does not save an empty name', async () => {
    const services = renderScreen();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(await services.exercises.list()).toHaveLength(0);
  });

  it('resizes a chosen file and stores it via setPhoto', async () => {
    const services = renderScreen();
    const resized = new Blob(['r'], { type: 'image/jpeg' });
    vi.mocked(resizeImage).mockResolvedValue(resized);
    const setPhoto = vi.spyOn(services.exercises, 'setPhoto');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Row');
    const input = screen.getByLabelText('Photo');
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).not.toHaveAttribute('capture');
    await user.upload(input, png());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(setPhoto).toHaveBeenCalledWith(expect.any(String), resized));
    expect(resizeImage).toHaveBeenCalled();
  });

  it('disables Save while a chosen photo is still resizing', async () => {
    let finish!: (b: Blob) => void;
    vi.mocked(resizeImage).mockReturnValue(new Promise<Blob>((resolve) => { finish = resolve; }));
    const services = renderScreen();
    const setPhoto = vi.spyOn(services.exercises, 'setPhoto');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Row');
    await user.upload(screen.getByLabelText('Photo'), png());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    const resized = new Blob(['r'], { type: 'image/jpeg' });
    finish(resized);
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(setPhoto).toHaveBeenCalledWith(expect.any(String), resized));
  });

  it('re-enables Save when resizing fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(resizeImage).mockRejectedValue(new ValidationError('Unsupported image'));
    renderScreen();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.upload(screen.getByLabelText('Photo'), png());
    expect(await screen.findByText('Unsupported image')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows an inline error for unsupported images', async () => {
    renderScreen();
    vi.mocked(resizeImage).mockRejectedValue(new ValidationError('Unsupported image'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.upload(screen.getByLabelText('Photo'), png());
    expect(await screen.findByText('Unsupported image')).toBeInTheDocument();
  });

  it('Remove photo calls removePhoto', async () => {
    const services = createAppServices(makeTestDb());
    const ex = await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    await services.exercises.setPhoto(ex.id, new Blob(['p'], { type: 'image/jpeg' }));
    const removePhoto = vi.spyOn(services.exercises, 'removePhoto');
    renderScreen(services);
    const user = userEvent.setup();
    await user.click(await screen.findByText('Squat'));
    await user.click(await screen.findByRole('button', { name: 'Remove photo' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(removePhoto).toHaveBeenCalledWith(ex.id));
  });

  it('does not create a duplicate when setPhoto fails and Save is retried', async () => {
    const services = renderScreen();
    vi.mocked(resizeImage).mockResolvedValue(new Blob(['r'], { type: 'image/jpeg' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const realSetPhoto = services.exercises.setPhoto.bind(services.exercises);
    const setPhoto = vi.spyOn(services.exercises, 'setPhoto').mockRejectedValueOnce(new Error('disk full'));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Row');
    await user.upload(screen.getByLabelText('Photo'), png());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('disk full')).toBeInTheDocument();
    setPhoto.mockImplementation(realSetPhoto);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(async () => {
      const list = await services.exercises.list();
      expect(list).toHaveLength(1);
      expect(await services.exercises.getPhoto(list[0].id)).not.toBeNull();
    });
  });

  describe('delete', () => {
    const item = (exercise_id: string) => ({
      exercise_id, target_sets: 3, target_reps: 10, target_seconds: null, rest_seconds: 90, superset_group: null,
    });

    it('warns which live routines use the exercise before deleting it', async () => {
      const services = createAppServices(makeTestDb());
      const dips = await services.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
      const push = await services.routines.create('Push');
      const legs = await services.routines.create('Legs');
      const old = await services.routines.create('Old');
      const pull = await services.routines.create('Pull');
      await services.routines.addItem(push.id, item(dips.id));
      await services.routines.addItem(push.id, item(dips.id));
      await services.routines.addItem(legs.id, item(dips.id));
      await services.routines.addItem(old.id, item(dips.id));
      await services.routines.remove(old.id);
      const removed = await services.routines.addItem(pull.id, item(dips.id));
      await services.routines.removeItem(removed.id);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      renderScreen(services);
      const user = userEvent.setup();
      await user.click(await screen.findByText('Dips'));
      await user.click(await screen.findByRole('button', { name: 'Delete' }));
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith('Delete Dips? Used in Push, Legs — those routines will need editing.'));
      await vi.waitFor(async () => expect(await services.exercises.list()).toHaveLength(0));
      confirm.mockRestore();
    });

    it('asks a plain confirmation when no routine uses the exercise', async () => {
      const services = createAppServices(makeTestDb());
      await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      renderScreen(services);
      const user = userEvent.setup();
      await user.click(await screen.findByText('Squat'));
      await user.click(await screen.findByRole('button', { name: 'Delete' }));
      await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith('Delete Squat?'));
      expect(await services.exercises.list()).toHaveLength(1);
      confirm.mockRestore();
    });
  });

  describe('weight', () => {
    async function openNew(name: string) {
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
      await user.type(screen.getByLabelText('Name'), name);
      return user;
    }

    it('defaults to Bodyweight with no weight field, and saves null', async () => {
      const services = renderScreen();
      const user = await openNew('Pull-ups');
      expect(screen.getByLabelText('Bodyweight')).toBeChecked();
      expect(screen.queryByLabelText('Starting weight (kg)')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect(await services.exercises.list()).toHaveLength(1));
      expect((await services.exercises.list())[0].weight_kg).toBeNull();
    });

    it('choosing Weighted shows the weight field starting at 0', async () => {
      const services = renderScreen();
      const user = await openNew('Weighted pull-ups');
      await user.click(screen.getByLabelText('Weighted'));
      expect(screen.getByLabelText('Starting weight (kg)')).toHaveValue('0');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect((await services.exercises.list())[0]?.weight_kg).toBe(0));
    });

    it('saves a typed weight, comma decimals included', async () => {
      const services = renderScreen();
      const user = await openNew('Dips');
      await user.click(screen.getByLabelText('Weighted'));
      const field = screen.getByLabelText('Starting weight (kg)');
      await user.clear(field);
      await user.type(field, '12,5');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect((await services.exercises.list())[0]?.weight_kg).toBe(12.5));
    });

    it('a blank weight on a Weighted exercise saves 0', async () => {
      const services = renderScreen();
      const user = await openNew('Dips');
      await user.click(screen.getByLabelText('Weighted'));
      await user.clear(screen.getByLabelText('Starting weight (kg)'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect((await services.exercises.list())[0]?.weight_kg).toBe(0));
    });

    it('editing a weighted exercise shows Weighted and its weight; switching to Bodyweight saves null', async () => {
      const services = createAppServices(makeTestDb());
      const ex = await services.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false, weight_kg: 12.5 });
      renderScreen(services);
      const user = userEvent.setup();
      await user.click(await screen.findByText('Dips'));
      expect(await screen.findByLabelText('Weighted')).toBeChecked();
      expect(screen.getByLabelText('Starting weight (kg)')).toHaveValue('12.5');
      await user.click(screen.getByLabelText('Bodyweight'));
      expect(screen.queryByLabelText('Starting weight (kg)')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect((await services.exercises.get(ex.id)).weight_kg).toBeNull());
    });

    it('rejects a negative weight', async () => {
      const services = renderScreen();
      const user = await openNew('Dips');
      await user.click(screen.getByLabelText('Weighted'));
      const field = screen.getByLabelText('Starting weight (kg)');
      await user.clear(field);
      await user.type(field, '-5');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Weight must be between 0 and 1000 kg');
      expect(await services.exercises.list()).toHaveLength(0);
    });
  });

  describe('per side', () => {
    it('the Per side checkbox saves per_side, and the edit form shows it checked', async () => {
      const services = renderScreen();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
      await user.type(screen.getByLabelText('Name'), 'Side plank');
      expect(screen.getByLabelText('Per side')).not.toBeChecked();
      await user.click(screen.getByLabelText('Per side'));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(async () => expect((await services.exercises.list())[0]?.per_side).toBe(true));
      await user.click(await screen.findByText('Side plank'));
      expect(await screen.findByLabelText('Per side')).toBeChecked();
    });

    it('the list shows a per side tag only on per-side exercises', async () => {
      const services = createAppServices(makeTestDb());
      await services.exercises.create({ name: 'Pistol squat', kind: 'reps', notes: '', has_photo: false, per_side: true });
      await services.exercises.create({ name: 'Dips', kind: 'reps', notes: '', has_photo: false });
      renderScreen(services);
      const pistol = (await screen.findByText('Pistol squat')).closest('li')!;
      expect(pistol).toHaveTextContent('per side');
      expect(screen.getByText('Dips').closest('li')!).not.toHaveTextContent('per side');
    });
  });

  describe('muscles', () => {
    const tap = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name }));

    async function openPullUp(fields: Record<string, unknown> = {}) {
      const services = createAppServices(makeTestDb());
      const ex = await services.exercises.create({ name: 'Pull-up', kind: 'reps', notes: '', has_photo: false, ...fields });
      renderScreen(services);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /Pull-up/ }));
      return { services, user, stored: () => services.exercises.get(ex.id) };
    }

    it('tapping a muscle button cycles main, also helps, not used', async () => {
      const { user } = await openPullUp();
      await tap(user, 'Lats, not used');
      expect(screen.getByRole('img', { name: 'Main: lats.' })).toBeInTheDocument();
      await tap(user, 'Lats, main');
      await tap(user, 'Lats, also helps');
      expect(screen.getByRole('button', { name: 'Lats, not used' })).toBeInTheDocument();
    });

    it('saves muscles, set from the names or the body', async () => {
      const { user, stored } = await openPullUp();
      await user.click(document.querySelector('[data-muscle="lats"]')!);
      await tap(user, 'Biceps, not used');
      await tap(user, 'Biceps, main');
      await tap(user, 'Save');
      await vi.waitFor(async () => expect(await stored()).toMatchObject({ main_muscles: 'lats', helper_muscles: 'biceps' }));
    });

    it('says in words what is set, so colour is not the only sign', async () => {
      const { user } = await openPullUp({ main_muscles: 'lats' });
      expect(screen.getByText('Main: lats.')).toBeInTheDocument();
      await tap(user, 'Biceps, not used');
      await tap(user, 'Biceps, main');
      expect(screen.getByText('Main: lats. Also helps: biceps.')).toBeInTheDocument();
    });

    it('Cancel drops muscle changes', async () => {
      const { user, stored } = await openPullUp({ main_muscles: 'lats' });
      await tap(user, 'Lats, main');
      await tap(user, 'Cancel');
      expect((await stored()).main_muscles).toBe('lats');
    });

    it('editing only the name leaves the stored muscles untouched, unknown keys included', async () => {
      const { user, stored } = await openPullUp({ main_muscles: 'lats,wings' });
      await user.type(screen.getByLabelText('Name'), 's');
      await tap(user, 'Save');
      await vi.waitFor(async () => expect(await stored()).toMatchObject({ name: 'Pull-ups', main_muscles: 'lats,wings' }));
    });

    it('changing a muscle keeps keys only a newer version knows', async () => {
      const { user, stored } = await openPullUp({ main_muscles: 'lats,wings' });
      await tap(user, 'Biceps, not used');
      await tap(user, 'Save');
      await vi.waitFor(async () => expect((await stored()).main_muscles).toBe('biceps,lats,wings'));
    });

    it('says how to clear a muscle', async () => {
      await openPullUp();
      expect(screen.getByText(/a third tap clears it/)).toBeInTheDocument();
    });

    it('a new exercise can be saved with muscles', async () => {
      const services = renderScreen();
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Add exercise' }));
      await user.type(screen.getByLabelText('Name'), 'Dip');
      await tap(user, 'Chest, not used');
      await tap(user, 'Save');
      await vi.waitFor(async () => expect((await services.exercises.list())[0]).toMatchObject({ name: 'Dip', main_muscles: 'chest' }));
    });

    it('the list shows main muscles; a row saved before muscles existed shows none', async () => {
      const services = createAppServices(makeTestDb());
      const common = { kind: 'reps' as const, notes: '', has_photo: false };
      await services.exercises.create({ ...common, name: 'Squat', main_muscles: 'quads,glutes', helper_muscles: 'abs' });
      const old = await services.exercises.create({ ...common, name: 'Row' });
      await services.db.exercises.where('id').equals(old.id).modify((row) => {
        const raw = row as unknown as Record<string, unknown>;
        delete raw.main_muscles;
        delete raw.helper_muscles;
      });
      renderScreen(services);
      expect((await screen.findByRole('button', { name: /Squat/ })).textContent).toBe('SquatReps · Glutes, Quads');
      expect(screen.getByRole('button', { name: /Row/ }).textContent).toBe('RowReps');
      await userEvent.setup().click(screen.getByRole('button', { name: /Row/ }));
      expect(screen.getByRole('img', { name: 'No muscles set.' })).toBeInTheDocument();
    });
  });

  it('a move opens at the top of its form, and closing returns to its place in the list', async () => {
    const services = createAppServices(makeTestDb());
    await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockClear().mockImplementation(() => {});
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1850);
    renderScreen(services);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Squat/ }));
    expect(scrollTo.mock.calls).toEqual([[0, 0]]);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(scrollTo.mock.calls).toEqual([[0, 0], [0, 1850]]);
    vi.restoreAllMocks();
  });

  describe('starter moves', () => {
    const ADD = 'Add starter moves';
    const FILL = 'Fill in muscles';
    const button = (name: string | RegExp) => screen.queryByRole('button', { name });

    async function open(phoneOnly = true) {
      const services = createAppServices(makeTestDb(), undefined, { phoneOnly });
      const own = await services.exercises.create({ name: 'Pull-up', kind: 'reps', notes: 'mine', has_photo: false });
      renderScreen(services);
      await screen.findByRole('button', { name: ADD });
      return { services, own, user: userEvent.setup() };
    }

    it('Add asks first, adds the missing ones, then has nothing left to do', async () => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { services, user } = await open();
      await user.click(button(ADD)!);
      expect(ask).toHaveBeenCalledWith('Add 37 moves? 1 you already have is kept.');
      expect(await screen.findByRole('button', { name: /Bench press/ })).toBeInTheDocument();
      expect(await services.exercises.list()).toHaveLength(38);
      await vi.waitFor(() => expect(button(ADD)).toBeNull());
      expect(button(FILL)).toBeInTheDocument();
      // The button is gone, so the keyboard and screen reader go on from the result.
      await vi.waitFor(() => expect(screen.getByText('Added 37 moves')).toHaveFocus());
    });

    it('Fill in muscles asks first and only sets muscles', async () => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { services, own, user } = await open();
      await user.click(button(FILL)!);
      expect(ask).toHaveBeenCalledWith('Set muscles on 1 of your moves?');
      await vi.waitFor(() => expect(button(FILL)).toBeNull());
      expect(await services.exercises.list()).toHaveLength(1);
      expect(await services.exercises.get(own.id)).toMatchObject({ notes: 'mine', main_muscles: 'lats' });
      expect(screen.getByRole('button', { name: /Pull-up/ }).textContent).toContain('Lats');
      await vi.waitFor(() => expect(screen.getByText('Set muscles on 1 move')).toHaveFocus());
    });

    it('says why muscles were not filled in when the PC is out of reach', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { services, user } = await open();
      vi.spyOn(services.starters, 'fillMuscles').mockRejectedValueOnce(new ValidationError("Couldn't reach your PC"));
      await user.click(button(FILL)!);
      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach your PC");
      expect(screen.getByRole('alert')).toHaveClass('form-error');
    });

    it('starters show up even when the sync right after them fails', async () => {
      const services = createAppServices(makeTestDb(), undefined, { phoneOnly: false });
      const listeners = new Set<SyncStatusListener>();
      vi.spyOn(services.sync!, 'onStatus').mockImplementation((l) => { listeners.add(l); return () => listeners.delete(l); });
      renderScreen(services);
      await services.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
      expect(button(/Plank/)).toBeNull();
      act(() => listeners.forEach((l) => l({ state: 'offline', at: '2026-12-25T10:00:00.000Z', message: 'offline' })));
      expect(await screen.findByRole('button', { name: /Plank/ })).toBeInTheDocument();
    });

    it('refusing changes nothing', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { services, own, user } = await open();
      await user.click(button(ADD)!);
      await user.click(button(FILL)!);
      expect(await services.exercises.list()).toEqual([own]);
    });

    it('double-clicking Add asks and adds once', async () => {
      const ask = vi.spyOn(window, 'confirm').mockClear().mockReturnValue(true);
      const { services, user } = await open();
      await user.dblClick(button(ADD)!);
      await vi.waitFor(() => expect(button(ADD)).toBeNull());
      expect(ask).toHaveBeenCalledTimes(1);
      expect(await services.exercises.list()).toHaveLength(38);
    });

    it('with a PC, both wait for the first sync and say so', async () => {
      const { services } = await open(false);
      expect(button(ADD)).toBeDisabled();
      expect(button(FILL)).toBeDisabled();
      expect(button(ADD)).toHaveAccessibleDescription('Sync with your PC first');
      expect(screen.getByText('Sync with your PC first')).toBeInTheDocument();
      expect(services.sync).not.toBeNull();
    });

    it('a failure is shown and can be tried again', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { services, user } = await open();
      vi.spyOn(services.starters, 'addMissing').mockRejectedValueOnce(new Error('disk full'));
      await user.click(button(ADD)!);
      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't add the moves. Try again.");
      expect(button(ADD)).toBeEnabled();
    });
  });
});
