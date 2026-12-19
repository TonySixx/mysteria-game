import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { toneCurve, TONE_KNEE } from '../post/toneCurve';
import { isArcaneMaterial } from './arcaneMaterial';
import { isArtMaterial } from './artMaterial';
import { OUTLINE_TAG, smoothNormalsGeometry } from './outline';
import { RAMPS } from './palette';
import { applySlotMaterials, manaCrystalMaterial, materialForSlot } from './slotMaterials';
import { SLOT_NAMES, SLOT_SPECS } from './slots';

function geometry(extra: string[] = []): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  for (const name of extra) g.setAttribute(name, new BufferAttribute(new Float32Array(12).fill(1), 4));
  return g;
}

function gltfMesh(name: string, material: string | null, extra: string[] = []): Mesh {
  const m = new Mesh(geometry(extra), material ? new MeshStandardMaterial({ name: material }) : new MeshStandardMaterial());
  m.name = name;
  return m;
}

describe('materialForSlot', () => {
  it('builds a material for every slot', () => {
    for (const slot of SLOT_NAMES) expect(materialForSlot(slot)).toBeTruthy();
  });

  it('shares one material per look and splits by owner only where the slot has an owner rim', () => {
    expect(materialForSlot('M_Stone', { side: 'self' })).toBe(materialForSlot('M_Stone', { side: 'opponent' }));
    expect(materialForSlot('M_Frame', { side: 'self' })).not.toBe(materialForSlot('M_Frame', { side: 'opponent' }));
    expect(materialForSlot('M_Frame', { side: 'self' })).toBe(materialForSlot('M_Frame.003', { side: 'self' }));
  });

  it('keeps frames gold by default and recolours the rarity gem (frames only on request)', () => {
    const plain = materialForSlot('M_Frame', { rarity: 'rare' });
    if (!isArcaneMaterial(plain)) throw new Error('arcane expected');
    expect(plain.color.getHex()).toBe(new Color(RAMPS.gold.mid).getHex());
    expect(plain).toBe(materialForSlot('M_Frame', { rarity: 'epic' }));
    const rare = materialForSlot('M_Frame', { rarity: 'rare', frameByRarity: true });
    const legendary = materialForSlot('M_Frame', { rarity: 'legendary', frameByRarity: true });
    if (!isArcaneMaterial(rare) || !isArcaneMaterial(legendary)) throw new Error('arcane expected');
    expect(rare.color.getHex()).toBe(new Color(RAMPS.sapphire.mid).getHex());
    expect(legendary.color.getHex()).toBe(new Color(RAMPS.sunGold.mid).getHex());
    const gem = materialForSlot('M_Gem_Rarity', { rarity: 'epic' });
    if (!isArcaneMaterial(gem)) throw new Error('arcane expected');
    expect(gem.color.getHex()).toBe(new Color(RAMPS.amethyst.mid).getHex());
  });

  it('takes Self/Opponent colours from the live side palette', () => {
    const crystal = materialForSlot('M_Crystal_Self');
    const ley = materialForSlot('M_Ley_Opponent');
    if (!isArcaneMaterial(crystal) || !isArcaneMaterial(ley)) throw new Error('arcane expected');
    expect(crystal.defines?.ARCANE_SIDE_TINT).toBe('');
    expect(crystal.userData.arcane.uOwner.value).toBe(0);
    expect(ley.userData.arcane.uOwner.value).toBe(1);
  });

  it('reads the extras knobs and clamps them', () => {
    const m = materialForSlot('M_Emissive_Teal', { extras: { intensity: 9, pulse: 0.2 } });
    if (!isArcaneMaterial(m)) throw new Error('arcane expected');
    expect(m.userData.arcane.uGlow.value).toBe(4);
    expect(m.userData.arcane.uPulse.value).toBe(0.2);
  });

  it('falls back to M_Toon for unknown names and gives M_Art a new material per call', () => {
    expect(materialForSlot('Material.001')).toBe(materialForSlot('M_Toon'));
    expect(materialForSlot('M_Art')).not.toBe(materialForSlot('M_Art'));
    expect(isArtMaterial(materialForSlot('M_Art'))).toBe(true);
  });
});

