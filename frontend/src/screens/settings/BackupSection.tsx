import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { useServices } from '../../services/container';
import { shareFile } from '../../services/export/share';
import { backupFileName, buildBackup, recordBackup } from '../../services/backup/backupFile';
import { applyRestore, parseBackup, undoRestore, type BackupSummary } from '../../services/backup/restore';
import type { BackupFile } from '../../services/backup/backupFile';
import { readBytes } from '../../lib/readBytes';
import { logger } from '../../lib/logger';

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const BUSY_WORKOUT = 'Finish or end the workout first.';
const readText = async (file: File) => new TextDecoder().decode(await readBytes(file));
const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

interface Props {
  // Injected for tests; a restore reloads the app so no screen keeps showing the data from before.
  reload?: () => void;
}

export default function BackupSection({ reload = () => window.location.reload() }: Props) {
  const { db, meta, clock, phoneOnly, session } = useServices();
  const [confirm, setConfirm] = useState<{ backup: BackupFile; summary: BackupSummary } | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  const loadUndo = useCallback(async () => {
    try {
      setCanUndo((await meta.get<unknown>('pre_restore_backup', null)) !== null);
    } catch (err) {
      logger.error('BackupSection.loadUndo', err);
    }
  }, [meta]);
  useEffect(() => {
    if (phoneOnly) void loadUndo();
  }, [phoneOnly, loadUndo]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Built but not shared: iOS refuses share() once the awaits have ended the tap, so a second tap shares it.
  const [pending, setPending] = useState<File | null>(null);

  async function share(file: File) {
    try {
      const outcome = await shareFile(file);
      setPending(null);
      // A cancelled share sheet saved nothing, so it must not count as a backup.
      if (outcome === 'cancelled') return;
      await recordBackup(meta, new Date(clock()));
      // A backup clears the undo copy, so the Undo button must go too.
      if (phoneOnly) await loadUndo();
      setStatus('Backed up.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setPending(file);
        setStatus('Backup ready. Tap Share file.');
        return;
      }
      throw err;
    }
  }

  async function run(fn: () => Promise<void>, where: string) {
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      await fn();
    } catch (err) {
      logger.error(where, err);
      setError(`Backup failed: ${message(err)}`);
    } finally {
      setBusy(false);
    }
  }

  const backUp = () => run(async () => {
    const now = new Date(clock());
    const backup = await buildBackup(db, meta, now, phoneOnly ? 'phone' : 'pc');
    await share(new File([JSON.stringify(backup)], backupFileName(now), { type: 'application/json' }));
  }, 'BackupSection.backUp');

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again still fires a change.
    e.target.value = '';
    if (!file) return;
    setStatus(null);
    setError(null);
    if (session.getState().mode !== 'idle') {
      setError(BUSY_WORKOUT);
      return;
    }
    try {
      const parsed = parseBackup(await readText(file));
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      setConfirm({ backup: parsed.backup, summary: parsed.summary });
    } catch (err) {
      logger.error('BackupSection.pickFile', err, { name: file.name, size: file.size });
      setError(`Restore failed: ${message(err)}`);
    }
  }

  async function replace() {
    if (!confirm) return;
    const { backup } = confirm;
    setConfirm(null);
    // Checked again here: a workout could have started (e.g. from another tab) while the dialog was open.
    if (session.getState().mode !== 'idle') {
      setError(BUSY_WORKOUT);
      return;
    }
    setBusy(true);
    try {
      await applyRestore(db, meta, backup, new Date(clock()));
      // Re-read now, not only after the reload: Undo must show even if the reload is slow or blocked.
      await loadUndo();
      reload();
    } catch (err) {
      logger.error('BackupSection.replace', err);
      setError(`Restore failed, nothing was changed: ${message(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    setBusy(true);
    setError(null);
    try {
      const undone = await undoRestore(db, meta);
      await loadUndo();
      if (undone) reload();
    } catch (err) {
      logger.error('BackupSection.undo', err);
      setError(`Undo failed, nothing was changed: ${message(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>Backup</h2>
      <div className="set-group">
        <button type="button" className="set-row set-row-btn" disabled={busy} onClick={() => void backUp()} aria-label="Back up">
          <span className="set-label">Back up</span>
          <span className="set-sub">Save it to iCloud Drive or Google Drive, not only on this phone.</span>
        </button>
        {pending && (
          <button type="button" className="set-row set-row-btn" disabled={busy} aria-label="Share file"
            onClick={() => void run(() => share(pending), 'BackupSection.sharePending')}>
            <span className="set-label">Share file</span>
            <span className="set-sub">The backup is ready: tap to save it</span>
          </button>
        )}
        {phoneOnly && (
          <label className="set-row set-row-btn">
            <span className="set-label">Restore from backup</span>
            <span className="set-sub">Replaces everything on this phone with a backup file</span>
            <input type="file" accept=".json,application/json" className="sr-only" aria-label="Restore from backup"
              disabled={busy} onChange={(e) => void pickFile(e)} />
          </label>
        )}
        {phoneOnly && canUndo && (
          <button type="button" className="set-row set-row-btn" disabled={busy} aria-label="Undo last restore" onClick={() => void undo()}>
            <span className="set-label">Undo last restore</span>
            <span className="set-sub">Puts back what was on this phone before your first restore</span>
          </button>
        )}
      </div>
      {confirm && (
        <div className="set-dialog-backdrop">
          <div className="set-dialog" role="dialog" aria-modal="true" aria-labelledby="restore-title">
            <p id="restore-title" className="set-dialog-title">
              {`Replace everything on this phone with the backup from ${dateText(confirm.summary.createdAt)}? (${confirm.summary.workouts} workouts, ${confirm.summary.days} days)`}
            </p>
            {/* Cancel first and focused: replacing is the choice that can't be taken back without Undo. */}
            <button type="button" className="set-primary" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className="set-danger" onClick={() => void replace()}>Replace</button>
          </div>
        </div>
      )}
      {status && <p className="set-note" role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
