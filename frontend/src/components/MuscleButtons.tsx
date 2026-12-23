import { MUSCLES, type MuscleKey, type MuscleLevels } from '../lib/muscles';
import './MuscleMap.css';

const STATE = { main: 'main', helper: 'also helps' } as const;

interface Props {
  levels: MuscleLevels;
  onTap: (key: MuscleKey) => void;
  /** Pick one muscle to filter by, instead of setting main or helper: read out as pressed or not. */
  filter?: boolean;
}

// The same taps as the drawing, big enough for a thumb and readable by a screen reader.
export default function MuscleButtons({ levels, onTap, filter = false }: Props) {
  return (
    <div className="muscle-buttons">
      {MUSCLES.map(({ key, name }) => {
        const level = levels[key];
        return (
          <button key={key} type="button" className={level ? `muscle-button ${level}` : 'muscle-button'}
            aria-label={filter ? name : `${name}, ${level ? STATE[level] : 'not used'}`}
            aria-pressed={filter ? level !== undefined : undefined} onClick={() => onTap(key)}>
            {name}
          </button>
        );
      })}
    </div>
  );
}
