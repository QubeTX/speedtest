import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const foundation = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const instrument = readFileSync(new URL('../views/instrument.css', import.meta.url), 'utf8');
const panels = import.meta.glob('../components/mechanism/*.svg', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>;

describe('paper and instrument finishes', () => {
  it('keeps a warm light canvas and avoids pure white in the instrument and controls', () => {
    expect(foundation).toContain('--bg: #faf8f3');
    // Increasing brightness on a whole button clips its light lettering to white.
    expect(instrument).not.toMatch(/\.\S+-key:hover\s*\{[^}]*brightness\(/);
    expect(Object.keys(panels).length).toBeGreaterThanOrEqual(6);
    for (const css of [foundation, instrument, ...Object.values(panels)]) {
      expect(/#(?:fff[0-9a-f]?|ffffff[0-9a-f]{0,2})\b|[:="]\s*white\b|255,\s*255,\s*255/i.test(css)).toBe(
        false,
      );
    }
  });
});
