// GLB reader and asset checks for `npm run assets:check` (tools/build-assets.mjs).
// Node built-ins only. The rules mirror tools/blender/_lib (docs/ASSETS.md "Rules").

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(LIB_DIR, '..', '..', '..');
export const MODELS_DIR = join(REPO_ROOT, 'src', 'assets', 'models');
export const SETS_DIR = join(REPO_ROOT, 'src', 'scene', 'assets', 'sets');
export const SLOTS_TS = join(REPO_ROOT, 'src', 'scene', 'materials', 'slots.ts');

const ASSET_NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PART_RE = /^[a-z][a-zA-Z0-9]*$/;
const LOD_SUFFIX_RE = /-lod[0-9]$/;
const OUTLINE_SUFFIX = '__outline';
const ANCHOR_PREFIX = 'anchor__';
const SLOT_EXTRAS = new Set(['intensity', 'pulse', 'speed', 'shine']);
const FORBIDDEN_EXTENSIONS = new Set([
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
  'KHR_texture_basisu',
  'KHR_mesh_quantization',
]);

export const rel = (p) => relative(REPO_ROOT, p).split('\\').join('/');

export function loadBudgets() {
  return JSON.parse(readFileSync(join(LIB_DIR, 'budgets.json'), 'utf8'));
}

/** Slot table from src/scene/materials/slots.ts (imported with Node's TypeScript stripping). */
export async function loadSlots() {
  if (!existsSync(SLOTS_TS)) throw new Error(`material slot list not found: ${rel(SLOTS_TS)}`);
  try {
    const mod = await import(pathToFileURL(SLOTS_TS).href);
    const specs = {};
    for (const name of mod.SLOT_NAMES) specs[name] = { ...(mod.SLOT_SPECS?.[name] ?? {}) };
    return { specs, normalize: (n) => String(n).split('.')[0].trim(), source: 'import' };
  } catch {
    // Fallback: scan the SLOT_NAMES literal block (same rule as tools/blender/_lib/config.py).
    const text = readFileSync(SLOTS_TS, 'utf8');
    const block = /SLOT_NAMES\s*=\s*\[([\s\S]*?)\]/.exec(text);
    if (!block) throw new Error(`${rel(SLOTS_TS)}: SLOT_NAMES array not found`);
    const specs = {};
    for (const m of block[1].matchAll(/['"](M_[A-Za-z0-9_]+)['"]/g)) specs[m[1]] = {};
    for (const m of text.matchAll(/(M_[A-Za-z0-9_]+):\s*\{\s*family:\s*'(\w+)',\s*map:\s*'(\w+)'/g)) {
      if (specs[m[1]]) Object.assign(specs[m[1]], { family: m[2], map: m[3] });
    }
    for (const name of Object.keys(specs)) {
      if (!specs[name].map && name.startsWith('M_Crystal_')) Object.assign(specs[name], { family: 'crystal', map: 'ignored' });
      if (!specs[name].map && name.startsWith('M_Emissive_')) Object.assign(specs[name], { family: 'emissive', map: 'albedo' });
    }
    return { specs, normalize: (n) => String(n).split('.')[0].trim(), source: 'regex' };
  }
}

/** `{ glbAbsPath: { id, triangles? } }` from the set files (src/scene/assets/sets/*.ts). */
export function loadSetDeclarations() {
  const out = new Map();
  if (!existsSync(SETS_DIR)) return out;
  for (const file of readdirSync(SETS_DIR)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const path = join(SETS_DIR, file);
    const text = readFileSync(path, 'utf8');
    const imports = new Map();
    for (const m of text.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+\.glb)(?:\?[^'"]*)?['"]/g)) {
      imports.set(m[1], resolve(SETS_DIR, m[2]));
    }
    for (const m of text.matchAll(/\{[^{}]*\}/g)) {
      const obj = m[0];
      const url = /url:\s*(\w+)/.exec(obj);
      if (!url || !imports.has(url[1])) continue;
      const id = /id:\s*['"]([^'"]+)['"]/.exec(obj)?.[1];
      const tri = /triangles:\s*([\d_]+)/.exec(obj)?.[1];
      out.set(imports.get(url[1]), { id, triangles: tri ? Number(tri.replace(/_/g, '')) : undefined, setFile: rel(path) });
    }
  }
  return out;
}

export function readGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB (bad magic)');
  if (buf.readUInt32LE(4) !== 2) throw new Error(`unsupported glTF container version ${buf.readUInt32LE(4)}`);
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32LE(offset);
    const type = buf.readUInt32LE(offset + 4);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    offset += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

// ---------------------------------------------------------------- math (column-major 4x4)

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function apply(m, [x, y, z]) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

// ---------------------------------------------------------------- image headers

export function imageSize(bytes) {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20), type: 'png' };
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { w: bytes.readUInt16LE(26) & 0x3fff, h: bytes.readUInt16LE(28) & 0x3fff, type: 'webp' };
    if (kind === 'VP8L') {
      const b = bytes.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1, type: 'webp' };
    }
    if (kind === 'VP8X') return { w: 1 + bytes.readUIntLE(24, 3), h: 1 + bytes.readUIntLE(27, 3), type: 'webp' };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      const len = bytes.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: bytes.readUInt16BE(i + 7), h: bytes.readUInt16BE(i + 5), type: 'jpeg' };
      i += 2 + len;
    }
  }
  return null;
}

