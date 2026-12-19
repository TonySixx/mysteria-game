import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Dev-tool registry of the 2.0 shell: `?v2=1&dev=<name>` opens a developer tool instead of the
 * app. Tools are discovered, nobody edits a list:
 *
 *   src/dev/<name>/index.tsx   →   `export default function MyTool() { … }`   →   ?v2=1&dev=<name>
 *
 * `<name>` is the folder name (lower-case letters, digits, dashes). The module is lazy-loaded,
 * so a tool's three.js/GLB weight never touches the app chunk. Everything here is compiled only
 * into sandbox-enabled builds (`__MYSTERIA_3D_SANDBOX__`: the dev server and
 * VITE_ENABLE_3D_SANDBOX=true builds); production bundles contain no dev tool.
 * Built-in fallbacks (used until the owning folder ships its own `index.tsx`):
 * `playground` → `src/dev/playground/PlaygroundScreen.tsx`; `ui` → the WP-UI component gallery
 * (`src/ui/gallery/`).
 */
export type DevToolModule = { default: ComponentType };
export type DevToolLoader = () => Promise<DevToolModule>;

const DEV_TOOL_FILE = /^\.\.\/dev\/([a-z0-9][a-z0-9-]*)\/index\.tsx$/;

/** Pure: maps glob keys (`../dev/<name>/index.tsx`) to tool names; folder tools override built-ins. */
export function collectDevTools(globbed: Record<string, DevToolLoader>, builtIns: Record<string, DevToolLoader> = {}): Map<string, DevToolLoader> {
  const tools = new Map<string, DevToolLoader>(Object.entries(builtIns));
  for (const [path, load] of Object.entries(globbed)) {
    const match = DEV_TOOL_FILE.exec(path);
    if (match) tools.set(match[1], load);
  }
  return new Map([...tools.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

const registry: Map<string, DevToolLoader> = __MYSTERIA_3D_SANDBOX__
  ? collectDevTools(import.meta.glob<DevToolModule>('../dev/*/index.tsx'), {
      playground: () => import('../dev/playground/PlaygroundScreen'),
      ui: () => import('../ui/gallery/UiGallery'),
    })
  : new Map();

const components = new Map<string, LazyExoticComponent<ComponentType>>();

/** Names of the tools compiled into this build (empty in production). */
export function devToolNames(): string[] {
  return [...registry.keys()];
}

/** The lazy component of a tool, or null when the build has no such tool. */
export function devToolComponent(name: string): LazyExoticComponent<ComponentType> | null {
  const load = registry.get(name);
  if (!load) return null;
  let component = components.get(name);
  if (!component) {
    component = lazy(load);
    components.set(name, component);
  }
  return component;
}
