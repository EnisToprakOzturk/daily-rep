import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { ServicesProvider, createAppServices } from './services/container';
import { makeTestDb } from '../test/fixtures';

const renderApp = (entries?: string[], services = createAppServices(makeTestDb())) =>
  render(
    <ServicesProvider services={services}>
      <MemoryRouter initialEntries={entries}><App /></MemoryRouter>
    </ServicesProvider>,
  );

describe('App', () => {
  it('renders 5 tabs and navigates to History', async () => {
    renderApp();
    for (const name of ['Today', 'Routines', 'History', 'Progress', 'Exercises']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
  });

  it('orders the tabs Today, History, Progress, Routines, Exercises', () => {
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Today', 'History', 'Progress', 'Routines', 'Exercises']);
  });

  it('each tab shows a decorative icon above its label', () => {
    renderApp();
    const links = within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Today', 'History', 'Progress', 'Routines', 'Exercises']);
    for (const l of links) expect(l.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  });

  it('hides the tab bar on /session', async () => {
    // An idle store redirects /session to Today, so start a workout first.
    const services = createAppServices(makeTestDb());
    await services.session.getState().startQuick();
    renderApp(['/session'], services);
    expect(await screen.findByRole('heading', { name: 'Pick an exercise' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Today' })).toBeNull();
  });
});
