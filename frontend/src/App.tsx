import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import TodayScreen from './screens/today/TodayScreen';
import RoutinesScreen from './screens/routines/RoutinesScreen';
import HistoryScreen from './screens/history/HistoryScreen';
import ExercisesScreen from './screens/exercises/ExercisesScreen';
import SettingsScreen from './screens/settings/SettingsScreen';
import SessionScreen from './screens/session/SessionScreen';
import SyncToast from './components/SyncToast';
import TabIcon from './components/TabIcon';
import { useServices } from './services/container';
import ImportScreen from './screens/import/ImportScreen';
import LinkPage from './screens/share/LinkPage';
import { hasRoutine } from './services/share/routineLink';
import ProgressScreen from './screens/progress/ProgressScreen';
import InstallGate from './components/InstallGate';
import ExerciseProgress from './screens/progress/ExerciseProgress';

const TABS = [
  { to: '/', label: 'Today', end: true, icon: 'today' },
  { to: '/history', label: 'History', end: false, icon: 'history' },
  { to: '/progress', label: 'Progress', end: false, icon: 'progress' },
  // WHY: Exercises lives under Routines (a button there), so four tabs get room for bigger targets.
  { to: '/routines', label: 'Routines', end: false, icon: 'routines', alsoActive: '/exercises' },
] as const;

export default function App() {
  const { pathname, hash } = useLocation();
  const { sync } = useServices();
  // WHY: the session screen is full-screen and glanceable mid-workout; tabs would invite mis-taps.
  const showTabs = !pathname.startsWith('/session');

  // Before the install page: a friend without the app should see the routine first.
  if (hasRoutine(hash)) return <div className="app"><main className="app-main"><LinkPage /></main></div>;

  return (
    <div className="app">
      {/* Phone-only build in a browser tab: install first (InstallGate passes through everywhere else). */}
      <InstallGate>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<TodayScreen />} />
          <Route path="/routines" element={<RoutinesScreen />} />
          <Route path="/history" element={<HistoryScreen />} />
          <Route path="/progress" element={<ProgressScreen />} />
          <Route path="/progress/:exerciseId" element={<ExerciseProgress />} />
          <Route path="/exercises" element={<ExercisesScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/import" element={<ImportScreen />} />
          <Route path="/session" element={<SessionScreen />} />
        </Routes>
      </main>
      {showTabs && (
        <nav className="tab-bar" aria-label="Primary">
          <div className="tab-pill">
            {TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end}
                className={({ isActive }) => (isActive || ('alsoActive' in t && pathname.startsWith(t.alsoActive)) ? 'tab active' : 'tab')}>
                <TabIcon name={t.icon} />
                <span>{t.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
      </InstallGate>
      <SyncToast sync={sync} />
    </div>
  );
}
