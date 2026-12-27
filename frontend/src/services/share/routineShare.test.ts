import { describe, expect, it } from 'vitest';
import { newRow } from '../../db/rows';
import type { Exercise, RoutineExercise } from '../../db/types';
import { starterFor } from '../starters/starterMuscles';
import { decodeRoutine, encodeRoutine, LINK_BASE } from './routineLink';
import { shareMessage, toShared } from './routineShare';

const ex = (name: string, extra: Partial<Exercise> = {}) =>
  newRow<Exercise>({ name, kind: 'reps', notes: 'my private note', has_photo: true, weight_kg: null, per_side: false, main_muscles: '', helper_muscles: '', ...extra });
const row = (exercise_id: string, extra: Partial<RoutineExercise> = {}) =>
  newRow<RoutineExercise>({
    routine_id: 'r', exercise_id, position: 0, target_sets: 3, target_reps: 8, target_seconds: null, rest_seconds: 90,
    superset_group: null, weight_kg: null, ...extra,
  });

const bench = ex('Bench press', { weight_kg: 77.5 });
const pushUp = ex('Push-up');
const plank = ex('Plank', { kind: 'time', per_side: true });
const odd = ex('Çapraz çekiş', { main_muscles: 'lats', helper_muscles: 'biceps' });
const library = [bench, pushUp, plank, odd];
const rows = [
  row(bench.id, { target_sets: 4, weight_kg: 82.5 }),
  row(pushUp.id, { target_reps: 12, superset_group: 'g' }),
  row(odd.id, { superset_group: 'g' }),
  row(plank.id, { target_reps: null, target_seconds: 45, rest_seconds: 60 }),
];

describe('a shared routine', () => {
  it('arrives the same through the link, also inside the whole message', async () => {
    const routine = toShared('Push Day', rows, library);
    const link = await encodeRoutine(routine);
    expect(link.startsWith(`${LINK_BASE}#r=`)).toBe(true);
    for (const text of [link, `Look at this\n${shareMessage(routine, link)}\nsee you!`]) {
      const read = await decodeRoutine(text);
      expect(read).toEqual({ ok: true, warnings: [], doc: { shared: true, routines: [routine] } });
    }
    expect(routine.items.map((i) => [i.exercise, i.sets, i.reps, i.seconds, i.rest_seconds, i.superset, i.weighted, i.per_side])).toEqual([
      ['Bench press', 4, 8, null, 90, null, true, false],
      ['Push-up', 3, 12, null, 90, 'A', false, false],
      ['Çapraz çekiş', 3, 8, null, 90, 'A', false, false],
      ['Plank', 3, null, 45, 60, null, false, true],
    ]);
    expect(routine.items[2].muscles).toEqual({ lats: 'main', biceps: 'helper' });
  });

  it("sends the muscles of the app's own moves only when the owner changed them", async () => {
    const own = { ...pushUp, main_muscles: 'biceps', helper_muscles: '' };
    const send = (move: Exercise) => toShared('A', [row(move.id)], [move]);
    expect(send(own).items[0].muscles).toEqual({ biceps: 'main' });
    expect(shareMessage(send(own), 'LINK').split('\n')[1]).toBe('Biceps');
    const read = await decodeRoutine(await encodeRoutine(send(own)));
    expect(read.ok && read.doc.routines[0].items[0].muscles).toEqual({ biceps: 'main' });
    const starter = starterFor({ name: 'Push-up' })!;
    // Order is not a change.
    const same = { ...pushUp, main_muscles: [...starter.main].reverse().join(','), helper_muscles: [...starter.helper].reverse().join(',') };
    expect(send(same).items[0].muscles).toEqual({});
  });

  it('a routine name cannot change how WhatsApp shows the title', () => {
    expect(shareMessage(toShared('_Push_ ~day~ `one` *two*', rows, library), 'LINK').split('\n')[0]).toBe('💪 *Push day one two*');
  });

  it('never carries a weight, a note or a photo', () => {
    const routine = toShared('Push Day', rows, library);
    const all = JSON.stringify(routine) + shareMessage(routine, 'LINK');
    for (const secret of ['82.5', '77.5', 'private', 'photo']) expect(all).not.toContain(secret);
    expect(routine.items.every((i) => i.weight_kg === null)).toBe(true);
  });

  it('reads as a plain list anyone can follow', () => {
    expect(shareMessage(toShared('Push Day', rows, library), 'LINK')).toBe([
      '💪 *Push Day*', 'Chest, abs, lats', '',
      '1. Bench press · 4 × 8 · rest 90 s', '2. Push-up · 3 × 12 (superset A)',
      '3. Çapraz çekiş · 3 × 8 · rest 90 s (superset A)', '4. Plank · 3 × 45 s per side · rest 60 s', '',
      '👉 Tap to see it and add it:', 'LINK',
    ].join('\n'));
  });

  it('says the rest once when it is the same for every move', () => {
    expect(shareMessage(toShared('A', rows.slice(0, 1), library), 'LINK'))
      .toBe('💪 *A*\nChest\n\n1. Bench press · 4 × 8\n\n⏱ Rest 90 s between sets\n\n👉 Tap to see it and add it:\nLINK');
  });

  it('a star in the name cannot break the bold title, and a move without muscles adds no line', () => {
    const mine = ex('My own move');
    expect(shareMessage(toShared('Push * Day*', [row(mine.id)], [mine]), 'LINK').split('\n').slice(0, 3))
      .toEqual(['💪 *Push Day*', '', '1. My own move · 3 × 8']);
  });

  it("a move switched to time is sent as time, whatever its row still says about reps", async () => {
    const routine = toShared('A', [row(plank.id, { target_reps: 8, target_seconds: 30 })], library);
    expect(routine.items[0]).toMatchObject({ reps: null, seconds: 30 });
    expect((await decodeRoutine(await encodeRoutine(routine))).ok).toBe(true);
    await expect(encodeRoutine(toShared('A', [row(plank.id, { target_reps: 8 })], library))).rejects.toThrow('Plank: set the reps or seconds first');
  });

  it('skips deleted moves and drops a superset tag left on one move', () => {
    const routine = toShared('A', [row('gone', { superset_group: 'g' }), row(pushUp.id, { superset_group: 'g' })], library);
    expect(routine.items.map((i) => [i.exercise, i.superset])).toEqual([['Push-up', null]]);
  });

  it('refuses to make a link a friend could not add', async () => {
    await expect(encodeRoutine(toShared('A', [], library))).rejects.toThrow('Add a move before sharing');
    const refused = (extra: Partial<RoutineExercise>) => expect(encodeRoutine(toShared('A', [row(pushUp.id, extra)], library))).rejects;
    await refused({ target_sets: 30 }).toThrow('Push-up: at most 20 sets can be shared');
    await refused({ target_reps: 0 }).toThrow('Push-up: set the reps or seconds first');
    await refused({ target_reps: 1000 }).toThrow('Push-up: at most 999 reps can be shared');
    await refused({ rest_seconds: 901 }).toThrow('Push-up: at most 900 s rest can be shared');
  });
});

