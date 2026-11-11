import { describe, it, expect, vi, afterEach } from 'vitest';
import { logger } from './logger';
import { SyncError } from './errors';

describe('logger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prefixes debug lines with [DEBUG], ISO timestamp and function name', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logger.debug('saveSet', 'saved', { reps: 10 });
    expect(spy.mock.calls[0][0]).toMatch(/^\[DEBUG\] \d{4}-\d{2}-\d{2}T.*Z saveSet: saved$/);
    expect(spy.mock.calls[0][1]).toEqual({ reps: 10 });
  });

  it('logs errors with stack', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logger.error('sync', new SyncError('down', 500));
    expect(spy.mock.calls[0].join(' ')).toContain('SyncError');
    expect(spy.mock.calls[0].join(' ')).toMatch(/at /);
  });
});
