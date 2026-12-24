import { useCallback, useEffect, useRef, type PointerEvent } from 'react';

const HOLD_MS = 500;
// A resting finger wobbles a little; more than this is a scroll or a day swipe.
const MAX_MOVE_PX = 10;

// Letting go after a hold must do nothing else. WHY on window: the held row is usually gone by then,
// so the click can land on whatever took its place.
function swallowNextClick(): void {
  const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); clear(); };
  const clear = () => {
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', clear, true);
  };
  window.addEventListener('click', swallow, true);
  window.addEventListener('pointerdown', clear, true);
}

export function useLongPress(onHold: () => void) {
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const cancel = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  return {
    onPointerDown(e: PointerEvent) {
      cancel();
      if (e.button > 0) return;
      const timer = setTimeout(() => {
        press.current = null;
        swallowNextClick();
        onHold();
      }, HOLD_MS);
      press.current = { timer, x: e.clientX, y: e.clientY };
    },
    onPointerMove(e: PointerEvent) {
      const from = press.current;
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MAX_MOVE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
  };
}
