/**
 * Pack tome part handles and the pose helper for its opening (WP-STORE drives the timing).
 * Pure three.js, no React: `collectPackParts` after cloning the GLB, then `posePack` every
 * frame with an `PackOpenPose`. `packPoseAt` is the reference timeline used by the dev demo.
 */
import { Euler, Quaternion, Vector3, type Material, type Object3D } from 'three';
import { anchorNode, PACK_PARTS, packNode, type PackPartName } from './packSpec';

interface Rest {
  position: Vector3;
  quaternion: Quaternion;
  scale: Vector3;
}

export interface PackParts {
  root: Object3D;
  nodes: Partial<Record<PackPartName, Object3D>>;
  rest: Partial<Record<PackPartName, Rest>>;
  /** Anchors in model space: cardEmit, seal, hingeL, hingeR, fx. */
  anchors: Partial<Record<'cardEmit' | 'seal' | 'hingeL' | 'hingeR' | 'fx', Vector3>>;
  /** Material of `pack__glow` (its opacity follows the pose). */
  glow: (Material & { opacity: number }) | null;
}

/** Normalised state of the opening; every field 0 = closed / at rest, 1 = done. */
export interface PackOpenPose {
  /** Anticipation shake amplitude (0..1). */
  shake: number;
  /** Seal: 0 intact, 0..0.5 swells and flashes, 1 shattered (hidden). */
  seal: number;
  /** Cover halves: 0 closed, 1 thrown fully open (COVER_OPEN_DEG). */
  covers: number;
  /** Ribbons flying off the tome and dissolving (0 on the tome, 1 gone; RevealFx `ribbons` draws the streaming ribbons of pack-opening.png). */
  ribbons: number;
  /** Inner light (0..1). */
  glow: number;
  /** Clock (s) for the shake jitter. */
  time: number;
}

export const CLOSED_POSE: PackOpenPose = {
  shake: 0,
  seal: 0,
  covers: 0,
  ribbons: 0,
  glow: 0,
  time: 0,
};
/** Covers are thrown open by this angle at `covers = 1`. */
export const COVER_OPEN_DEG = 118;

export function collectPackParts(root: Object3D): PackParts {
  const nodes: PackParts['nodes'] = {};
  const rest: PackParts['rest'] = {};
  for (const part of PACK_PARTS) {
    const node = root.getObjectByName(packNode(part));
    if (!node) continue;
    nodes[part] = node;
    rest[part] = {
      position: node.position.clone(),
      quaternion: node.quaternion.clone(),
      scale: node.scale.clone(),
    };
  }
  const anchors: PackParts['anchors'] = {};
  for (const name of ['cardEmit', 'seal', 'hingeL', 'hingeR', 'fx'] as const) {
    const a = root.getObjectByName(anchorNode(name));
    if (a) anchors[name] = a.position.clone();
  }
  const glowMesh = nodes.glow as (Object3D & { material?: Material }) | undefined;
  const glow = glowMesh?.material && 'opacity' in glowMesh.material ? (glowMesh.material as Material & { opacity: number }) : null;
  return { root, nodes, rest, anchors, glow };
}

const tmpQ = new Quaternion();
const tmpE = new Euler();
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function restore(parts: PackParts, part: PackPartName): Object3D | null {
  const node = parts.nodes[part];
  const r = parts.rest[part];
  if (!node || !r) return null;
  node.position.copy(r.position);
  node.quaternion.copy(r.quaternion);
  node.scale.copy(r.scale);
  node.visible = true;
  return node;
}

