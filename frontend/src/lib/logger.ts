const stamp = (): string => new Date().toISOString();

export const logger = {
  debug(fn: string, msg: string, ctx?: Record<string, unknown>): void {
    const line = `[DEBUG] ${stamp()} ${fn}: ${msg}`;
    if (ctx === undefined) console.log(line);
    else console.log(line, ctx);
  },

  error(fn: string, err: unknown, ctx?: Record<string, unknown>): void {
    // WHY: non-Error throwables have no stack; String() keeps the log useful instead of "[object Object]".
    const detail = err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : String(err);
    const line = `[ERROR] ${stamp()} ${fn}: ${detail}`;
    if (ctx === undefined) console.error(line);
    else console.error(line, ctx);
  },
};
