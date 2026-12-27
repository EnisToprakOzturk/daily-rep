import MuscleMap from '../../components/MuscleMap';
import { combineLevels, describeLevels } from '../../lib/muscles';
import { formatKg } from '../../lib/weight';
import type { ImportRoutine } from '../../services/import/parse';
import { levelsFor } from '../../services/import/plan';
import { restsOf, targetText } from '../../services/share/routineShare';
import './RoutinesScreen.css';

/** A routine from a friend, before it is added. `weights`: what each move will start with, once that is known. */
export default function SharedMoves({ routine, weights }: { routine: ImportRoutine; weights?: (number | null)[] }) {
  const levels = combineLevels(routine.items.map((i) => levelsFor({ name: i.exercise }, i.muscles)));
  const rests = restsOf(routine.items).filter((r) => r !== null);
  const [low, high] = [Math.min(...rests), Math.max(...rests)];
  const weightText = (n: number) => {
    const kg = weights ? weights[n] : routine.items[n].weighted ? 0 : null;
    if (kg === null || kg === undefined) return '';
    return kg === 0 ? ' · set your weight' : ` · ${formatKg(kg)}`;
  };
  return (
    <div className="shared-moves">
      <p className="example-info">{low === high ? low : `${low}–${high}`} s rest between sets</p>
      <MuscleMap levels={levels} />
      <p className="muscle-summary">{describeLevels(levels)}</p>
      <ul className="routine-list" aria-label="Moves">
        {routine.items.map((i, n) => (
          <li key={n} className="example-move">
            <span>{i.exercise}{i.superset && <small className="muted superset-note"> Superset {i.superset}</small>}</span>
            <span>{targetText(i)}{weightText(n)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