/** Applies `pose` to the tome parts (model space; the caller places the root on the stage). */
export function posePack(parts: PackParts, pose: PackOpenPose): void {
  // shake: small jitter of the whole tome around its rest pose (root stays where the caller put it)
  const back = restore(parts, 'back');
  const pages = restore(parts, 'pages');
  const jitter = pose.shake * 0.05;
  const jx = Math.sin(pose.time * 47) * jitter;
  const jz = Math.sin(pose.time * 39 + 1.3) * jitter;
  for (const n of [back, pages]) if (n) n.rotation.set(n.rotation.x + jx, n.rotation.y, n.rotation.z + jz);

  const open = (ease(pose.covers) * (COVER_OPEN_DEG * Math.PI)) / 180;
  for (const [part, sign] of [
    ['coverL', 1],
    ['coverR', -1],
  ] as const) {
    const n = restore(parts, part);
    if (!n) continue;
    tmpQ.setFromEuler(tmpE.set(jx, 0, jz + sign * open));
    n.quaternion.multiply(tmpQ);
  }

  const seal = restore(parts, 'seal');
  if (seal) {
    const swell = pose.seal < 0.5 ? 1 + pose.seal * 0.6 : (1.3 * (1 - pose.seal)) / 0.5;
    // the seal sits on the seam: it fades out while the covers are apart, re-forms when they close
    const apart = 1 - Math.min(1, Math.max(0, (pose.covers - 0.08) / 0.1));
    seal.scale.multiplyScalar(Math.max(0, swell * apart));
    seal.visible = pose.seal < 1 && apart > 0.01;
    seal.rotation.z += jz * 2;
  }

  for (let i = 0; i < 4; i++) {
    const part = `ribbon${i}` as PackPartName;
    const n = restore(parts, part);
    if (!n) continue;
    const k = ease(pose.ribbons);
    const side = i % 2 ? 1 : -1;
    const drift = Math.sin(pose.time * 1.3 + i * 1.7) * 0.08 * k;
    n.position.x += side * k * (1.25 + i * 0.22);
    n.position.y += k * (0.5 + (i % 2) * 0.25) + drift;
    n.position.z += k * (0.2 - i * 0.18);
    n.rotation.set(n.rotation.x + k * (i % 2 ? 0.5 : -0.4), n.rotation.y + k * side * (0.9 + drift), n.rotation.z + k * side * 0.6);
    n.scale.multiplyScalar(1 - k);
    n.visible = pose.ribbons < 1;
  }

  const glow = restore(parts, 'glow');
  if (glow) {
    glow.visible = pose.glow > 0.001;
    glow.scale.set(glow.scale.x, glow.scale.y * (0.3 + 0.7 * pose.glow), glow.scale.z);
  }
  if (parts.glow) parts.glow.opacity = pose.glow;
}

/** Phase boundaries (s) of the reference opening used by the dev demo. */
export const OPEN_TIMELINE = {
  shake: [0, 0.9],
  seal: [0.7, 1.25],
  covers: [1.05, 1.8],
  ribbons: [1.0, 2.1],
  glow: [0.9, 1.6],
  cards: [1.5, 3.2],
} as const;

const phase = (t: number, [a, b]: readonly [number, number]) => Math.min(1, Math.max(0, (t - a) / (b - a)));

/**
 * Reference opening at time `t` (s since the tap): shake builds up, the seal swells and flares,
 * the covers burst open (to `burstOpen`) and fall back to `holdOpen` — pack-opening.png shows
 * the tome nearly closed with light pouring out of it — and the ribbons fly off. The seal stays
 * (flared); pass `seal: 1` to `posePack` yourself to shatter it.
 */
export function packPoseAt(t: number, holdOpen = 0.02, burstOpen = 0.5): PackOpenPose {
  const shakeIn = phase(t, OPEN_TIMELINE.shake);
  const shake = t < OPEN_TIMELINE.shake[1] ? shakeIn * shakeIn : Math.max(0, 1 - (t - OPEN_TIMELINE.shake[1]) * 4);
  const c = phase(t, OPEN_TIMELINE.covers);
  const covers = c < 0.35 ? (c / 0.35) * burstOpen : holdOpen + (burstOpen - holdOpen) * Math.pow(1 - (c - 0.35) / 0.65, 2);
  const s = phase(t, OPEN_TIMELINE.seal);
  return {
    shake,
    seal: s < 0.6 ? s * 0.8 : 0.48 * (1 - (s - 0.6) / 0.4) + 0.1,
    covers,
    ribbons: phase(t, OPEN_TIMELINE.ribbons),
    glow: phase(t, OPEN_TIMELINE.glow) * (1 - 0.45 * phase(t, [2.6, 3.6])),
    time: t,
  };
}

/** Progress (0..1) of card `i` of `n` leaving the tome toward its slot at time `t`. */
export function cardProgressAt(t: number, i: number, n: number): number {
  const [a, b] = OPEN_TIMELINE.cards;
  const span = b - a;
  const start = a + (i / Math.max(1, n)) * span * 0.35;
  return Math.min(1, Math.max(0, (t - start) / (span * 0.65)));
}
