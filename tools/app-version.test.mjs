// @vitest-environment node
/* global __APP_VERSION__ -- build-time constant from vite.config.ts `define` */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The Socket.IO handshake sends __APP_VERSION__ as `clientVersion`; the server accepts
// MAJOR.MINOR.PATCH with an optional pre-release tag and refuses anything else.
const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));

describe('__APP_VERSION__', () => {
  it('is the version field of package.json', () => {
    expect(__APP_VERSION__).toBe(pkg.version);
  });

  it('is a semver string the server accepts as clientVersion', () => {
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    expect(__APP_VERSION__.length).toBeLessThanOrEqual(32);
  });
});
