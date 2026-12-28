import { useLayoutEffect, useRef, useState } from 'react';
import type { ChartView } from '../../services/progress/chart';
import { axisFits, HEIGHT, heightOf, numberSpots, TOP } from './chartLabels';

// An iPhone's width without the page's margins: used until the real one is measured.
const USUAL_WIDTH = 358;

// The line is a stretched drawing; the points are real buttons on top, one full-height column each, because a dot
// alone is too small to tap reliably on an iPhone. With a next target, that is the last column.
export default function ProgressChart({ view: { caption, points, next } }: { view: ChartView }) {
  // null = not tapped yet, so the latest workout is selected even if the workouts arrive after the first render.
  const [tapped, setTapped] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(USUAL_WIDTH);
  const empty = points.length === 0;
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current?.clientWidth || USUAL_WIDTH);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [empty]);
  if (empty) return <p className="chart-empty">No workouts in this period</p>;

  const columns = points.length + (next ? 1 : 0);
  // The best can be older than the points shown, but next is always above it, so nothing leaves the chart.
  const max = next?.value ?? Math.max(...points.map((p) => p.value));
  const x = (i: number) => ((i + 0.5) / columns) * 100;
  const y = (value: number) => heightOf(value, max);
  const last = points.length - 1;
  const picked = tapped ?? last;
  const line = points.map((p, i) => `${x(i)},${100 - y(p.value)}`).join(' ');
  const spots = numberSpots(points, picked, { width, columns, max });
  const everyLabel = axisFits(points.map((p) => p.axis), width, columns);

  return (
    <>
      <p className="chart-caption">{caption}</p>
      <div className="line-chart" ref={box} style={{ height: HEIGHT }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${x(0)},100 ${line} ${x(last)},100`} />
          <polyline points={line} />
          {next && <line x1={x(last)} y1={100 - y(points[last].value)} x2={x(last + 1)} y2={100 - TOP} />}
        </svg>
        {points.map((p, i) => (
          <button key={p.id} type="button" data-testid="point" className={p.record ? 'point record' : 'point'}
            aria-label={p.readout} aria-pressed={i === picked} onClick={() => setTapped(i)}>
            <i style={{ bottom: `${y(p.value)}%` }} />
            {spots[i] !== null && <span className="point-number" style={{ bottom: spots[i] }}>{p.text}</span>}
          </button>
        ))}
        {next && (
          <span className="point next">
            <span className="next-label" style={{ bottom: `${TOP}%` }}>{`Next ${next.text}`}</span>
            <i style={{ bottom: `${TOP}%` }} />
          </span>
        )}
      </div>
      <div className={everyLabel ? 'chart-axis' : 'chart-axis ends'} aria-hidden="true">
        {everyLabel ? points.map((p) => <span key={p.id}>{p.axis}</span>) : <><span>{points[0].edge}</span><span>{points[last].edge}</span></>}
        {everyLabel && next && <span />}
      </div>
      <p className="chart-readout" data-testid="chart-readout">{points[picked].readout}</p>
    </>
  );
}
