import { readFileSync } from 'node:fs';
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

// Read from disk: Vitest replaces imported stylesheets with an empty string.
const css = readFileSync('src/components/MuscleMap.css', 'utf8').replace(/\r/g, '');
const theme = readFileSync('src/theme.css', 'utf8');
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// The value a rule sets, with theme variables looked up.
const colour = (selector: string, prop: string): string | undefined => {
  const body = css.split('\n').find((l) => l.startsWith(`${selector} {`)) ?? '';
  const value = new RegExp(`[{;] ${prop}: ([^;]+);`).exec(body)?.[1];
  const name = value && /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return name ? new RegExp(`${name}: (#[0-9A-Fa-f]{6})`).exec(theme)?.[1] : value;
};

describe('MuscleButtons', () => {
  it.each(['', '.main', '.helper'])('text on a%s button is readable in a bright gym (WCAG AA)', (state) => {
    const base = '.muscle-buttons .muscle-button';
    const text = colour(base + state, 'color') ?? colour(base, 'color')!;
    expect(contrast(text, colour(base + state, 'background')!)).toBeGreaterThanOrEqual(4.5);
  });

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
