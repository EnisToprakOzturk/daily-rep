import { useEffect, useState } from 'react';
import TrophyIcon from '../../components/TrophyIcon';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/container';
import { logger } from '../../lib/logger';
import type { ExerciseHistory } from '../../services/progress/records';
import { biggestGains, exerciseSummaries, movesImproved, recentRecords, type Gain } from '../../services/progress/views';
import { dayMonth } from '../history/format';
import './ProgressScreen.css';

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; histories: Map<string, ExerciseHistory> };

// Loads every exercise's history once per visit; shared with the detail screen.
export function useProgress(): LoadState {
  const { progress } = useServices();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    progress.load()
      .then((histories) => { if (!cancelled) setState({ status: 'ready', histories }); })
      .catch((err: unknown) => {
        logger.error('useProgress', err);
        if (!cancelled) setState({ status: 'error' });
      });
    return () => { cancelled = true; };
  }, [progress]);
  return state;
}

// Bars scaled to the exercise's own best, so every trend uses the full height. The latest is yellow:
// in this app yellow always means "now".
function Trend({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  return (
    <span className="trend" data-testid="trend" aria-hidden="true">
      {values.map((v, i) => <i key={i} className={i === values.length - 1 ? 'now' : undefined} style={{ height: `${Math.max(12, (v / max) * 100)}%` }} />)}
    </span>
  );
}

export default function ProgressScreen() {
  const { clock } = useServices();
  const state = useProgress();

  return (
    <div className="progress">
      <h1>Progress</h1>
      {state.status === 'error' && <p className="progress-error" role="alert">Could not load progress.</p>}
      {state.status === 'ready' && <ProgressBody histories={state.histories} now={new Date(clock())} />}
    </div>
  );
}

function GainCard({ gain, lead }: { gain: Gain; lead: boolean }) {
  return (
    <li className={lead ? 'gain lead' : 'gain'}>
      <Link to={`/progress/${gain.exerciseId}`}>
        <span className="gain-name">{gain.name}</span>
        <span className="gain-value">{gain.gain}{gain.kind === 'reps' && <small> reps</small>}</span>
        {lead && <span className="gain-since">{`${gain.from} → ${gain.best} since ${dayMonth(gain.since)}`}</span>}
      </Link>
    </li>
  );
}

function ProgressBody({ histories, now }: { histories: Map<string, ExerciseHistory>; now: Date }) {
  const summaries = exerciseSummaries(histories);
  if (summaries.length === 0) return <p className="progress-empty">Finish a workout to see your progress here.</p>;
  const gains = biggestGains(histories);
  const thisWeek = movesImproved(histories, now);
  const recent = recentRecords(histories);
  return (
    <>
      {gains.length > 0 && (
        <section>
          <h2 id="gains">How far you&apos;ve come</h2>
          <ul className="gains" aria-labelledby="gains">
            {gains.map((g, i) => <GainCard key={g.exerciseId} gain={g} lead={i === 0} />)}
          </ul>
        </section>
      )}
      {thisWeek > 0 && (
        <p className="record-banner"><TrophyIcon /> {thisWeek} {thisWeek === 1 ? 'move' : 'moves'} improved this week</p>
      )}
      {recent.length > 0 && (
        <section>
          <h2 id="recent-records">Recent records</h2>
          <ul className="progress-list" aria-labelledby="recent-records">
            {recent.map((r, i) => (
              <li key={`${r.exerciseId}-${i}`}>
                <Link className="progress-row" to={`/progress/${r.exerciseId}`} state={{ record: r.record }}>
                  <span><b>{r.name}</b><span className="progress-sub">{r.heaviest && 'Heaviest weight · '}{dayMonth(r.date)}</span></span>
                  <span className="beaten"><span className="was">{r.from}</span>{' → '}{r.to}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 id="all-exercises">All moves</h2>
        <ul className="progress-list" aria-labelledby="all-exercises">
          {summaries.map((s) => (
            <li key={s.exerciseId} data-testid="exercise-progress">
              <Link className="progress-row" to={`/progress/${s.exerciseId}`}>
                <span><b>{s.name}</b><span className="progress-sub">{s.headline}</span></span>
                <Trend values={s.trend} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
