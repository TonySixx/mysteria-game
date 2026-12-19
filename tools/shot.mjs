#!/usr/bin/env node
// Screenshot tool for Mysteria 2.0 visual checks (owner: tooling). Usage: see printHelp() or
// docs/DEV.md "Screenshots". Headless Chromium (Playwright) with REAL WebGL2: on Windows the
// GPU path is ANGLE → Direct3D 11 on the machine's graphics card, so bloom, post-processing,
// float render targets and textures render exactly like a normal Chrome window. `--gl swiftshader`
// switches to the CPU rasterizer (slower, but the same pixels on every machine).

/* global document -- used inside page.evaluate() callbacks, which run in the browser */

import { mkdir } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, devices } from '@playwright/test';

const HELP = `
Usage: npm run shot -- <url> <out.png> [options]

Capture
  --wait <ms>             delay after load + network idle, before actions (default 1000)
  --wait-for <css>        also wait until this element is visible (before --wait)
  --after <ms>            delay between the last action/script and the single screenshot
                          (default 500 if there were actions or a script, else 0)
  --times a,b,c           sequence mode: one PNG per time (ms after the last action/script),
                          saved as <out>-<a>.png, <out>-<b>.png, …
  --every <ms> --count n  sequence mode shorthand: --times 0,ms,2ms,… (n frames)
  --selector <css>        screenshot only this element (first match) instead of the viewport
  --full-page             screenshot the whole scrollable page

Viewport and device
  --viewport WxH          CSS pixels (default 1920x1080). A side <= 600 means a phone:
                          touch + mobile emulation and DPR 3 turn on automatically
  --dpr <n>               device pixel ratio (default 1; 3 for phone-sized viewports)
  --touch / --no-touch    force touch emulation on or off
  --device "<name>"       a Playwright device preset, e.g. "iPhone 13 landscape", "Pixel 7"
                          (sets viewport, DPR, touch and user agent; overrides --viewport)
  --reduced-motion        emulate prefers-reduced-motion: reduce

Input (run in the order given, after --wait; coordinates are CSS pixels of the viewport)
  --click x,y             click (a tap when touch emulation is on); repeatable
  --click-selector <css>  click/tap the first visible element matching the selector
  --move x,y              move the mouse (hover)
  --drag x1,y1,x2,y2      press, move in steps, release (mouse, or a touch drag)
  --press <key>           keyboard key, e.g. Escape, Space, Enter
  --pause <ms>            wait between actions
  --script <file.mjs>     after the actions, run: export default async ({ page, shot, sleep,
                          log, url, options }) => { … }   shot(name) saves <out>-<name>.png

Rendering and checks
  --gl hw|swiftshader|default
                          hw (default): GPU through ANGLE (Direct3D 11 on Windows)
                          swiftshader: CPU WebGL2, slow, same pixels on every machine
                          default: whatever Playwright picks (SwiftShader on Windows)
  --allow-errors          exit 0 even with console errors / page errors
  --strict                also fail on console warnings, failed requests (>= 400 or network
                          errors) and requests to third-party hosts
  --timeout <ms>          navigation timeout (default 60000)
  --idle-timeout <ms>     max wait for network idle before continuing (default 15000)
  --headed                show the browser window (debugging the tool or a script)
  --quiet                 only print problems and saved paths

Exit codes: 0 ok, 1 console/page errors (or --strict findings), 2 usage or navigation error.
`;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

// Launch flags per GL mode. Verified on Windows 11 + AMD Radeon RX 6700 XT, Chromium 161
// (Playwright 1.66 headless shell): `hw` reports
// "ANGLE (AMD, AMD Radeon RX 6700 XT … Direct3D11 vs_5_0 ps_5_0, D3D11)"; without these flags
// headless Chromium on Windows silently uses SwiftShader (and the game then picks tier `low`).
function glArgs(mode) {
  if (mode === 'swiftshader') return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (mode === 'default') return [];
  const args = ['--enable-gpu', '--ignore-gpu-blocklist'];
  if (process.platform === 'win32') args.push('--use-angle=d3d11');
  else if (process.platform === 'darwin') args.push('--use-angle=metal');
  else args.push('--use-angle=vulkan', '--enable-features=Vulkan');
  return args;
}

