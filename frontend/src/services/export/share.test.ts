import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { shareFile } from './share';

const file = () => new File(['x'], 'daily-rep.xlsx', { type: 'application/octet-stream' });

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('shareFile', () => {
  it('shares when files are supported', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const f = file();
    expect(await shareFile(f, { share, canShare: () => true })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ files: [f] });
  });

  it('downloads when sharing files is not supported', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    expect(await shareFile(file(), { share: undefined as never, canShare: undefined as never })).toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });

  it('returns cancelled when the user closes the share sheet', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancel', 'AbortError'));
    expect(await shareFile(file(), { share, canShare: () => true })).toBe('cancelled');
  });

  it('rethrows other share errors', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('nope', 'NotAllowedError'));
    await expect(shareFile(file(), { share, canShare: () => true })).rejects.toThrow('nope');
  });
});
