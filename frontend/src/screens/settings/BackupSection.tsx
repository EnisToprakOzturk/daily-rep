import { useState } from 'react';
import { useServices } from '../../services/container';
import { shareFile } from '../../services/export/share';
import { backupFileName, buildBackup, recordBackup } from '../../services/backup/backupFile';
import { logger } from '../../lib/logger';

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function BackupSection() {
  const { db, meta, clock } = useServices();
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
    // TODO(Task 3): 'phone' in the phone-only build.
    const backup = await buildBackup(db, meta, now, 'pc');
    await share(new File([JSON.stringify(backup)], backupFileName(now), { type: 'application/json' }));
  }, 'BackupSection.backUp');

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
      </div>
      {status && <p className="set-note" role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
