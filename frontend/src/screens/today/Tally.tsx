// Chalk tally marks toward the weekly goal: done strokes in chalk, the rest dim.
export default function Tally({ count, goal }: { count: number; goal: number }) {
  const strokes = Math.max(goal, count);
  const width = strokes * 9 + 4;
  return (
    <svg className="tally" role="img" aria-label={`${count} of ${goal} workouts this week`} width={width} height="26"
      viewBox={`0 0 ${width} 26`} fill="none" strokeLinecap="round" strokeWidth="3">
      {Array.from({ length: strokes }, (_, i) => (
        <path key={i} d={`M${4 + i * 9} 23 L${6 + i * 9} 3`} className={i < count ? 'on' : 'off'} />
      ))}
    </svg>
  );
}
