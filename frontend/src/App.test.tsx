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
  it('renders 4 tabs and navigates to History', async () => {
    renderApp();
    for (const name of ['Today', 'Routines', 'History', 'Progress']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
  });

  it('orders the tabs Today, History, Progress, Routines', () => {
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Today', 'History', 'Progress', 'Routines']);
  });

  it('each tab shows a decorative icon above its label', () => {
    renderApp();
    const links = within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Today', 'History', 'Progress', 'Routines']);
    for (const l of links) expect(l.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  });

  it('reaches Exercises from Routines and back, with the Routines tab lit', async () => {
    renderApp(['/routines']);
    await userEvent.click(await screen.findByRole('link', { name: 'Exercises' }));
    expect(await screen.findByRole('heading', { name: 'Exercises' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Routines' }).className).toContain('active');
    await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: /Routines/ }));
    expect(await screen.findByRole('heading', { name: 'Routines' })).toBeTruthy();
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
