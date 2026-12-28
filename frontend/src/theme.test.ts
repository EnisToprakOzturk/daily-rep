import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const theme = readFileSync('src/theme.css', 'utf8').replace(/\r/g, '');

// jsdom has no layout, so the rule itself is checked. Seen on an iPhone 2026-12-28: on a page shorter than
// the screen the tab bar stood up to 48px higher than on a long one.
describe('the tab bar', () => {
  it('stays in one place: every page is as tall as the whole screen, also where iOS reports it shorter', () => {
    const app = /^\.app \{([^}]*)\}/m.exec(theme)![1];
    expect(app).toMatch(/min-height: calc\(100% \+ var\(--viewport-gap\)\);/);
  });

  it('has the size of a standard iPhone tab bar: 49 for the buttons, and the whole safe area below', () => {
    // Measured against YouTube Music on the owner's iPhone. The viewport gap must not take the space away.
    expect(theme).toContain('--tab-height: 49px;');
    expect(theme).toContain('--tab-pad-bottom: max(env(safe-area-inset-bottom), 6px);');
  });
});
