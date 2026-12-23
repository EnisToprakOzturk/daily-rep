import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useViewScroll } from './useViewScroll';

afterEach(() => vi.restoreAllMocks());

it('opens a view at the top and returns the list to where it was', () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1850);
  const { result, rerender } = renderHook(({ open }) => useViewScroll(open), { initialProps: { open: false } });
  expect(scrollTo).not.toHaveBeenCalled();
  act(() => result.current());
  rerender({ open: true });
  expect(scrollTo.mock.calls).toEqual([[0, 0]]);
  rerender({ open: false });
  expect(scrollTo.mock.calls).toEqual([[0, 0], [0, 1850]]);
});
