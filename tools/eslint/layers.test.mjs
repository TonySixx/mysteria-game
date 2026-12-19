// @vitest-environment node
// End-to-end check of the REAL eslint.config.js: module boundaries (ARCHITECTURE §2.1) and the
// raw-HTML ban. Files do not need to exist; ESLint lints the text under the given path.
import { ESLint } from 'eslint';
import layers from './layers.mjs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
let eslint;

// The first lint loads the config, typescript-eslint and the plugins (seconds when the test run
// is busy); do it once here with a generous timeout so the cases themselves stay fast.
beforeAll(async () => {
  eslint = new ESLint({ cwd: root });
  await eslint.lintText('export const warm = 1;\n', { filePath: `${root}/src/core/warm.ts` });
}, 60_000);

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
  ['src/match/x.ts', "import type { EffectTiming } from '../vfx/types';\nimport type { GameConnection } from '../net/GameConnection';\nexport const b: [EffectTiming | null, GameConnection | null] = [null, null];", []],
  ['src/match/x.ts', "import { EFFECT_IDS } from '../vfx/types';\nexport const b = EFFECT_IDS;", [LAYERS]],
  ['src/match/x.ts', "import { castEffectFor } from '../vfx/catalog/cardEffects';\nexport const b = castEffectFor;", [LAYERS]],
  ['src/match/x.ts', "import { effectTiming } from '../vfx/registry';\nexport const b = effectTiming;", [LAYERS]],
  ['src/match/react/x.ts', "import { effectTiming } from '../../vfx/registry';\nexport const b = effectTiming;", []],
  ['src/match/react/x.ts', "import { createContext } from 'react';\nimport type { MatchController } from '../MatchController';\nexport const b = createContext<MatchController | null>(null);", []],
  // vfx data vs runtime
  ['src/vfx/x.ts', "import type { Element } from '../domain/types';\nexport type B = Element;", []],
  ['src/vfx/x.ts', "import type { EntityRef } from '../domain/entities';\nexport type B = EntityRef;", [LAYERS]],
  ['src/vfx/x.ts', "import { VfxLayer } from './runtime/VfxLayer';\nexport const b = VfxLayer;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { Director } from '../../match/director/Director';\nexport const b = Director;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { useMatch } from '../../match/react/matchContext';\nimport { BOARD } from '../../scene/layout/dimensions';\nexport const b = [useMatch, BOARD];", []],
  ['src/vfx/runtime/x.ts', "import { cue } from '../../match/cues';\nexport const b = cue;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { useSettings } from '../../settings/settingsStore';\nexport const b = useSettings;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { useModel } from '../../scene/assets/useModel';\nexport const b = useModel;", [LAYERS]],
  ['src/vfx/runtime/x.ts', "import { getServices } from '../../data';\nexport const b = getServices;", [LAYERS]],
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
  ['src/hud/x.ts', "import { audio } from '../audio';\nexport const b = audio;", [LAYERS]],
  ['src/hud/x.ts', "import { playUiSound } from '../ui/sound';\nexport const b = playUiSound;", []],
  // net/session: AuthService interface only (rule 2)
  ['src/net/session/x.ts', "import type { AuthService } from '../../data/services';\nimport type { Session } from '../../data/types';\nexport type B = [AuthService, Session];", []],
  ['src/net/session/x.ts', "import { getServices } from '../../data';\nexport const b = getServices;", [LAYERS]],
  ['src/net/protocol/x.ts', "import type { AuthService } from '../../data/services';\nexport type B = AuthService;", [LAYERS]],
  // scene/cardBacks 2D island: no three.js and none of the 3D card-back modules
  ['src/scene/cardBacks/preview/CardBackPreview.tsx', "import { useSettings } from '../../../settings/settingsStore';\nimport type { CardBackRef } from '../catalog';\nimport { getCardBack } from '../registry';\nimport styles from './CardBackPreview.module.css';\nexport const b = [useSettings, getCardBack, styles];\nexport type R = CardBackRef;", []],
  ['src/scene/cardBacks/preview/CardBackPreview.tsx', "import { cardBackMaterial } from '../cardBackMaterial';\nexport const b = cardBackMaterial;", [LAYERS]],
  ['src/scene/cardBacks/preview/CardBackPreview.tsx', "import { Texture } from 'three';\nexport const b = Texture;", [LAYERS]],
  ['src/scene/cardBacks/registry.ts', "import { log } from '../../core/log';\nimport { CARD_BACK_CATALOGUE } from './catalog';\nexport const b = [log, CARD_BACK_CATALOGUE];", []],
  ['src/scene/cardBacks/registry.ts', "import { MatchScene } from '../board/MatchScene';\nexport const b = MatchScene;", [LAYERS]],
  ['src/scene/cardBacks/types.ts', "import type { Texture } from 'three';\nexport type T = Texture;", []],
  ['src/scene/cardBacks/backs/ember-sigil.ts', "import { defineCardBack } from '../define';\nimport albedo from '../../../assets/images/card-backs/ember-sigil/albedo-1024.webp';\nexport const cardBack = defineCardBack(albedo);", []],
  ['src/scene/cardBacks/useCardBackMaterial.ts', "import { Texture } from 'three';\nimport { getCardBack } from './registry';\nexport const b = [Texture, getCardBack];", []],
  // screens: 3D only lazily, never the wire format, Supabase or dev tools
  ['src/screens/menu/x.tsx', "import { Backdrop } from '../../scene/backdrops/Backdrop';\nexport const b = Backdrop;", [LAYERS]],
  ['src/screens/menu/x.tsx', "import { lazy } from 'react';\nexport const B = lazy(() => import('../../scene/backdrops/Backdrop'));", []],
  ['src/screens/menu/x.tsx', "import type { BackdropProps } from '../../scene/backdrops/Backdrop';\nexport type B = BackdropProps;", []],
  // card backs: catalogue and 2D preview statically; the rest of scene/cardBacks lazily
  ['src/screens/collection/x.tsx', "import { CARD_BACK_CATALOGUE } from '../../scene/cardBacks/catalog';\nimport { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';\nexport const b = [CARD_BACK_CATALOGUE, CardBackPreview];", []],
  ['src/screens/collection/x.tsx', "import { listCardBacks } from '../../scene/cardBacks/registry';\nexport const b = listCardBacks;", [LAYERS]],
  ['src/screens/collection/x.tsx', "import { CardBackAura } from '../../scene/cardBacks/CardBackAura';\nexport const b = CardBackAura;", [LAYERS]],
  ['src/screens/collection/x.tsx', "import type { CardBackDef } from '../../scene/cardBacks/types';\nexport type B = CardBackDef;", []],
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
  // settings: core only; quality: core and settings (no cycle)
  ['src/quality/x.ts', "import { useSettings } from '../settings/settingsStore';\nexport const b = useSettings;", []],
  ['src/settings/x.ts', "import type { QualityTier } from '../quality/tiers';\nexport type B = QualityTier;", [LAYERS]],
  // audio: settings, core, howler; React only in audio/react.ts and audio/dev/
  ['src/audio/x.ts', "import { Howl } from 'howler';\nimport { log } from '../core/log';\nexport const b = [Howl, log];", []],
  ['src/audio/x.ts', "import { useEffect } from 'react';\nexport const b = useEffect;", [LAYERS]],
  ['src/audio/x.ts', "import { useSound } from './react';\nexport const b = useSound;", [LAYERS]],
  ['src/audio/x.ts', "import { cue } from '../match/cues';\nexport const b = cue;", [LAYERS]],
  ['src/audio/react.ts', "import { useEffect } from 'react';\nexport const b = useEffect;", []],
  ['src/audio/dev/SoundBoard.tsx', "import { useState } from 'react';\nexport function SoundBoard() {\n  const [s] = useState(0);\n  return <div>{s}</div>;\n}", []],
  ['src/audio/match/x.ts', "import { cue } from '../../match/cues';\nexport const b = cue;", [LAYERS]],
  ['src/audio/match/x.ts', "import type { Cue } from '../../match/cues';\nimport type { MatchState } from '../../match/store/matchStore';\nimport { getEffect } from '../../vfx/registry';\nimport { castEffectFor } from '../../vfx/catalog/cardEffects';\nimport { BOARD } from '../../scene/layout/dimensions';\nimport type { Side } from '../../domain/types';\nimport { audio } from '../index';\nexport const b: [unknown, Cue | null, MatchState | null, Side | null] = [[getEffect, castEffectFor, BOARD, audio], null, null, null];", []],
  ['src/audio/match/x.ts', "import { Director } from '../../match/director/Director';\nexport const b = Director;", [LAYERS]],
  ['src/audio/match/x.ts', "import { slotPosition } from '../../scene/layout/boardLayout';\nexport const b = slotPosition;", [LAYERS]],
  ['src/audio/match/x.ts', "import { useEffect } from 'react';\nexport const b = useEffect;", [LAYERS]],
  // the former baseline entries are errors again (fixed on remake-2.0)
  ['src/settings/settingsStore.ts', "import type { QualityTier } from '../quality/tiers';\nexport type B = QualityTier;", [LAYERS]],
  ['src/match/director/Director.ts', "import { effectTiming } from '../../vfx/registry';\nexport const b = effectTiming;", [LAYERS]],
  ['src/match/director/Director.ts', "import { Group } from 'three';\nexport const b = Group;", [LAYERS]],
  // vfx/catalog: match/react may inject it, plain match may not; the catalog stays Node-runnable
  ['src/match/react/createMatch.ts', "import { castEffectFor } from '../../vfx/catalog/cardEffects';\nimport { getEffect } from '../../vfx/registry';\nexport const b = [castEffectFor, getEffect];", []],
  ['src/match/director/Director.ts', "import { castEffectFor } from '../../vfx/catalog/cardEffects';\nexport const b = castEffectFor;", [LAYERS]],
  ['src/vfx/catalog/cardEffects.ts', "import type { EffectId } from '../types';\nimport type { CardId } from '../../domain/types';\nimport { log } from '../../core/log';\nexport const b = log;\nexport type B = EffectId | CardId;", []],
  ['src/vfx/catalog/cardEffects.ts', "import type { VfxStageProps } from '../runtime/VfxStage';\nexport type B = VfxStageProps;", []],
  ['src/vfx/catalog/cardEffects.ts', "import { VfxStage } from '../runtime/VfxStage';\nexport const b = VfxStage;", [LAYERS]],
  ['src/vfx/catalog/cardEffects.ts', "import { getEffect } from '../registry';\nexport const b = getEffect;", [LAYERS]],
  ['src/vfx/catalog/cardEffects.ts', "import { useMemo } from 'react';\nexport const b = useMemo;", [LAYERS]],
  ['src/vfx/catalog/cardEffects.ts', "import { Color } from 'three';\nexport const b = Color;", [LAYERS]],
  ['src/vfx/catalog/cardEffects.ts', 'export const w = window.innerWidth;\nexport const d = () => document.title;', ['no-restricted-globals', 'no-restricted-globals']],
  ['src/vfx/catalog/cardEffects.ts', "export const m = import.meta.glob('./*.ts', { eager: true });", ['no-restricted-syntax']],
  ['src/vfx/catalog/cardEffects.ts', 'export const t = () => [setTimeout, console, structuredClone, URL, performance];', []],
  // ui, legal, lib
  ['src/ui/x.tsx', "import { getServices } from '../data';\nexport const b = getServices;", [LAYERS]],
  ['src/legal/x.ts', "import { getServices } from '../data';\nimport { useSession } from '../data/react/hooks';\nimport { Button } from '../ui/components/Button';\nexport const b = [getServices, useSession, Button];", []],
  ['src/legal/x.ts', "import { supabaseServices } from '../data/supabase/services';\nexport const b = supabaseServices;", [LAYERS]],
  ['src/legal/x.ts', "import { createGameSession } from '../net/session/createGameSession';\nexport const b = createGameSession;", [LAYERS]],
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
  ['src/ui/x.ts', 'export function f(s: string) {\n  document.write(s);\n}', [RAW_HTML]],
  ['tools/x.mjs', "process.stdout.write('ok');\n", []],
  ['src/components/X.jsx', 'export const X = ({ s }) => <div dangerouslySetInnerHTML={{ __html: s }} />;', []],
];

