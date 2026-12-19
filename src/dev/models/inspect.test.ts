import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { formatViewerOptions, groupBySet, inspectModel, parseViewerOptions, resolveRarity, triangleCount } from './inspect';

describe('model viewer options', () => {
  it('parses defaults and explicit values', () => {
    expect(parseViewerOptions('?v2=1&dev=models')).toEqual({
      model: null,
      view: 'orbit',
      spin: false,
      mode: 'toon',
      outlines: true,
      anchors: true,
      wireframe: false,
      rarity: 'auto',
      side: 'self',
      art: null,
      panel: true,
    });
    const o = parseViewerOptions('?model=pieces.token&view=game&spin=1&mode=gltf&outlines=0&anchors=false&wire=1&ui=0');
    expect(o).toMatchObject({
      model: 'pieces.token',
      view: 'game',
      spin: true,
      mode: 'gltf',
      outlines: false,
      anchors: false,
      wireframe: true,
      panel: false,
    });
  });

  it('parses rarity and side', () => {
    expect(parseViewerOptions('?rarity=epic&side=opponent')).toMatchObject({ rarity: 'epic', side: 'opponent' });
    expect(parseViewerOptions('?rarity=mythic&side=left')).toMatchObject({ rarity: 'auto', side: 'self' });
    expect(formatViewerOptions('', { ...parseViewerOptions(''), rarity: 'none', side: 'opponent' })).toBe('?rarity=none&side=opponent');
  });

  it('parses the art key', () => {
    expect(parseViewerOptions('?art=battleMage').art).toBe('battleMage');
    expect(parseViewerOptions('?art=').art).toBeNull();
    expect(formatViewerOptions('?v2=1', { ...parseViewerOptions(''), art: 'battleMage' })).toBe('?v2=1&art=battleMage');
  });

  it('resolves the rarity from the model id or asset name', () => {
    expect(resolveRarity('auto', 'pieces.token.epic')).toBe('epic');
    expect(resolveRarity('auto', 'pieces.card', 'card-uncommon-unit')).toBe('uncommon');
    expect(resolveRarity('auto', 'pieces.hero', 'hero')).toBeNull();
    expect(resolveRarity('none', 'pieces.token.epic')).toBeNull();
    expect(resolveRarity('legendary', 'pieces.token.epic')).toBe('legendary');
  });

  it('ignores unknown values', () => {
    expect(parseViewerOptions('?view=sideways&mode=pbr')).toMatchObject({
      view: 'orbit',
      mode: 'toon',
    });
  });

  it('round-trips and keeps unrelated params', () => {
    const opts = parseViewerOptions('?model=board.arena&view=top');
    const search = formatViewerOptions('?v2=1&dev=models', opts);
    expect(search).toBe('?v2=1&dev=models&model=board.arena&view=top');
    expect(parseViewerOptions(search)).toEqual(opts);
  });
});

describe('inspectModel', () => {
  const part = (name: string, material: string, x = 0) => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ name: material }));
    mesh.name = name;
    mesh.position.set(x, 0.5, 0);
    return mesh;
  };

  it('counts parts, hulls, slots and anchors', () => {
    const root = new Group();
    root.add(part('token__frame', 'M_Frame'));
    root.add(part('token__gem', 'M_Gem_Attack', 1));
    root.add(part('token__junk', 'Material.001', 2));
    const hull = part('token__frame__outline', 'M_Frame');
    root.add(hull);
    const anchor = new Object3D();
    anchor.name = 'anchor__fx';
    anchor.position.set(0, 2, 0);
    root.add(anchor);

    const info = inspectModel(root);
    expect(info.triangles).toBe(36);
    expect(info.outlineTriangles).toBe(12);
    expect(info.outlineMeshes).toEqual(['token__frame__outline']);
    expect(info.meshes).toBe(3);
    expect(info.materials.map((m) => [m.name, m.slot])).toEqual([
      ['M_Frame', 'M_Frame'],
      ['M_Gem_Attack', 'M_Gem_Attack'],
      ['Material.001', null],
    ]);
    expect(info.anchors).toEqual([{ name: 'anchor__fx', position: [0, 2, 0] }]);
    expect(info.minY).toBeCloseTo(0);
    expect(info.size[0]).toBeCloseTo(3);
  });

  it('counts triangles of indexed and non-indexed geometry', () => {
    const indexed = new BoxGeometry(1, 1, 1);
    expect(triangleCount(indexed)).toBe(12);
    expect(triangleCount(indexed.toNonIndexed())).toBe(12);
  });
});

describe('groupBySet', () => {
  it('groups ids by their set prefix', () => {
    expect(groupBySet(['pieces.token', 'board.arena', 'pieces.card', 'loose'])).toEqual([
      ['board', ['board.arena']],
      ['(other)', ['loose']],
      ['pieces', ['pieces.card', 'pieces.token']],
    ]);
  });
});