// ---------------------------------------------------------------- accessors

/** Float VEC3 accessor data as an array of [x, y, z] (null for sparse/non-float/missing data). */
export function readVec3(json, bin, index) {
  const a = json.accessors?.[index];
  if (!a || a.type !== 'VEC3' || a.componentType !== 5126 || a.bufferView === undefined || a.sparse || !bin) return null;
  const bv = json.bufferViews[a.bufferView];
  const stride = bv.byteStride ?? 12;
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Array(a.count);
  for (let i = 0; i < a.count; i++) {
    const o = base + i * stride;
    out[i] = [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)];
  }
  return out;
}

/**
 * Outline-hull contract: one normal per position. Returns the number of positions that carry
 * different normals (split normals crack a hull pushed along its normals), or -1 when the
 * primitive has no NORMAL.
 */
export function hullNormalSplits(json, bin, primitive) {
  if (primitive.attributes.NORMAL === undefined) return -1;
  const pos = readVec3(json, bin, primitive.attributes.POSITION);
  const nrm = readVec3(json, bin, primitive.attributes.NORMAL);
  if (!pos || !nrm) return 0;
  const seen = new Map();
  const split = new Set();
  for (let i = 0; i < pos.length; i++) {
    const key = pos[i].map((v) => Math.round(v * 1e5)).join(',');
    const n = nrm[i];
    const first = seen.get(key);
    if (!first) seen.set(key, n);
    else if (first[0] * n[0] + first[1] * n[1] + first[2] * n[2] < 0.999) split.add(key);
  }
  return split.size;
}

// ---------------------------------------------------------------- analysis

