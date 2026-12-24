import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLongPress } from './useLongPress';

const onHold = vi.fn();
const onClick = vi.fn();
function Row() {
  return <button type="button" {...useLongPress(onHold)} onClick={onClick}>row</button>;
}
const row = () => screen.getByRole('button');
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); });
afterEach(() => vi.useRealTimers());

describe('useLongPress', () => {
  it('a hold fires once, and letting go does not also click', () => {
    render(<Row />);
    fireEvent.pointerDown(row(), { clientX: 5, clientY: 5 });
    wait(600);
    expect(onHold).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(row());
    fireEvent.click(row());
    expect(onClick).not.toHaveBeenCalled();
  });
  it('the next normal tap after a hold works again', () => {
    render(<Row />);
    fireEvent.pointerDown(row());
    wait(600);
    fireEvent.pointerUp(row());
    fireEvent.pointerDown(row());
    fireEvent.pointerUp(row());
    fireEvent.click(row());
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('a short tap clicks and never holds', () => {
    render(<Row />);
    fireEvent.pointerDown(row());
    wait(200);
    fireEvent.pointerUp(row());
    fireEvent.click(row());
    wait(1000);
    expect(onHold).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('a moving finger (scroll or day swipe) cancels it', () => {
    render(<Row />);
    // jsdom's pointer events drop clientX/clientY; a mouse event under the same name keeps them.
    fireEvent(row(), new MouseEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 }));
    fireEvent(row(), new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 30 }));
    wait(1000);
    expect(onHold).not.toHaveBeenCalled();
  });
  it('a finger that only wobbles still holds', () => {
    render(<Row />);
    fireEvent(row(), new MouseEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 }));
    fireEvent(row(), new MouseEvent('pointermove', { bubbles: true, clientX: 9, clientY: 8 }));
    wait(1000);
    expect(onHold).toHaveBeenCalledTimes(1);
  });
  it('the browser taking over the touch for scrolling cancels it', () => {
    render(<Row />);
    fireEvent.pointerDown(row());
    fireEvent.pointerCancel(row());
    wait(1000);
    expect(onHold).not.toHaveBeenCalled();
  });
  it('leaving the screen mid-hold cancels it', () => {
    const { unmount } = render(<Row />);
    fireEvent.pointerDown(row());
    unmount();
    wait(1000);
    expect(onHold).not.toHaveBeenCalled();
  });
});
