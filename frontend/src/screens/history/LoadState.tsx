import type { ReactNode } from 'react';
import type { HistoryData, HistoryState } from './useHistoryData';

// Shared loading/error shell so every view reports failures the same way.
export default function LoadState({ state, children }: { state: HistoryState; children: (data: HistoryData) => ReactNode }) {
  if (state.status === 'loading') return <p className="muted">Loading…</p>;
  if (state.status === 'error') return <p role="alert" className="history-error">Could not load history. Try again.</p>;
  return <>{children(state.data)}</>;
}
