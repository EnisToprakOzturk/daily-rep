import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './theme.css';
import App from './App';
import { ServicesProvider, createAppServices } from './services/container';
import { logger } from './lib/logger';
import { startForegroundSync } from './services/foregroundSync';
import { trackViewportGap } from './lib/viewportGap';
import { seedAfterSync } from './services/starters/seedAfterSync';
import { fillWeights } from './db/repos/routineWeights';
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

  if (services.phoneOnly) {
    try {
      // With a PC the sync does this, after it has brought the PC's newer weights.
      await fillWeights(services.db);
    } catch (err) {
      logger.error('boot.fillWeights', err);
    }
    try {
      // Before the first render, so a new phone never shows an empty list. Its own try: a failure must not stop the app opening.
      await services.starters.seedIfNew();
    } catch (err) {
      logger.error('boot.seedStarters', err);
    }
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

  // Registered before the boot sync, or its result could be missed.
  if (services.sync) seedAfterSync({ sync: services.sync, starters: services.starters });
  // Non-blocking: the app must be usable instantly offline; the toast reports the outcome.
  services.sync?.syncNow().catch((err: unknown) => logger.error('boot.sync', err));
  if (services.sync) startForegroundSync({ sync: services.sync, clock: services.clock });
}

void boot();
