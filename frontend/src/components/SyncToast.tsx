import { useEffect, useState } from 'react';
import type { SyncService, SyncStatus } from '../services/sync/types';
import './SyncToast.css';

const VISIBLE_MS = 3000;

function text(s: SyncStatus): string | null {
  switch (s.state) {
    case 'ok': return 'Synced ✓';
    case 'offline': return 'Offline, will sync later';
    case 'error': return `Sync failed: ${s.message ?? 'unknown error'}`;
    // 'syncing' is silent: a toast on every background sync attempt would be noise mid-workout.
    case 'syncing': return null;
  }
}

export default function SyncToast({ sync }: { sync: SyncService | null }) {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!sync) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = sync.onStatus((s) => {
      const next = text(s);
      if (next === null) return;
      clearTimeout(timer);
      setMessage(next);
      timer = setTimeout(() => setMessage(null), VISIBLE_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [sync]);

  if (!message) return null;
  return <div className="sync-toast" role="status">{message}</div>;
}
