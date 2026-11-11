import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { ServicesProvider, createAppServices } from './services/container';
import { makeTestDb } from '../test/fixtures';

const renderApp = (entries?: string[]) =>
  render(
    <ServicesProvider services={createAppServices(makeTestDb())}>
      <MemoryRouter initialEntries={entries}><App /></MemoryRouter>
    </ServicesProvider>,
  );

describe('App', () => {
  it('renders 4 tabs and navigates to History', async () => {
    renderApp();
    for (const name of ['Today', 'Routines', 'History', 'Exercises']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
  });

  it('hides the tab bar on /session', () => {
    renderApp(['/session']);
    expect(screen.queryByRole('link', { name: 'Today' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Session' })).toBeTruthy();
  });
});
