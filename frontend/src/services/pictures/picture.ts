import type { LocalDate } from '../../db/types';
import type { MuscleLevels } from '../../lib/muscles';

// Everything a picture says, as finished texts. Drawing only places them, so every wording rule is tested without a canvas.
export interface MoveLine { name: string; text: string; short: string; record: boolean } // short: when text doesn't fit
export interface WorkoutPicture {
  kind: 'workout'; look: 'dark' | 'yellow'; title: string; date: string;
  stats: { value: string; label: string }[]; moves: MoveLine[]; levels: MuscleLevels;
}
export interface LinePicture { kind: 'line'; look: 'dark'; title: string; from: string; to: string; points: { date: string; value: number; text: string }[]; caption: string }
export interface BarsPicture {
  kind: 'bars'; look: 'dark'; title: string; from: string; to: string;
  bars: { value: number; text: string; best: boolean }[]; start: string; end: string; caption: string; note: string;
}
export interface BestPicture { kind: 'best'; look: 'yellow'; heading: string; big: string; unit: string; title: string; date: string; note: string }
export type Picture = WorkoutPicture | LinePicture | BarsPicture | BestPicture;

/** The picture in words, for screen readers. */
export function describePicture(p: Picture): string {
  if (p.kind === 'line') return `${p.title}: ${p.from} to ${p.to}. ${p.caption}`;
  if (p.kind === 'bars') return `${p.title}, every workout: ${p.from} to ${p.to}. ${p.caption}. ${p.note}`;
  if (p.kind === 'best') return [`${p.heading}: ${p.title}, ${p.big} ${p.unit}, ${p.date}`, ...(p.note ? [p.note] : [])].join('. ');
  const stats = p.stats.map((s) => `${s.value} ${s.label.toLowerCase()}`).join(', ');
  return `${p.title}, ${p.date}. ${stats}. ${p.moves.map((m) => `${m.name} ${m.text}`).join(', ')}`;
}

// Plain letters only: some apps show the file name, and not all of them cope with others.
export function fileName(p: Picture, date: LocalDate): string {
  const name = p.title.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40).replace(/-$/, '');
  return ['daily-rep', ...(name ? [name] : []), `${date}.png`].join('-');
}
