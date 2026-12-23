import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MuscleButtons from './MuscleButtons';
import MuscleMap from './MuscleMap';
import { VIEWS } from './muscleShapes';
import { MUSCLES } from '../lib/muscles';

const areas = (container: HTMLElement, key: string) => [...container.querySelectorAll(`[data-muscle="${key}"]`)];

describe('MuscleMap', () => {
  it('every muscle has a shape in each view it is seen from, and in no other', () => {
    for (const muscle of MUSCLES) {
      const seen = VIEWS.filter((v) => v.areas.some((a) => a.key === muscle.key)).map((v) => v.view);
      expect(seen, muscle.key).toEqual(muscle.views);
    }
    // A bad number in the point data would silently draw nothing.
    for (const view of VIEWS) for (const d of [view.body, ...view.areas.map((a) => a.d)]) expect(d).toMatch(/^M[-\d. C]+Z$/);
  });

  it('lights main and helper areas', () => {
    const { container } = render(<MuscleMap levels={{ lats: 'main', biceps: 'helper' }} />);
    expect(areas(container, 'lats').length).toBeGreaterThan(0);
    for (const el of areas(container, 'lats')) expect(el).toHaveClass('main');
    for (const el of areas(container, 'biceps')) expect(el).toHaveClass('helper');
    for (const el of areas(container, 'chest')) {
      expect(el).not.toHaveClass('main');
      expect(el).not.toHaveClass('helper');
    }
  });

  it('has a text description, which a caller can replace', () => {
    const { rerender } = render(<MuscleMap levels={{ lats: 'main', biceps: 'helper' }} />);
    expect(screen.getByRole('img', { name: 'Main: lats. Also helps: biceps.' })).toBeInTheDocument();
    rerender(<MuscleMap levels={{}} label="Tap a muscle" />);
    expect(screen.getByRole('img', { name: 'Tap a muscle' })).toBeInTheDocument();
  });

  it('tapping an area reports its key; tapping between areas reports nothing', () => {
    const onTap = vi.fn();
    const { container } = render(<MuscleMap levels={{}} onTap={onTap} />);
    fireEvent.click(areas(container, 'chest')[0]);
    expect(onTap.mock.calls).toEqual([['chest']]);
    fireEvent.click(screen.getByRole('img'));
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('is display only without onTap', () => {
    const { container } = render(<MuscleMap levels={{}} />);
    fireEvent.click(areas(container, 'chest')[0]);
    expect(container.querySelector('.tappable')).toBeNull();
  });
});

describe('MuscleButtons', () => {
  it('name buttons report their key and say their state', async () => {
    const onTap = vi.fn();
    render(<MuscleButtons levels={{ lats: 'main', biceps: 'helper' }} onTap={onTap} />);
    expect(screen.getAllByRole('button')).toHaveLength(14);
    expect(screen.getByRole('button', { name: 'Lats, main' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Biceps, also helps' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Chest, not used' }));
    expect(onTap.mock.calls).toEqual([['chest']]);
  });
});
