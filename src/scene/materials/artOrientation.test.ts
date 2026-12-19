// @vitest-environment node
/**
 * Art orientation contract (materials README "Art orientation"): GLB art parts carry glTF UV0
 * (v = 0 at the image's top edge), runtime textures keep `flipY = true`, and the art material
 * flips v for GLB art, so the image's top lands on the far side of a token/hero and the top of a
 * card. Checked on the real piece GLBs.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Box3, Vector3, type BufferGeometry, type Mesh } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { createArtMaterial, isArtMaterial, type ArtMaterial } from './artMaterial';
import { applySlotMaterials, materialForSlot } from './slotMaterials';

type Json = Record<string, unknown>;
const TEXTURE_KEYS = ['baseColorTexture', 'metallicRoughnessTexture', 'normalTexture', 'occlusionTexture', 'emissiveTexture'];

/**
 * The GLB without its images: node has no image decoding (GLTFLoader's texture path needs
 * browser globals), and orientation only depends on geometry and UV0, which stay byte-identical.
 * Drops `images` / `textures` / `samplers`, every material texture reference and the texture
 * extensions from `extensionsUsed` / `extensionsRequired`; the BIN chunk is kept as is.
 */
function withoutImages(glb: Uint8Array): ArrayBuffer {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as Json;
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of (json.materials ?? []) as Json[]) {
    for (const holder of [m, (m.pbrMetallicRoughness ?? {}) as Json]) for (const key of TEXTURE_KEYS) delete holder[key];
  }
  for (const list of ['extensionsUsed', 'extensionsRequired']) {
    const used = json[list] as string[] | undefined;
    if (used) json[list] = used.filter((e) => !/texture/i.test(e));
  }
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const text = new Uint8Array(Math.ceil(encoded.length / 4) * 4).fill(0x20);
  text.set(encoded);
  const rest = glb.subarray(20 + jsonLength); // BIN chunk header + data, untouched
  const out = new Uint8Array(12 + 8 + text.length + rest.length);
  const w = new DataView(out.buffer);
  out.set(glb.subarray(0, 12));
  w.setUint32(8, out.length, true);
  w.setUint32(12, text.length, true);
  w.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(text, 20);
  out.set(rest, 20 + text.length);
  return out.buffer;
}

function loadPiece(file: string): Promise<GLTF> {
  const bytes = readFileSync(fileURLToPath(new URL(`../../assets/models/pieces/${file}.glb`, import.meta.url)));
  return new Promise((resolve, reject) => new GLTFLoader().parse(withoutImages(bytes), '', resolve, reject));
}

/** v the shader samples (v up = image up with `flipY = true` textures) at the vertex furthest along `up`. */
function imageVAt(mesh: Mesh<BufferGeometry, ArtMaterial>, up: Vector3, sign: 1 | -1): number {
  const position = mesh.geometry.getAttribute('position');
  const uv = mesh.geometry.getAttribute('uv');
  const p = new Vector3();
  let best = 0;
  let bestDot = -Infinity;
  for (let i = 0; i < position.count; i++) {
    const d = p.fromBufferAttribute(position, i).dot(up) * sign;
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  const v = uv.getY(best);
  return mesh.material.userData.art.uFlipV.value > 0.5 ? 1 - v : v;
}

describe('art orientation on the real piece GLBs', () => {
  // Image top: far side (-z) of a token / hero lying on the board, +y on a standing card.
  const cases: Array<[string, Vector3]> = [
    ['token-rare', new Vector3(0, 0, -1)],
    ['hero', new Vector3(0, 0, -1)],
    ['card-common-unit', new Vector3(0, 1, 0)],
  ];

  for (const [file, up] of cases) {
    it(`${file}: art shows upright`, async () => {
      const gltf = await loadPiece(file);
      const parts = applySlotMaterials(gltf.scene, { outlines: false, artShape: file.startsWith('card') ? 'roundRect' : 'circle' });
      expect(parts.art.length).toBeGreaterThan(0);
      const mesh = parts.art[0];
      expect(isArtMaterial(mesh.material)).toBe(true);
      expect(imageVAt(mesh, up, 1)).toBeGreaterThan(0.9);
      expect(imageVAt(mesh, up, -1)).toBeLessThan(0.1);
      // The art face is a flat window, not degenerate.
      expect(new Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as never).getSize(new Vector3()).length()).toBeGreaterThan(0.5);
    });
  }

  it('code-built geometry keeps the three convention; slot art uses glTF', () => {
    expect(createArtMaterial().userData.art.uFlipV.value).toBe(0);
    const slotArt = materialForSlot('M_Art');
    if (!isArtMaterial(slotArt)) throw new Error('art material expected');
    expect(slotArt.userData.art.uFlipV.value).toBe(1);
  });
});
