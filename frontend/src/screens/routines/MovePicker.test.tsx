import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { makeTestDb } from '../../../test/fixtures';
import { createAppServices, ServicesProvider } from '../../services/container';
import { filterMoves } from './filterMoves';
import RoutinesScreen from './RoutinesScreen';

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });

async function seeded() {
  const services = createAppServices(makeTestDb());
  const make = (name: string, main_muscles: string, helper_muscles = '') =>
    services.exercises.create({ name, kind: 'reps', notes: '', has_photo: false, main_muscles, helper_muscles });
  await make('Dip', 'triceps', 'chest');
  await make('Push-up', 'chest', 'triceps');
  await make('Bench press', 'chest');
  await make('Squat', 'quads');
  return services;
}

describe('filterMoves', () => {
  const names = (rows: ReturnType<typeof filterMoves>) => rows.map((r) => `${r.exercise.name}:${r.level}`);

  it('puts moves where the muscle is main before those where it helps, by name within each', async () => {
    const library = await (await seeded()).exercises.list();
    expect(names(filterMoves(library, '', 'chest'))).toEqual(['Bench press:main', 'Push-up:main', 'Dip:helper']);
    expect(names(filterMoves(library, ' P', 'chest'))).toEqual(['Bench press:main', 'Push-up:main', 'Dip:helper']);
    expect(names(filterMoves(library, 'push', 'chest'))).toEqual(['Push-up:main']);
    expect(names(filterMoves(library, 's', null))).toEqual(['Bench press:null', 'Push-up:null', 'Squat:null']);
  });
});

describe('MovePicker', () => {
  const rows = () => [...document.querySelectorAll('.picker-row')].map((r) => r.textContent);
  const button = (name: string | RegExp) => screen.getByRole('button', { name });

  async function open() {
    const services = await seeded();
    const routine = await services.routines.create('Push day');
    render(<ServicesProvider services={services}><MemoryRouter><RoutinesScreen /></MemoryRouter></ServicesProvider>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Push day' }));
    await vi.waitFor(() => expect(button('Add exercise')).toBeEnabled());
    await user.click(button('Add exercise'));
    expect(screen.getByRole('heading', { name: 'Add a move' })).toBeInTheDocument();
    return { user, items: async () => (await services.routines.get(routine.id)).items };
  }

  it('is its own view; tapping a muscle filters, tapping it again shows all', async () => {
    const { user } = await open();
    expect(screen.queryByLabelText('Routine name')).toBeNull();
    expect(rows()).toHaveLength(4);
    await user.click(button('Chest'));
    expect(button('Chest')).toHaveAttribute('aria-pressed', 'true');
    expect(rows()).toEqual(['Bench press Main muscle', 'Push-up Main muscle', 'Dip Also helps']);
    await user.click(button('Quads'));
    expect(rows()).toEqual(['Squat Main muscle']);
    await user.click(document.querySelector('[data-muscle="quads"]')!);
    expect(button('Quads')).toHaveAttribute('aria-pressed', 'false');
    expect(rows()).toHaveLength(4);
  });

  it('says next to the body what a tap found, because the list can be below the screen', async () => {
    const { user } = await open();
    expect(screen.getByRole('status')).toHaveTextContent('Tap a muscle to see the moves that train it.');
    await user.click(button('Chest'));
    expect(screen.getByRole('status')).toHaveTextContent('3 moves for chest, listed below');
    await user.click(button('Quads'));
    expect(screen.getByRole('status')).toHaveTextContent('1 move for quads, listed below');
    await user.click(button('Calves'));
    expect(screen.getByRole('status')).toHaveTextContent('No moves for calves yet');
  });

  it('says when nothing matches, with a way back to everything', async () => {
    const { user } = await open();
    await user.click(button('Calves'));
    expect(document.querySelector('.picker-empty')).toHaveTextContent('No moves for calves yet');
    await user.click(button('Show all'));
    expect(rows()).toHaveLength(4);
    await user.type(screen.getByLabelText('Search exercises'), 'zzz');
    expect(document.querySelector('.picker-empty')).toHaveTextContent('No moves match “zzz”');
    await user.click(button('Show all'));
    expect(rows()).toHaveLength(4);
  });

  it('says what a search found, with and without a muscle', async () => {
    const { user } = await open();
    await user.type(screen.getByLabelText('Search exercises'), 'push');
    expect(screen.getByRole('status')).toHaveTextContent('1 move matching “push”, listed below');
    await user.click(button('Chest'));
    expect(screen.getByRole('status')).toHaveTextContent('1 move for chest matching “push”, listed below');
    await user.click(button('Quads'));
    expect(screen.getByRole('status')).toHaveTextContent('No moves match “push” for quads');
  });

  it('moves the keyboard and screen reader along: to the title, and back to Add exercise', async () => {
    const { user } = await open();
    expect(screen.getByRole('heading', { name: 'Add a move' })).toHaveFocus();
    await user.click(button(/Edit routine/));
    await vi.waitFor(() => expect(button('Add exercise')).toHaveFocus());
  });

  it('a name problem is still shown after adding a move, until the name is changed', async () => {
    const { user } = await open();
    await user.click(button(/Edit routine/));
    await user.clear(await screen.findByLabelText('Routine name'));
    await user.click(button('Add exercise'));
    await user.click(button(/^Push-up/));
    await screen.findByRole('listitem', { name: 'Push-up' });
    expect(screen.getByRole('alert')).toHaveTextContent('Name is required');
    await user.type(screen.getByLabelText('Routine name'), 's');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('picking a move returns to the routine with it added', async () => {
    const { user, items } = await open();
    await user.click(button('Chest'));
    await user.click(button(/^Push-up/));
    expect(await screen.findByRole('listitem', { name: 'Push-up' })).toBeInTheDocument();
    expect(await items()).toHaveLength(1);
  });

  describe('coming back to the routine', () => {
    let scrolledTo: string[] = [];
    beforeEach(() => {
      scrolledTo = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        // With the rows on screen at that moment: scrolling before the new move is there would stop short.
        scrolledTo.push(`${this.textContent} (${document.querySelectorAll('.item-row').length} moves)`);
      };
    });
    afterEach(() => { Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });

    it('after adding, shows the end of the list where the new move is', async () => {
      const { user } = await open();
      scrolledTo = [];
      await user.click(button(/^Push-up/));
      await screen.findByRole('listitem', { name: 'Push-up' });
      await vi.waitFor(() => expect(scrolledTo).toEqual(['Add exercise (1 moves)']));
    });

    it('after Back, returns to where the user was', async () => {
      const { user } = await open();
      scrolledTo = [];
      await user.click(button(/Edit routine/));
      await vi.waitFor(() => expect(scrolledTo).toEqual(['Add exercise (0 moves)']));
    });
  });

  it('Back returns without adding', async () => {
    const { user, items } = await open();
    await user.click(button(/Edit routine/));
    expect(await screen.findByLabelText('Routine name')).toHaveValue('Push day');
    expect(await items()).toEqual([]);
  });
});
