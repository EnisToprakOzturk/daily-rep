import { starterMoveId } from '../../db/ids';
import type { Exercise } from '../../db/types';
import { nameKey } from '../import/parse';
import { STARTER_MOVES, type StarterMove } from './starterMoves';

const BY_ID = new Map(STARTER_MOVES.map((m) => [starterMoveId(m.key), m]));
const BY_NAME = new Map(STARTER_MOVES.map((m) => [nameKey(m.name), m]));

/** The starter a move is, by id (it may have been renamed) or by name. */
export function starterFor(move: { id?: string; name: string }): StarterMove | undefined {
  return (move.id ? BY_ID.get(move.id) : undefined) ?? BY_NAME.get(nameKey(move.name));
}

// The raw text, not the known keys: muscles only a newer version knows still count as set.
export const hasMuscles = (row: Pick<Exercise, 'main_muscles' | 'helper_muscles'>): boolean =>
  Boolean(row.main_muscles || row.helper_muscles);
