import type { ReactElement } from 'react';

export type TabIconName = 'today' | 'history' | 'progress' | 'routines' | 'exercises';

const PATHS: Record<TabIconName, ReactElement> = {
  today: <path d="M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  history: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /></>,
  progress: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  routines: <><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></>,
  exercises: <path d="M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12" />,
};

// Decorative: the tab's label is its accessible name, so the icon is hidden from screen readers.
export default function TabIcon({ name }: { name: TabIconName }) {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}
