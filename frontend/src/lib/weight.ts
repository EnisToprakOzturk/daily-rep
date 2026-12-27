export const WEIGHT_STEP_KG = 2.5;
// Well inside the server's NUMERIC(6,2); a fat-fingered 12500 would otherwise fail every sync push.
export const MAX_WEIGHT_KG = 1000;

export const isValidKg = (kg: number) => Number.isFinite(kg) && kg >= 0 && kg <= MAX_WEIGHT_KG;

// Two decimals is finer than any plate; rounding stops 12.3 + 2.5 showing as 14.799999.
const round2 = (n: number) => Math.round(n * 100) / 100;

export function formatKg(kg: number): string {
  return `${round2(kg)} kg`;
}

export function stepKg(kg: number, dir: 1 | -1): number {
  return Math.min(MAX_WEIGHT_KG, Math.max(0, round2(kg + WEIGHT_STEP_KG * dir)));
}

// null = blank = unweighted; 0 is a real value (a bodyweight set of a normally weighted move).
export function parseKg(input: string): number | null | 'invalid' {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  // The Turkish iOS decimal keypad types "," and has no ".".
  const n = Number(trimmed.replace(',', '.'));
  return isValidKg(n) ? round2(n) : 'invalid';
}

type HasWeight = { weight_kg?: number | null } | null | undefined;

/**
 * The weight a move has in a routine. The exercise decides whether it uses one at all, so a bodyweight move never shows
 * a weight. A row without its own (saved before routines had weights) uses the exercise's.
 */
export function effectiveWeight(exercise: HasWeight, item: HasWeight): number | null {
  const own = exercise?.weight_kg ?? null;
  return own === null ? null : (item?.weight_kg ?? own);
}

export function withWeight(text: string, kg: number | null): string {
  return kg === null ? text : `${text} @ ${formatKg(kg)}`;
}