const COMMON_ARGS = [
  // Keep requestAnimationFrame and timers at full rate (headless pages count as visible, but
  // be explicit so an occluded --headed window does not stall animations either).
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  // Audio may start without a gesture, so howler does not log autoplay warnings into the report.
  '--autoplay-policy=no-user-gesture-required',
];

class UsageError extends Error {}

function parsePoint(value, count, flag) {
  const parts = String(value ?? '').split(',').map((s) => Number(s.trim()));
  if (parts.length !== count || parts.some((n) => !Number.isFinite(n))) {
    throw new UsageError(`${flag} expects ${count} comma-separated numbers, got "${value}"`);
  }
  return parts;
}

function parseMs(value, flag) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new UsageError(`${flag} expects milliseconds, got "${value}"`);
  return n;
}

export function parseArgs(argv) {
  const o = {
    url: null,
    out: null,
    wait: 1000,
    waitFor: null,
    after: null,
    times: null,
    every: null,
    count: null,
    selector: null,
    fullPage: false,
    viewport: { width: 1920, height: 1080 },
    viewportGiven: false,
    dpr: null,
    touch: null,
    device: null,
    reducedMotion: false,
    actions: [],
    script: null,
    gl: 'hw',
    allowErrors: false,
    strict: false,
    timeout: 60000,
    idleTimeout: 15000,
    headed: false,
    quiet: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new UsageError(`${a} needs a value`);
      return argv[++i];
    };
    switch (a) {
      case '-h':
      case '--help': o.help = true; break;
      case '--wait': o.wait = parseMs(next(), a); break;
      case '--wait-for': o.waitFor = next(); break;
      case '--after': o.after = parseMs(next(), a); break;
      case '--times': {
        const v = next();
        o.times = v.split(',').map((s) => parseMs(s.trim(), a));
        if (o.times.length === 0) throw new UsageError('--times needs at least one value');
        break;
      }
      case '--every': o.every = parseMs(next(), a); break;
      case '--count': o.count = Math.floor(parseMs(next(), a)); break;
      case '--selector': o.selector = next(); break;
      case '--full-page': o.fullPage = true; break;
      case '--viewport': {
        const m = /^(\d+)x(\d+)$/i.exec(next());
        if (!m) throw new UsageError('--viewport expects WxH, e.g. 1920x1080 or 844x390');
        o.viewport = { width: Number(m[1]), height: Number(m[2]) };
        o.viewportGiven = true;
        break;
      }
      case '--dpr': o.dpr = Number(next()); if (!(o.dpr > 0)) throw new UsageError('--dpr expects a positive number'); break;
      case '--touch': o.touch = true; break;
      case '--no-touch': o.touch = false; break;
      case '--device': o.device = next(); break;
      case '--reduced-motion': o.reducedMotion = true; break;
      case '--click': o.actions.push({ kind: 'click', at: parsePoint(next(), 2, a) }); break;
      case '--click-selector': o.actions.push({ kind: 'clickSelector', selector: next() }); break;
      case '--move': o.actions.push({ kind: 'move', at: parsePoint(next(), 2, a) }); break;
      case '--drag': o.actions.push({ kind: 'drag', at: parsePoint(next(), 4, a) }); break;
      case '--press': o.actions.push({ kind: 'press', key: next() }); break;
      case '--pause': o.actions.push({ kind: 'pause', ms: parseMs(next(), a) }); break;
      case '--script': o.script = next(); break;
      case '--gl': {
        o.gl = next();
        if (!['hw', 'swiftshader', 'default'].includes(o.gl)) throw new UsageError('--gl expects hw, swiftshader or default');
        break;
      }
      case '--allow-errors': o.allowErrors = true; break;
      case '--strict': o.strict = true; break;
      case '--timeout': o.timeout = parseMs(next(), a); break;
      case '--idle-timeout': o.idleTimeout = parseMs(next(), a); break;
      case '--headed': o.headed = true; break;
      case '--quiet': o.quiet = true; break;
      default:
        if (a.startsWith('--')) throw new UsageError(`unknown option ${a} (see --help)`);
        positional.push(a);
    }
  }
  if (o.help) return o;
  if (positional.length !== 2) throw new UsageError('expected <url> <out.png> (see --help)');
  [o.url, o.out] = positional;
  try {
    new URL(o.url);
  } catch {
    throw new UsageError(`not a URL: ${o.url}`);
  }
  if (extname(o.out).toLowerCase() !== '.png') throw new UsageError('<out> must end in .png');
  if (o.every !== null || o.count !== null) {
    if (o.every === null || o.count === null || o.count < 1) throw new UsageError('--every and --count go together (count >= 1)');
    if (o.times) throw new UsageError('use either --times or --every/--count');
    o.times = Array.from({ length: o.count }, (_, k) => k * o.every);
  }
  if (o.times) o.times = [...o.times].sort((x, y) => x - y);
  if (o.selector && o.fullPage) throw new UsageError('--selector and --full-page exclude each other');
  if (o.device && !devices[o.device]) {
    const near = Object.keys(devices).filter((k) => k.toLowerCase().includes(o.device.toLowerCase().split(' ')[0]));
    throw new UsageError(`unknown --device "${o.device}". Close matches: ${near.slice(0, 12).join(', ') || 'none'}`);
  }
  return o;
}

