// Turns the Today activity editor's raw text into stored values. Errors are user-facing copy from the spec.
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const MAX_NOTE = 60;
const MAX_DISTANCE_M = 1_000_000;

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const fail = <T>(error: string): Parsed<T> => ({ ok: false, error });

export function parseNote(text: string): Parsed<string> {
  const trimmed = text.trim();
  return trimmed.length > MAX_NOTE ? fail(`Name is too long (max ${MAX_NOTE})`) : ok(trimmed);
}

export function parseDuration(h: string, m: string): Parsed<number | null> {
  const ht = h.trim();
  const mt = m.trim();
  if (ht === '' && mt === '') return ok(null);
  const isInt = (s: string) => s === '' || /^\d+$/.test(s);
  const hours = ht === '' ? 0 : Number(ht);
  const minutes = mt === '' ? 0 : Number(mt);
  if (!isInt(ht) || !isInt(mt) || hours > 23 || minutes > 59) return fail('Hours 0–23, minutes 0–59');
  const total = hours * 60 + minutes;
  return total === 0 ? fail('Duration must be more than 0') : ok(total);
}

export function parseDistance(text: string, unit: 'km' | 'm'): Parsed<{ distance_m: number; distance_unit: 'km' | 'm' } | null> {
  // WHY: iOS shows a comma on the decimal keypad in Turkish and most European locales.
  const t = text.trim().replace(',', '.');
  if (t === '') return ok(null);
  if (!/^\d+(\.\d+)?$/.test(t) || Number(t) <= 0) return fail('Distance must be more than 0');
  const decimals = t.includes('.') ? t.split('.')[1].length : 0;
  if (unit === 'km' && decimals > 2) return fail('Use up to 2 decimals for km');
  if (unit === 'm' && decimals > 0) return fail('Use whole meters');
  const meters = unit === 'km' ? Math.round(Number(t) * 1000) : Number(t);
  if (meters > MAX_DISTANCE_M) return fail('Distance is too large');
  return ok({ distance_m: meters, distance_unit: unit });
}
