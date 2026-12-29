import { createContext, useContext, type ReactNode } from 'react';
import { createDb, type DailyRepDB } from '../db/database';
import { createExerciseRepo } from '../db/repos/exerciseRepo';
import { createRoutineRepo } from '../db/repos/routineRepo';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createDailyLogRepo } from '../db/repos/dailyLogRepo';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createMetaRepo } from '../db/repos/metaRepo';
import { createSessionStore } from './sessionStore';
import { createActivityService, type ActivityService } from './activity';
import { createWorkoutService, type WorkoutService } from './workouts';
import { systemClock, type Clock } from './timer';
import type { SyncService } from './sync/types';
import { createApiClient, type FetchFn } from './sync/apiClient';
import { createSyncService } from './sync/syncService';
import { logger } from '../lib/logger';
import { createWebBeeper, type Beeper } from './beeper';
import { createProgressService, type ProgressService } from './progress/progressService';
import { createImporter, type Importer } from './import/plan';
import { createStarterService, type StarterService } from './starters/starterService';
import { createSyncFirst } from './starters/syncFirst';
import { PHONE_ONLY } from '../lib/mode';

export interface AppServices {
  db: DailyRepDB;
  exercises: ReturnType<typeof createExerciseRepo>;
  routines: ReturnType<typeof createRoutineRepo>;
  habits: ReturnType<typeof createHabitRepo>;
  activity: ActivityService;
  dailyLogs: ReturnType<typeof createDailyLogRepo>;
  sessions: ReturnType<typeof createSessionRepo>;
  workouts: WorkoutService;
  meta: ReturnType<typeof createMetaRepo>;
  session: ReturnType<typeof createSessionStore>;
  sync: SyncService | null;
  // True in the github.io build: no PC, so no sync, and backup/restore are the safety net.
  phoneOnly: boolean;
  clock: Clock;
  beeper: Beeper;
  importer: Importer;
  progress: ProgressService;
  starters: StarterService;
}

export class MissingServicesError extends Error {
  constructor() {
    super('useServices() called outside <ServicesProvider>');
    this.name = 'MissingServicesError';
  }
}

export interface AppServicesOptions {
  apiBaseUrl?: string;
  fetchFn?: FetchFn;
  beeper?: Beeper;
  progress?: ProgressService;
  phoneOnly?: boolean;
}

export function createAppServices(
  db: DailyRepDB = createDb(),
  clock: Clock = systemClock,
  options: AppServicesOptions = {},
): AppServices {
  const exercises = createExerciseRepo(db);
  const routines = createRoutineRepo(db);
  const habits = createHabitRepo(db);
  const activity = createActivityService({ db, habits });
  const dailyLogs = createDailyLogRepo(db);
  const sessions = createSessionRepo(db);
  const meta = createMetaRepo(db);
  // Late-bound: the store is built before the sync service, but its onSaved fires only after a save.
  let sync: SyncService | null = null;
  const session = createSessionStore({
    sessions, routines, exercises, habits, meta, clock,
    // WHY: pushing right after a save gets the workout off the phone as soon as Wi-Fi allows.
    // Failures are already reported via onStatus; the data stays dirty and retries next time.
    onSaved: () => {
      sync?.syncNow().catch((err: unknown) => logger.error('session.onSaved.sync', err));
    },
  });
  const workouts = createWorkoutService({
    db, habits, sessions,
    clock,
    openSessionId: () => session.getState().sessionId,
    onChanged: () => {
      sync?.syncNow().catch((err: unknown) => logger.error('workouts.onChanged.sync', err));
    },
  });
  const phoneOnly = options.phoneOnly ?? PHONE_ONLY;
  if (!phoneOnly) {
    const api = createApiClient(options.apiBaseUrl, options.fetchFn, undefined, () => meta.get<string | null>('sync_token', null));
    sync = createSyncService({ db, api, meta, clock });
  }
  const beeper = options.beeper ?? createWebBeeper();
  const importer = createImporter(db, clock);
  const progress = options.progress ?? createProgressService(db);
  const starters = createStarterService({
    db, meta, clock, phoneOnly, syncFirst: sync ? createSyncFirst(sync.syncNow) : undefined,
  });
  return { db, exercises, routines, habits, activity, dailyLogs, sessions, workouts, meta, session, sync, phoneOnly, clock, beeper, importer, progress, starters };
}

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useServices(): AppServices {
  const s = useContext(ServicesContext);
  if (!s) throw new MissingServicesError();
  return s;
}