/** Parses a GLB and returns its stats (no rule evaluation). */
export function analyzeGlb(path) {
  const buf = readFileSync(path);
  const { json, bin } = readGlb(buf);
  const acc = json.accessors ?? [];
  const meshes = json.meshes ?? [];
  const nodes = json.nodes ?? [];
  const meshTris = meshes.map((m) =>
    m.primitives.map((p) => {
      const mode = p.mode ?? 4;
      const count = p.indices !== undefined ? acc[p.indices].count : acc[p.attributes.POSITION].count;
      if (mode === 4) return Math.floor(count / 3);
      if (mode === 5 || mode === 6) return Math.max(0, count - 2);
      return 0;
    }),
  );
  const stats = {
    path,
    bytes: buf.length,
    generator: json.asset?.generator ?? '',
    meta: json.scenes?.[json.scene ?? 0]?.extras?.mysteria ?? null,
    nodes: [],
    triangles: 0,
    outlineTriangles: 0,
    bbox: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] },
    materials: (json.materials ?? []).map((m) => ({ name: m.name ?? '', extras: m.extras ?? {}, hasBaseTexture: !!m.pbrMetallicRoughness?.baseColorTexture })),
    images: [],
    buffers: json.buffers ?? [],
    extensionsUsed: json.extensionsUsed ?? [],
    extensionsRequired: json.extensionsRequired ?? [],
    animations: (json.animations ?? []).length,
    nonTriangleModes: 0,
    colorSets: 0,
    negativeScale: [],
    nodeNames: nodes.map((n) => n.name ?? ''),
  };
  for (const img of json.images ?? []) {
    let size = null;
    let embedded = false;
    let external = null;
    if (img.bufferView !== undefined && bin) {
      const bv = json.bufferViews[img.bufferView];
      size = imageSize(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength));
      embedded = true;
    } else if (img.uri) {
      external = img.uri.startsWith('data:') ? 'data URI' : img.uri;
    }
    stats.images.push({ name: img.name ?? '', mimeType: img.mimeType ?? '', embedded, external, size });
  }
  const scene = json.scenes?.[json.scene ?? 0];
  const visit = (index, parent) => {
    const node = nodes[index];
    const world = mul(parent, nodeMatrix(node));
    const entry = { name: node.name ?? `#${index}`, mesh: node.mesh, children: node.children?.length ?? 0, triangles: 0, materials: [], colorSets: [], uvSets: [], world, hullSplits: 0 };
    if (det3(world) < 0) stats.negativeScale.push(entry.name);
    if (node.mesh !== undefined) {
      const mesh = meshes[node.mesh];
      mesh.primitives.forEach((p, i) => {
        entry.triangles += meshTris[node.mesh][i];
        if (![4, 5, 6].includes(p.mode ?? 4)) stats.nonTriangleModes++;
        entry.materials.push(p.material === undefined ? null : stats.materials[p.material]?.name ?? null);
        if (entry.name.endsWith(OUTLINE_SUFFIX)) {
          const splits = hullNormalSplits(json, bin, p);
          entry.hullSplits = splits < 0 ? -1 : entry.hullSplits + splits;
        }
        for (const key of Object.keys(p.attributes)) {
          if (key.startsWith('COLOR_')) entry.colorSets.push(key);
          if (key.startsWith('TEXCOORD_')) entry.uvSets.push(key);
        }
        const pos = acc[p.attributes.POSITION];
        if (pos?.min && pos?.max) {
          for (let c = 0; c < 8; c++) {
            const corner = [c & 1 ? pos.max[0] : pos.min[0], c & 2 ? pos.max[1] : pos.min[1], c & 4 ? pos.max[2] : pos.min[2]];
            const w = apply(world, corner);
            for (let k = 0; k < 3; k++) {
              stats.bbox.min[k] = Math.min(stats.bbox.min[k], w[k]);
              stats.bbox.max[k] = Math.max(stats.bbox.max[k], w[k]);
            }
          }
        }
      });
      if (entry.name.endsWith(OUTLINE_SUFFIX)) stats.outlineTriangles += entry.triangles;
      else stats.triangles += entry.triangles;
    }
    stats.nodes.push(entry);
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const root of scene?.nodes ?? []) visit(root, IDENTITY);
  return stats;
}

// ---------------------------------------------------------------- rules

/**
 * Evaluates every pipeline rule for one GLB. Returns `{ stats, errors, warnings, budget, category }`.
 * `ctx` = { budgets, slots, declarations }.
 */
