// A routine inside a link: LINK_BASE#r=<version>.<code>, where the code is compressed JSON.
// Browsers never send what follows "#" to the website, so the routine only reaches whoever has the link.
import { ValidationError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { keysAt } from '../../lib/muscles';
import { FORMAT } from '../export/aiExport';
import { parseDoc, type ImportItem, type ImportRoutine, type ParseResult } from '../import/parse';

// Always the public site: a friend can't reach the PC of someone who uses the PC setup.
export const LINK_BASE = 'https://enistoprakozturk.github.io/daily-rep/';

const VERSION = 1;
const LINK = /#r=(\d+)\.([A-Za-z0-9_-]*)/;
// Anyone can write a link, and a tiny one can unpack to gigabytes. A real routine is far below both limits.
const MAX_CODE = 20_000;
const MAX_JSON = 100_000;

const MAX_NAME = 100;
const MAX_MOVES = 100;

const NOT_FOUND = 'No Daily Rep routine found. Copy the whole message and try again.';
const INCOMPLETE = 'This link is incomplete. Ask for it again.';
const NEWER = 'This routine comes from a newer version of Daily Rep. Close and reopen the app, then try again.';
const TOO_LONG = 'This routine is too long.';
const TOO_OLD = "This browser is too old for shared routines. Update your phone's software.";

const WEIGHTED = 1;
const PER_SIDE = 2;

// By position, not by name: field names would make every link longer. Never reorder; a new layout needs a new VERSION.
const pack = (i: ImportItem) => [
  i.exercise, i.sets, i.reps ?? 0, i.seconds ?? 0, i.rest_seconds, i.superset ?? 0,
  (i.weighted ? WEIGHTED : 0) + (i.per_side ? PER_SIDE : 0),
  keysAt(i.muscles, 'main').join(','), keysAt(i.muscles, 'helper').join(','),
];

const isWeighted = (row: unknown[]) => (Number(row[6]) & WEIGHTED) !== 0;

function unpack(row: unknown[]) {
  const [exercise, sets, reps, seconds, rest_seconds, superset, flags, main, helper] = row;
  return {
    exercise, sets, reps: reps || null, seconds: seconds || null, rest_seconds, superset: superset || null,
    per_side: (Number(flags) & PER_SIDE) !== 0, main_muscles: main || null, helper_muscles: helper || null,
  };
}

/** The same checks as an AI plan, so a routine can never be sent that the other phone would refuse. */
function check(name: unknown, rows: unknown[][]): ParseResult {
  const result = parseDoc({ format: FORMAT, routines: [{ name, exercises: rows.map(unpack) }] });
  if (!result.ok) return result;
  const [routine] = result.doc.routines;
  if ([routine.name, ...routine.items.map((i) => i.exercise)].some((n) => n.length > MAX_NAME) || routine.items.length > MAX_MOVES) {
    return { ok: false, errors: [TOO_LONG] };
  }
  routine.items.forEach((item, n) => { item.weighted = isWeighted(rows[n]); });
  return { ok: true, doc: { ...result.doc, shared: true }, warnings: [] };
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, max = Infinity): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Failures reach the reader below; without this catch they would also be reported as unhandled.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = (stream.readable as ReadableStream<Uint8Array>).getReader();
  const out: number[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(out);
    if (out.length + value.length > max) {
      reader.cancel().catch(() => {});
      throw new Error(`more than ${max} bytes`);
    }
    for (const byte of value) out.push(byte);
  }
}

const toCode = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromCode = (code: string) =>
  Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// The editor allows more than an import does. Said in the owner's words, about their own move.
function refusal(i: ImportItem): string | null {
  if (!i.reps && !i.seconds) return `${i.exercise}: set the reps or seconds first`;
  if (i.sets > 20) return `${i.exercise}: at most 20 sets can be shared`;
  if ((i.reps ?? 0) > 999) return `${i.exercise}: at most 999 reps can be shared`;
  if ((i.seconds ?? 0) > 3600) return `${i.exercise}: at most 3600 seconds can be shared`;
  if (i.rest_seconds > 900) return `${i.exercise}: at most 900 s rest can be shared`;
  return null;
}

export async function encodeRoutine(routine: ImportRoutine): Promise<string> {
  if (routine.items.length === 0) throw new ValidationError('Add a move before sharing');
  if (typeof CompressionStream === 'undefined') throw new ValidationError(TOO_OLD);
  const problem = routine.items.map(refusal).find((r) => r !== null);
  if (problem) throw new ValidationError(problem);
  const rows = routine.items.map(pack);
  const checked = check(routine.name, rows);
  if (!checked.ok) throw new ValidationError(checked.errors[0]);
  // "deflate" and not "deflate-raw": it ends with a checksum, which is how a damaged link is noticed.
  const code = toCode(await pipe(new TextEncoder().encode(JSON.stringify([routine.name, rows])), new CompressionStream('deflate')));
  if (code.length > MAX_CODE) throw new ValidationError(TOO_LONG);
  return `${LINK_BASE}#r=${VERSION}.${code}`;
}

export const hasRoutine = (text: string) => LINK.test(text);

/** Reads the routine from a link, or from a whole message with a link in it. */
export async function decodeRoutine(text: string): Promise<ParseResult> {
  const fail = (error: string): ParseResult => ({ ok: false, errors: [error] });
  const found = LINK.exec(text);
  if (!found) return fail(NOT_FOUND);
  const [, version, code] = found;
  if (Number(version) > VERSION) return fail(NEWER);
  if (typeof DecompressionStream === 'undefined') return fail(TOO_OLD);
  try {
    if (code.length > MAX_CODE) throw new Error(`code of ${code.length} characters`);
    const json = new TextDecoder().decode(await pipe(fromCode(code), new DecompressionStream('deflate'), MAX_JSON));
    const data: unknown = JSON.parse(json);
    if (!Array.isArray(data) || !Array.isArray(data[1]) || !data[1].every(Array.isArray)) throw new Error('unexpected layout');
    return check(data[0], data[1] as unknown[][]);
  } catch (err) {
    logger.error('decodeRoutine', err, { length: code.length });
    return fail(INCOMPLETE);
  }
}
