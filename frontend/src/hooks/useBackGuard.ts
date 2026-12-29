import { useCallback, useEffect, useRef } from 'react';

/**
 * For a view that holds unsaved work. The phone's Back (a swipe on iPhone) would leave the page and lose it, so an
 * extra history step takes the Back instead and onBack decides: true = stay, and guard the next Back too.
 * Call the returned function when the view closes by itself, so that step doesn't swallow a later Back.
 */
export function useBackGuard(onBack: () => boolean): () => void {
  const latest = useRef(onBack);
  const released = useRef(false);
  useEffect(() => { latest.current = onBack; });

  useEffect(() => {
    // The router keeps its own fields in the state, so they are copied along.
    const guard = () => {
      if (!window.history.state?.backGuard) window.history.pushState({ ...window.history.state, backGuard: true }, '');
    };
    const onPop = () => {
      if (!released.current && latest.current()) guard();
    };
    guard();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return useCallback(() => {
    released.current = true;
    if (window.history.state?.backGuard) window.history.back();
  }, []);
}
