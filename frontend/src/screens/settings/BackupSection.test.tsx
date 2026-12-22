import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';

const { shareFile } = vi.hoisted(() => ({ shareFile: vi.fn() }));
vi.mock('../../services/export/share', () => ({ shareFile }));

import BackupSection from './BackupSection';

const NOW = new Date(2026, 11, 22, 21, 0, 0).getTime();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  shareFile.mockReset();
});
afterEach(() => vi.restoreAllMocks());

function renderSection() {
  const services = createAppServices(makeTestDb(), () => NOW);
  render(<ServicesProvider services={services}><BackupSection /></ServicesProvider>);
  return services;
}
const lastBackup = (s: ReturnType<typeof createAppServices>) => s.meta.get<string | null>('last_backup_at', null);

describe('BackupSection', () => {
  it('shares a .json named daily-rep-backup-<date>.json and records the backup', async () => {
    shareFile.mockResolvedValue('shared');
    const services = renderSection();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back up' }));
    await vi.waitFor(() => expect(shareFile).toHaveBeenCalled());
    const file = shareFile.mock.calls[0][0] as File;
    expect(file.name).toBe('daily-rep-backup-2026-12-22.json');
    expect(file.type).toBe('application/json');
    await vi.waitFor(async () => expect(await lastBackup(services)).toBe(new Date(NOW).toISOString()));
    expect(await screen.findByText('Backed up.')).toBeInTheDocument();
  });

  it('a cancelled share records nothing', async () => {
    shareFile.mockResolvedValue('cancelled');
    const services = renderSection();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back up' }));
    await vi.waitFor(() => expect(shareFile).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(await lastBackup(services)).toBeNull();
    expect(screen.queryByText('Backed up.')).not.toBeInTheDocument();
  });

  it('NotAllowedError offers Share file, and tapping it shares the same file and records the backup', async () => {
    shareFile
      .mockRejectedValueOnce(new DOMException('needs a tap', 'NotAllowedError'))
      .mockResolvedValueOnce('shared');
    const services = renderSection();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Back up' }));
    await user.click(await screen.findByRole('button', { name: 'Share file' }));
    await vi.waitFor(() => expect(shareFile).toHaveBeenCalledTimes(2));
    expect(shareFile.mock.calls[1][0]).toBe(shareFile.mock.calls[0][0]);
    await vi.waitFor(async () => expect(await lastBackup(services)).not.toBeNull());
  });

  it('shows the hint to save it to iCloud Drive or Google Drive', () => {
    renderSection();
    expect(screen.getByText('Save it to iCloud Drive or Google Drive, not only on this phone.')).toBeInTheDocument();
  });

  it('a failure is shown, never thrown', async () => {
    shareFile.mockRejectedValue(new Error('disk full'));
    renderSection();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Backup failed: disk full');
  });
});
