import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

afterEach(cleanup);

describe('App', () => {
  it('renders 4 tabs and navigates to History', async () => {
    render(<MemoryRouter><App /></MemoryRouter>);
    for (const name of ['Today', 'Routines', 'History', 'Exercises']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
  });

  it('hides the tab bar on /session', () => {
    render(<MemoryRouter initialEntries={['/session']}><App /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Today' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Session' })).toBeTruthy();
  });
});
