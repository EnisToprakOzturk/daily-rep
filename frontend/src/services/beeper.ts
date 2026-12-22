import { logger } from '../lib/logger';

export interface Beeper {
  // Browsers (iOS especially) only allow audio after a user tap; call this from inside one.
  unlock(): void;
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

// WHY square at 1.5 kHz: its harmonics sit above most music, so it stays audible with music playing,
// where the old 880 Hz sine was masked. Square waves are loud for their gain, so the peak stays at 0.35.
const WAVE: OscillatorType = 'square';
const BEEP_HZ = 1500;
const BEEP_S = 0.2;
const DONE_HZ = [1500, 2000] as const;
const DONE_NOTE_S = 0.15;
const PEAK_GAIN = 0.35;
const VIBRATE_MS = 100;

const defaultNav = (): AudioNav => (typeof navigator === 'undefined' ? {} : (navigator as unknown as AudioNav));

// Tones are generated, not loaded from files, so they work offline with nothing extra to cache.
export function createWebBeeper(host: AudioHost = window as unknown as AudioHost, nav: AudioNav = defaultNav()): Beeper {
  let ctx: AudioContext | null = null;

  function context(): AudioContext | null {
    // A closed context can never play again; start a fresh one.
    if (ctx && ctx.state !== 'closed') return ctx;
    const Ctor = host.AudioContext ?? host.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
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
        const c = context();
        if (c) wake(c, 'beeper.unlock');
      } catch (err) {
        logger.error('beeper.unlock', err);
      }
    },

    beep() {
      try {
        // A vibration helps where it exists (Android); iPhone Safari has no vibrate and skips it.
        nav.vibrate?.(VIBRATE_MS);
        const c = context();
        if (!c) return;
        wake(c, 'beeper.beep');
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
        wake(c, 'beeper.done');
        // Rising two-note chime: different enough from the 3-2-1 ticks to mean "finished".
        DONE_HZ.forEach((hz, i) => tone(c, hz, c.currentTime + i * DONE_NOTE_S, DONE_NOTE_S));
      } catch (err) {
        logger.error('beeper.done', err);
      }
    },
  };
}
