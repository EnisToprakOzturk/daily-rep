import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToday } from './useToday';

afterEach(() => vi.useRealTimers());

describe('useToday', () => {
  it('advances at local midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 11, 23, 59, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-11-11');
    act(() => { vi.advanceTimersByTime(2 * 60 * 1000); });
    expect(result.current).toBe('2026-11-12');
  });

  it('updates on visibilitychange after the date changed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 11, 12, 0, 0));
    const { result } = renderHook(() => useToday());
    // Simulates a suspended PWA: the clock jumps without timers firing.
    vi.setSystemTime(new Date(2026, 10, 13, 8, 0, 0));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(result.current).toBe('2026-11-13');
  });
});
