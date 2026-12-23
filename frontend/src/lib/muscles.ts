// The muscle areas the app knows, and how a move stores them: comma-joined keys in two text columns.
// Keys are stored on phones and PCs, so they must never be renamed.

export type MuscleKey =
  | 'traps' | 'shoulders' | 'chest' | 'biceps' | 'triceps' | 'forearms' | 'abs'
  | 'obliques' | 'lats' | 'lower_back' | 'glutes' | 'quads' | 'hamstrings' | 'calves';
export type MuscleLevel = 'main' | 'helper';
export type MuscleLevels = Partial<Record<MuscleKey, MuscleLevel>>;
export type MuscleView = 'front' | 'back';

export interface Muscle { key: MuscleKey; name: string; plain: string; views: readonly MuscleView[] }

// Top to bottom: this is the display order everywhere.
export const MUSCLES: readonly Muscle[] = [
  { key: 'traps', name: 'Traps', plain: 'neck and upper back', views: ['front', 'back'] },
  { key: 'shoulders', name: 'Shoulders', plain: 'top of the arm', views: ['front', 'back'] },
  { key: 'chest', name: 'Chest', plain: '', views: ['front'] },
  { key: 'biceps', name: 'Biceps', plain: 'front of upper arm', views: ['front'] },
  { key: 'triceps', name: 'Triceps', plain: 'back of upper arm', views: ['back'] },
  { key: 'forearms', name: 'Forearms', plain: 'elbow to wrist', views: ['front', 'back'] },
  { key: 'abs', name: 'Abs', plain: 'front of belly', views: ['front'] },
  { key: 'obliques', name: 'Obliques', plain: 'sides of belly', views: ['front'] },
  { key: 'lats', name: 'Lats', plain: 'sides of the back', views: ['back'] },
  { key: 'lower_back', name: 'Lower back', plain: '', views: ['back'] },
  { key: 'glutes', name: 'Glutes', plain: 'bottom', views: ['back'] },
  { key: 'quads', name: 'Quads', plain: 'front of thigh', views: ['front'] },
  { key: 'hamstrings', name: 'Hamstrings', plain: 'back of thigh', views: ['back'] },
  { key: 'calves', name: 'Calves', plain: 'lower leg', views: ['front', 'back'] },
];

const inOrder = (keys: ReadonlySet<string>): MuscleKey[] => MUSCLES.filter((m) => keys.has(m.key)).map((m) => m.key);

export function parseMuscles(text: string | null | undefined): MuscleKey[] {
  // Unknown keys are skipped, not an error: a newer version on another phone may have written them.
  return inOrder(new Set((text ?? '').split(',').map((k) => k.trim())));
}

/** The area someone meant by a typed name ("Lower back", "lower-back"), or undefined. */
export function muscleFromName(text: string): MuscleKey | undefined {
  const key = text.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return MUSCLES.find((m) => m.key === key)?.key;
}

export function formatMuscles(keys: Iterable<MuscleKey>): string {
  return inOrder(new Set(keys)).join(',');
}

export function musclesOf(ex: { main_muscles?: string; helper_muscles?: string }): MuscleLevels {
  const levels: MuscleLevels = {};
  for (const key of parseMuscles(ex.helper_muscles)) levels[key] = 'helper';
  for (const key of parseMuscles(ex.main_muscles)) levels[key] = 'main';
  return levels;
}

export const keysAt = (levels: MuscleLevels, level: MuscleLevel): MuscleKey[] =>
  MUSCLES.filter((m) => levels[m.key] === level).map((m) => m.key);

const unknownKeys = (text: string | undefined): string[] =>
  (text ?? '').split(',').map((k) => k.trim()).filter((k) => k !== '' && !MUSCLES.some((m) => m.key === k));

/** `stored`: the columns being replaced, so keys only a newer version knows are kept. */
export function toColumns(levels: MuscleLevels, stored: { main_muscles?: string; helper_muscles?: string } = {}): { main_muscles: string; helper_muscles: string } {
  return {
    main_muscles: [...keysAt(levels, 'main'), ...unknownKeys(stored.main_muscles)].join(','),
    helper_muscles: [...keysAt(levels, 'helper'), ...unknownKeys(stored.helper_muscles)].join(','),
  };
}

export function cycleLevel(level: MuscleLevel | undefined): MuscleLevel | undefined {
  if (level === undefined) return 'main';
  return level === 'main' ? 'helper' : undefined;
}

export function muscleName(key: MuscleKey): string {
  return MUSCLES.find((m) => m.key === key)!.name;
}

export function describeLevels(levels: MuscleLevels): string {
  const words = (level: MuscleLevel) => keysAt(levels, level).map((k) => muscleName(k).toLowerCase()).join(', ');
  const main = words('main');
  const helper = words('helper');
  const parts = [main && `Main: ${main}.`, helper && `Also helps: ${helper}.`].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'No muscles set.';
}

export function combineLevels(all: MuscleLevels[]): MuscleLevels {
  const out: MuscleLevels = {};
  for (const levels of all) {
    for (const key of [...keysAt(levels, 'main'), ...keysAt(levels, 'helper')]) {
      if (out[key] !== 'main') out[key] = levels[key];
    }
  }
  return out;
}
