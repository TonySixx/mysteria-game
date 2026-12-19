/**
 * Version this client reports in the socket handshake (`clientVersion`): the `version` of
 * package.json, injected at build time as `__APP_VERSION__` (vite.config.ts, also in tests).
 * The 2.0 server's version gate (MIN_CLIENT_VERSION, SECURITY-AUDIT §4.8) refuses older clients
 * with CLIENT_OUTDATED, which the session turns into `problem: 'versionRejected'` (reload).
 */
export const CLIENT_VERSION: string = __APP_VERSION__;
