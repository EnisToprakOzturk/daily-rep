import { useState } from 'react';
import type { Exercise } from '../../db/types';
import { bare, formatValue, type Bar } from '../../services/progress/views';
import { dayMonth } from '../history/format';

// Room above the highest point for the "Next" label, in percent of the chart's height.
const TOP = 82;

interface Props { points: Bar[]; next: number; kind: Exercise['kind'] }

// The line is a stretched drawing; the points are real buttons on top, one full-height column each, because a dot
// alone is too small to tap reliably on an iPhone. The last column is the next target.
export default function ProgressChart({ points, next, kind }: Props) {
  // null = not tapped yet, so the latest workout is selected even if the workouts arrive after the first render.
  const [tapped, setTapped] = useState<number | null>(null);
  if (points.length === 0) return null;
  const x = (i: number) => ((i + 0.5) / (points.length + 1)) * 100;
  // The best can be older than the points shown, but next is always above it, so nothing leaves the chart.
  const y = (value: number) => (value / next) * TOP;
  const last = points.length - 1;
  const picked = tapped ?? last;
  const line = points.map((p, i) => `${x(i)},${100 - y(p.value)}`).join(' ');
  const text = (p: Bar) => `${dayMonth(p.date)} · ${formatValue(p.value, kind)}${p.record ? ' · new record' : ''}`;

  return (
    <>
      <div className="line-chart">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${x(0)},100 ${line} ${x(last)},100`} />
          <polyline points={line} />
          <line x1={x(last)} y1={100 - y(points[last].value)} x2={x(last + 1)} y2={100 - TOP} />
        </svg>
        {points.map((p, i) => (
          <button key={p.sessionId} type="button" data-testid="point" className={p.record ? 'point record' : 'point'}
            aria-label={text(p)} aria-pressed={i === picked} onClick={() => setTapped(i)}>
            <i style={{ bottom: `${y(p.value)}%` }} />
          </button>
        ))}
        <span className="point next">
          <span className="next-label" style={{ bottom: `${TOP}%` }}>{`Next ${bare(next, kind)}`}</span>
          <i style={{ bottom: `${TOP}%` }} />
        </span>
      </div>
      <p className="chart-readout" data-testid="chart-readout">{text(points[picked])}</p>
    </>
  );
}
