// @vitest-environment node
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { bakeShatterTemplate, CHUNK_ART, CHUNK_ROCK, centroid, fractureDisc, proceduralShatterGeometry } from './fracture';

describe('fracture', () => {
  it('splits a disc into Voronoi cells that tile it', () => {
    const r = 0.8;
    const cells = fractureDisc(r, 14, 3);
    expect(cells.length).toBeGreaterThanOrEqual(12);
    const area = cells.reduce((sum, c) => sum + centroid(c).area, 0);
    const polygon = 0.5 * 28 * r * r * Math.sin((2 * Math.PI) / 28);
    expect(area).toBeCloseTo(polygon, 3);
  });

  it('builds a procedural geometry with art tops and rock sides', () => {
    const g = proceduralShatterGeometry(0.8, 0.22, 10, 1);
    const info = g.getAttribute('aInfo');
    const kinds = new Set<number>();
    for (let i = 0; i < info.count; i += 1) kinds.add(info.getY(i));
    expect(kinds).toEqual(new Set([CHUNK_ART, CHUNK_ROCK]));
  });

  it('bakes chunk nodes of a template, classifying faces by material slot', () => {
    const root = new Group();
    const chunk = new Group();
    chunk.name = 'token-shatter__chunk00';
    chunk.position.set(0.3, 0.1, 0);
    const art = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshStandardMaterial({ name: 'M_Art' }));
    const rock = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshStandardMaterial({ name: 'M_Rock' }));
    chunk.add(art, rock);
    const gem = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial({ name: 'M_Gem_Attack' }));
    gem.name = 'token-shatter__gemAttack';
    root.add(chunk, gem);
    const g = bakeShatterTemplate(root);
    expect(g).not.toBeNull();
    const info = g!.getAttribute('aInfo');
    const centre = g!.getAttribute('aCenter');
    const kinds = new Set<number>();
    for (let i = 0; i < info.count; i += 1) kinds.add(info.getY(i));
    expect(kinds).toEqual(new Set([0, 1, 2]));
    expect(centre.getX(0)).toBeCloseTo(0.3);
  });
});
