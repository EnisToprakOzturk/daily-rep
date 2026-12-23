import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * For a screen that swaps its list for a detail view on the same page. The browser keeps the scroll position, so
 * a row tapped far down would open its view somewhere in the middle.
 * Call the returned function when opening, while the list is still on screen.
 */
export function useViewScroll(open: boolean): () => void {
  const listAt = useRef(0);
  const wasOpen = useRef(open);

  useLayoutEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    window.scrollTo(0, open ? 0 : listAt.current);
  }, [open]);

  return useCallback(() => { listAt.current = window.scrollY; }, []);
}
