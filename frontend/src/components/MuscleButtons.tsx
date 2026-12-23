import { MUSCLES, type MuscleKey, type MuscleLevels } from '../lib/muscles';
import './MuscleMap.css';

const STATE = { main: 'main', helper: 'also helps' } as const;

// The same taps as the drawing, big enough for a thumb and readable by a screen reader.
export default function MuscleButtons({ levels, onTap }: { levels: MuscleLevels; onTap: (key: MuscleKey) => void }) {
  return (
    <div className="muscle-buttons">
      {MUSCLES.map(({ key, name }) => {
        const level = levels[key];
        return (
          <button key={key} type="button" className={level ? `muscle-button ${level}` : 'muscle-button'}
            aria-label={`${name}, ${level ? STATE[level] : 'not used'}`} onClick={() => onTap(key)}>
            {name}
          </button>
        );
      })}
    </div>
  );
}
