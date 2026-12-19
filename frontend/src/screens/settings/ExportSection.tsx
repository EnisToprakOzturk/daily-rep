import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/container';
import { buildExportViews } from '../../services/export/views';
import { buildWorkbook } from '../../services/export/excel';
import { shareFile } from '../../services/export/share';
import { buildClaudeExport } from '../../services/export/claudeJson';
import { todayLocal } from '../../lib/dates';
import { logger } from '../../lib/logger';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const COPY_FAILED = "Couldn't copy. Use Share JSON file instead.";
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function ExportSection() {
  const { db, clock } = useServices();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A file built but not yet shared because iOS refused share() after the awaits (it needs a fresh tap).
  const [pending, setPending] = useState<File | null>(null);

  async function share(file: File, kind: string) {
    try {
      const outcome = await shareFile(file);
      setPending(null);
      if (outcome === 'downloaded') setStatus(`${kind} file downloaded.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setPending(file);
        setStatus('File ready. Tap Share file.');
        return;
      }
      throw err;
    }
  }

  async function exportExcel() {
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      const blob = await buildWorkbook(await buildExportViews(db));
      const file = new File([blob], `daily-rep-${todayLocal(new Date(clock()))}.xlsx`, { type: XLSX_TYPE });
      await share(file, 'Excel');
    } catch (err) {
      logger.error('ExportSection.exportExcel', err);
      setError(`Export failed: ${message(err)}`);
    } finally {
      setBusy(false);
    }
  }

  const phoneZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const claudeJson = async () => JSON.stringify(await buildClaudeExport(db, new Date(clock()), phoneZone()), null, 2);

  async function copyForClaude() {
    setStatus(null);
    setError(null);
    try {
      const text = claudeJson();
      // WHY: Safari only allows clipboard writes during the tap. Reading the data takes an await, which
      // ends the tap, so where ClipboardItem exists it is handed the pending text instead of waiting first.
      if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function') {
        const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      setStatus('Copied. Paste it into a Claude chat.');
    } catch (err) {
      logger.error('ExportSection.copyForClaude', err);
      setError(COPY_FAILED);
    }
  }

  async function shareJson() {
    setStatus(null);
    setError(null);
    try {
      const file = new File([await claudeJson()], `daily-rep-${todayLocal(new Date(clock()))}.json`, { type: 'application/json' });
      await share(file, 'JSON');
    } catch (err) {
      logger.error('ExportSection.shareJson', err);
      setError(`Export failed: ${message(err)}`);
    }
  }

  return (
    <section>
      <h2>Export &amp; import</h2>
      <button type="button" disabled={busy} onClick={() => void exportExcel()}>Export Excel</button>
      <button type="button" onClick={() => void copyForClaude()}>Copy for Claude</button>
      <button type="button" onClick={() => void shareJson()}>Share JSON file</button>
      {pending && (
        <button type="button" onClick={() => {
          setStatus(null);
          share(pending, 'Export').catch((err: unknown) => {
            logger.error('ExportSection.sharePending', err);
            setError(`Export failed: ${message(err)}`);
          });
        }}>Share file</button>
      )}
      <Link to="/import" className="button-link">Import routines</Link>
      {status && <p role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
