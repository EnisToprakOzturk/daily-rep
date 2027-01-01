import { useServices } from '../services/container';

export const BROWSER_WARNING = "In the browser your data can be deleted, and it won't move to the Home Screen app.";

export type InstallWindow = Pick<Window, 'matchMedia'> & { navigator: { standalone?: boolean } };

// The app asks for standalone; a browser that can't show that may open the installed app in one of the others.
const APP_MODES = ['standalone', 'minimal-ui', 'fullscreen'];

// Home Screen app vs a browser tab. On iPhone their storage is separate, and Safari may delete a tab's data
// after 7 days unused, so the phone-only build steers people to install first.
export function isInstalled(win: InstallWindow = window as unknown as InstallWindow): boolean {
  if (win.navigator.standalone === true) return true;
  // matchMedia is missing in some test DOMs and very old browsers: treat that as "not installed".
  return typeof win.matchMedia === 'function' && APP_MODES.some((mode) => win.matchMedia(`(display-mode: ${mode})`).matches);
}

export function useInBrowser(win?: InstallWindow): boolean {
  const { phoneOnly } = useServices();
  return phoneOnly && !isInstalled(win);
}
