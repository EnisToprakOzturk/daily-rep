import type { MouseEvent } from 'react';
import { describeLevels, type MuscleKey, type MuscleLevels } from '../lib/muscles';
import { HEAD, LABEL_Y, VIEW_BOX, VIEWS } from './muscleShapes';
import './MuscleMap.css';

interface Props {
  levels: MuscleLevels;
  /** Read by screen readers instead of the drawing. Defaults to the lit muscles in words. */
  label?: string;
  onTap?: (key: MuscleKey) => void;
}

// Front and back of the body with muscles lit. Colour is never the only signal: screens list the names as text too,
// and MuscleButtons gives the same taps to thumbs and screen readers.
export default function MuscleMap({ levels, label = describeLevels(levels), onTap }: Props) {
  function tap(e: MouseEvent<SVGSVGElement>) {
    const key = (e.target as Element).getAttribute('data-muscle');
    if (key) onTap?.(key as MuscleKey);
  }

  return (
    <svg className={onTap ? 'muscle-map tappable' : 'muscle-map'} viewBox={VIEW_BOX} role="img" aria-label={label}
      onClick={onTap ? tap : undefined}>
      {VIEWS.map(({ view, centre, body, areas }) => (
        <g key={view}>
          <path className="muscle-body" d={body} />
          <ellipse className="muscle-body" cx={centre} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} />
          {areas.map(({ key, d }, i) => (
            <path key={i} data-muscle={key} className={levels[key] ? `muscle-area ${levels[key]}` : 'muscle-area'} d={d} />
          ))}
          <text className="muscle-view" x={centre} y={LABEL_Y} textAnchor="middle">{view === 'front' ? 'Front' : 'Back'}</text>
        </g>
      ))}
    </svg>
  );
}
