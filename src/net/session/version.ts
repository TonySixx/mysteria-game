/**
 * Version this client reports in the socket handshake (`clientVersion`). The 2.0 server's
 * version gate (SECURITY-AUDIT §4.8, Phase 4) refuses clients below its minimum with a
 * "please reload" error. Bump the major/minor when the client needs a newer protocol.
 */
export const CLIENT_VERSION = '2.0.0';
