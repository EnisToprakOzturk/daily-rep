import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './theme.css';
import App from './App';
import { ServicesProvider, createAppServices } from './services/container';
import { logger } from './lib/logger';
import { startForegroundSync } from './services/foregroundSync';
import { trackViewportGap } from './lib/viewportGap';
import { expirePreRestore } from './services/backup/restore';

async function boot(): Promise<void> {
  trackViewportGap();
  const services = createAppServices();

  try {
    // WHY: without persistent storage iOS may evict IndexedDB after inactivity, losing all workout history.
    const persisted = await navigator.storage?.persist?.();
    logger.debug('boot', 'storage persist requested', { persisted });
    await services.habits.ensureWorkoutHabit();
    await services.habits.ensureActivityHabit();
    await services.session.getState().resume();
  } catch (err) {
    // WHY: a boot failure must not leave a blank screen; the app still renders and logs the cause.
    logger.error('boot', err);
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ServicesProvider services={services}>
        {/* BASE_URL is '/daily-rep/' in the github.io build; routes stay '/settings' etc. */}
        <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <App />
        </BrowserRouter>
      </ServicesProvider>
    </StrictMode>,
  );

  // Non-blocking and separate from the boot try: a failure here only keeps the undo copy longer.
  expirePreRestore(services.meta, new Date(services.clock())).catch((err: unknown) => logger.error('boot.expirePreRestore', err));

  // Non-blocking: the app must be usable instantly offline; the toast reports the outcome.
  services.sync?.syncNow().catch((err: unknown) => logger.error('boot.sync', err));
  if (services.sync) startForegroundSync({ sync: services.sync, clock: services.clock });
}

void boot();