describe('reading a link', () => {
  const errorOf = async (text: string) => {
    const r = await decodeRoutine(text);
    return r.ok ? null : r.errors[0];
  };

  it('says so when there is no routine in the text', async () => {
    expect(await errorOf('hello https://example.com')).toBe('No Daily Rep routine found. Copy the whole message and try again.');
  });

  it('notices every place a link can be cut off, and a changed letter', async () => {
    const link = await encodeRoutine(toShared('Push Day', rows, library));
    const start = link.indexOf('.', link.indexOf('#r=')) + 1;
    for (let end = start + 1; end < link.length; end++) {
      expect(await errorOf(link.slice(0, end)), `cut at ${end}`).toBe('This link is incomplete. Ask for it again.');
    }
    const mid = start + 40;
    const changed = link.slice(0, mid) + (link[mid] === 'A' ? 'B' : 'A') + link.slice(mid + 1);
    expect(await errorOf(changed)).toBe('This link is incomplete. Ask for it again.');
  });

  it('asks to update the app for a link from a newer version', async () => {
    expect(await errorOf(`${LINK_BASE}#r=2.abc`)).toBe('This routine comes from a newer version of Daily Rep. Close and reopen the app, then try again.');
  });

  it('cleans names that would break sync, and refuses absurd ones', async () => {
    const raw = async (name: string, moves: unknown[][]) => {
      const zip = new CompressionStream('deflate');
      const w = zip.writable.getWriter();
      void w.write(new TextEncoder().encode(JSON.stringify([name, moves])));
      void w.close();
      const code = Buffer.from(await new Response(zip.readable).arrayBuffer()).toString('base64url');
      return decodeRoutine(`${LINK_BASE}#r=1.${code}`);
    };
    const m = (name: string) => [name, 3, 8, 0, 90, 0, 0, '', ''];
    const read = await raw('Push\ud800\u0007 Day', [m('a\ud800b'), m('Curl 💪')]);
    expect(read.ok && [read.doc.routines[0].name, ...read.doc.routines[0].items.map((i) => i.exercise)]).toEqual(['Push Day', 'ab', 'Curl 💪']);
    for (const bad of [await raw('x'.repeat(101), [m('a')]), await raw('A', [m('x'.repeat(101))]), await raw('A', Array.from({ length: 101 }, () => m('a')))]) {
      expect(bad).toEqual({ ok: false, errors: ['This routine is too long.'] });
    }
  });
});