export function checkGlb(path, ctx) {
  const errors = [];
  const warnings = [];
  let stats;
  try {
    stats = analyzeGlb(path);
  } catch (e) {
    return { stats: null, errors: [`cannot read GLB: ${e.message}`], warnings, budget: null, category: null };
  }
  const file = basename(path, '.glb');
  let assetBase = file.replace(LOD_SUFFIX_RE, '');
  if (!ASSET_NAME_RE.test(file)) errors.push(`file name '${file}.glb' must be kebab-case (<asset>.glb)`);

  // Provenance
  const meta = stats.meta;
  let category = null;
  let spec = null;
  if (!meta) {
    errors.push('no pipeline metadata (scene extras "mysteria"): export with tools/blender/_lib Asset.export, not by hand');
  } else {
    category = meta.category;
    const cats = ctx.budgets.categories;
    if (!cats[category]) errors.push(`unknown category '${category}'`);
    else spec = { ...ctx.budgets.defaults, ...cats[category] };
    if (meta.asset !== file) errors.push(`metadata asset '${meta.asset}' does not match file name '${file}'`);
    if (meta.nodePrefix !== undefined) {
      if (!ASSET_NAME_RE.test(meta.nodePrefix)) errors.push(`node prefix '${meta.nodePrefix}' must be kebab-case`);
      else assetBase = meta.nodePrefix;
    }
    if (!meta.source) errors.push('metadata has no source script');
    else if (!existsSync(join(REPO_ROOT, meta.source))) errors.push(`source script '${meta.source}' does not exist (stale GLB?)`);
  }

  // Containers, extensions, textures
  for (const b of stats.buffers) if (b.uri) errors.push(`buffer references an external file '${b.uri}' (GLB must be self-contained)`);
  for (const img of stats.images) {
    if (!img.embedded) errors.push(`image '${img.name}' is not embedded (${img.external ?? 'no data'})`);
    if (img.size && spec && Math.max(img.size.w, img.size.h) > spec.maxTexture) {
      errors.push(`image '${img.name}' is ${img.size.w}x${img.size.h}, limit ${spec.maxTexture} px (${category})`);
    }
    if (img.embedded && !img.size) warnings.push(`image '${img.name}': unknown format ${img.mimeType}`);
  }
  for (const ext of new Set([...stats.extensionsUsed, ...stats.extensionsRequired])) {
    if (FORBIDDEN_EXTENSIONS.has(ext)) errors.push(`extension ${ext} is not allowed in v1 (no decoders, ARCHITECTURE section 9)`);
    else if (!ctx.budgets.allowedExtensions.includes(ext)) warnings.push(`extension ${ext} is not on the allowed list (budgets.json)`);
  }
  if (stats.nonTriangleModes) errors.push(`${stats.nonTriangleModes} primitive(s) are points/lines, not triangles`);
  for (const n of stats.negativeScale) errors.push(`node '${n}' has a negative scale (mirrored winding)`);

  // Materials
  for (const mat of stats.materials) {
    const slot = ctx.slots.normalize(mat.name);
    if (!ctx.slots.specs[slot]) {
      errors.push(`material '${mat.name}' is not a slot from src/scene/materials/slots.ts`);
      continue;
    }
    if (mat.name !== slot) warnings.push(`material '${mat.name}' carries a suffix; the runtime strips it, the exporter should not write it`);
    if (mat.hasBaseTexture && ctx.slots.specs[slot].map === 'ignored') warnings.push(`material ${slot} ignores textures at runtime: the embedded texture is wasted bytes`);
    for (const key of Object.keys(mat.extras)) if (!SLOT_EXTRAS.has(key)) warnings.push(`material ${slot}: unknown extras key '${key}' (known: ${[...SLOT_EXTRAS].join(', ')})`);
  }
  const slotCount = new Map();
  for (const mat of stats.materials) {
    const slot = ctx.slots.normalize(mat.name);
    slotCount.set(slot, (slotCount.get(slot) ?? 0) + 1);
  }
  for (const [slot, n] of slotCount) if (n > 1) errors.push(`slot ${slot} appears in ${n} materials (one material per slot per asset)`);

  // Nodes: naming, outlines, anchors
  const names = new Set();
  const partNames = new Set(stats.nodes.filter((n) => n.mesh !== undefined && !n.name.endsWith(OUTLINE_SUFFIX)).map((n) => n.name));
  const anchors = new Set();
  for (const node of stats.nodes) {
    if (names.has(node.name)) errors.push(`duplicate node name '${node.name}'`);
    names.add(node.name);
    if (node.name.startsWith(ANCHOR_PREFIX)) {
      const a = node.name.slice(ANCHOR_PREFIX.length);
      if (!PART_RE.test(a)) errors.push(`anchor '${node.name}': name must be anchor__<lowerCamel>`);
      if (node.mesh !== undefined) errors.push(`anchor '${node.name}' must be an empty (it has a mesh)`);
      anchors.add(a);
      continue;
    }
    const m = /^(.+?)__([^_].*?)(__outline)?$/.exec(node.name);
    if (!m || m[1] !== assetBase || !PART_RE.test(m[2])) {
      errors.push(`node '${node.name}': expected ${assetBase}__<part>[__outline] (part lower camel case) or anchor__<name>`);
      continue;
    }
    if (node.mesh === undefined) {
      errors.push(`node '${node.name}' has no mesh (only anchors may be empties)`);
      continue;
    }
    if (m[3]) {
      if (!partNames.has(`${m[1]}__${m[2]}`)) errors.push(`outline hull '${node.name}' has no matching part`);
      if (node.materials.some((x) => x !== null)) errors.push(`outline hull '${node.name}' must have no material`);
      if (node.hullSplits === -1) errors.push(`outline hull '${node.name}' has no NORMAL attribute`);
      else if (node.hullSplits > 0) errors.push(`outline hull '${node.name}' has split normals at ${node.hullSplits} position(s): hulls need one averaged normal per vertex (use outline.hull / Asset.add(outline=True))`);
    } else {
      if (node.materials.some((x) => x === null)) errors.push(`node '${node.name}' has a primitive without material`);
      if (node.materials.includes('M_Art') && !node.uvSets.includes('TEXCOORD_0')) errors.push(`node '${node.name}': M_Art needs TEXCOORD_0 (art window 0..1)`);
      const extra = node.colorSets.filter((c) => c !== 'COLOR_0' && c !== 'COLOR_1');
      if (extra.length) warnings.push(`node '${node.name}': ${extra.join(', ')} are ignored by the runtime (COLOR_0 multiply, COLOR_1 emissive mask)`);
    }
  }
  const required = new Set([...(spec?.anchors ?? []), ...String(meta?.anchors ?? '').split(',').filter(Boolean)]);
  for (const a of required) if (!anchors.has(a)) errors.push(`required anchor 'anchor__${a}' missing (${category})`);
  if (partNames.size === 0) errors.push('no mesh parts');
  if (spec?.minChunks !== undefined && (partNames.size < spec.minChunks || partNames.size > spec.maxChunks)) {
    errors.push(`${partNames.size} chunks, expected ${spec.minChunks}-${spec.maxChunks}`);
  }

  // Budgets
  const declared = ctx.declarations.get(resolve(path));
  const limits = [spec?.triangles, meta?.budget, declared?.triangles].filter((x) => typeof x === 'number' && x > 0);
  const budget = limits.length ? Math.min(...limits) : null;
  if (budget !== null && stats.triangles > budget) {
    const from = [spec?.triangles === budget && `category ${category}`, meta?.budget === budget && 'script', declared?.triangles === budget && declared.setFile].filter(Boolean).join(', ');
    errors.push(`${stats.triangles} triangles > budget ${budget} (${from})`);
  }
  if (stats.outlineTriangles > stats.triangles) errors.push(`outline hulls have ${stats.outlineTriangles} triangles, more than the parts (${stats.triangles})`);
  if (spec && stats.bytes > spec.maxBytes) warnings.push(`file is ${(stats.bytes / 1024).toFixed(0)} KiB (> ${(spec.maxBytes / 1024).toFixed(0)} KiB guideline for ${category})`);
  if (declared && declared.triangles === undefined) warnings.push(`${declared.setFile}: ModelDef '${declared.id}' declares no triangles`);
  if (!declared && !path.includes('selftest')) warnings.push('not registered in src/scene/assets/sets/*.ts yet');

  // Pivot
  const { min, max } = stats.bbox;
  const size = max.map((v, i) => v - min[i]);
  const extent = Math.max(...size, 1e-6);
  if (spec?.pivot === 'base' && Number.isFinite(min[1])) {
    if (Math.abs(min[1]) > 0.01) errors.push(`pivot: should stand on y = 0 (bbox min y = ${min[1].toFixed(3)})`);
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;
    if (Math.abs(cx) > 0.02 + 0.05 * extent || Math.abs(cz) > 0.02 + 0.05 * extent) warnings.push(`pivot: base centre is off the origin (x ${cx.toFixed(3)}, z ${cz.toFixed(3)})`);
  } else if (spec?.pivot === 'center' && Number.isFinite(min[1])) {
    const c = min.map((v, i) => (v + max[i]) / 2);
    if (c.some((v) => Math.abs(v) > 0.01 + 0.02 * extent)) errors.push(`pivot: bounding-box centre should be at the origin (is ${c.map((v) => v.toFixed(3)).join(', ')})`);
  }
  if (stats.animations && meta && !meta.animations) warnings.push(`${stats.animations} animation clip(s) exported`);
  return { stats, errors, warnings, budget, category, declared };
}

/** Every GLB under `dir` (recursive). */
export function listGlbs(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...listGlbs(p));
    else if (entry.toLowerCase().endsWith('.glb')) out.push(p);
  }
  return out.sort();
}
