import { logger } from '../lib/logger';

export interface Beeper {
  // Browsers (iOS especially) only allow audio after a user tap; call this from inside one.
  unlock(): void;
  // A countdown is close: checks that sound really works, while there is still time to repair it.
  prepare(): void;
  // Countdown tick (3-2-1).
  beep(): void;
  // A hold reached its target and ended by itself.
  done(): void;
}

// The parts of `window` the beeper needs, so tests can hand in a fake audio context.
export interface AudioHost {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

// The part of `navigator` the beeper needs. audioSession is the Audio Session API (iOS 17+ Safari).
export interface AudioNav {
  audioSession?: { type: string };
  vibrate?: (ms: number) => boolean;
}

// The part of `document` the beeper needs, to notice the app coming back to the screen.
export interface AudioPage {
  visibilityState: string;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
}

// WHY square at 1.5 kHz: its harmonics sit above most music, so it stays audible with music playing,
// where the old 880 Hz sine was masked. Square waves are loud for their gain, so the peak stays at 0.35.
const WAVE: OscillatorType = 'square';
const BEEP_HZ = 1500;
const BEEP_S = 0.2;
const DONE_HZ = [1500, 2000] as const;
const DONE_NOTE_S = 0.15;
const PEAK_GAIN = 0.35;
const VIBRATE_MS = 100;
// Working audio moves its clock well within CHECK_MS. All steps together stay under a second, so a repair
// that starts at "3" is over by "2".
const CHECK_MS = 200;
const RESTART_GAP_MS = 250;
const RECHECK_MS = 300;
// A beep later than this would be mistaken for the next number.
const STALE_MS = 900;

const defaultNav = (): AudioNav => (typeof navigator === 'undefined' ? {} : (navigator as unknown as AudioNav));
const defaultPage = (): AudioPage | null => (typeof document === 'undefined' ? null : document);

// Tones are generated, not loaded from files, so they work offline with nothing extra to cache.
export function createWebBeeper(host: AudioHost = window as unknown as AudioHost, nav: AudioNav = defaultNav(), page: AudioPage | null = defaultPage()): Beeper {
  let ctx: AudioContext | null = null;
  let checking = false;
  // Restarting didn't help. Only new audio can, and iOS lets that start only inside a tap.
  let broken = false;
  let wasHidden = false;

  function context(): AudioContext | null {
    // A closed context can never play again; start a fresh one.
    if (ctx && ctx.state !== 'closed') return ctx;
    const Ctor = host.AudioContext ?? host.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    checking = false;
    broken = false;
    return ctx;
  }

  // WHY any non-running state, not just 'suspended': iOS reports 'interrupted' after a notification, Siri,
  // another app's audio or the screen going off took the audio over, and stays there until resumed.
  // A refused resume (no tap yet) is logged; the tone is still scheduled and plays once audio is back.
  function wake(c: AudioContext, fn: string): void {
    if (c.state === 'running') return;
    const state = c.state;
    c.resume().catch((err: unknown) => logger.error(fn, err, { step: 'resume', state }));
  }

  // WHY not just trust 'running': after a lock, an app switch or another app's sound, iOS can keep saying
  // 'running' while the clock stands still and nothing is heard (WebKit bugs 263627, 276016, 283419).
  // resume() does nothing then; suspend followed by resume is what brings the sound back.
  function ensureAlive(c: AudioContext, fn: string): void {
    wake(c, fn);
    if (checking) return;
    checking = true;
    const before = c.currentTime;
    setTimeout(() => {
      if (c !== ctx) return;
      if (isAlive(c, before)) {
        checking = false;
        broken = false;
        return;
      }
      logger.debug(fn, 'audio is stalled, restarting it', { state: c.state, currentTime: c.currentTime });
      restart(c, fn);
    }, CHECK_MS);
  }

  function isAlive(c: AudioContext, since: number): boolean {
    return c.state === 'running' && c.currentTime > since;
  }

  // Timed steps instead of awaiting suspend(): on a stuck iPhone these promises may never settle.
  function restart(c: AudioContext, fn: string): void {
    checking = true;
    c.suspend().catch((err: unknown) => logger.error(fn, err, { step: 'suspend', state: c.state }));
    setTimeout(() => {
      if (c !== ctx) return;
      wake(c, fn);
      const before = c.currentTime;
      setTimeout(() => {
        if (c !== ctx) return;
        checking = false;
        broken = !isAlive(c, before);
        if (broken) logger.error(fn, new Error('Audio is still silent after a restart; the next tap starts new audio'), { state: c.state });
      }, RECHECK_MS);
    }, RESTART_GAP_MS);
  }

  function discard(c: AudioContext, fn: string): void {
    ctx = null;
    c.close().catch((err: unknown) => logger.error(fn, err, { step: 'close' }));
  }

  // Coming back from the lock screen or another app is when iOS audio stalls, and it can then be silent even
  // with a moving clock (WebKit bug 291892), which no check can see. So it is always restarted.
  page?.addEventListener('visibilitychange', () => {
    if (page.visibilityState !== 'visible') {
      wasHidden = true;
      return;
    }
    if (!wasHidden) return;
    wasHidden = false;
    if (!ctx || ctx.state === 'closed') return;
    try {
      restart(ctx, 'beeper.visible');
    } catch (err) {
      checking = false;
      logger.error('beeper.visible', err);
    }
  });

  function tone(c: AudioContext, hz: number, start: number, length: number): void {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = WAVE;
    osc.frequency.value = hz;
    // Short ramps avoid the click a hard start/stop makes.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + length + 0.01);
    // A stalled clock keeps the tone waiting; without this, missed beeps all play at once when sound returns.
    setTimeout(() => {
      if (c.currentTime <= start) gain.disconnect();
    }, STALE_MS);
  }

  return {
    unlock() {
      try {
        // 'transient' tells iOS these are short alerts: it lowers other audio (music) while one plays,
        // then brings it back. Side effect the owner accepted: beeps also sound with the silent switch on.
        if (nav.audioSession) nav.audioSession.type = 'transient';
      } catch (err) {
        logger.error('beeper.unlock', err, { step: 'audioSession' });
      }
      try {
        if (broken && ctx) discard(ctx, 'beeper.unlock');
        const c = context();
        if (c) ensureAlive(c, 'beeper.unlock');
      } catch (err) {
        logger.error('beeper.unlock', err);
      }
    },

    prepare() {
      try {
        const c = context();
        if (c) ensureAlive(c, 'beeper.prepare');
      } catch (err) {
        logger.error('beeper.prepare', err);
      }
    },

    beep() {
      try {
        // A vibration helps where it exists (Android); iPhone Safari has no vibrate and skips it.
        nav.vibrate?.(VIBRATE_MS);
        const c = context();
        if (!c) return;
        ensureAlive(c, 'beeper.beep');
        tone(c, BEEP_HZ, c.currentTime, BEEP_S);
      } catch (err) {
        logger.error('beeper.beep', err);
      }
    },

    done() {
      try {
        nav.vibrate?.(VIBRATE_MS * 2);
        const c = context();
        if (!c) return;
        ensureAlive(c, 'beeper.done');
        // Rising two-note chime: different enough from the 3-2-1 ticks to mean "finished".
        DONE_HZ.forEach((hz, i) => tone(c, hz, c.currentTime + i * DONE_NOTE_S, DONE_NOTE_S));
      } catch (err) {
        logger.error('beeper.done', err);
      }
    },
  };
}
