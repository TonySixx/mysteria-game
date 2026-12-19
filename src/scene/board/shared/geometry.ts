/**
 * Procedural scaffold geometry for the board pieces. Shapes and pivots follow the GLB contract
 * (ARCHITECTURE §6.1, §9; pieces contract: card pivot at the centre, front +Z, top +Y) so the
 * WP-ASSET-PIECES models replace them without touching the components. Every geometry is built
 * once and shared (module cache) — they are tiny and live for the whole session.
 */
import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Shape,
  Vector2,
} from 'three';

const cache = new Map<string, BufferGeometry>();

function cached(key: string, build: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = build();
    cache.set(key, g);
  }
  return g;
}

/**
 * Faceted gem lying in the XZ plane, table up (+Y): `sides`-gon girdle of `radius`, crown
 * facets up to a table at `table` × radius, flat bottom. Flat shaded (toon facets).
 * `angle` rotates the polygon (0 = a vertex on +X).
 */
export function gemGeometry(sides: number, radius: number, height: number, angle = 0, table = 0.55): BufferGeometry {
  return cached(`gem:${sides}:${radius}:${height}:${angle}:${table}`, () => {
    const pos: number[] = [];
    const girdleY = height * 0.42;
    const ring = (r: number, y: number, i: number) => {
      const a = angle + (i / sides) * Math.PI * 2;
      return [Math.cos(a) * r, y, -Math.sin(a) * r];
    };
    for (let i = 0; i < sides; i += 1) {
      const b0 = ring(radius, 0, i);
      const b1 = ring(radius, 0, i + 1);
      const g0 = ring(radius, girdleY, i);
      const g1 = ring(radius, girdleY, i + 1);
      const t0 = ring(radius * table, height, i);
      const t1 = ring(radius * table, height, i + 1);
      // girdle side
      pos.push(...b0, ...b1, ...g1, ...b0, ...g1, ...g0);
      // crown facet (split in two triangles with a kinked midpoint for sparkle)
      const mid = ring(radius * (0.5 + table * 0.5) * 1.02, height * 0.8, i + 0.5);
      pos.push(...g0, ...g1, ...mid, ...g0, ...mid, ...t0, ...g1, ...t1, ...mid, ...t0, ...mid, ...t1);
      // table
      pos.push(0, height, 0, ...t0, ...t1);
      // bottom
      pos.push(0, 0, 0, ...b1, ...b0);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.computeVertexNormals();
    return g;
  });
}

/**
 * Round gilded frame (token seal / hero medallion / power bezel) as a lathe around +Y:
 * outer radius `outer`, art window radius `inner`, total height `height`; the art plane sits
 * at `height * artDepth` inside the window.
 */
export function sealFrameGeometry(inner: number, outer: number, height: number, segments = 72, artDepth = 0.62): BufferGeometry {
  return cached(`seal:${inner}:${outer}:${height}:${segments}:${artDepth}`, () => {
    const w = outer - inner;
    const h = height;
    const pts = [
      new Vector2(inner - 0.001, h * artDepth - 0.01),
      new Vector2(inner, h * artDepth),
      new Vector2(inner + w * 0.04, h * 0.86),
      new Vector2(inner + w * 0.14, h * 0.97),
      new Vector2(inner + w * 0.3, h),
      new Vector2(inner + w * 0.52, h * 0.9),
      new Vector2(inner + w * 0.62, h * 0.93),
      new Vector2(inner + w * 0.8, h),
      new Vector2(inner + w * 0.94, h * 0.93),
      new Vector2(outer, h * 0.74),
      new Vector2(outer, h * 0.18),
      new Vector2(outer - w * 0.08, 0),
      new Vector2(0.001, 0),
    ];
    // Lathe faces point outward when the profile runs bottom → top along the outer wall.
    return new LatheGeometry(pts.reverse(), segments);
  });
}

/** Simple closed outline hull for the inverted-hull pass (smooth normals). */
export function sealHullGeometry(outer: number, height: number, segments = 64): BufferGeometry {
  return cached(`sealHull:${outer}:${height}:${segments}`, () => {
    const pts = [
      new Vector2(0.001, height),
      new Vector2(outer * 0.9, height),
      new Vector2(outer, height * 0.75),
      new Vector2(outer, height * 0.15),
      new Vector2(outer * 0.94, 0),
      new Vector2(0.001, 0),
    ];
    return new LatheGeometry(pts.reverse(), segments);
  });
}

/**
 * Card: rounded rectangle `w` × `h`, thickness `t`, pivot at the centre, front face +Z, top +Y,
 * back face −Z (pieces contract). Groups: 0 = front, 1 = back, 2 = edge. UVs: front (0,0)
 * bottom-left → (1,1) top-right; the back is mirrored so it reads correctly from behind.
 */
export function cardGeometry(w: number, h: number, t: number, r: number, cornerSegments = 6): BufferGeometry {
  return cached(`card:${w}:${h}:${t}:${r}:${cornerSegments}`, () => {
    const outline: Array<[number, number]> = [];
    const corners: Array<[number, number, number]> = [
      [w / 2 - r, h / 2 - r, 0],
      [-w / 2 + r, h / 2 - r, Math.PI / 2],
      [-w / 2 + r, -h / 2 + r, Math.PI],
      [w / 2 - r, -h / 2 + r, (3 * Math.PI) / 2],
    ];
    for (const [cx, cy, a0] of corners) {
      for (let i = 0; i <= cornerSegments; i += 1) {
        const a = a0 + (i / cornerSegments) * (Math.PI / 2);
        outline.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
    }
    const n = outline.length;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const g = new BufferGeometry();
    // front
    const frontStart = 0;
    pos.push(0, 0, t / 2);
    nor.push(0, 0, 1);
    uv.push(0.5, 0.5);
    for (const [x, y] of outline) {
      pos.push(x, y, t / 2);
      nor.push(0, 0, 1);
      uv.push(x / w + 0.5, y / h + 0.5);
    }
    for (let i = 0; i < n; i += 1) index.push(frontStart, frontStart + 1 + i, frontStart + 1 + ((i + 1) % n));
    const frontCount = n * 3;
    // back
    const backStart = n + 1;
    pos.push(0, 0, -t / 2);
    nor.push(0, 0, -1);
    uv.push(0.5, 0.5);
    for (const [x, y] of outline) {
      pos.push(x, y, -t / 2);
      nor.push(0, 0, -1);
      uv.push(0.5 - x / w, y / h + 0.5);
    }
    for (let i = 0; i < n; i += 1) index.push(backStart, backStart + 1 + ((i + 1) % n), backStart + 1 + i);
    const backCount = n * 3;
    // edge
    const edgeStart = backStart + n + 1;
    for (let i = 0; i <= n; i += 1) {
      const [x, y] = outline[i % n];
      const len = Math.hypot(x, y) || 1;
      // Edge normal: outward from the rounded outline (approximate with the corner centre).
      const c = corners[Math.min(3, Math.floor((i % n) / (cornerSegments + 1)))];
      let nx = x - c[0];
      let ny = y - c[1];
      const nl = Math.hypot(nx, ny);
      if (nl < 1e-6) {
        nx = x / len;
        ny = y / len;
      } else {
        nx /= nl;
        ny /= nl;
      }
      pos.push(x, y, t / 2, x, y, -t / 2);
      nor.push(nx, ny, 0, nx, ny, 0);
      uv.push(i / n, 1, i / n, 0);
    }
    for (let i = 0; i < n; i += 1) {
      const a = edgeStart + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const edgeCount = n * 6;
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(index);
    g.addGroup(0, frontCount, 0);
    g.addGroup(frontCount, backCount, 1);
    g.addGroup(frontCount + backCount, edgeCount, 2);
    return g;
  });
}

/** Flat ring/disc in the XZ plane facing +Y (rune rings, glows, shadows): UV = polar-friendly square. */
export function flatQuadGeometry(size: number): BufferGeometry {
  return cached(`quad:${size}`, () => {
    const s = size / 2;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-s, 0, s, s, 0, s, s, 0, -s, -s, 0, -s]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  });
}

/**
 * Ornate wing of a hero medallion (three gilded blades), right-hand side, lying in the XZ
 * plane (thickness along +Y). `scale` = medallion radius. Mirror with scale.x = −1.
 */
export function wingGeometry(scale: number, variant: 'grand' | 'small'): BufferGeometry {
  return cached(`wing:${scale}:${variant}`, () => {
    const s = new Shape();
    const p =
      variant === 'grand'
        ? [
            [0.82, 0.5],
            [1.32, 0.62],
            [1.95, 0.52],
            [2.5, 0.18],
            [1.9, 0.26],
            [1.45, 0.2],
            [2.18, -0.18],
            [1.58, -0.12],
            [1.25, -0.06],
            [1.72, -0.55],
            [1.15, -0.4],
            [0.85, -0.35],
          ]
        : [
            [0.86, 0.4],
            [1.25, 0.62],
            [1.85, 0.72],
            [1.42, 0.38],
            [1.92, 0.25],
            [1.36, 0.1],
            [1.6, -0.18],
            [1.1, -0.15],
            [0.88, -0.2],
          ];
    s.moveTo(p[0][0] * scale, p[0][1] * scale);
    for (let i = 1; i < p.length; i += 1) s.lineTo(p[i][0] * scale, p[i][1] * scale);
    s.closePath();
    const g = new ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 1, curveSegments: 1 });
    // Shape XY → board XZ (shape +Y points away from the camera, i.e. −Z), extrusion → +Y.
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
  });
}

