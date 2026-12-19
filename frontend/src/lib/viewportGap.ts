import { logger } from './logger';

export interface ViewportInfo {
  standalone: boolean;
  screenWidth: number;
  screenHeight: number;
  innerWidth: number;
  innerHeight: number;
}

// Above this it is not the viewport bug but something real, e.g. the keyboard.
const MAX_PLAUSIBLE_GAP = 120;

/**
 * How far the home-screen app's viewport stops short of the screen's bottom edge.
 * WHY: on the owner's iPhone the installed app's viewport ends ~48px above the screen
 * while env(safe-area-inset-bottom) still reports 34px, so the tab bar floated over a dark
 * strip and padded for a home indicator it no longer touched.
 */
export function bottomGap(v: ViewportInfo): number {
  if (!v.standalone) return 0;
  if (v.innerWidth > v.innerHeight) return 0;
  const screenLong = Math.max(v.screenWidth, v.screenHeight);
  const gap = Math.round(screenLong - v.innerHeight);
  return gap > 0 && gap <= MAX_PLAUSIBLE_GAP ? gap : 0;
}

function readViewport(): ViewportInfo {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    standalone: nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  };
}

/** Publishes the gap as --viewport-gap and keeps it current across rotation and resizes. */
export function trackViewportGap(): void {
  const apply = () => {
    try {
      const info = readViewport();
      const gap = bottomGap(info);
      const root = document.documentElement;
      root.style.setProperty('--viewport-gap', `${gap}px`);
      // Paints the strip under the bar in the bar's colour instead of the page's.
      root.classList.toggle('has-viewport-gap', gap > 0);
      logger.debug('trackViewportGap', 'measured', { gap, ...info });
    } catch (err) {
      logger.error('trackViewportGap', err);
    }
  };
  apply();
  window.addEventListener('resize', apply);
}
