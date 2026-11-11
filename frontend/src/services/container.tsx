import { createContext, useContext, type ReactNode } from 'react';
import { createDb, type DailyRepDB } from '../db/database';
import { createExerciseRepo } from '../db/repos/exerciseRepo';
import { createRoutineRepo } from '../db/repos/routineRepo';
import { createHabitRepo } from '../db/repos/habitRepo';
import { createDailyLogRepo } from '../db/repos/dailyLogRepo';
import { createSessionRepo } from '../db/repos/sessionRepo';
import { createMetaRepo } from '../db/repos/metaRepo';
import { createSessionStore } from './sessionStore';
import { systemClock, type Clock } from './timer';
import type { SyncService } from './sync/types';

export interface AppServices {
  db: DailyRepDB;
  exercises: ReturnType<typeof createExerciseRepo>;
  routines: ReturnType<typeof createRoutineRepo>;
  habits: ReturnType<typeof createHabitRepo>;
  dailyLogs: ReturnType<typeof createDailyLogRepo>;
  sessions: ReturnType<typeof createSessionRepo>;
  meta: ReturnType<typeof createMetaRepo>;
  session: ReturnType<typeof createSessionStore>;
  sync: SyncService | null;
  clock: Clock;
}

export class MissingServicesError extends Error {
  constructor() {
    super('useServices() called outside <ServicesProvider>');
    this.name = 'MissingServicesError';
  }
}

export function createAppServices(db: DailyRepDB = createDb(), clock: Clock = systemClock): AppServices {
  const exercises = createExerciseRepo(db);
  const routines = createRoutineRepo(db);
  const habits = createHabitRepo(db);
  const dailyLogs = createDailyLogRepo(db);
  const sessions = createSessionRepo(db);
  const meta = createMetaRepo(db);
  const session = createSessionStore({ sessions, routines, exercises, habits, meta, clock });
  // WHY: sync is wired in a later task; null keeps consumers honest about offline-only mode.
  return { db, exercises, routines, habits, dailyLogs, sessions, meta, session, sync: null, clock };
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
