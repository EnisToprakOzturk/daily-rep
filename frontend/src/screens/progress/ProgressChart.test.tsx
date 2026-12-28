import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ChartPoint, ChartView } from '../../services/progress/chart';
import ProgressChart from './ProgressChart';

const point = (id: string, value: number, record = false): ChartPoint =>
  ({ id, value, text: `${value}`, axis: id, edge: `${id} long`, readout: `${id} · ${value} reps`, record });
const view = (points: ChartPoint[], next: ChartView['next'] = null): ChartView => ({ caption: 'Reps, every workout', points, next });

describe('ProgressChart', () => {
  it('says so when there are no workouts in the period', () => {
    render(<ProgressChart view={view([])} />);
    expect(screen.getByText('No workouts in this period')).toBeInTheDocument();
    expect(screen.queryByTestId('point')).toBeNull();
  });

  it('selects the latest workout when workouts arrive after an empty start', () => {
    const { rerender } = render(<ProgressChart view={view([])} />);
    rerender(<ProgressChart view={view([point('1 Dec', 8), point('8 Dec', 10, true)], { value: 11, text: '11' })} />);
    expect(screen.getAllByTestId('point')[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('8 Dec · 10 reps');
    expect(screen.getAllByTestId('point').map((p) => p.textContent)).toEqual(['8', '10']);
    expect(screen.getByText('Next 11')).toBeInTheDocument();
  });

  it('names only the ends when there is no room under every point', () => {
    render(<ProgressChart view={view(Array.from({ length: 20 }, (_, i) => point(`${i + 1} Dec`, 5)))} />);
    expect(screen.getByText('1 Dec long')).toBeInTheDocument();
    expect(screen.getByText('20 Dec long')).toBeInTheDocument();
    expect(screen.queryByText('2 Dec')).toBeNull();
  });
});
