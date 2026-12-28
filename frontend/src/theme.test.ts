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

  it('keeps its buttons a little above the screen edge, whatever height iOS reports', () => {
    // 34 (the iPhone's safe area) - 14 = 20 px. The gap must not take that away: the bar already stands on the real edge.
    const pad = /--tab-pad-bottom: (.*);/.exec(theme)![1];
    expect(pad).toBe('max(calc(env(safe-area-inset-bottom) - 14px), 6px)');
  });
});