/** Hexagon ring frame (End Turn), points left/right, in the XY plane facing +Z. */
export function hexFrameGeometry(radius: number, width: number, squash: number, depth: number): BufferGeometry {
  return cached(`hexFrame:${radius}:${width}:${squash}:${depth}`, () => {
    const outer = new Shape();
    const inner = new Shape();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const ox = Math.cos(a) * radius;
      const oy = Math.sin(a) * radius * squash;
      const ix = Math.cos(a) * (radius - width);
      const iy = Math.sin(a) * (radius - width) * squash;
      if (i === 0) {
        outer.moveTo(ox, oy);
        inner.moveTo(ix, iy);
      } else {
        outer.lineTo(ox, oy);
        inner.lineTo(ix, iy);
      }
    }
    outer.closePath();
    inner.closePath();
    outer.holes.push(inner);
    const g = new ExtrudeGeometry(outer, { depth, bevelEnabled: true, bevelThickness: depth * 0.45, bevelSize: width * 0.22, bevelSegments: 2 });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
  });
}

/** Faceted hexagonal crystal dome (End Turn face) in XY facing +Z. */
export function hexCrystalGeometry(radius: number, squash: number, height: number): BufferGeometry {
  return cached(`hexCrystal:${radius}:${squash}:${height}`, () => {
    const pos: number[] = [];
    const v = (i: number, r: number) => {
      const a = (i / 6) * Math.PI * 2;
      return [Math.cos(a) * r, Math.sin(a) * r * squash];
    };
    for (let i = 0; i < 6; i += 1) {
      const [x0, y0] = v(i, radius);
      const [x1, y1] = v(i + 1, radius);
      const [tx0, ty0] = v(i, radius * 0.62);
      const [tx1, ty1] = v(i + 1, radius * 0.62);
      pos.push(x0, y0, 0, x1, y1, 0, tx1, ty1, height, x0, y0, 0, tx1, ty1, height, tx0, ty0, height);
      pos.push(0, 0, height * 1.05, tx0, ty0, height, tx1, ty1, height);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    // UV from XY for the inner glow shader.
    const uv: number[] = [];
    for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / (radius * 2) + 0.5, pos[i + 1] / (radius * 2 * squash) + 0.5);
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.computeVertexNormals();
    return g;
  });
}
