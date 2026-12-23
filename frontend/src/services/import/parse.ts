// Reads a routine plan pasted from an AI chat. The format is the one described in
// services/export/aiExport.ts (AI_INSTRUCTIONS); keep the two in step.
import { muscleFromName, type MuscleLevel, type MuscleLevels } from '../../lib/muscles';
import { FORMAT } from '../export/aiExport';

export interface ImportItem {
  exercise: string;
  sets: number;
  reps: number | null;
  seconds: number | null;
  rest_seconds: number;
  superset: string | null;
  weight_kg: number | null; // null = none given (keep the current weight)
  per_side: boolean | null; // null = not given; only used when this import creates the exercise
  muscles: MuscleLevels; // empty = none given; only used for an exercise that has none
}
export interface ImportRoutine { name: string; items: ImportItem[] }
export interface ImportDoc { routines: ImportRoutine[] }
export type ParseResult = { ok: true; doc: ImportDoc; warnings: string[] } | { ok: false; errors: string[] };

const MAX_ERRORS = 10;
const NOT_JSON = "That doesn't look like JSON from an AI chat. Paste the whole reply.";
const DEFAULT_REST = 90;
const TOP_KEYS = new Set(['format', 'routines']);
const ROUTINE_KEYS = new Set(['name', 'exercises']);
const ITEM_KEYS = new Set(['exercise', 'sets', 'reps', 'seconds', 'rest_seconds', 'superset', 'weight_kg', 'per_side', 'main_muscles', 'helper_muscles']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const given = (v: unknown) => v !== undefined && v !== null;
const wholeIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const numIn = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
export const nameKey = (name: string) => name.trim().toLowerCase();

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// AI chats usually wrap the JSON in a sentence and a ```json fence. Fenced blocks are tried first, last one
// first, because prose can contain stray braces and a reply may offer several options (the final one wins).
// Without a usable fence, the object is everything between the first "{" and the last "}".
function extract(text: string): unknown {
  const fenced = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const block of fenced.reverse()) {
    const data = tryParse(block.trim());
    if (isObj(data) && 'routines' in data) return data;
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  return tryParse(text.slice(start, end + 1));
}

function unknownKeys(obj: Obj, allowed: Set<string>, where: string, warnings: string[]) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) warnings.push(`Ignored unknown field "${key}"${where ? ` in ${where}` : ''}`);
  }
}

// WHY warnings, not errors: a routine is still worth importing when the AI names a muscle the app doesn't have.
function parseItemMuscles(raw: Obj, where: string, warnings: string[]): MuscleLevels {
  const levels: MuscleLevels = {};
  const read = (field: string, level: MuscleLevel) => {
    if (!given(raw[field])) return;
    const names = typeof raw[field] === 'string' ? (raw[field] as string).split(',') : raw[field];
    if (!Array.isArray(names)) {
      warnings.push(`Ignored ${field} in ${where}: must be a list of muscles`);
      return;
    }
    for (const name of names) {
      if (typeof name === 'string' && !name.trim()) continue;
      const key = typeof name === 'string' ? muscleFromName(name) : undefined;
      if (key) levels[key] = level;
      else warnings.push(`Ignored unknown muscle "${String(name)}" in ${where}`);
    }
  };
  // Main last, so it wins when the AI lists a muscle in both.
  read('helper_muscles', 'helper');
  read('main_muscles', 'main');
  return levels;
}

