import { useState, type ReactNode } from 'react';
import { useServices } from '../services/container';
import { BROWSER_WARNING, isInstalled, type InstallWindow } from '../lib/installed';
import { logger } from '../lib/logger';
import './InstallGate.css';

const BROWSER_OK_KEY = 'daily-rep-browser-ok';

// Per tab on purpose: every new browser visit sees the guide again, so the warning is never forgotten.
function browserChosen(): boolean {
  try {
    return sessionStorage.getItem(BROWSER_OK_KEY) === '1';
  } catch (err) {
    logger.error('InstallGate.browserChosen', err);
    return false;
  }
}

interface Props {
  children: ReactNode;
  // Injected for tests: jsdom has no matchMedia.
  win?: InstallWindow;
}

export default function InstallGate({ children, win }: Props) {
  const { phoneOnly } = useServices();
  const [chose, setChose] = useState(browserChosen);
  if (!phoneOnly || chose || isInstalled(win)) return <>{children}</>;

  const useBrowser = () => {
    try {
      sessionStorage.setItem(BROWSER_OK_KEY, '1');
    } catch (err) {
      // Private mode can refuse storage: still let them in for this view.
      logger.error('InstallGate.useBrowser', err);
    }
    setChose(true);
  };

  return (
    <div className="install-gate">
      <h1>Add Daily Rep to your Home Screen</h1>
      <h2 id="install-iphone">iPhone</h2>
      <ol aria-labelledby="install-iphone">
        <li>Tap Share</li>
        <li>Add to Home Screen</li>
        <li>Open Daily Rep from your Home Screen</li>
      </ol>
      <h2 id="install-android">Android</h2>
      <ol aria-labelledby="install-android">
        <li>Tap ⋮</li>
        <li>Add to Home screen or Install app</li>
        <li>Open Daily Rep from your Home Screen</li>
      </ol>
      <button type="button" className="install-browser" onClick={useBrowser}>Use in the browser anyway</button>
      <p className="install-warning">{BROWSER_WARNING}</p>
    </div>
  );
}
