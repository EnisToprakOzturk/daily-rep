import { useState } from 'react';
import { useServices } from '../../services/container';
import { buildExportViews } from '../../services/export/views';
import { buildWorkbook } from '../../services/export/excel';
import { shareFile } from '../../services/export/share';
import { todayLocal } from '../../lib/dates';
import { logger } from '../../lib/logger';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export default function ExportSection() {
  const { db, clock } = useServices();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportExcel() {
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      const blob = await buildWorkbook(await buildExportViews(db));
      const file = new File([blob], `daily-rep-${todayLocal(new Date(clock()))}.xlsx`, { type: XLSX_TYPE });
      const outcome = await shareFile(file);
      if (outcome === 'downloaded') setStatus('Excel file downloaded.');
    } catch (err) {
      logger.error('ExportSection.exportExcel', err);
      setError(`Export failed: ${message(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>Export</h2>
      <button type="button" disabled={busy} onClick={() => void exportExcel()}>Export Excel</button>
      {status && <p role="status">{status}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
