import { useState, type ReactNode } from 'react';
import BackButton from '../../components/BackButton';
import ShareButton from '../../components/ShareButton';
import SharePreview from '../../components/SharePreview';
import type { LocalDate } from '../../db/types';
import { todayLocal } from '../../lib/dates';
import { progressPictures } from '../../services/pictures/progress';
import TrophyIcon from '../../components/TrophyIcon';
import { useLocation, useParams } from 'react-router-dom';
import { useServices } from '../../services/container';
import { chartView, firstPeriod, type Period } from '../../services/progress/chart';
import { lastWay, waysDone, type ExerciseHistory, type Way } from '../../services/progress/records';
import { bare, findRecord, reached, wayStory, type RecordRef } from '../../services/progress/views';
import { dayMonth } from '../history/format';
import ProgressChart from './ProgressChart';
import { useProgress } from './ProgressScreen';
import './ProgressScreen.css';

const WAYS: Record<Way, string> = { bodyweight: 'Bodyweight', weight: 'With weight' };
const PERIODS: Record<Period, string> = { month: 'Month', year: 'Year', all: 'All time' };
const dayYear = (date: LocalDate) => `${dayMonth(date)} ${date.slice(0, 4)}`;

function Switch<T extends string>({ label, options, picked, onPick }: { label: string; options: [T, string][]; picked: T; onPick: (id: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={id === picked} className={id === picked ? 'on' : ''} onClick={() => onPick(id)}>{text}</button>
      ))}
    </div>
  );
}

export default function ExerciseProgress() {
  const { exerciseId } = useParams();
  const state = useProgress();
  const back = <BackButton to="/progress">Progress</BackButton>;
  if (state.status === 'loading') return <div className="progress">{back}</div>;
  if (state.status === 'error') return <div className="progress">{back}<p className="progress-error" role="alert">Could not load progress.</p></div>;
  const h = exerciseId ? state.histories.get(exerciseId) : undefined;
  if (!h || h.exercise.deleted_at !== null) {
    return <div className="progress">{back}<p className="progress-empty">This exercise no longer exists.</p></div>;
  }
  // Keyed by exercise so moving to another exercise starts from its own way and period.
  return <div className="progress"><Detail key={h.exercise.id} h={h} back={back} /></div>;
}

function Detail({ h, back }: { h: ExerciseHistory; back: ReactNode }) {
  const { clock } = useServices();
  const now = new Date(clock());
  const { name, kind } = h.exercise;
  // Set by the row in Recent records: that record is then the one to show first.
  const { state } = useLocation() as { state: { record?: RecordRef } | null };
  const opened = findRecord(h, state?.record);
  const ways = waysDone(h);
  const [way, setWay] = useState<Way>(opened?.way ?? lastWay(h));
  // null = not picked yet: each way then opens on its own first period with a workout.
  const [chosen, setChosen] = useState<Period | null>(null);
  const period = chosen ?? firstPeriod(h, way, now);
  const story = wayStory(h, way, now);
  const [sharing, setSharing] = useState(false);
  const pictures = progressPictures(h, now, way, opened?.way === way ? opened : undefined);
  const start = `${reached(story.from, way, kind)}${way === 'bodyweight' && kind === 'reps' ? (story.from === 1 ? ' rep' : ' reps') : ''}`;
  const unit = way === 'weight' ? 'kg' : kind === 'reps' ? (story.best === 1 ? 'rep' : 'reps') : '';

  if (sharing) return <SharePreview pictures={pictures} date={todayLocal(now)} onClose={() => setSharing(false)} />;

  return (
    <>
      <div className="screen-top">
        {back}
        {pictures.length > 0 && <ShareButton onClick={() => setSharing(true)} />}
      </div>
      <h1>{name}</h1>
      {ways.length > 1 && <Switch label="Bodyweight or with weight" options={ways.map((w) => [w, WAYS[w]])} picked={way} onPick={setWay} />}
      <div className="best">
        <span className="best-value" data-testid="best">{way === 'weight' ? story.best : bare(story.best, kind)}{unit && <small> {unit}</small>}</span>
        {story.recent && <span className="best-new"><TrophyIcon /> <span>New</span></span>}
      </div>
      <p className="best-story">
        {story.date !== story.since && <>{`Record from ${dayYear(story.date)}`}<br /></>}
        {story.best === 0 ? `First tried on ${dayYear(story.since)}` : `Started at ${start} on ${dayYear(story.since)}`}
      </p>
      <Switch label="Period" options={Object.entries(PERIODS) as [Period, string][]} picked={period} onPick={setChosen} />
      {/* Keyed so another way or period starts on its latest workout. */}
      <ProgressChart key={`${way} ${period}`} view={chartView(h, way, period, now)} />
    </>
  );
}
