// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CLIENT_VERSION } from './version';

/**
 * The 2.0 server's version gate (server `meta/version.js`, `MIN_CLIENT_VERSION`, documented as
 * `2.0.0` for the release in its README and render.yaml) refuses an older client with
 * CLIENT_OUTDATED on every handshake: a client below it could never play (review H1).
 */
const RELEASE_MINIMUM = '2.0.0';

/** Same order as the server's `compareVersions` (a prerelease sorts below its release). */
function compareVersions(a: string, b: string): number {
  const parse = (text: string) => {
    const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-([0-9A-Za-z.-]{1,20}))?$/.exec(text);
    if (!m) throw new Error(`not a version the server accepts: ${text}`);
    return { parts: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x.parts[i] !== y.parts[i]) return x.parts[i] < y.parts[i] ? -1 : 1;
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

describe('client version', () => {
  it('is a version the server can read and at least the release minimum', () => {
    expect(compareVersions(CLIENT_VERSION, RELEASE_MINIMUM)).toBeGreaterThanOrEqual(0);
  });

  it('compares like the server', () => {
    expect(compareVersions('0.1.0', RELEASE_MINIMUM)).toBe(-1);
    expect(compareVersions('2.0.0-rc.1', RELEASE_MINIMUM)).toBe(-1);
    expect(compareVersions('2.0.1', RELEASE_MINIMUM)).toBe(1);
    expect(compareVersions('10.0.0', RELEASE_MINIMUM)).toBe(1);
  });
});
