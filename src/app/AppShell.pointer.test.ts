// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Real-browser check of the shell's layer stacking (jsdom has no hit testing): the full-viewport
 * screens layer must let pointer events reach the 3D canvas on `scene` routes, while menu
 * screens over the menu backdrop still get every click. Uses the shell's actual CSS.
 */
const css = (file: string) =>
  readFileSync(resolve(__dirname, file), 'utf8').replace(/\.(screens|host|painted|canvas|plain|vignette|visible)\b/g, '.s-$1');

const page = (screen: string) => `<!doctype html><html><head><style>
  html, body { margin: 0; width: 100%; height: 100%; }
  ${css('AppShell.module.css')}
  ${css('BackdropHost.module.css')}
  canvas { display: block; width: 100%; height: 100%; }
  </style></head><body>
  <div class="s-host">
    <div class="s-painted"></div>
    <div class="s-canvas s-visible"><canvas id="gl"></canvas></div>
    <div class="s-plain"></div>
    <div class="s-vignette"></div>
  </div>
  <div class="s-screens">${screen}</div>
  <script>
    window.hits = [];
    document.addEventListener('pointerdown', (e) => window.hits.push(e.target.id || e.target.tagName), true);
  </script>
</body></html>`;

let browser: Browser | null = null;

beforeAll(async () => {
  browser = await chromium.launch();
}, 60_000);

afterAll(async () => {
  await browser?.close();
}, 30_000);

async function hitsAt(screen: string, points: [number, number][]): Promise<string[]> {
  const tab = await browser!.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await tab.setContent(page(screen));
    for (const [x, y] of points) await tab.mouse.click(x, y);
    return await tab.evaluate(() => (window as unknown as { hits: string[] }).hits);
  } finally {
    await tab.close();
  }
}

describe('shell pointer routing', () => {
  it('a scene screen that opts out lets pointer events reach the canvas, but keeps its controls', async () => {
    const hud = `<div id="hud" style="position:absolute;inset:0;pointer-events:none">
      <button id="endTurn" style="position:absolute;right:20px;bottom:20px;width:120px;height:40px;pointer-events:auto">End turn</button>
    </div>`;
    expect(await hitsAt(hud, [[640, 360], [100, 600], [1200, 690]])).toEqual(['gl', 'gl', 'endTurn']);
  }, 30_000);

  it('an empty scene route (no screen root) never blocks the canvas', async () => {
    expect(await hitsAt('', [[640, 360]])).toEqual(['gl']);
  }, 30_000);

  it('a menu screen root takes every click in its area', async () => {
    const menu = `<main id="menu" style="position:absolute;inset:0"><button id="play" style="margin:100px">Play</button></main>`;
    expect(await hitsAt(menu, [[640, 360], [130, 110]])).toEqual(['menu', 'play']);
  }, 30_000);
});
