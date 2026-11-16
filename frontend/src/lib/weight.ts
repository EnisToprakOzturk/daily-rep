export const WEIGHT_STEP_KG = 2.5;

// Two decimals is finer than any plate; rounding stops 12.3 + 2.5 showing as 14.799999.
const round2 = (n: number) => Math.round(n * 100) / 100;

export function formatKg(kg: number): string {
  return `${round2(kg)} kg`;
}

export function stepKg(kg: number, dir: 1 | -1): number {
  return Math.max(0, round2(kg + WEIGHT_STEP_KG * dir));
}

// null = blank = unweighted; 0 is a real value (a bodyweight set of a normally weighted move).
export function parseKg(input: string): number | null | 'invalid' {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? round2(n) : 'invalid';
}

export function withWeight(text: string, kg: number | null): string {
  return kg === null ? text : `${text} @ ${formatKg(kg)}`;
}
