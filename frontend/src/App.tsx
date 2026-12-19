import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import TodayScreen from './screens/today/TodayScreen';
import RoutinesScreen from './screens/routines/RoutinesScreen';
import HistoryScreen from './screens/history/HistoryScreen';
import ExercisesScreen from './screens/exercises/ExercisesScreen';
import SettingsScreen from './screens/settings/SettingsScreen';
import SessionScreen from './screens/session/SessionScreen';
import SyncToast from './components/SyncToast';
import { useServices } from './services/container';
import ImportScreen from './screens/import/ImportScreen';
import ProgressScreen from './screens/progress/ProgressScreen';
import ExerciseProgress from './screens/progress/ExerciseProgress';

const TABS = [
  { to: '/', label: 'Today', end: true },
  { to: '/history', label: 'History', end: false },
  { to: '/progress', label: 'Progress', end: false },
  { to: '/routines', label: 'Routines', end: false },
  { to: '/exercises', label: 'Exercises', end: false },
] as const;

export default function App() {
  const { pathname } = useLocation();
  const { sync } = useServices();
  // WHY: the session screen is full-screen and glanceable mid-workout; tabs would invite mis-taps.
  const showTabs = !pathname.startsWith('/session');

  return (
    <div className="app">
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
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
              {t.label}
            </NavLink>
          ))}
        </nav>
      )}
      <SyncToast sync={sync} />
    </div>
  );
}
