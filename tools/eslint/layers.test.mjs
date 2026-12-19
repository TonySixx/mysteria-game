// @vitest-environment node
// End-to-end check of the REAL eslint.config.js: module boundaries (ARCHITECTURE §2.1) and the
// raw-HTML ban. Files do not need to exist; ESLint lints the text under the given path.
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
let eslint;

beforeAll(() => {
  eslint = new ESLint({ cwd: root });
});

/** Rule ids reported for `code` linted as `file` (repo-relative). */
async function problems(file, code) {
  const [result] = await eslint.lintText(code, { filePath: `${root}/${file}` });
  return result.messages.map((m) => m.ruleId ?? `fatal: ${m.message}`);
}

const LAYERS = 'mysteria/layers';
const RAW_HTML = 'no-restricted-syntax';

// [file, code, expected rule ids]
const cases = [
  // core and domain are framework-free and sit at the bottom
  ['src/core/x.ts', "import { a } from '../domain/types';\nexport const b = a;", [LAYERS]],
  ['src/domain/x.ts', "import { log } from '../core/log';\nexport const b = log;", []],
  ['src/domain/x.ts', "import { useState } from 'react';\nexport const b = useState;", [LAYERS]],
  ['src/domain/x.ts', "import { Vector3 } from 'three';\nexport const b = Vector3;", [LAYERS]],
  ['src/domain/x.ts', "import type { GameConnection } from '../net/GameConnection';\nexport type B = GameConnection;", [LAYERS]],
  ['src/domain/x.ts', "import art from '../assets/images/a.png';\nexport const b = art;", []],
  // net
  ['src/net/protocol/x.ts', "import { io } from 'socket.io-client';\nimport { Emitter } from '../../core/emitter';\nexport const b = [io, Emitter];", []],
  ['src/net/x.ts', "import { MatchController } from '../match/MatchController';\nexport const b = MatchController;", [LAYERS]],
  // match: no React outside match/react, no wire format, no vfx runtime
  ['src/match/x.ts', "import { useMatch } from './react/matchContext';\nexport const b = useMatch;", [LAYERS]],
  ['src/match/x.ts', "import { toDomain } from '../net/protocol/toDomain';\nexport const b = toDomain;", [LAYERS]],
  ['src/match/x.ts', "export * from '../net/protocol/wire';", [LAYERS]],
  ['src/match/x.ts', "import { VfxLayer } from '../vfx/runtime/VfxLayer';\nexport const b = VfxLayer;", [LAYERS]],
  ['src/match/x.ts', "import { effectTiming } from '../vfx/registry';\nimport type { GameConnection } from '../net/GameConnection';\nexport const b: GameConnection | null = effectTiming ? null : null;", []],
  ['src/match/react/x.ts', "import { createContext } from 'react';\nimport type { MatchController } from '../MatchController';\nexport const b = createContext<MatchController | null>(null);", []],
  // vfx data vs runtime
  ['src/vfx/x.ts', "import type { Element } from '../domain/types';\nexport type B = Element;", []],
  ['src/vfx/x.ts', "import type { EntityRef } from '../domain/entities';\nexport type B = EntityRef;", [LAYERS]],
  ['src/vfx/x.ts', "import { VfxLayer } from './runtime/VfxLayer';\nexport const b = VfxLayer;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { Director } from '../../match/director/Director';\nexport const b = Director;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import type { CueMeta } from '../../match/cues';\nimport { Group } from 'three';\nexport const b: CueMeta | Group | null = null;", []],
  // scene
  ['src/scene/x.ts', "import { tokens } from '../ui/tokens';\nexport const b = tokens;", []],
  ['src/scene/x.ts', "import { Button } from '../ui/components/Button';\nexport const b = Button;", [LAYERS]],
  ['src/scene/x.ts', "import { getServices } from '../data';\nexport const b = getServices;", [LAYERS]],
  ['src/scene/x.ts', "import { io } from 'socket.io-client';\nexport const b = io;", [LAYERS]],
  ['src/scene/x.ts', "import { Howl } from 'howler';\nexport const b = Howl;", [LAYERS]],
  // hud: three types only
  ['src/hud/x.ts', "import { Vector3 } from 'three';\nexport const b = new Vector3();", [LAYERS]],
  ['src/hud/x.ts', "import type { Vector3 } from 'three';\nexport type B = Vector3;", []],
  ['src/hud/x.ts', "import { getServices } from '../data';\nexport const b = getServices;", [LAYERS]],
  // screens: 3D only lazily, never the wire format, Supabase or dev tools
  ['src/screens/menu/x.tsx', "import { Backdrop } from '../../scene/backdrops/Backdrop';\nexport const b = Backdrop;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import { lazy } from 'react';\nexport const B = lazy(() => import('../../scene/backdrops/Backdrop'));", []],
  ['src/screens/menu/x.tsx', "import type { BackdropProps } from '../../scene/backdrops/Backdrop';\nexport type B = BackdropProps;", []],
  ['src/screens/menu/x.tsx', "import { getServices } from '../../data';\nimport { Button } from '../../ui/components/Button';\nexport const b = [getServices, Button];", []],
  ['src/screens/menu/x.tsx', "import { toWire } from '../../net/protocol/toWire';\nexport const b = toWire;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import { createClient } from '@supabase/supabase-js';\nexport const b = createClient;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import P from '../../dev/playground/PlaygroundScreen';\nexport const b = P;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import MainMenu from '../../components/MainMenu';\nexport const b = MainMenu;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import { supabase } from '../../services/supabaseService';\nexport const b = supabase;", [LAYERS]],
  // data: Supabase only in data/supabase, React only in data/react
  ['src/data/supabase/x.ts', "import { createClient } from '@supabase/supabase-js';\nexport const b = createClient;", []],
  ['src/data/x.ts', "import { createClient } from '@supabase/supabase-js';\nexport const b = createClient;", [LAYERS]],
  ['src/data/x.ts', "import { useState } from 'react';\nexport const b = useState;", [LAYERS]],
  ['src/data/react/x.ts', "import { useState } from 'react';\nexport const b = useState;", []],
  // ui, legal, lib
  ['src/ui/x.tsx', "import { getServices } from '../data';\nexport const b = getServices;", [LAYERS]],
  ['src/legal/x.tsx', "import { getServices } from '../data';\nexport const b = getServices;", [LAYERS]],
  ['src/lib/x.ts', "import { log } from '../core/log';\nexport const b = log;", [LAYERS]],
  // app may import everything 2.0 (incl. dev), never legacy
  ['src/app/x.tsx', "import P from '../dev/playground/PlaygroundScreen';\nexport const b = P;", []],
  ['src/app/x.tsx', "import App from '../App';\nexport const b = App;", [LAYERS]],
  ['src/app/x.tsx', "import config from '../config';\nexport const b = config;", [LAYERS]],
  // legacy may import itself and lib/, never 2.0 code
  ['src/components/X.jsx', "import { resolveAppVersion } from '../app/featureFlag';\nexport const b = resolveAppVersion;", [LAYERS]],
  ['src/components/X.jsx', "import { a } from '../services/socketService';\nimport { c } from '../lib/cardAssets';\nimport { io } from 'socket.io-client';\nexport const b = [a, c, io];", []],
  // tests may cross layers (integration tests, fixtures)
  ['src/domain/x.test.ts', "import { ScriptBuilder } from '../dev/scripts/scriptBuilder';\nexport const b = ScriptBuilder;", []],
  // raw HTML sinks
  ['src/hud/X.tsx', 'export const X = ({ s }: { s: string }) => <div dangerouslySetInnerHTML={{ __html: s }} />;', [RAW_HTML]],
  ['src/ui/x.ts', 'export function f(el: HTMLElement, s: string) {\n  el.innerHTML = s;\n}', [RAW_HTML]],
  ['src/ui/x.ts', "export function f(el: HTMLElement, s: string) {\n  el.insertAdjacentHTML('beforeend', s);\n}", [RAW_HTML]],
  ['src/ui/x.ts', 'export function f(el: HTMLElement, s: string) {\n  el.textContent = s;\n}', []],
  ['src/components/X.jsx', 'export const X = ({ s }) => <div dangerouslySetInnerHTML={{ __html: s }} />;', []],
];

describe('eslint.config.js module boundaries and raw-HTML ban', () => {
  it.each(cases)('%s: %s', async (file, code, expected) => {
    expect(await problems(file, code)).toEqual(expected);
  });
});
