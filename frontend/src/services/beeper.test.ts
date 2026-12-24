import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebBeeper } from './beeper';

// Fake timers keep the stall check (see beeper.stall.test.ts) from running after a test is over.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

interface Tone { type: string; hz: number; start: number; stop: number }

function fakeAudio(initialState = 'suspended') {
  const started: number[] = [];
  const tones: Tone[] = [];
  const peaks: number[] = [];
  const resumed = vi.fn(() => Promise.resolve());
  class FakeContext {
    state = initialState;
    currentTime = 5;
    destination = {};
    resume = resumed;
    suspend = () => Promise.resolve();
    createOscillator() {
      const tone: Tone = { type: 'sine', hz: 0, start: -1, stop: -1 };
      tones.push(tone);
      return {
        set type(v: string) { tone.type = v; },
        frequency: { set value(v: number) { tone.hz = v; } },
        connect: (n: unknown) => n,
        start: (t: number) => { tone.start = t; started.push(t); },
        stop: (t: number) => { tone.stop = t; },
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: (v: number) => { if (v > 0.01) peaks.push(v); } },
        connect: (n: unknown) => n,
        disconnect: () => {},
      };
    }
  }
  return { Ctor: FakeContext as unknown as typeof AudioContext, started, resumed, tones, peaks };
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

  it('beep is a 1500 Hz square tone lasting 0.2 s, so it cuts through music', () => {
    const audio = fakeAudio();
    createWebBeeper({ AudioContext: audio.Ctor }).beep();
    expect(audio.tones).toHaveLength(1);
    const [tone] = audio.tones;
    expect(tone).toMatchObject({ type: 'square', hz: 1500, start: 5 });
    expect(tone.stop).toBeCloseTo(5.21, 5);
    expect(audio.peaks).toEqual([0.35]);
  });

  it('done plays two rising notes back to back', () => {
    const audio = fakeAudio();
    createWebBeeper({ AudioContext: audio.Ctor }).done();
    expect(audio.tones.map((t) => [t.type, t.hz])).toEqual([['square', 1500], ['square', 2000]]);
    expect(audio.tones[0].start).toBe(5);
    expect(audio.tones[1].start).toBeCloseTo(5.15, 5);
  });

  it('unlock sets the iOS audio session to transient so music ducks under the beeps', () => {
    const audio = fakeAudio();
    const nav = { audioSession: { type: 'auto' } };
    createWebBeeper({ AudioContext: audio.Ctor }, nav).unlock();
    expect(nav.audioSession.type).toBe('transient');
  });

  it('unlock works where there is no audio session API', () => {
    const audio = fakeAudio();
    expect(() => createWebBeeper({ AudioContext: audio.Ctor }, {}).unlock()).not.toThrow();
    expect(audio.resumed).toHaveBeenCalled();
  });

  // iOS moves the context to 'interrupted' when a notification, Siri, another app's audio or the screen
  // going off takes the audio over; resuming only 'suspended' left every later beep silent.
  it('unlock resumes an interrupted audio context', () => {
    const audio = fakeAudio('interrupted');
    createWebBeeper({ AudioContext: audio.Ctor }).unlock();
    expect(audio.resumed).toHaveBeenCalled();
  });

  it('beep tries to resume a context that is not running, then plays', () => {
    const audio = fakeAudio('interrupted');
    createWebBeeper({ AudioContext: audio.Ctor }).beep();
    expect(audio.resumed).toHaveBeenCalled();
    expect(audio.started).toEqual([5]);
  });

  it('done tries to resume a context that is not running', () => {
    const audio = fakeAudio('suspended');
    createWebBeeper({ AudioContext: audio.Ctor }).done();
    expect(audio.resumed).toHaveBeenCalled();
  });

  it('a running context is not resumed again', () => {
    const audio = fakeAudio('running');
    const beeper = createWebBeeper({ AudioContext: audio.Ctor });
    beeper.unlock();
    beeper.beep();
    expect(audio.resumed).not.toHaveBeenCalled();
  });

  it('a refused resume is logged, never thrown, and the beep is still attempted', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const audio = fakeAudio('interrupted');
    audio.resumed.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
    createWebBeeper({ AudioContext: audio.Ctor }).beep();
    expect(audio.started).toEqual([5]);
    await Promise.resolve();
    await Promise.resolve();
    expect(error).toHaveBeenCalled();
  });

  it('done without Web Audio does nothing and does not throw', () => {
    expect(() => createWebBeeper({}).done()).not.toThrow();
  });
});
