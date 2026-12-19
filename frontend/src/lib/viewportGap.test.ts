import { describe, expect, it } from 'vitest';
import { bottomGap, type ViewportInfo } from './viewportGap';

const iphone13 = (over: Partial<ViewportInfo> = {}): ViewportInfo => ({
  standalone: true, screenWidth: 390, screenHeight: 844, innerWidth: 390, innerHeight: 844, ...over,
});

describe('bottomGap', () => {
  it('is 0 when the home-screen app fills the whole screen', () => {
    expect(bottomGap(iphone13())).toBe(0);
  });

  it('is the missing height when the app stops short of the screen bottom', () => {
    expect(bottomGap(iphone13({ innerHeight: 796 }))).toBe(48);
  });

  it('is 0 in a Safari tab, where browser bars legitimately take space', () => {
    expect(bottomGap(iphone13({ standalone: false, innerHeight: 700 }))).toBe(0);
  });

  it('is 0 in landscape', () => {
    expect(bottomGap(iphone13({ innerWidth: 844, innerHeight: 350 }))).toBe(0);
  });

  it('ignores implausibly large gaps, like the keyboard being open', () => {
    expect(bottomGap(iphone13({ innerHeight: 500 }))).toBe(0);
  });
});
