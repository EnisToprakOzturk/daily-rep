import type { DailyRepDB } from '../../db/database';
import { starterMoveId } from '../../db/ids';
import type { createMetaRepo } from '../../db/repos/metaRepo';
import { newRow, touch } from '../../db/rows';
import type { Exercise, Local, Routine, RoutineExercise } from '../../db/types';
import { NotFoundError, ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { formatMuscles, musclesOf, type MuscleLevels } from '../../lib/muscles';
import { nameKey } from '../import/parse';
import type { Clock } from '../timer';
import { EXAMPLE_ROUTINES, type ExampleRoutine } from './exampleRoutines';
import { STARTER_MOVES, type StarterMove } from './starterMoves';
import { hasMuscles, starterFor } from './starterMuscles';

// WHY a fixed past date: any real edit made on another phone is newer, so a starter added again elsewhere
// can never overwrite it when the two sync.
const STARTER_UPDATED_AT = new Date('2026-12-23T00:00:00.000Z');

const STARTER_IDS = new Set(STARTER_MOVES.map((m) => starterMoveId(m.key)));

/** A starter as the app added it. Every edit gives a row a new updated_at. */
export const isUntouchedStarter = (row: Pick<Exercise, 'id' | 'updated_at'>): boolean =>
  STARTER_IDS.has(row.id) && row.updated_at === STARTER_UPDATED_AT.toISOString();

export interface StarterStatus {
  /** Starters that would be added. */
  missing: number;
  /** Starters already there, by id or by name. */
  present: number;
  /** The user's moves that match a starter and have no muscles set. */
  fillable: number;
}

export interface ExampleMove {
  name: string;
  kind: 'reps' | 'time';
  sets: number;
  target: number;
  perSide: boolean;
  weightKg: number | null;
  levels: MuscleLevels;
  /** How to do it: the move's notes. */
  notes: string;
}

export interface StarterService {
  canAdd(): Promise<boolean>;
  seedIfNew(): Promise<number>;
  status(): Promise<StarterStatus>;
  addMissing(): Promise<number>;
  fillMuscles(): Promise<number>;
  /** What addExample would use: the user's own moves where they match. */
  previewExample(key: string): Promise<ExampleMove[]>;
  /** Returns the routine's id; one that is already there is returned, not added twice. */
  addExample(key: string): Promise<string>;
}

interface StarterDeps {
  db: DailyRepDB;
  meta: ReturnType<typeof createMetaRepo>;
  clock: Clock;
  phoneOnly: boolean;
  /** PC setup: catch up with the PC before changing anything; false if that failed (see syncFirst.ts). */
  syncFirst?: () => Promise<boolean>;
}

type Row = Local<Exercise>;

const BY_KEY = new Map(STARTER_MOVES.map((m) => [m.key, m]));

const isLive = (row: { deleted_at: string | null }) => row.deleted_at === null;
const musclesFor = (m: StarterMove) => ({ main_muscles: formatMuscles(m.main), helper_muscles: formatMuscles(m.helper) });

function missingFrom(rows: Row[]): StarterMove[] {
  const live = rows.filter(isLive);
  const ids = new Set(live.map((r) => r.id));
  const names = new Set(live.map((r) => nameKey(r.name)));
  return STARTER_MOVES.filter((m) => !ids.has(starterMoveId(m.key)) && !names.has(nameKey(m.name)));
}

function fillableIn(rows: Row[]): { row: Row; starter: StarterMove }[] {
  return rows.filter((r) => isLive(r) && !hasMuscles(r)).flatMap((row) => {
    const starter = starterFor(row);
    return starter ? [{ row, starter }] : [];
  });
}

const fieldsOf = (m: StarterMove, name = m.name) => ({
  name, kind: m.kind, notes: m.howTo, has_photo: false,
  weight_kg: m.weighted ? 0 : null, per_side: m.perSide, ...musclesFor(m),
});

/** Name for a second move when the plain one belongs to the user's move of the other kind. */
const nameWithKind = (m: StarterMove) => `${m.name} (${m.kind})`;

/** The user's move to use for this starter. Same kind only: a routine can't ask for seconds of a move counted in reps. */
function findOwn(m: StarterMove, live: Row[]): Row | undefined {
  const sameKind = live.filter((r) => r.kind === m.kind);
  const named = (name: string) => sameKind.find((r) => nameKey(r.name) === nameKey(name));
  return sameKind.find((r) => r.id === starterMoveId(m.key)) ?? named(m.name) ?? named(nameWithKind(m));
}

/** How the starter is created when findOwn found nothing. */
function newIdentity(m: StarterMove, live: Row[]): { name: string; fixedId: boolean } {
  const nameTaken = live.some((r) => nameKey(r.name) === nameKey(m.name));
  const idTaken = live.some((r) => r.id === starterMoveId(m.key));
  return { name: nameTaken ? nameWithKind(m) : m.name, fixedId: !nameTaken && !idTaken };
}

function exampleFor(key: string): ExampleRoutine {
  const example = EXAMPLE_ROUTINES.find((e) => e.key === key);
  if (!example) throw new NotFoundError(`No example routine "${key}"`);
  return example;
}

export function createStarterService({ db, meta, clock, phoneOnly, syncFirst }: StarterDeps): StarterService {
  // WHY: with a PC, a new or re-added phone looks empty until its first sync. Adding before that would push
  // 38 moves into a library that already exists on the PC.
  async function canAdd(): Promise<boolean> {
    return phoneOnly || (await meta.get<string | null>('last_synced_at', null)) !== null;
  }

  /** True when this phone has everything the PC has (always, without a PC). */
  async function prepare(): Promise<boolean> {
    if (!(await canAdd())) throw new ValidationError('Sync with your PC first');
    return syncFirst ? syncFirst() : true;
  }

  // Later than the row's last change even if this phone's clock is behind, or the PC would keep the old version.
  const after = (row: Row): Date => new Date(Math.max(clock(), Date.parse(row.updated_at) + 1));

  /** Runs inside the caller's transaction. */
  async function add(starters: StarterMove[], rows: Row[]): Promise<number> {
    const old = new Map(rows.map((r) => [r.id, r]));
    const revived: string[] = [];
    const next = starters.map((m) => {
      const id = starterMoveId(m.key);
      const fresh = newRow<Exercise>(fieldsOf(m), STARTER_UPDATED_AT, id);
      const deleted = old.get(id);
      if (!deleted) return fresh;
      revived.push(id);
      // WHY not now: just later than the deletion wins over it, but still loses to anything another phone did since.
      return touch(deleted, fresh, new Date(Date.parse(deleted.updated_at) + 1));
    });
    await db.photos.bulkDelete(revived);
    await db.exercises.bulkPut(next);
    return next.length;
  }

  return {
    canAdd,

    // Check and writes share one transaction, so two starts at once can't both see an empty phone.
    async seedIfNew() {
      const added = await db.transaction('rw', db.exercises, db.photos, db.meta, async () => {
        if (!(await canAdd()) || (await meta.get('starters_seeded', false))) return 0;
        const rows = await db.exercises.toArray();
        await meta.set('starters_seeded', true);
        return rows.length > 0 ? 0 : add([...STARTER_MOVES], rows);
      });
      if (added > 0) logger.debug('starters.seedIfNew', 'added starter moves to a new phone', { added });
      return added;
    },

    async status() {
      const rows = await db.exercises.toArray();
      const missing = missingFrom(rows).length;
      return { missing, present: STARTER_MOVES.length - missing, fillable: fillableIn(rows).length };
    },

    async addMissing() {
      // Before the transaction: Dexie re-wraps errors thrown inside one, which would hide the message.
      await prepare();
      const added = await db.transaction('rw', db.exercises, db.photos, async () => {
        const rows = await db.exercises.toArray();
        return add(missingFrom(rows), rows);
      });
      logger.debug('starters.addMissing', 'added missing starter moves', { added });
      return added;
    },

    async fillMuscles() {
      // WHY stricter than adding: this saves the user's own rows as the newest version, so on a phone that is
      // behind it would undo newer edits from another one.
      if (!(await prepare())) throw new ValidationError("Couldn't reach your PC, so nothing was changed. Try again when it's on and you're home.");
      const filled = await db.transaction('rw', db.exercises, async () => {
        const found = fillableIn(await db.exercises.toArray());
        await db.exercises.bulkPut(found.map(({ row, starter }) => touch<Exercise>(row, musclesFor(starter), after(row))));
        return found.length;
      });
      logger.debug('starters.fillMuscles', 'set muscles on own moves', { filled });
      return filled;
    },

    async previewExample(key) {
      const live = (await db.exercises.toArray()).filter(isLive);
      return exampleFor(key).items.map(({ move, sets, target }) => {
        const m = BY_KEY.get(move)!;
        const ex = findOwn(m, live) ?? fieldsOf(m, newIdentity(m, live).name);
        return { name: ex.name, kind: ex.kind, sets, target, perSide: ex.per_side, weightKg: ex.weight_kg, levels: musclesOf(ex), notes: ex.notes };
      });
    },

    async addExample(key) {
      const example = exampleFor(key);
      await prepare();
      const now = new Date(clock());
      // One transaction: a failure leaves no half-added routine and no stray moves.
      const id = await db.transaction('rw', db.exercises, db.photos, db.routines, db.routine_exercises, async () => {
        const routines = (await db.routines.toArray()).filter(isLive);
        const already = routines.find((r) => nameKey(r.name) === nameKey(example.name));
        if (already) return already.id;

        const rows = await db.exercises.toArray();
        const live = rows.filter(isLive);
        const idOf = new Map<string, string>();
        const starters: StarterMove[] = [];
        for (const { move } of example.items) {
          const m = BY_KEY.get(move)!;
          const own = findOwn(m, live);
          const identity = newIdentity(m, live);
          if (own) idOf.set(move, own.id);
          else if (identity.fixedId) {
            starters.push(m);
            idOf.set(move, starterMoveId(move));
          } else {
            const extra = newRow<Exercise>(fieldsOf(m, identity.name), now);
            await db.exercises.add(extra);
            idOf.set(move, extra.id);
          }
        }
        await add(starters, rows);

        const position = routines.reduce((max, r) => Math.max(max, r.position + 1), 0);
        const routine = newRow<Routine>({ name: example.name, position }, now);
        await db.routines.add(routine);
        const kgOf = new Map((await db.exercises.toArray()).map((e) => [e.id, e.weight_kg ?? null]));
        await db.routine_exercises.bulkAdd(example.items.map(({ move, sets, target }, i) => {
          const timed = BY_KEY.get(move)!.kind === 'time';
          return newRow<RoutineExercise>({
            routine_id: routine.id, exercise_id: idOf.get(move)!, position: i, target_sets: sets,
            target_reps: timed ? null : target, target_seconds: timed ? target : null,
            rest_seconds: example.rest, superset_group: null, weight_kg: kgOf.get(idOf.get(move)!) ?? null,
          }, now);
        }));
        return routine.id;
      });
      logger.debug('starters.addExample', 'example routine added', { key, id });
      return id;
    },
  };
}
