import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import TodayScreen from './screens/today/TodayScreen';
import RoutinesScreen from './screens/routines/RoutinesScreen';
import HistoryScreen from './screens/history/HistoryScreen';
import ExercisesScreen from './screens/exercises/ExercisesScreen';
import SettingsScreen from './screens/settings/SettingsScreen';
import SessionScreen from './screens/session/SessionScreen';

const TABS = [
  { to: '/', label: 'Today', end: true },
  { to: '/routines', label: 'Routines', end: false },
  { to: '/history', label: 'History', end: false },
  { to: '/exercises', label: 'Exercises', end: false },
] as const;

export default function App() {
  const { pathname } = useLocation();
  // WHY: the session screen is full-screen and glanceable mid-workout; tabs would invite mis-taps.
  const showTabs = !pathname.startsWith('/session');

  return (
    <div className="app">
      <main className="app-main">
        <Routes>
          <Route path="/" element={<TodayScreen />} />
          <Route path="/routines" element={<RoutinesScreen />} />
          <Route path="/history" element={<HistoryScreen />} />
          <Route path="/exercises" element={<ExercisesScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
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
    </div>
  );
}
