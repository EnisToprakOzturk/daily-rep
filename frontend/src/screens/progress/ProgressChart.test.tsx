import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Bar } from '../../services/progress/views';
import ProgressChart from './ProgressChart';

const points: Bar[] = [
  { sessionId: 'a', date: '2026-12-01', value: 8, record: false },
  { sessionId: 'b', date: '2026-12-08', value: 10, record: true },
];

describe('ProgressChart', () => {
  it('shows nothing when there are no workouts', () => {
    const { container } = render(<ProgressChart points={[]} next={1} kind="reps" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('selects the latest workout when workouts arrive after an empty start', () => {
    const { rerender } = render(<ProgressChart points={[]} next={1} kind="reps" />);
    rerender(<ProgressChart points={points} next={11} kind="reps" />);
    expect(screen.getAllByTestId('point')[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('8 Dec · 10 reps · new record');
  });
});
