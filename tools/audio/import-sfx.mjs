#!/usr/bin/env node
/**
 * Imports the Mysteria 2.0 SFX library into the client (WP-AUDIO).
 *
 *   node tools/audio/import-sfx.mjs [--src <dir>] [--check]
 *
 *   --src    library folder with manifest.json, audio/ and LICENSES.md
 *            (default: remake-design/staging/sfx next to the repo or the worktree)
 *   --check  verify that the committed output matches the library; write nothing, exit 1 on drift
 *
 * What it does (idempotent: files are only rewritten when their bytes change):
 *   1. Copies every library sound (ogg + mp3) to src/assets/sounds/v2/ and removes files that
 *      are no longer in the library.
 *   2. Normalises the six 1.x hero intro lines (src/assets/sounds/*_speech.mp3) to one speech
 *      loudness and encodes ogg + mp3 copies into src/assets/sounds/v2/voice/ (needs ffmpeg
 *      with libvorbis and libmp3lame on PATH).
 *   3. Generates the typed packs src/audio/packs/{ui,menu,match,store}.ts (one SoundDef per
 *      variant group, URLs as literal `new URL(…, import.meta.url)` so Vite fingerprints them) and
 *      src/audio/soundIds.ts (SoundId union, id → pack index, pack download sizes).
 *   4. Copies the library LICENSES.md (plus the provenance of the kept 1.x voice and music
 *      files) to src/assets/sounds/v2/LICENSES.md.
 *
 * The id/pack/bus/priority of every library group lives in tools/audio/sfx-map.mjs.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SFX_MAP, VOICE_LINES, VOICE_TARGET_LUFS } from './sfx-map.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_AUDIO = join(ROOT, 'src', 'assets', 'sounds', 'v2');
const OUT_VOICE = join(OUT_AUDIO, 'voice');
const OUT_PACKS = join(ROOT, 'src', 'audio', 'packs');
const OUT_IDS = join(ROOT, 'src', 'audio', 'soundIds.ts');
const LEGACY_SOUNDS = join(ROOT, 'src', 'assets', 'sounds');

const PACKS = ['ui', 'menu', 'match', 'store'];
const BUSES = new Set(['ui', 'sfx', 'voice', 'music', 'ambience']);
/** Sounds that are not in the library: kept 1.x music (streamed) and the hero voice lines. */
const MUSIC_IDS = ['music.menu', 'music.match'];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const srcArg = args.indexOf('--src') >= 0 ? args[args.indexOf('--src') + 1] : null;
const SRC = resolveSource(srcArg);

const written = [];
const unchanged = [];
const drift = [];

main();