describe('eslint.config.js module boundaries and raw-HTML ban', () => {
  // Generous per-case timeout: a lint takes milliseconds, but seconds on a machine busy with
  // other worktrees' dev servers and test runs.
  it.each(cases)('%s: %s', async (file, code, expected) => {
    expect(await problems(file, code)).toEqual(expected);
  }, 30_000);
});

// The real baseline is empty; the mechanism is checked with a minimal config of its own.
describe('baseline entries', () => {
  const options = {
    root,
    layers: [
      { name: 'a', path: 'src/a', may: [] },
      { name: 'b', path: 'src/b', may: [] },
    ],
    baseline: [{ file: 'src/a/known.js', target: 'src/b/y', owner: 'WP-TEST (why)' }],
  };
  const tiny = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.js'],
        plugins: { mysteria: layers },
        rules: {
          'mysteria/layers': ['error', options],
          'mysteria/layers-baseline': ['warn', { ...options, mode: 'baseline' }],
        },
      },
    ],
  });
  const lint = async (file) => {
    const [result] = await tiny.lintText("import { y } from '../b/y';\nexport const b = y;\n", { filePath: `${root}/${file}` });
    return result.messages.map((m) => [m.ruleId, m.severity, m.message.includes('WP-TEST (why)')]);
  };

  it('reports a listed violation as a warning naming its owner', async () => {
    expect(await lint('src/a/known.js')).toEqual([[`${LAYERS}-baseline`, 1, true]]);
  });

  it('reports the same import elsewhere as an error', async () => {
    expect(await lint('src/a/other.js')).toEqual([[LAYERS, 2, false]]);
  });
});
