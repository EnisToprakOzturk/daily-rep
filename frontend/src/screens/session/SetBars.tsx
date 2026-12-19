// One bar per planned set: done ones in chalk, the current one in yellow, the rest dim.
// Quick workouts have no plan (totalSets 0), so there is nothing to draw.
export default function SetBars({ setNumber, totalSets }: { setNumber: number; totalSets: number }) {
  if (totalSets <= 0) return null;
  const done = Math.min(setNumber - 1, totalSets);
  return (
    <div className="set-bars" role="img" aria-label={`${done} of ${totalSets} sets done`}>
      {Array.from({ length: totalSets }, (_, i) => (
        <i key={i} className={i < done ? 'done' : i === done ? 'now' : ''} />
      ))}
    </div>
  );
}
