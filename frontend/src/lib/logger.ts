const stamp = (): string => new Date().toISOString();

// V8 stacks start with "Name: message", but Safari's (the iPhone target) hold only frames,
// so the headline is added whenever the stack does not already carry it.
function describe(err: Error): string {
  const headline = `${err.name}: ${err.message}`;
  if (!err.stack) return headline;
  return err.stack.startsWith(headline) ? err.stack : `${headline}\n${err.stack}`;
}

// WHY '%s' below: with more than one argument the console reads the first as a template, and the line can hold
// outside text. A fixed template prints that text as it is.
export const logger = {
  debug(fn: string, msg: string, ctx?: Record<string, unknown>): void {
    const line = `[DEBUG] ${stamp()} ${fn}: ${msg}`;
    if (ctx === undefined) console.log(line);
    else console.log('%s', line, ctx);
  },

  error(fn: string, err: unknown, ctx?: Record<string, unknown>): void {
    // WHY: non-Error throwables have no stack; String() keeps the log useful instead of "[object Object]".
    const detail = err instanceof Error ? describe(err) : String(err);
    const line = `[ERROR] ${stamp()} ${fn}: ${detail}`;
    if (ctx === undefined) console.error(line);
    else console.error('%s', line, ctx);
  },
};
