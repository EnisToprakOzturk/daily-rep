import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWebBeeper } from './beeper';

afterEach(() => vi.restoreAllMocks());

function fakeAudio() {
  const started: number[] = [];
  const resumed = vi.fn(() => Promise.resolve());
  class FakeContext {
    state = 'suspended';
    currentTime = 5;
    destination = {};
    resume = resumed;
    createOscillator() {
      return { frequency: { value: 0 }, connect: (n: unknown) => n, start: (t: number) => started.push(t), stop: () => {} };
    }
    createGain() {
      return { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (n: unknown) => n };
    }
  }
  return { Ctor: FakeContext as unknown as typeof AudioContext, started, resumed };
}

describe('createWebBeeper', () => {
  it('without Web Audio, beep and unlock do nothing and do not throw', () => {
    const beeper = createWebBeeper({});
    expect(() => { beeper.unlock(); beeper.beep(); }).not.toThrow();
  });

  it('unlock resumes a suspended audio context (iOS needs this inside a tap)', () => {
    const audio = fakeAudio();
    createWebBeeper({ AudioContext: audio.Ctor }).unlock();
    expect(audio.resumed).toHaveBeenCalled();
  });

  it('beep plays a tone now', () => {
    const audio = fakeAudio();
    createWebBeeper({ AudioContext: audio.Ctor }).beep();
    expect(audio.started).toEqual([5]);
  });

  it('a failing audio context is logged, never thrown', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = class { constructor() { throw new Error('no audio device'); } } as unknown as typeof AudioContext;
    expect(() => createWebBeeper({ AudioContext: Broken }).beep()).not.toThrow();
    expect(console.error).toHaveBeenCalled();
  });
});