function parseItem(raw: unknown, where: string, errors: string[], warnings: string[]): ImportItem | null {
  if (!isObj(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  unknownKeys(raw, ITEM_KEYS, where, warnings);
  const before = errors.length;
  const fail = (msg: string) => errors.push(`${where}: ${msg}`);

  const exercise = typeof raw.exercise === 'string' ? raw.exercise.trim() : '';
  if (!exercise) fail('exercise name is missing');
  if (!wholeIn(raw.sets, 1, 20)) fail('sets must be a whole number from 1 to 20');
  const hasReps = given(raw.reps);
  const hasSeconds = given(raw.seconds);
  if (hasReps && hasSeconds) fail('give either reps or seconds, not both');
  else if (!hasReps && !hasSeconds) fail('needs reps or seconds');
  else if (hasReps && !wholeIn(raw.reps, 1, 999)) fail('reps must be a whole number from 1 to 999');
  else if (hasSeconds && !wholeIn(raw.seconds, 1, 3600)) fail('seconds must be a whole number from 1 to 3600');
  const rest = given(raw.rest_seconds) ? raw.rest_seconds : DEFAULT_REST;
  if (!wholeIn(rest, 0, 900)) fail('rest_seconds must be a whole number from 0 to 900');
  if (given(raw.superset) && (typeof raw.superset !== 'string' || !raw.superset.trim())) fail('superset must be a letter or null');
  if (given(raw.weight_kg) && !numIn(raw.weight_kg, 0, 1000)) fail('weight_kg must be a number from 0 to 1000');
  if (given(raw.per_side) && typeof raw.per_side !== 'boolean') fail('per_side must be true or false');
  if (errors.length > before) return null;

  return {
    exercise,
    sets: raw.sets as number,
    reps: hasReps ? (raw.reps as number) : null,
    seconds: hasSeconds ? (raw.seconds as number) : null,
    rest_seconds: rest as number,
    superset: given(raw.superset) ? (raw.superset as string).trim() : null,
    weight_kg: given(raw.weight_kg) ? (raw.weight_kg as number) : null,
    per_side: given(raw.per_side) ? (raw.per_side as boolean) : null,
    muscles: parseItemMuscles(raw, where, warnings),
  };
}

// Same rules the routine editor enforces (routineRepo.groupSuperset): adjacent, 2+, equal sets.
function checkSupersets(name: string, items: ImportItem[], errors: string[]) {
  const labels = [...new Set(items.map((i) => i.superset).filter((s): s is string => s !== null))];
  for (const label of labels) {
    const idx = items.flatMap((i, n) => (i.superset === label ? [n] : []));
    const where = `Routine "${name}": superset "${label}"`;
    if (idx.length < 2) errors.push(`${where} needs at least 2 exercises`);
    else if (idx.some((v, k) => k > 0 && v !== idx[k - 1] + 1)) errors.push(`${where} must be next to each other`);
    else if (new Set(idx.map((n) => items[n].sets)).size > 1) errors.push(`${where} must have the same number of sets`);
  }
}

function checkWeights(routines: ImportRoutine[], errors: string[]) {
  const seen = new Map<string, { name: string; weight: number }>();
  for (const item of routines.flatMap((r) => r.items)) {
    if (item.weight_kg === null) continue;
    const prev = seen.get(nameKey(item.exercise));
    if (!prev) seen.set(nameKey(item.exercise), { name: item.exercise, weight: item.weight_kg });
    else if (prev.weight !== item.weight_kg) {
      errors.push(`"${prev.name}" has two different weights (${prev.weight} and ${item.weight_kg} kg)`);
      prev.weight = item.weight_kg; // report each extra conflict once
    }
  }
}

export function parseImport(text: string): ParseResult {
  const data = extract(text);
  if (!isObj(data)) return { ok: false, errors: [NOT_JSON] };
  if (data.format !== FORMAT) {
    return { ok: false, errors: [`Unknown format "${String(data.format)}". Ask the AI to use format ${FORMAT}.`] };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  unknownKeys(data, TOP_KEYS, '', warnings);
  if (!Array.isArray(data.routines) || data.routines.length === 0) return { ok: false, errors: ['No routines found.'] };

  const routines: ImportRoutine[] = [];
  data.routines.forEach((raw: unknown, r: number) => {
    if (!isObj(raw)) {
      errors.push(`Routine ${r + 1}: must be an object`);
      return;
    }
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) {
      errors.push(`Routine ${r + 1}: name is missing`);
      return;
    }
    const label = `Routine "${name}"`;
    unknownKeys(raw, ROUTINE_KEYS, label, warnings);
    if (!Array.isArray(raw.exercises) || raw.exercises.length === 0) {
      errors.push(`${label}: has no exercises`);
      return;
    }
    const before = errors.length;
    const items = raw.exercises.map((it: unknown, n: number) => parseItem(it, `${label}, exercise ${n + 1}`, errors, warnings));
    if (errors.length > before) return;
    const valid = items as ImportItem[];
    checkSupersets(name, valid, errors);
    routines.push({ name, items: valid });
  });
  if (errors.length === 0) checkWeights(routines, errors);

  if (errors.length > 0) return { ok: false, errors: errors.slice(0, MAX_ERRORS) };
  return { ok: true, doc: { routines }, warnings };
}