function contextOptions(o) {
  if (o.device) {
    const d = { ...devices[o.device] };
    delete d.defaultBrowserType;
    if (o.viewportGiven) {
      d.viewport = o.viewport;
      d.screen = o.viewport;
    }
    if (o.dpr) d.deviceScaleFactor = o.dpr;
    if (o.touch !== null) {
      d.hasTouch = o.touch;
      d.isMobile = o.touch;
    }
    return d;
  }
  const phone = Math.min(o.viewport.width, o.viewport.height) <= 600;
  const touch = o.touch ?? phone;
  return {
    viewport: o.viewport,
    screen: o.viewport,
    deviceScaleFactor: o.dpr ?? (phone ? 3 : 1),
    hasTouch: touch,
    isMobile: touch,
  };
}

function withSuffix(out, suffix) {
  const ext = extname(out);
  return `${out.slice(0, -ext.length)}-${suffix}${ext}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Collapses repeated identical lines (render loops can log the same warning every frame). */
class Tally {
  constructor() {
    this.map = new Map();
  }
  add(line) {
    this.map.set(line, (this.map.get(line) ?? 0) + 1);
  }
  get size() {
    return this.map.size;
  }
  lines() {
    return [...this.map].map(([line, n]) => (n > 1 ? `${line}  (x${n})` : line));
  }
}

async function touchDrag(page, cdp, [x1, y1, x2, y2]) {
  const steps = 12;
  const point = (x, y) => [{ x, y, id: 0, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x1, y1) });
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t) });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function runAction(page, action, touch, getCdp) {
  switch (action.kind) {
    case 'click': {
      const [x, y] = action.at;
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      return `click ${x},${y}${touch ? ' (tap)' : ''}`;
    }
    case 'clickSelector': {
      const loc = page.locator(action.selector).first();
      await loc.waitFor({ state: 'visible', timeout: 10000 });
      if (touch) await loc.tap();
      else await loc.click();
      return `click ${action.selector}${touch ? ' (tap)' : ''}`;
    }
    case 'move':
      await page.mouse.move(action.at[0], action.at[1], { steps: 8 });
      return `move ${action.at.join(',')}`;
    case 'drag': {
      const [x1, y1, x2, y2] = action.at;
      if (touch) {
        await touchDrag(page, await getCdp(), action.at);
      } else {
        await page.mouse.move(x1, y1);
        await page.mouse.down();
        await page.mouse.move(x2, y2, { steps: 12 });
        await page.mouse.up();
      }
      return `drag ${action.at.join(',')}${touch ? ' (touch)' : ''}`;
    }
    case 'press':
      await page.keyboard.press(action.key);
      return `press ${action.key}`;
    case 'pause':
      await sleep(action.ms);
      return `pause ${action.ms}ms`;
    default:
      throw new Error(`unknown action ${action.kind}`);
  }
}

async function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(`shot: ${e.message}`);
      return 2;
    }
    throw e;
  }
  if (o.help) {
    console.log(HELP.trim());
    return 0;
  }
  const info = (...a) => {
    if (!o.quiet) console.log(...a);
  };

  const out = resolve(o.out);
  await mkdir(dirname(out), { recursive: true });
  const target = new URL(o.url);
  const firstPartyHosts = new Set([...LOCAL_HOSTS, target.hostname]);

  const errors = new Tally();
  const warnings = new Tally();
  const failed = new Tally();
  const thirdParty = new Tally();
  const saved = [];

  const browser = await chromium.launch({
    headless: !o.headed,
    args: [...glArgs(o.gl), ...COMMON_ARGS],
  });
  let exit = 0;
  try {
    const ctxOpts = contextOptions(o);
    const context = await browser.newContext({
      ...ctxOpts,
      reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference',
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    let cdp = null;
    const getCdp = async () => (cdp ??= await context.newCDPSession(page));
    const touch = Boolean(ctxOpts.hasTouch);

    page.on('console', (msg) => {
      const type = msg.type();
      if (type !== 'error' && type !== 'warning') return;
      const loc = msg.location();
      // Vite dev wraps console, so every message appears to come from /@vite/client: omit that.
      const where = loc?.url && !loc.url.includes('/@vite/client') ? ` [${loc.url.replace(target.origin, '')}:${loc.lineNumber}]` : '';
      (type === 'error' ? errors : warnings).add(`${msg.text()}${where}`);
    });
    page.on('pageerror', (err) => errors.add(`uncaught ${err.name}: ${err.message}`));
    page.on('crash', () => errors.add('page crashed (renderer process died)'));
    const checkHost = (rawUrl, kind) => {
      let u;
      try {
        u = new URL(rawUrl);
      } catch {
        return;
      }
      if (!/^(https?|wss?):$/.test(u.protocol)) return; // data:, blob:, chrome-extension: …
      if (!firstPartyHosts.has(u.hostname)) thirdParty.add(`${kind} ${u.origin}${u.pathname}`);
    };
    const inFlight = new Set();
    page.on('request', (req) => {
      inFlight.add(req);
      checkHost(req.url(), req.resourceType());
    });
    page.on('requestfinished', (req) => inFlight.delete(req));
    page.on('websocket', (ws) => checkHost(ws.url(), 'websocket'));
    page.on('requestfailed', (req) => {
      inFlight.delete(req);
      failed.add(`${req.failure()?.errorText ?? 'failed'} ${req.method()} ${req.url()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failed.add(`HTTP ${res.status()} ${res.request().method()} ${res.url()}`);
    });

    const t0 = Date.now();
    try {
      await page.goto(o.url, { waitUntil: 'load', timeout: o.timeout });
    } catch (e) {
      console.error(`shot: navigation failed: ${String(e.message).split('\n')[0]}`);
      return 2;
    }
    // Network idle = no http(s) request in flight for 500 ms. Own check instead of Playwright's
    // 'networkidle': that one also waits for blob: worker scripts (troika text), which under
    // mobile emulation never report "finished" and would stall every phone shot.
    const pending = () => [...inFlight].filter((req) => /^https?:/.test(req.url()));
    const idleDeadline = Date.now() + o.idleTimeout;
    let quietSince = Date.now();
    while (Date.now() < idleDeadline) {
      if (pending().length > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= 500) break;
      await sleep(50);
    }
    if (pending().length > 0) {
      info(`note: network not idle after ${o.idleTimeout}ms, continuing. Still loading:`);
      for (const req of pending().slice(0, 10)) info(`  ${req.resourceType()} ${req.url()}`);
    }

    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const r = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return r;
    });
    info(`browser: Chromium ${browser.version()}  gl=${o.gl}  ${o.headed ? 'headed' : 'headless'}`);
    info(`webgl2: ${gpu ?? 'NOT AVAILABLE'}`);
    info(
      `viewport: ${ctxOpts.viewport.width}x${ctxOpts.viewport.height} @${ctxOpts.deviceScaleFactor}x` +
        `${touch ? '  touch+mobile' : ''}${o.device ? `  device="${o.device}"` : ''}`,
    );
    if (o.gl === 'hw' && (!gpu || /swiftshader|software|llvmpipe/i.test(gpu))) {
      console.warn('warning: hardware WebGL is not available; rendering fell back to software (the game will pick tier "low")');
    }

    if (o.waitFor) {
      try {
        await page.locator(o.waitFor).first().waitFor({ state: 'visible', timeout: o.timeout });
      } catch {
        console.error(`shot: --wait-for "${o.waitFor}" did not become visible within ${o.timeout}ms`);
        exit = 2;
      }
    }
    if (exit === 0) {
      try {
        await capture();
      } catch (e) {
        // An action, the --script or a screenshot failed: still print what the page logged.
        console.error(`shot: ${String(e?.message ?? e).split('\n')[0]}`);
        exit = 2;
      }
    }
    await context.close();

    async function capture() {
      await sleep(o.wait);
      info(`ready after ${Date.now() - t0}ms`);

      for (const action of o.actions) info(`action: ${await runAction(page, action, touch, getCdp)}`);

      const shoot = async (path) => {
        const opts = { path, animations: 'allow', caret: 'hide' };
        if (o.selector) await page.locator(o.selector).first().screenshot(opts);
        else await page.screenshot({ ...opts, fullPage: o.fullPage });
        saved.push(path);
        return path;
      };

      if (o.script) {
        const mod = await import(pathToFileURL(resolve(o.script)).href);
        const fn = mod.default;
        if (typeof fn !== 'function') throw new Error(`--script ${o.script} must export a default async function`);
        await fn({
          page,
          context,
          url: o.url,
          options: o,
          sleep,
          log: (...a) => console.log('[script]', ...a),
          shot: (name) => shoot(withSuffix(out, String(name))),
        });
      }

      const settle = o.after ?? (o.actions.length > 0 || o.script ? 500 : 0);
      if (o.times) {
        const start = Date.now();
        for (const t of o.times) {
          const due = start + t;
          const now = Date.now();
          if (due > now) await sleep(due - now);
          const late = Date.now() - due;
          await shoot(withSuffix(out, String(t)));
          if (late > 30) info(`note: frame ${t} taken ${late}ms late (previous screenshot was still encoding)`);
        }
      } else {
        await sleep(settle);
        await shoot(out);
      }
    }
  } finally {
    await browser.close();
  }

  for (const p of saved) console.log(`saved: ${p}`);
  const section = (title, tally) => {
    if (tally.size === 0) return;
    console.log(`\n${title} (${tally.size}):`);
    for (const line of tally.lines()) console.log(`  ${line}`);
  };
  section('console errors', errors);
  section('console warnings', warnings);
  section('failed requests', failed);
  section('third-party requests (not localhost / not the page host)', thirdParty);
  if (errors.size + warnings.size + failed.size + thirdParty.size === 0) info('\nclean: no console errors/warnings, failed or third-party requests');

  if (exit !== 0) return exit;
  if (errors.size > 0 && !o.allowErrors) return 1;
  if (o.strict && warnings.size + failed.size + thirdParty.size > 0) return 1;
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error('shot: failed:', err?.stack ?? err);
      process.exit(2);
    },
  );
}
