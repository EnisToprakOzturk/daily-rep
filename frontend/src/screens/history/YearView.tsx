import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { yearStrips } from '../../services/history';
import { useHistoryData } from './useHistoryData';
import LoadState from './LoadState';
import { formatSleep } from './format';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export default function YearView({ year }: { year: number }) {
  const state = useHistoryData(`${year}-01-01`, `${year}-12-31`, false);

  return (
    <LoadState state={state}>
      {({ habits, logs, daily }) => {
        const { habitRows, avgSleepByMonth } = yearStrips(year, habits, logs, daily);
        const chartData = avgSleepByMonth.map((minutes, i) => ({
          month: MONTHS[i],
          hours: minutes === null ? null : Math.round((minutes / 60) * 10) / 10,
        }));
        return (
          <>
            <div className="history-card">
              {habitRows.map(({ habit, weeks, activeWeeks }) => (
                <div key={habit.id} role="group" aria-label={`${habit.name} ${year}`}>
                  <div className="muted strip-name">
                    <span>{habit.name}</span>
                    {/* For a bad habit the same count is weeks it happened, so say so plainly. */}
                    <span>{habit.kind === 'bad' ? `${activeWeeks} ${activeWeeks === 1 ? 'week' : 'weeks'} slipped` : `${activeWeeks} active ${activeWeeks === 1 ? 'week' : 'weeks'}`}</span>
                  </div>
                  {/* WHY: bucket count varies by year (53 or 54), so the strip is sized from the data. */}
                  <div className="strip">
                    {weeks.map((count, i) => {
                      // Bad habits use the warning red so a dense strip reads as "often", not "good".
                      const rgb = habit.kind === 'bad' ? '239, 68, 68' : '74, 222, 128';
                      return <i key={i} className="strip-cell" style={{ backgroundImage: `linear-gradient(rgba(${rgb}, ${count / 7}), rgba(${rgb}, ${count / 7}))` }} />;
                    })}
                  </div>
                </div>
              ))}
              {habitRows.length > 0 && (
                <>
                  {/* Evenly spaced: ~4.3 weeks a month makes exact placement indistinguishable at this size. */}
                  <div className="year-months" data-testid="year-months" aria-hidden="true">
                    {MONTHS.map((m, i) => <span key={i}>{m}</span>)}
                  </div>
                  <div className="year-key muted">
                    less
                    {[0, 0.3, 0.6, 1].map((a) => (
                      <i key={a} className="strip-cell" style={{ backgroundImage: `linear-gradient(rgba(74, 222, 128, ${a}), rgba(74, 222, 128, ${a}))` }} />
                    ))}
                    more · each square = one week
                  </div>
                </>
              )}
            </div>
            <div className="history-card">
              <h2 className="history-card-title">Avg sleep per month</h2>
              <div role="img" aria-label="Average sleep per month">
                <ResponsiveContainer width="100%" height={140} initialDimension={{ width: 300, height: 140 }}>
                  <LineChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                    <CartesianGrid stroke="#2c2c2c" vertical={false} />
                    <XAxis dataKey="month" stroke="#999999" tickLine={false} fontSize={11} />
                    {/* WHY: whole-hour ticks ("6h") read at a glance; decimals like 5.6 looked like 5h60m. */}
                    <YAxis stroke="#999999" tickLine={false} fontSize={11} domain={['auto', 'auto']} allowDecimals={false} tickFormatter={(h: number) => `${h}h`} />
                    <Tooltip formatter={(h) => [formatSleep(Math.round(Number(h) * 60)), 'Avg sleep']} contentStyle={{ background: '#1c1c1c', border: '1px solid #2c2c2c' }} />
                    <Line type="monotone" dataKey="hours" stroke="#60a5fa" strokeWidth={2} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </>
        );
      }}
    </LoadState>
  );
}
