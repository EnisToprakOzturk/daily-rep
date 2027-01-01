import { format } from 'node:util';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { logger } from './logger';
import { SyncError } from './errors';

describe('logger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prefixes debug lines with [DEBUG], ISO timestamp and function name', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logger.debug('saveSet', 'saved', { reps: 10 });
    expect(format(...spy.mock.calls[0])).toMatch(/^\[DEBUG\] \d{4}-\d{2}-\d{2}T.*Z saveSet: saved \{ reps: 10 \}$/);
  });

  it('logs errors with stack', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logger.error('sync', new SyncError('down', 500));
    expect(spy.mock.calls[0].join(' ')).toContain('SyncError');
    expect(spy.mock.calls[0].join(' ')).toMatch(/at /);
  });

  it('keeps name and message when the stack has only frames (Safari)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new SyncError('server down', 503);
    err.stack = 'syncNow@https://app/assets/index.js:1:200\nrun@https://app/assets/index.js:1:90';
    logger.error('sync', err);
    const line = spy.mock.calls[0][0] as string;
    expect(line).toContain('sync: SyncError: server down\nsyncNow@https://app/assets/index.js:1:200');
  });

  it('does not repeat name and message when the stack already starts with them (V8)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logger.error('sync', new SyncError('down', 500));
    const line = spy.mock.calls[0][0] as string;
    expect(line.match(/SyncError: down/g)).toHaveLength(1);
  });

  // Error text can hold outside text, such as a name from an imported file. The console reads codes like %s
  // in its first argument, so the text must never be that argument when a context follows.
  it.each(['%s', '%o', '%d', '%c', '100%%'])('keeps %j in a message as plain text and the context whole', (code) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const debug = vi.spyOn(console, 'log').mockImplementation(() => {});
    logger.error('import', `bad name ${code}`, { id: 5 });
    logger.debug('import', `bad name ${code}`, { id: 5 });
    expect(format(...error.mock.calls[0])).toContain(`import: bad name ${code} { id: 5 }`);
    expect(format(...debug.mock.calls[0])).toContain(`import: bad name ${code} { id: 5 }`);
  });
});
