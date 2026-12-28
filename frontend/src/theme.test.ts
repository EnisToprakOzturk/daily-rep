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

  const rule = (selector: string) => new RegExp(`^\\${selector} \\{([^}]*)\\}`, 'm').exec(theme)?.[1] ?? '';

  it('floats above the home indicator, and a little above the edge on phones without one', () => {
    // 34 - 10 = 24 px on the owner's iPhone. The viewport gap must not take the space away.
    expect(theme).toContain('--tab-pad-bottom: max(calc(env(safe-area-inset-bottom) - 10px), 12px);');
    expect(rule('.tab-bar')).toMatch(/bottom: 0;/);
  });

  it('a tap just beside the bar does nothing: a habit half hidden there must not be ticked', () => {
    expect(rule('.tab-bar')).not.toMatch(/pointer-events/);
    // Only the fade above the bar, where the page can still be read, lets taps through.
    expect(rule('.tab-bar::before')).toMatch(/pointer-events: none;/);
  });

  it('is solid: the yellow of an open tab would get lost over a yellow card', () => {
    expect(rule('.tab-pill')).toMatch(/background: var\(--surface\);/);
    expect(rule('.tab-pill')).not.toMatch(/backdrop-filter/);
  });

  it('leaves room at the end of a page for the bar and the fade above it', () => {
    expect(rule('.app-main')).toMatch(/padding-bottom: calc\(var\(--tab-height\) \+ var\(--tab-pad-bottom\) \+ var\(--tab-fade\) \+ 4px\);/);
  });
});
