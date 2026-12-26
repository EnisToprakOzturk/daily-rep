import { useState } from 'react';
import TrophyIcon from '../../components/TrophyIcon';
import { Link, useParams } from 'react-router-dom';
import { useServices } from '../../services/container';
import type { ExerciseHistory } from '../../services/progress/records';
import { bare, bucketStory, chartBars, exerciseDetail } from '../../services/progress/views';
import { dayMonth } from '../history/format';
import ProgressChart from './ProgressChart';
import { useProgress } from './ProgressScreen';
import './ProgressScreen.css';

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
  const now = new Date(clock());
  const detail = exerciseDetail(h, now);
  const [bucket, setBucket] = useState(detail.current);
  const story = bucketStory(h, bucket, now);

  return (
    <>
      <h1>{detail.name}</h1>
      {detail.cards.length > 0 && (
        <div className="weight-cards" role="group" aria-label="Weights you've used">
          {detail.cards.map((c) => (
            <button key={c.bucket} type="button" className="weight-card" aria-pressed={c.bucket === bucket} onClick={() => setBucket(c.bucket)}>
              <b>{c.label}</b>
              <span>{c.best}{c.current ? ' · now' : ''}</span>
            </button>
          ))}
        </div>
      )}
      <div className="best">
        <span className="best-value" data-testid="best">{bare(story.best, detail.kind)}{detail.kind === 'reps' && <small> reps</small>}</span>
        {story.recent && <span className="best-new"><TrophyIcon /> <span>New</span></span>}
      </div>
      <p className="best-story">
        {story.workouts > 1 ? `Started at ${bare(story.from, detail.kind)} on ${dayMonth(story.since)}` : `First done on ${dayMonth(story.since)}`}
      </p>
      {/* Keyed by weight so picking another one starts on its latest workout. */}
      <ProgressChart key={bucket} points={chartBars(h, bucket)} next={story.next} kind={detail.kind} />
      <h2 id="records">Records</h2>
      <ul className="record-list" aria-labelledby="records">
        {detail.records.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <span className="record-value">{r.value}{r.recent && <span className="trophy"><TrophyIcon label="new record" /></span>}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
