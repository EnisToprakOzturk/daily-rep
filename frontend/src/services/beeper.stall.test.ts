import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebBeeper, type AudioPage } from './beeper';

// Behaves like an iPhone's audio: the clock only moves while the context runs, a tone is heard only when
// the clock passes its start, and a "stalled" context says 'running' while its clock stands still.
class PhoneAudio {
  static all: PhoneAudio[] = [];
  static heard: number[] = [];
  static curable = true;
  state = 'suspended';
  stalled = false;
  destination = {};
  private t = 0;
  private pending: { start: number; connected: boolean }[] = [];
  private timer = setInterval(() => this.advance(), 10);

  constructor() { PhoneAudio.all.push(this); }
  get currentTime() { return this.t; }
  private advance() {
    if (this.state !== 'running' || this.stalled) return;
    this.t += 0.01;
    this.pending = this.pending.filter((p) => {
      if (p.start > this.t) return true;
      if (p.connected) PhoneAudio.heard.push(Date.now());
      return false;
    });
  }
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
    if (PhoneAudio.curable) this.stalled = false;
  });
  close = vi.fn(async () => { this.state = 'closed'; clearInterval(this.timer); });
  createOscillator() {
    const tone = { start: 0, connected: true };
    return {
      type: 'sine', frequency: { value: 0 }, tone, connect: (g: { tone?: unknown }) => { g.tone = tone; return g; },
      start: (at: number) => { tone.start = at; this.pending.push(tone); }, stop: () => {},
    };
  }
  createGain() {
    const node = {
      tone: undefined as { connected: boolean } | undefined,
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: (n: unknown) => n,
      disconnect: () => { if (node.tone) node.tone.connected = false; },
    };
    return node;
  }
}

function fakePage() {
  let onChange = () => {};
  const page: AudioPage & { show(): void; hide(): void } = {
    visibilityState: 'visible',
    addEventListener: (_type, fn) => { onChange = fn; },
    hide() { page.visibilityState = 'hidden'; onChange(); },
    show() { page.visibilityState = 'visible'; onChange(); },
  };
  return page;
}

function setup() {
  const page = fakePage();
  const beeper = createWebBeeper({ AudioContext: PhoneAudio as unknown as typeof AudioContext }, {}, page);
  return { beeper, page };
}
const audio = () => PhoneAudio.all[PhoneAudio.all.length - 1];
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function countdown(beeper: ReturnType<typeof createWebBeeper>) {
  for (let i = 0; i < 3; i++) { beeper.beep(); await wait(1000); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  PhoneAudio.all = [];
  PhoneAudio.heard = [];
  PhoneAudio.curable = true;
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('createWebBeeper when the iPhone audio stalls', () => {
  it('healthy audio plays all three beeps and is never restarted', async () => {
    const { beeper } = setup();
    beeper.unlock();
    await wait(1000);
    beeper.prepare();
    await wait(5000);
    await countdown(beeper);
    expect(PhoneAudio.heard).toHaveLength(3);
    expect(audio().suspend).not.toHaveBeenCalled();
  });

  it('a stall found by prepare() is fixed before the countdown, so all three beeps are on time', async () => {
    const { beeper } = setup();
    beeper.unlock();
    await wait(1000);
    audio().stalled = true;
    beeper.prepare();
    await wait(5000);
    const from = Date.now();
    await countdown(beeper);
    expect(PhoneAudio.heard.map((at) => Math.floor((at - from) / 1000))).toEqual([0, 1, 2]);
    expect(PhoneAudio.heard.every((at) => (at - from) % 1000 <= 50)).toBe(true);
  });

  it('a stall in the middle of a countdown is fixed by the next beep', async () => {
    const { beeper } = setup();
    beeper.unlock();
    await wait(1000);
    audio().stalled = true;
    const from = Date.now();
    await countdown(beeper);
    expect(PhoneAudio.heard.map((at) => Math.floor((at - from) / 1000))).toEqual([0, 1, 2]);
  });

  it('beeps that could not play are dropped, not played in a burst later', async () => {
    PhoneAudio.curable = false;
    const { beeper } = setup();
    beeper.unlock();
    await wait(1000);
    audio().stalled = true;
    await countdown(beeper);
    await wait(2000);
    audio().stalled = false;
    await wait(1000);
    expect(PhoneAudio.heard).toHaveLength(0);
  });

  it('when a restart does not help, the next tap starts fresh audio', async () => {
    PhoneAudio.curable = false;
    const { beeper } = setup();
    beeper.unlock();
    await wait(1000);
    audio().stalled = true;
    beeper.prepare();
    await wait(2000);
    beeper.unlock();
    await wait(1000);
    expect(PhoneAudio.all).toHaveLength(2);
    expect(PhoneAudio.all[0].close).toHaveBeenCalled();
    await countdown(beeper);
    expect(PhoneAudio.heard).toHaveLength(3);
  });

  it('coming back to the app restarts the audio, even when it claims to run', async () => {
    const { beeper, page } = setup();
    beeper.unlock();
    await wait(1000);
    page.hide();
    page.show();
    await wait(1000);
    expect(audio().suspend).toHaveBeenCalledTimes(1);
    expect(audio().state).toBe('running');
    await countdown(beeper);
    expect(PhoneAudio.heard).toHaveLength(3);
  });

  it('without Web Audio, prepare does nothing and does not throw', () => {
    expect(() => createWebBeeper({}).prepare()).not.toThrow();
  });
});
