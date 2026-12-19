import { useRef, type TouchEvent } from 'react';

// A swipe must be clearly sideways and long enough that scrolling the page or tapping a checkbox
// never counts as one.
const MIN_DX = 60;

export function useSwipe({ onLeft, onRight }: { onLeft: () => void; onRight: () => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      // Dragging inside a text field moves the cursor or selects text; it must never flip the day.
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) {
        start.current = null;
        return;
      }
      const t = e.touches[0];
      start.current = t ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd(e: TouchEvent) {
      const from = start.current;
      const t = e.changedTouches[0];
      start.current = null;
      if (!from || !t) return;
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      if (Math.abs(dx) < MIN_DX || Math.abs(dx) <= 2 * Math.abs(dy)) return;
      if (dx < 0) onLeft(); else onRight();
    },
  };
}
