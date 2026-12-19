// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Real-browser layout check of ScreenFrame's rows (review-menus-a H1): with or without the
 * header (`bare`), `<main>` takes the middle row and the footer slot sits at the bottom, no taller
 * than its content. jsdom has no layout, so this runs the actual CSS in Chromium.
 */
const css = readFileSync(resolve(__dirname, 'ScreenFrame.module.css'), 'utf8').replace(/\.([a-z][\w-]*)/g, (m, name: string) => (/^\d/.test(name) ? m : `.f-${name}`));

const frame = (bare: boolean) => `<!doctype html><html><head><style>
  html, body { margin: 0; width: 100%; height: 100%; font: 16px sans-serif; }
  :root { --u: 0.6667px; }
  ${css}
  </style></head><body>
  <div class="f-frame">
    ${bare ? '' : '<header class="f-header"><div class="f-start"></div><div class="f-title"><h1 style="margin:0">Title</h1></div><div class="f-end"></div></header>'}
    <main id="main" class="f-body f-scroll"><div class="f-content f-w-normal" style="height: 200px">content</div></main>
    <footer id="footer" class="f-footer"><span id="links">Privacy Policy · Terms of Service · Contact</span></footer>
  </div>
</body></html>`;

let browser: Browser | null = null;
beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => {
  await browser?.close();
}, 30_000);

describe('ScreenFrame rows', () => {
  for (const bare of [false, true]) {
    it(`${bare ? 'bare' : 'with header'}: footer at the bottom, sized to its content; main fills the middle`, async () => {
      const tab = await browser!.newPage({ viewport: { width: 1280, height: 720 } });
      try {
        await tab.setContent(frame(bare));
        const box = await tab.evaluate(() => {
          const r = (id: string) => document.getElementById(id)!.getBoundingClientRect();
          return { footer: r('footer').toJSON(), links: r('links').toJSON(), main: r('main').toJSON() };
        });
        expect(box.footer.bottom).toBeCloseTo(720, 0);
        expect(box.footer.height).toBeLessThan(box.links.height + 40);
        expect(box.main.bottom).toBeCloseTo(box.footer.top, 0);
        expect(box.main.height).toBeGreaterThan(500);
        if (bare) expect(box.main.top).toBeCloseTo(0, 0);
      } finally {
        await tab.close();
      }
    }, 30_000);
  }
});
