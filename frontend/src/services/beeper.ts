import { logger } from '../lib/logger';

export interface Beeper {
  // Browsers (iOS especially) only allow audio after a user tap; call this from inside one.
  unlock(): void;
  beep(): void;
}

// The parts of `window` the beeper needs, so tests can hand in a fake audio context.
export interface AudioHost {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

const TONE_HZ = 880;
const TONE_S = 0.12;
const VIBRATE_MS = 100;

// Tones are generated, not loaded from files, so they work offline with nothing extra to cache.
export function createWebBeeper(host: AudioHost = window as unknown as AudioHost): Beeper {
  let ctx: AudioContext | null = null;

  function context(): AudioContext | null {
    if (ctx) return ctx;
    const Ctor = host.AudioContext ?? host.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    return ctx;
  }

  return {
    unlock() {
      try {
        const c = context();
        if (c && c.state === 'suspended') void c.resume();
      } catch (err) {
        logger.error('beeper.unlock', err);
      }
    },

    beep() {
      try {
        // A vibration helps where it exists (Android); iPhone Safari has no vibrate and skips it.
        if (typeof navigator !== 'undefined') navigator.vibrate?.(VIBRATE_MS);
        const c = context();
        if (!c) return;
        const t = c.currentTime;
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.frequency.value = TONE_HZ;
        // Short ramps avoid the click a hard start/stop makes.
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + TONE_S);
        osc.connect(gain).connect(c.destination);
        osc.start(t);
        osc.stop(t + TONE_S + 0.01);
      } catch (err) {
        logger.error('beeper.beep', err);
      }
    },
  };
}
