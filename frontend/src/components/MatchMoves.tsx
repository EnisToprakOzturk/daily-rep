import type { Exercise } from '../db/types';
import { describeLevels } from '../lib/muscles';
import type { ExerciseChoice, ImportPlan } from '../services/import/plan';
import './MatchMoves.css';

interface Props {
  // Names with no match when first checked; they keep their menu so a pick can be undone.
  unmatched: { key: string; name: string }[];
  choices: ExerciseChoice;
  onChoose: (choices: ExerciseChoice) => void;
  optionsFor: (key: string) => Exercise[];
  plan: ImportPlan;
}

export default function MatchMoves({ unmatched, choices, onChoose, optionsFor, plan }: Props) {
  return (
    <ul className="import-group import-new" aria-label="New exercises">
      {unmatched.map((u) => {
        const chosen = choices[u.key];
        const options = optionsFor(u.key);
        const created = plan.newExercises.find((n) => n.key === u.key);
        return (
          <li key={u.key}>
            <span className="import-name">{u.name}</span>
            <select aria-label={`Match ${u.name}`} value={chosen ?? ''}
              onChange={(e) => onChoose({ ...choices, [u.key]: e.target.value || null })}>
              <option value="">Create new</option>
              {options.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <span className="muted">{chosen ? `Matched to ${options.find((e) => e.id === chosen)?.name ?? ''}` : 'new exercise'}</span>
            {!chosen && created && <span className="muted">{describeLevels(created.levels)}</span>}
          </li>
        );
      })}
    </ul>
  );
}
