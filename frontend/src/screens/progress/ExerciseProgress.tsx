import { useState } from 'react';
import TrophyIcon from '../../components/TrophyIcon';
import { Link, useParams } from 'react-router-dom';
import { useServices } from '../../services/container';
import type { Exercise } from '../../db/types';
import { formatKg } from '../../lib/weight';
import { BODYWEIGHT, type ExerciseHistory } from '../../services/progress/records';
import { chartBars, exerciseDetail, formatValue, type Bar } from '../../services/progress/views';
import { dayMonth } from '../history/format';
import { useProgress } from './ProgressScreen';
import './ProgressScreen.css';

const bucketText = (bucket: number) => (bucket === BODYWEIGHT ? 'bodyweight' : formatKg(bucket));
const chartTitle = (kind: Exercise['kind'], bucket: number) =>
  `${kind === 'reps' ? 'Reps' : 'Hold'}${bucket === BODYWEIGHT ? ' · bodyweight' : ` at ${formatKg(bucket)}`}`;

export default function ExerciseProgress() {
  const { exerciseId } = useParams();
  const state = useProgress();
  const back = <Link className="back-btn" to="/progress"><span className="chev" aria-hidden="true">‹</span>Progress</Link>;
  if (state.status === 'loading') return <div className="progress">{back}</div>;
  if (state.status === 'error') return <div className="progress">{back}<p className="progress-error" role="alert">Could not load progress.</p></div>;
  const h = exerciseId ? state.histories.get(exerciseId) : undefined;
  if (!h || h.exercise.deleted_at !== null) {
    return <div className="progress">{back}<p className="progress-empty">This exercise no longer exists.</p></div>;
  }
  // Keyed by exercise so moving to another exercise starts from its own current weight.
  return <div className="progress">{back}<Detail key={h.exercise.id} h={h} /></div>;
}

function Detail({ h }: { h: ExerciseHistory }) {
  const { clock } = useServices();
  const detail = exerciseDetail(h, new Date(clock()));
  const [bucket, setBucket] = useState(detail.current);
  const [tapped, setTapped] = useState<Bar | null>(null);
  const bars = chartBars(h, bucket);
  const max = Math.max(...bars.map((b) => b.value), 1);
  const barText = (b: Bar) => `${dayMonth(b.date)} · ${formatValue(b.value, detail.kind)} · ${bucketText(bucket)}`;

  return (
    <>
      <h1>{detail.name}</h1>
      <h2 id="records">Records</h2>
      <ul className="record-list" aria-labelledby="records">
        {detail.records.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <span className="record-value">{r.value}{r.recent && <span className="trophy"><TrophyIcon label="new record" /></span>}</span>
          </li>
        ))}
      </ul>
      {detail.cards.length > 0 && (
        <>
          <h2>Weights you&apos;ve used</h2>
          <div className="weight-cards">
            {detail.cards.map((c) => (
              <button
                key={c.bucket}
                type="button"
                className="weight-card"
                aria-pressed={c.bucket === bucket}
                onClick={() => { setBucket(c.bucket); setTapped(null); }}
              >
                <b>{c.label}</b>
                <span>{c.best}{c.current ? ' · now' : ''}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <h2>{chartTitle(detail.kind, bucket)}</h2>
      {/* Plain buttons, not a chart library: 12 bars need no axes, and a tap must work reliably on iPhone. */}
      <div className="bar-chart">
        {bars.map((b) => (
          <button
            key={b.sessionId}
            type="button"
            data-testid="bar"
            className={b.record ? 'bar record' : 'bar'}
            aria-label={barText(b)}
            aria-pressed={tapped?.sessionId === b.sessionId}
            onClick={() => setTapped(b)}
          >
            {b.record && <span className="bar-trophy"><TrophyIcon /></span>}
            <span className="bar-value" aria-hidden="true">{detail.kind === 'reps' ? b.value : formatValue(b.value, detail.kind)}</span>
            <i style={{ height: `${Math.max(6, (b.value / max) * 100)}%` }} />
          </button>
        ))}
      </div>
      <p className="bar-readout" data-testid="bar-readout">{tapped ? barText(tapped) : 'Tap a bar to see that workout.'}</p>
    </>
  );
}