function main() {
  const manifest = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'));
  const groups = groupManifest(manifest);
  validateMap(groups);

  mkdirSync(OUT_AUDIO, { recursive: true });
  mkdirSync(OUT_VOICE, { recursive: true });

  // 1. Library files.
  const keep = new Set();
  for (const group of groups.values()) {
    for (const entry of group.entries) {
      for (const fmt of ['ogg', 'mp3']) {
        const from = join(SRC, entry.files[fmt]);
        const name = `${entry.id}.${fmt}`;
        keep.add(name);
        put(join(OUT_AUDIO, name), readFileSync(from));
      }
    }
  }
  for (const name of readdirSync(OUT_AUDIO)) {
    const full = join(OUT_AUDIO, name);
    if (statSync(full).isFile() && /\.(ogg|mp3)$/.test(name) && !keep.has(name)) remove(full);
  }

  // 2. Hero voice lines.
  const voices = buildVoices();

  // 3. Packs and ids.
  const defsByPack = new Map(PACKS.map((p) => [p, []]));
  for (const [groupName, group] of groups) {
    const map = SFX_MAP[groupName];
    defsByPack.get(map.pack).push(soundDef(groupName, group, map));
  }
  for (const voice of voices) defsByPack.get('match').push(voice.def);
  for (const pack of PACKS) put(join(OUT_PACKS, `${pack}.ts`), Buffer.from(packSource(pack, defsByPack.get(pack), manifest)));
  put(OUT_IDS, Buffer.from(idsSource(defsByPack)));

  // 4. Licences.
  put(join(OUT_AUDIO, 'LICENSES.md'), Buffer.from(licenceSource(manifest)));

  report(defsByPack);
  if (checkOnly && drift.length > 0) {
    console.error(`\n${drift.length} file(s) differ from the library:\n  ${drift.join('\n  ')}\nRun: node tools/audio/import-sfx.mjs`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------------------------

function resolveSource(arg) {
  const candidates = arg ? [resolve(arg)] : [resolve(ROOT, '..', 'remake-design', 'staging', 'sfx'), resolve(ROOT, '..', '..', 'remake-design', 'staging', 'sfx')];
  for (const dir of candidates) if (existsSync(join(dir, 'manifest.json'))) return dir;
  fail(`SFX library not found (looked in ${candidates.join(', ')}). Pass --src <dir>.`);
}

function fail(message) {
  console.error(`import-sfx: ${message}`);
  process.exit(1);
}

function groupManifest(manifest) {
  const groups = new Map();
  for (const entry of manifest.sounds) {
    for (const fmt of ['ogg', 'mp3']) {
      if (!entry.files?.[fmt] || !existsSync(join(SRC, entry.files[fmt]))) fail(`${entry.id}: missing ${fmt} file`);
    }
    let group = groups.get(entry.variant_group);
    if (!group) {
      group = { entries: [] };
      groups.set(entry.variant_group, group);
    }
    group.entries.push(entry);
  }
  return groups;
}

function validateMap(groups) {
  const missing = [...groups.keys()].filter((g) => !SFX_MAP[g]);
  const extra = Object.keys(SFX_MAP).filter((g) => !groups.has(g));
  if (missing.length) fail(`library groups without an entry in sfx-map.mjs: ${missing.join(', ')}`);
  if (extra.length) fail(`sfx-map.mjs entries not in the library: ${extra.join(', ')}`);
  const ids = new Set();
  for (const [group, map] of Object.entries(SFX_MAP)) {
    if (!PACKS.includes(map.pack)) fail(`${group}: unknown pack "${map.pack}"`);
    if (!BUSES.has(map.bus)) fail(`${group}: unknown bus "${map.bus}"`);
    if (!/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/.test(map.id)) fail(`${group}: id "${map.id}" is not dotted lower camel`);
    if (ids.has(map.id)) fail(`duplicate id "${map.id}"`);
    ids.add(map.id);
  }
  for (const id of MUSIC_IDS) if (ids.has(id)) fail(`duplicate id "${id}"`);
}

function soundDef(groupName, group, map) {
  const first = group.entries[0];
  const loop = Boolean(first.loop);
  const variants = group.entries.map((entry) => ({
    ogg: `${entry.id}.ogg`,
    mp3: `${entry.id}.mp3`,
    duration: round(entry.loudness?.ogg?.duration_s ?? entry.duration_s, 3),
    sync: round(entry.sync_point_s ?? map.lead ?? 0, 3),
    lufs: round(entry.loudness?.lufs200_max ?? entry.loudness?.lufs_integrated ?? -20, 2),
    bytes: { ogg: fileSize(join(OUT_AUDIO, `${entry.id}.ogg`)), mp3: fileSize(join(OUT_AUDIO, `${entry.id}.mp3`)) },
  }));
  const volume = round(Math.min(1, (first.suggested_volume ?? 1) * (map.gain ?? 1)), 3);
  return {
    group: groupName,
    id: map.id,
    pack: map.pack,
    bus: map.bus,
    volume,
    priority: map.priority,
    ...(map.jitter ? { pitchJitter: 0.03, volumeJitterDb: 1 } : {}),
    ...(loop ? { loop: true } : {}),
    maxInstances: map.max ?? 4,
    limit: map.limit ?? { count: 3, windowMs: 100 },
    ...(map.cooldown ? { cooldownMs: map.cooldown } : {}),
    ...(map.duck ? { duck: map.duck } : {}),
    ...(map.onDemand ? { onDemand: true } : {}),
    variants,
  };
}

function fileSize(path) {
  return existsSync(path) ? statSync(path).size : 0;
}

function round(n, digits) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

// --- Voice lines -----------------------------------------------------------------------------

function buildVoices() {
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-version'], { stdio: 'pipe' });
  } catch {
    fail('ffmpeg is needed to normalise the hero voice lines (scoop install ffmpeg / apt install ffmpeg).');
  }
  const out = [];
  const keep = new Set();
  for (const voice of VOICE_LINES) {
    const input = join(LEGACY_SOUNDS, voice.file);
    if (!existsSync(input)) fail(`voice line ${voice.file} not found in src/assets/sounds`);
    const base = `hero_${voice.image}_intro`;
    const measured = loudnorm(input);
    const filter =
      `loudnorm=I=${VOICE_TARGET_LUFS}:TP=-1.5:LRA=11:linear=true:` +
      `measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:` +
      `measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}`;
    const variants = [];
    const files = {};
    for (const [fmt, codec] of [
      ['ogg', ['-c:a', 'libvorbis', '-b:a', '96k']],
      ['mp3', ['-c:a', 'libmp3lame', '-b:a', '96k']],
    ]) {
      const name = `${base}.${fmt}`;
      keep.add(name);
      const bytes = execFileSync(
        'ffmpeg',
        ['-hide_banner', '-nostats', '-loglevel', 'error', '-i', input, '-af', filter, '-ar', '44100', '-ac', '1', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', ...codec, '-f', fmt === 'ogg' ? 'ogg' : 'mp3', 'pipe:1'],
        { maxBuffer: 64 * 1024 * 1024 },
      );
      put(join(OUT_VOICE, name), bytes);
      files[fmt] = { name, bytes: bytes.length };
    }
    const after = loudnorm(join(OUT_VOICE, `${base}.ogg`));
    variants.push({
      ogg: `voice/${files.ogg.name}`,
      mp3: `voice/${files.mp3.name}`,
      duration: round(probeDuration(join(OUT_VOICE, `${base}.ogg`)), 3),
      sync: 0,
      lufs: round(Number(after.input_i), 2),
      bytes: { ogg: files.ogg.bytes, mp3: files.mp3.bytes },
    });
    out.push({
      def: {
        group: `voice:${voice.image}`,
        id: `voice.intro.${voice.image}`,
        pack: 'match',
        bus: 'voice',
        volume: 1,
        priority: 90,
        maxInstances: 1,
        limit: { count: 1, windowMs: 500 },
        duck: { music: 0.35, ambience: 0.5 },
        variants,
        line: voice.line,
        source: voice.file,
        measuredBefore: Number(measured.input_i),
      },
    });
  }
  for (const name of readdirSync(OUT_VOICE)) if (!keep.has(name)) remove(join(OUT_VOICE, name));
  return out;
}

function loudnorm(file) {
  const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `loudnorm=I=${VOICE_TARGET_LUFS}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) fail(`ffmpeg loudnorm failed on ${file}: ${res.stderr}`);
  // The measurement JSON is the last {...} block ffmpeg prints on stderr.
  const json = res.stderr.slice(res.stderr.lastIndexOf('{'), res.stderr.lastIndexOf('}') + 1);
  return JSON.parse(json);
}

function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number(out.trim());
}

// --- Code generation -------------------------------------------------------------------------

function header(manifest) {
  return `// GENERATED by tools/audio/import-sfx.mjs from the SFX library "${manifest.name}" ${manifest.version} (${manifest.generated}).\n// Do not edit: change tools/audio/sfx-map.mjs and re-run the import.\n`;
}

function packSource(pack, defs, manifest) {
  const imports = [];
  const urlVar = new Map();
  const ref = (file) => {
    let name = urlVar.get(file);
    if (!name) {
      name = `u${urlVar.size}`;
      urlVar.set(file, name);
      // A literal `new URL(…, import.meta.url)`: Vite fingerprints and emits the file in the build
      // and serves it in dev, and nothing imports the audio file as a module (tests stay fast).
      imports.push(`const ${name} = new URL('../../assets/sounds/v2/${file}', import.meta.url).href;`);
    }
    return name;
  };
  const body = defs
    .map((def) => {
      const variants = def.variants
        .map((v) => `      { src: [${ref(v.ogg)}, ${ref(v.mp3)}], duration: ${v.duration}, sync: ${v.sync}, lufs: ${v.lufs}, bytes: ${v.bytes.ogg} }`)
        .join(',\n');
      const fields = [
        `id: '${def.id}'`,
        `pack: '${def.pack}'`,
        `bus: '${def.bus}'`,
        `volume: ${def.volume}`,
        `priority: ${def.priority}`,
        def.pitchJitter ? `pitchJitter: ${def.pitchJitter}` : null,
        def.volumeJitterDb ? `volumeJitterDb: ${def.volumeJitterDb}` : null,
        def.loop ? 'loop: true' : null,
        `maxInstances: ${def.maxInstances}`,
        `limit: { count: ${def.limit.count}, windowMs: ${def.limit.windowMs} }`,
        def.cooldownMs ? `cooldownMs: ${def.cooldownMs}` : null,
        def.duck ? `duck: { ${Object.entries(def.duck).map(([k, v]) => `${k}: ${v}`).join(', ')} }` : null,
        def.onDemand ? 'onDemand: true' : null,
      ].filter(Boolean);
      const note = def.line ? `  // "${def.line}" (${def.source}, ${def.measuredBefore} LUFS -> ${VOICE_TARGET_LUFS} LUFS)\n` : `  // ${def.group}\n`;
      return `${note}  {\n    ${fields.join(',\n    ')},\n    variants: [\n${variants},\n    ],\n  }`;
    })
    .join(',\n');
  return `${header(manifest)}import type { SoundDef } from '../types';\n${imports.join('\n')}\n\nexport const sounds: SoundDef[] = [\n${body},\n];\n`;
}

function idsSource(defsByPack) {
  const all = PACKS.flatMap((p) => defsByPack.get(p));
  const ids = [...all.map((d) => d.id), ...MUSIC_IDS];
  const packOf = [...all.map((d) => [d.id, d.pack]), ...MUSIC_IDS.map((id) => [id, 'music'])];
  const sizes = {};
  for (const pack of PACKS) {
    const defs = defsByPack.get(pack);
    const sum = (fmt, onDemand) =>
      defs.filter((d) => Boolean(d.onDemand) === onDemand).reduce((n, d) => n + d.variants.reduce((m, v) => m + v.bytes[fmt], 0), 0);
    sizes[pack] = { ogg: sum('ogg', false), mp3: sum('mp3', false), onDemandOgg: sum('ogg', true), onDemandMp3: sum('mp3', true) };
  }
  const lines = [
    `// GENERATED by tools/audio/import-sfx.mjs. Do not edit: change tools/audio/sfx-map.mjs and re-run the import.`,
    ``,
    `/** Every sound id the game can play (library SFX, hero voice lines, music). */`,
    `export const SOUND_IDS = [\n${ids.map((id) => `  '${id}',`).join('\n')}\n] as const;`,
    ``,
    `export type SoundId = (typeof SOUND_IDS)[number];`,
    ``,
    `export type PackName = ${[...PACKS, 'music'].map((p) => `'${p}'`).join(' | ')};`,
    ``,
    `/** Which lazily loaded pack defines each id (\`music\` = streamed on demand). */`,
    `export const SOUND_PACK: Readonly<Record<SoundId, PackName>> = {\n${packOf.map(([id, p]) => `  '${id}': '${p}',`).join('\n')}\n};`,
    ``,
    `/** Download size per pack in bytes (preloaded part; on-demand loops such as ambience beds separately). */`,
    `export const PACK_BYTES: Readonly<Record<Exclude<PackName, 'music'>, { ogg: number; mp3: number; onDemandOgg: number; onDemandMp3: number }>> = ${JSON.stringify(sizes, null, 2).replace(/"(\w+)":/g, '$1:')};`,
    ``,
  ];
  return lines.join('\n');
}

function licenceSource(manifest) {
  const lib = readFileSync(join(SRC, 'LICENSES.md'), 'utf8');
  return [
    '# Sounds in `src/assets/sounds/v2/` — sources and licences',
    '',
    `Imported by \`tools/audio/import-sfx.mjs\` from the Mysteria 2.0 SFX library "${manifest.name}" ${manifest.version} (${manifest.generated}).`,
    'The library licence record follows verbatim after the project-owned files below.',
    '',
    '## Project-owned recordings kept from Mysteria 1.x',
    '',
    '| File | Source | Licence |',
    '|---|---|---|',
    ...VOICE_LINES.map(
      (v) =>
        `| \`voice/hero_${v.image}_intro.{ogg,mp3}\` | \`src/assets/sounds/${v.file}\` (1.x hero intro line "${v.line}"), loudness-normalised to ${VOICE_TARGET_LUFS} LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |`,
    ),
    '| `src/assets/music/msc_main.mp3`, `msc_game.mp3` (used unchanged, not copied) | 1.x menu and match music | Owned by the game (kept at the owner\'s request) |',
    '',
    '---',
    '',
    lib.replace(/^# /m, '## Library: '),
  ].join('\n');
}

// --- File output -----------------------------------------------------------------------------

function put(path, bytes) {
  const rel = relative(ROOT, path).replaceAll('\\', '/');
  const same = existsSync(path) && hash(normalise(path, readFileSync(path))) === hash(normalise(path, bytes));
  if (same) {
    unchanged.push(rel);
    return;
  }
  if (checkOnly) {
    drift.push(rel);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  written.push(rel);
}

function remove(path) {
  const rel = relative(ROOT, path).replaceAll('\\', '/');
  if (checkOnly) {
    drift.push(`${rel} (stale)`);
    return;
  }
  rmSync(path);
  written.push(`${rel} (removed)`);
}

/**
 * Text output compares without line endings: a checkout with core.autocrlf writes CRLF, which
 * is the same content. Audio files compare byte for byte.
 */
function normalise(path, bytes) {
  if (!/\.(ts|md)$/.test(path)) return bytes;
  return Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function report(defsByPack) {
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`import-sfx: library ${relative(ROOT, SRC) || SRC}`);
  console.log(`  ${written.length} file(s) written, ${unchanged.length} unchanged${checkOnly ? ' (check only)' : ''}`);
  console.log('  pack      ids  variants   ogg (preload)  mp3 (preload)   on-demand ogg/mp3');
  for (const pack of PACKS) {
    const defs = defsByPack.get(pack);
    const variants = defs.reduce((n, d) => n + d.variants.length, 0);
    const sum = (fmt, onDemand) => defs.filter((d) => Boolean(d.onDemand) === onDemand).reduce((n, d) => n + d.variants.reduce((m, v) => m + v.bytes[fmt], 0), 0);
    console.log(
      `  ${pack.padEnd(8)} ${String(defs.length).padStart(4)} ${String(variants).padStart(9)} ${kb(sum('ogg', false)).padStart(14)} ${kb(sum('mp3', false)).padStart(14)}   ${kb(sum('ogg', true))} / ${kb(sum('mp3', true))}`,
    );
  }
}
