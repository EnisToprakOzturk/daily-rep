import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../services/container';
import { makeTestDb } from '../../test/fixtures';
import InstallGate from './InstallGate';
import { isInstalled } from '../lib/installed';
import TodayScreen from '../screens/today/TodayScreen';

type Win = Parameters<typeof isInstalled>[0];
const fakeWin = (standaloneMedia: boolean, iosStandalone?: boolean): Win => ({
  matchMedia: ((q: string) => ({ matches: standaloneMedia && q === '(display-mode: standalone)' })) as unknown as Window['matchMedia'],
  navigator: { standalone: iosStandalone },
});

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function renderGate(phoneOnly: boolean, win: Win) {
  render(
    <ServicesProvider services={createAppServices(makeTestDb(), Date.now, { phoneOnly })}>
      <InstallGate win={win}><p>the app</p></InstallGate>
    </ServicesProvider>,
  );
}

describe('isInstalled', () => {
  it('is true for display-mode standalone or iOS navigator.standalone', () => {
    expect(isInstalled(fakeWin(true))).toBe(true);
    expect(isInstalled(fakeWin(false, true))).toBe(true);
    expect(isInstalled(fakeWin(false))).toBe(false);
  });
});

describe('isInstalled in other display modes', () => {
  // A phone that can't show standalone may open the installed app in one of these instead.
  it.each([['minimal-ui', true], ['fullscreen', true], ['browser', false]])('%s: %s', (mode, installed) => {
    const win: Win = {
      matchMedia: ((q: string) => ({ matches: q.includes(`(display-mode: ${mode})`) })) as unknown as Window['matchMedia'],
      navigator: {},
    };
    expect(isInstalled(win)).toBe(installed);
  });
});

describe('InstallGate', () => {
  it('installed shows the app', () => {
    renderGate(true, fakeWin(true));
    expect(screen.getByText('the app')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add Daily Rep to your Home Screen' })).toBeNull();
  });

  it('not installed shows the guide with iPhone and Android steps', () => {
    renderGate(true, fakeWin(false));
    expect(screen.queryByText('the app')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Add Daily Rep to your Home Screen' })).toBeInTheDocument();
    const iphone = screen.getByRole('list', { name: 'iPhone' });
    expect(iphone).toHaveTextContent(/Tap Share.*Add to Home Screen.*Open Daily Rep from your Home Screen/);
    const android = screen.getByRole('list', { name: 'Android' });
    expect(android).toHaveTextContent(/Tap ⋮.*Add to Home screen.*Install app.*Open Daily Rep from your Home Screen/);
    expect(screen.getByText("In the browser your data can be deleted, and it won't move to the Home Screen app.")).toBeInTheDocument();
  });

  it('Use in the browser anyway shows the app for this tab', async () => {
    renderGate(true, fakeWin(false));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Use in the browser anyway' }));
    expect(screen.getByText('the app')).toBeInTheDocument();
    expect(sessionStorage.getItem('daily-rep-browser-ok')).toBe('1');
  });

  it('a tab that already chose the browser skips the guide', () => {
    sessionStorage.setItem('daily-rep-browser-ok', '1');
    renderGate(true, fakeWin(false));
    expect(screen.getByText('the app')).toBeInTheDocument();
  });

  it('PC build never shows the guide', () => {
    renderGate(false, fakeWin(false));
    expect(screen.getByText('the app')).toBeInTheDocument();
  });
});

describe('Today in the browser', () => {
  const renderToday = (phoneOnly: boolean) =>
    render(
      <ServicesProvider services={createAppServices(makeTestDb(), Date.now, { phoneOnly })}>
        <MemoryRouter><TodayScreen /></MemoryRouter>
      </ServicesProvider>,
    );
  const WARNING = "In the browser your data can be deleted, and it won't move to the Home Screen app.";

  it('Today warns in the browser', async () => {
    renderToday(true);
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
  });

  it('Today in the PC build has no browser warning', async () => {
    renderToday(false);
    await screen.findByRole('link', { name: 'Settings' });
    expect(screen.queryByText(WARNING)).toBeNull();
  });
});
