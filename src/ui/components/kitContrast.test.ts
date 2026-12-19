// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Kit colour and layout decisions from review-decks L4 / #6, checked against the CSS itself. */
const css = (file: string) => readFileSync(resolve(__dirname, file), 'utf8');

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const lum = ([r, g, b]: RGB) => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const contrast = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (fg: RGB, alpha: number, bg: RGB): RGB => fg.map((v, i) => v * alpha + bg[i] * (1 - alpha)) as RGB;

describe('kit contrast', () => {
  it('Toggle "ON" (white) sits on a track at least 4.5:1 across its middle', () => {
    const on = css('Toggle.module.css').match(/\.on \{[\s\S]*?linear-gradient\(180deg, (#[0-9a-f]{6}), (#[0-9a-f]{6}) 55%, (#[0-9a-f]{6})\)/i);
    expect(on).not.toBeNull();
    for (const stop of [on![2], on![3]]) expect(contrast([255, 255, 255], hex(stop))).toBeGreaterThanOrEqual(4.5);
  });

  it('the legal footer strip keeps moonstone text at 4.5:1 even over a light violet backdrop', () => {
    const strip = css('ScreenFrame.module.css').match(/\.footer \{[\s\S]*?rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\), rgb\(\d+ \d+ \d+ \/ ([\d.]+)\) 70%/);
    expect(strip).not.toBeNull();
    const base: RGB = [Number(strip![1]), Number(strip![2]), Number(strip![3])];
    const weakest = Math.min(Number(strip![4]), Number(strip![5]));
    const backdrop = hex('#8a7fd0');
    expect(contrast(hex('#aeb6d6'), over(base, weakest, backdrop))).toBeGreaterThanOrEqual(4.5);
  });

  it('ProgressBar text (white) sits on a capsule that keeps 4.5:1 over the brightest fill and gloss', () => {
    const bar = css('ProgressBar.module.css');
    const cap = bar.match(/\.text \{[\s\S]*?background: rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/);
    expect(cap).not.toBeNull();
    const base: RGB = [Number(cap![1]), Number(cap![2]), Number(cap![3])];
    const fills = [...bar.matchAll(/--fill-b: (#[0-9a-f]{6})/gi)].map((m) => hex(m[1]));
    expect(fills.length).toBeGreaterThanOrEqual(3);
    for (const fill of fills) {
      const glossed = over([255, 255, 255], 0.45, fill); // the top-half highlight
      expect(contrast([255, 255, 255], over(base, Number(cap![4]), glossed))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('toast placement', () => {
  it('starts below the ScreenFrame title banner (header padding + large banner) at every scale', () => {
    const top = css('Toast.module.css').match(/\.host \{[\s\S]*?top: calc\(max\((\d+)px, calc\((\d+) \* var\(--u\)\)\)/);
    const pad = css('ScreenFrame.module.css').match(/\.header \{[\s\S]*?padding: max\((\d+)px, calc\((\d+) \* var\(--u\)\)\)/);
    const lg = css('TitleBanner.module.css').match(/\.lg \{ --h: max\((\d+)px, calc\((\d+) \* var\(--u\)\)\)/);
    expect(top && pad && lg).toBeTruthy();
    for (const u of [0.42, 0.6, 1, 1.4]) {
      const at = (m: RegExpMatchArray) => Math.max(Number(m[1]), Number(m[2]) * u);
      expect(at(top!)).toBeGreaterThan(at(pad!) + at(lg!));
    }
  });
});
