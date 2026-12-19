// @vitest-environment node
// vercel.json is only exercised by a deploy; these checks catch the mistakes a deploy would show
// too late: a CSP that misses the Supabase or game-server origin from the env files, a weakened
// script policy, or routes in an order that hides the legal pages behind the SPA fallback.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const vercel = JSON.parse(readFileSync(`${root}/vercel.json`, 'utf8'));
const routes = vercel.routes;
const match = (route, path) => new RegExp(`^${route.src}$`).test(path);

function readEnv(file) {
  if (!existsSync(`${root}/${file}`)) return {};
  const env = {};
  for (const line of readFileSync(`${root}/${file}`, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return env;
}

const headerRoute = routes[0];
const csp = Object.fromEntries(
  headerRoute.headers['Content-Security-Policy']
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .filter((parts) => parts[0])
    .map(([name, ...values]) => [name, values]),
);

describe('vercel.json security headers', () => {
  it('applies the headers to every path and continues routing', () => {
    expect(headerRoute.src).toBe('/(.*)');
    expect(headerRoute.continue).toBe(true);
    expect(headerRoute.headers).toMatchObject({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    // X-Frame-Options cannot express an allow-list (DENY would also block itch.io / Game Jolt);
    // CSP frame-ancestors is the rule.
    expect(headerRoute.headers).not.toHaveProperty('X-Frame-Options');
  });

  it('allows no inline or eval script, and framing only by itself, itch.io and Game Jolt', () => {
    expect(csp['script-src']).toEqual(["'self'", 'blob:']);
    expect(csp['default-src']).toEqual(["'self'"]);
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual([
      "'self'",
      'https://itch.io',
      'https://*.itch.io',
      'https://*.itch.zone',
      'https://gamejolt.com',
      'https://*.gamejolt.com',
      'https://*.gamejolt.net',
    ]);
    expect(csp['base-uri']).toEqual(["'self'"]);
    for (const values of Object.values(csp)) {
      expect(values).not.toContain("'unsafe-eval'");
      expect(values).not.toContain('*');
    }
  });

  it('lets the app reach the Supabase project and the game server named in the env files', () => {
    const env = { ...readEnv('.env'), ...readEnv('.env.production') };
    const urls = ['VITE_SUPABASE_URL', 'VITE_SERVER_URL', 'VITE_API_URL']
      .map((key) => env[key])
      .filter((url) => url && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url));
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      const { origin, host } = new URL(url);
      expect(csp['connect-src']).toContain(origin);
      expect(csp['connect-src']).toContain(`wss://${host}`);
    }
  });

  it('allows only the expected third-party hosts', () => {
    // Every directive that loads or connects to something; frame-ancestors only says who may embed us.
    const hosts = new Set(
      Object.entries(csp)
        .filter(([name]) => name !== 'frame-ancestors')
        .flatMap(([, values]) => values)
        .filter((v) => /^(https|wss):\/\//.test(v))
        .map((v) => new URL(v).host),
    );
    const env = { ...readEnv('.env'), ...readEnv('.env.production') };
    const expected = new Set(
      ['VITE_SUPABASE_URL', 'VITE_SERVER_URL', 'VITE_API_URL']
        .map((key) => env[key])
        .filter((url) => url && url.startsWith('https://'))
        .map((url) => new URL(url).host),
    );
    // Nothing else: fonts are self-hosted (1.x in public/fonts/legacy, 2.0 in src/ui/fonts.css).
    expect([...hosts].sort()).toEqual([...expected].sort());
  });
});

describe('vercel.json routes', () => {
  const filesystem = routes.findIndex((r) => r.handle === 'filesystem');
  const fallback = routes.findIndex((r) => r.src === '/(.*)' && r.dest === '/index.html');

  it('serves files first, then rewrites, then the SPA fallback last', () => {
    expect(filesystem).toBeGreaterThan(0);
    expect(fallback).toBe(routes.length - 1);
    const missingAsset = routes.findIndex((r) => r.src === '/assets/(.*)' && r.status === 404);
    expect(missingAsset).toBeGreaterThan(filesystem);
    expect(missingAsset).toBeLessThan(fallback);
  });

  it.each([
    ['/privacy', '/legal/privacy-policy.html'],
    ['/privacy/', '/legal/privacy-policy.html'],
    ['/terms', '/legal/terms-of-service.html'],
    ['/terms/', '/legal/terms-of-service.html'],
  ])('rewrites %s to %s before the SPA fallback', (path, dest) => {
    const index = routes.findIndex((r, i) => i > filesystem && r.dest && match(r, path));
    expect(index).toBeGreaterThan(filesystem);
    expect(index).toBeLessThan(fallback);
    expect(routes[index].dest).toBe(dest);
  });

  it('does not catch other paths that start like the legal ones', () => {
    for (const path of ['/privacy-policy', '/terms-of-service', '/privacyx']) {
      const index = routes.findIndex((r, i) => i > filesystem && r.dest && match(r, path));
      expect(index).toBe(fallback);
    }
  });

  it('caches hashed assets forever and the legal pages only with revalidation', () => {
    const cacheFor = (path) =>
      routes
        .slice(0, filesystem)
        .filter((r) => r.continue && r.headers?.['cache-control'] && match(r, path))
        .map((r) => r.headers['cache-control']);
    expect(cacheFor('/assets/index-abc123.js')).toEqual(['public, max-age=31536000, immutable']);
    for (const path of ['/legal/privacy-policy.html', '/privacy', '/terms/']) {
      const [value, ...rest] = cacheFor(path);
      expect(rest).toEqual([]);
      expect(value).toContain('must-revalidate');
      expect(value).not.toContain('immutable');
    }
  });

  it.skipIf(!existsSync(`${root}/public/legal`))('points the rewrites at files that exist', () => {
    for (const r of routes.filter((x) => x.dest?.startsWith('/legal/'))) {
      expect(existsSync(`${root}/public${r.dest}`), r.dest).toBe(true);
    }
  });
});