describe('applySlotMaterials', () => {
  function sample(): Group {
    const root = new Group();
    const frame = gltfMesh('token__frame', 'M_Frame.001', ['color']);
    const hull = gltfMesh('token__frame__outline', null);
    const art = gltfMesh('token__art', 'M_Art');
    const glow = gltfMesh('token__rune', 'M_Emissive_Teal', ['color_1']);
    const anchor = new Object3D();
    anchor.name = 'anchor__attackGem';
    root.add(frame, hull, art, glow, anchor);
    return root;
  }

  it('assigns slot materials, outline hulls, art materials and anchors', () => {
    const root = sample();
    const parts = applySlotMaterials(root, { side: 'self', rarity: 'epic', frameByRarity: true });
    const frame = parts.nodes.token__frame as Mesh;
    if (!isArcaneMaterial(frame.material)) throw new Error('arcane expected');
    expect(frame.material.vertexColors).toBe(true);
    expect(frame.material.color.getHex()).toBe(new Color(RAMPS.amethyst.mid).getHex());
    expect(frame.material.userData.arcane.uOwnerRim.value).toBeGreaterThan(0);

    const hull = parts.nodes.token__frame__outline as Mesh;
    expect(hull.material).toBeInstanceOf(ShaderMaterial);
    expect(hull.userData[OUTLINE_TAG]).toBe(true);
    expect(((hull.material as ShaderMaterial).uniforms.uColor.value as Color).getHex()).toBe(new Color(SLOT_SPECS.M_Frame.outline).getHex());
    expect(parts.hulls).toEqual([hull]);

    expect(parts.art).toHaveLength(1);
    expect(isArtMaterial(parts.art[0].material)).toBe(true);
    expect(parts.anchors.attackGem?.name).toBe('anchor__attackGem');

    const rune = parts.nodes.token__rune as Mesh;
    if (!isArcaneMaterial(rune.material)) throw new Error('arcane expected');
    expect(rune.material.defines?.ARCANE_EMISSIVE_MASK).toBe('');
  });

  it('hides hulls when outlines are off', () => {
    const parts = applySlotMaterials(sample(), { outlines: false });
    expect(parts.hulls.every((h) => !h.visible)).toBe(true);
  });
});

describe('outline hull geometry', () => {
  it('averages split normals so the hull cannot crack', () => {
    const g = new BufferGeometry();
    // two vertices at the same corner with different face normals
    g.setAttribute('position', new BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 0, 0, 0]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), 3));
    const n = smoothNormalsGeometry(g).getAttribute('normal');
    expect(n.getX(0)).toBeCloseTo(n.getX(1));
    expect(n.getY(0)).toBeCloseTo(n.getY(1));
    expect(Math.hypot(n.getX(0), n.getY(0), n.getZ(0))).toBeCloseTo(1);
  });
});

describe('tone curve', () => {
  it('is the identity below the knee and compresses HDR emissive below 1, keeping hue', () => {
    expect(toneCurve([0.5, 0.2, TONE_KNEE])).toEqual([0.5, 0.2, TONE_KNEE]);
    const white = toneCurve([1, 1, 1]);
    expect(white[0]).toBeGreaterThan(0.93);
    expect(white[0]).toBeLessThan(1);
    const teal = toneCurve([0.05, 3, 2.4]);
    expect(Math.max(...teal)).toBeLessThan(1);
    expect(teal[2] / teal[1]).toBeCloseTo(0.8);
    expect(toneCurve([2, 2, 2])[0]).toBeGreaterThan(white[0]);
  });
});

describe('manaCrystalMaterial', () => {
  it('lit is the faceted mana crystal variant, spent an unlit empty socket, both cached', () => {
    const lit = manaCrystalMaterial('lit');
    expect(isArcaneMaterial(lit)).toBe(true);
    expect((lit as unknown as { defines: Record<string, string> }).defines).toHaveProperty('ARCANE_CRYSTAL_MANA');
    expect(lit.userData.family).toBe('crystal');
    const spent = manaCrystalMaterial('spent');
    expect(spent).toBeInstanceOf(MeshBasicMaterial);
    const socket = (spent as MeshBasicMaterial).color.clone().convertLinearToSRGB();
    expect(Math.max(socket.r, socket.g, socket.b)).toBeLessThan(0.25);
    expect(manaCrystalMaterial('lit')).toBe(lit);
    expect(manaCrystalMaterial('spent')).toBe(spent);
    // The card cost gems keep their own slot material.
    expect(materialForSlot('M_Gem_Mana')).not.toBe(lit);
  });
});
