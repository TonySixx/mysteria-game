/// <reference types="vite/client" />

/** Build-time flag from vite.config.ts: true in dev and in builds made with VITE_ENABLE_3D_SANDBOX=true. */
declare const __MYSTERIA_3D_SANDBOX__: boolean;

/**
 * Build-time flag from vite.config.ts: true in the dev server and in builds made with
 * VITE_V2_OPT_IN=true. Only then may `?v2=1` opt a browser into 2.0 before the flip (§14.2).
 */
declare const __MYSTERIA_V2_OPT_IN__: boolean;

/** Build-time constant from vite.config.ts: `version` of package.json, sent as `clientVersion`. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Socket.IO game server, e.g. http://localhost:3001 */
  readonly VITE_SERVER_URL?: string;
  /** HTTP API base used by the keep-alive ping (production only). */
  readonly VITE_API_URL?: string;
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** "true" compiles the ?sandbox=3d dev sandbox into a production build (for pipeline checks only). */
  readonly VITE_ENABLE_3D_SANDBOX?: string;
  /** "v2" boots the 2.0 client by default (launch switch); anything else keeps the legacy app. */
  readonly VITE_DEFAULT_APP?: string;
  /** "true" lets `?v2=1` opt into 2.0 in this build (preview/staging); see __MYSTERIA_V2_OPT_IN__. */
  readonly VITE_V2_OPT_IN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// 3D asset formats added via `assetsInclude` in vite.config.ts resolve to a URL string.
declare module '*.glb' {
  const src: string;
  export default src;
}
declare module '*.hdr' {
  const src: string;
  export default src;
}
declare module '*.exr' {
  const src: string;
  export default src;
}
declare module '*.ktx2' {
  const src: string;
  export default src;
}
