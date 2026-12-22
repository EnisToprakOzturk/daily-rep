import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';

const { shareFile } = vi.hoisted(() => ({ shareFile: vi.fn() }));
vi.mock('../../services/export/share', () => ({ shareFile }));

import BackupSection from './BackupSection';
import { buildBackup } from '../../services/backup/backupFile';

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

describe('BackupSection restore (phone-only)', () => {
  const T = '2026-12-20T10:00:00.000Z';

  async function backupText(note: string) {
    const src = createAppServices(makeTestDb(), () => NOW, { phoneOnly: true });
    await src.db.daily_logs.put({ id: 'd1', date: '2026-12-20', sleep_minutes: 420, note, updated_at: T, deleted_at: null, _dirty: 0 } as never);
    await src.db.workout_sessions.put({ id: 'w1', started_at: T, ended_at: T, paused_seconds: 0, updated_at: T, deleted_at: null, _dirty: 0 } as never);
    return JSON.stringify(await buildBackup(src.db, src.meta, new Date(NOW), 'phone'));
  }

  async function renderPhone(seedNote = 'mine') {
    const services = createAppServices(makeTestDb(), () => NOW, { phoneOnly: true });
    await services.db.daily_logs.put({ id: 'd1', date: '2026-12-20', sleep_minutes: 300, note: seedNote, updated_at: T, deleted_at: null, _dirty: 0 } as never);
    const reload = vi.fn();
    render(<ServicesProvider services={services}><BackupSection reload={reload} /></ServicesProvider>);
    return { services, reload };
  }
  const note = async (s: ReturnType<typeof createAppServices>) => (await s.db.daily_logs.get('d1'))?.note;
  const pick = async (text: string) => {
    const input = await screen.findByLabelText('Restore from backup');
    await userEvent.setup().upload(input, new File([text], 'daily-rep-backup-2026-12-22.json', { type: 'application/json' }));
  };

  it('PC build shows no Restore', () => {
    renderSection();
    expect(screen.queryByLabelText('Restore from backup')).toBeNull();
  });

  it('picking a valid file asks to confirm, with counts, then restores and reloads', async () => {
    const { services, reload } = await renderPhone();
    await pick(await backupText('from backup'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Replace everything on this phone with the backup from .+\? \(1 workouts, 1 days\)/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Replace' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(await note(services)).toBe('from backup');
  });

  it('Cancel changes nothing', async () => {
    const { services, reload } = await renderPhone();
    await pick(await backupText('from backup'));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await note(services)).toBe('mine');
    expect(reload).not.toHaveBeenCalled();
  });

  it('a bad file shows the error, nothing changes', async () => {
    const { services } = await renderPhone();
    await pick('not a backup');
    expect(await screen.findByRole('alert')).toHaveTextContent("That isn't a Daily Rep backup file.");
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await note(services)).toBe('mine');
  });

  it('an active workout blocks restore', async () => {
    const { services } = await renderPhone();
    await services.session.getState().startQuick();
    await pick(await backupText('from backup'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish or end the workout first.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Undo last restore appears after a restore and undoes it', async () => {
    const { services, reload } = await renderPhone();
    expect(screen.queryByRole('button', { name: 'Undo last restore' })).toBeNull();
    await pick(await backupText('from backup'));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Replace' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Undo last restore' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(await note(services)).toBe('mine');
  });
  it('Undo last restore disappears after a Back up (the backup clears the undo copy)', async () => {
    shareFile.mockResolvedValue('shared');
    const { reload } = await renderPhone();
    await pick(await backupText('from backup'));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Replace' }));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Undo last restore' })).toBeInTheDocument();
    expect(screen.getByText('Puts back what was on this phone before your first restore')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back up' }));
    await screen.findByText('Backed up.');
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Undo last restore' })).toBeNull());
  });

  it('a workout started while the dialog is open blocks Replace', async () => {
    const { services, reload } = await renderPhone();
    await pick(await backupText('from backup'));
    await screen.findByRole('dialog');
    await services.session.getState().startQuick();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Replace' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish or end the workout first.');
    expect(reload).not.toHaveBeenCalled();
    expect(await note(services)).toBe('mine');
  });
});
