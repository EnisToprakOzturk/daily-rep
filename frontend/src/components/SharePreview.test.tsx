import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Picture } from '../services/pictures/picture';
import SharePreview from './SharePreview';

const best: Picture = { kind: 'best', look: 'yellow', heading: 'Personal best', big: '80', unit: 'kg', title: 'Bench press', date: '3 October 2026', note: '' };
const line: Picture = { kind: 'line', look: 'dark', title: 'Bench press', from: '60', to: '80 kg', points: [], caption: '20 kg heavier' };
const make = vi.fn(async (p: Picture, name: string) => new File([p.kind], name, { type: 'image/png' }));

const share = vi.fn();
beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${n++}`);
  URL.revokeObjectURL = vi.fn();
  share.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { share, canShare: () => true });
});
afterEach(() => {
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});
const show = (pictures: Picture[], maker = make) => {
  const onClose = vi.fn();
  return { onClose, ...render(<SharePreview pictures={pictures} date="2026-12-27" onClose={onClose} make={maker} />) };
};
const sent = async () => (share.mock.calls[0][0] as { files: File[] }).files[0].text();

describe('SharePreview', () => {
  it('shows the first picture, and sends the one in view', async () => {
    const user = userEvent.setup();
    show([best, line]);
    expect(await screen.findByRole('img', { name: /Personal best: Bench press/ })).toHaveAttribute('src', 'blob:0');
    expect(screen.getByRole('button', { name: 'Look 1' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Look 2' }));
    expect(screen.getByRole('button', { name: 'Look 2' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await sent()).toBe('line');
    expect((share.mock.calls[0][0] as { files: File[] }).files[0].name).toBe('daily-rep-bench-press-2026-12-27.png');
  });

  it('a tap on a dot counts at once, whatever the strip reports on the way', async () => {
    const { container } = show([best, line]);
    await screen.findByRole('img', { name: /Personal best/ });
    const strip = container.querySelector<HTMLElement>('.share-strip')!;
    Object.defineProperties(strip, { scrollWidth: { value: 720 }, clientWidth: { value: 390 } });
    // A browser: a smooth scroll starts by reporting where it was, any other is there at once.
    strip.scrollTo = ((o: ScrollToOptions) => {
      strip.scrollLeft = o.behavior === 'smooth' ? 10 : o.left!;
      fireEvent.scroll(strip);
    }) as typeof strip.scrollTo;
    fireEvent.click(screen.getByRole('button', { name: 'Look 2' }));
    expect(screen.getByRole('button', { name: 'Look 2' })).toHaveAttribute('aria-pressed', 'true');
    // And a swipe back is noticed.
    strip.scrollLeft = 0;
    fireEvent.scroll(strip);
    expect(screen.getByRole('button', { name: 'Look 1' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has nothing to swipe with one picture', async () => {
    show([best]);
    await screen.findByRole('img');
    expect(screen.queryByRole('button', { name: /Look/ })).toBeNull();
    expect(screen.queryByText('Swipe for another look')).toBeNull();
  });

  it('two quick taps send one picture', async () => {
    let done = () => {};
    share.mockReturnValue(new Promise<void>((r) => { done = r; }));
    show([best]);
    await screen.findByRole('img');
    const button = screen.getByRole('button', { name: 'Share' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(share).toHaveBeenCalledTimes(1);
    await act(async () => done());
  });

  it('closing the share sheet is not an error, a real failure is', async () => {
    const user = userEvent.setup();
    show([best]);
    await screen.findByRole('img');
    share.mockRejectedValueOnce(new DOMException('x', 'AbortError'));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.queryByRole('alert')).toBeNull();
    share.mockRejectedValueOnce(new Error('no'));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't share. Try again.");
  });

  it('says so when the picture cannot be made, and Back still works', async () => {
    const { onClose } = show([best], vi.fn().mockRejectedValue(new Error('no canvas')));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't make the picture.");
    expect(screen.getByRole('button', { name: 'Share' })).toBeDisabled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps its pictures when the day changes while it is open', async () => {
    const maker = vi.fn((p: Picture, name: string) => make(p, name));
    const { rerender } = show([best], maker);
    await screen.findByRole('img');
    // Midnight passes and the screen behind it renders again.
    rerender(<SharePreview pictures={[best]} date="2026-12-28" onClose={() => {}} make={maker} />);
    expect(maker).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect((share.mock.calls[0][0] as { files: File[] }).files[0].name).toBe('daily-rep-bench-press-2026-12-27.png');
    await act(async () => {});
  });

  it('frees the pictures when it closes', async () => {
    const { unmount } = show([best, line]);
    await screen.findByRole('img', { name: /Personal best/ });
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
