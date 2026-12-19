/**
 * Per-frame mutations of the pack-opening scene's three.js objects, kept out of the React
 * components (the React compiler lint forbids mutating hook values inline), plus the small
 * materials only this scene uses (rarity pillar, rising sparkles).
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ShaderMaterial, Vector3, type Object3D, type Quaternion } from 'three';
import type { BackdropUniforms } from '../backdrops/shared/backdropMaterials';

const tmp = new Vector3();

/**
 * Places a card: flight from `from` to `to` (+arc, +lift toward the camera), yaw, flip, tremble and
 * the fan roll. Euler order ZYX puts the roll last, in world space, so a card leans the same way on
 * screen face down, mid-turn and face up.
 */
export function poseCard(
  g: Object3D,
  from: Vector3,
  to: Vector3,
  k: { travel: number; arc: number; lift: number; bob: number; scale: number; yaw: number; roll: number; flip: number; tremble: number; time: number; squash: boolean },
): void {
  tmp.lerpVectors(from, to, k.travel);
  // lift comes toward the camera and a little down, so a lifted card never leaves the frame
  g.position.set(tmp.x, tmp.y + k.arc + k.bob - k.lift * 0.15, tmp.z + k.lift);
  const settle = (1 - k.travel) * 0.5;
  const shake = k.tremble ? Math.sin(k.time * 43) * k.tremble : 0;
  if (k.squash) {
    // reduced motion: a flat turn (narrow → wide) instead of a 3D spin
    g.rotation.set(0, k.yaw + (k.flip < 0.5 ? Math.PI : 0), k.roll, 'ZYX');
    g.scale.set(k.scale * Math.max(0.02, Math.abs(Math.cos(Math.PI * k.flip))), k.scale, k.scale);
    return;
  }
  g.rotation.set(settle * 0.8 + shake * 0.4, k.yaw + Math.PI * (1 - k.flip), k.roll * k.travel + settle * 0.3 + shake, 'ZYX');
  g.scale.setScalar(k.scale);
}

/**
 * The fan of pack-opening.png on the stage's slot anchors: the trio a little lower and tighter
 * (side cards ≈ 0.8 of the centre card), the flanking backs pulled in. Offsets in metres.
 */
export const FAN = {
  size: [1, 0.92, 0.92, 1, 1] as const,
  /** [toward the centre, down] per slot. */
  shift: [
    [0, 0.25],
    [0.6, 0.22],
    [0.6, 0.22],
    [0.75, 0.12],
    [0.75, 0.12],
  ] as const,
  /** Extra yaw of the flanking backs toward the centre (perspective). */
  decorYaw: 0.42,
};

export function fanPosition(slot: Vector3, centreX: number, index: number): Vector3 {
  const [inward, down] = FAN.shift[index] ?? [0, 0];
  const side = Math.sign(slot.x - centreX);
  return new Vector3(slot.x - side * inward, slot.y - down, slot.z);
}

/** Fan roll of a slot (rad): side cards lean outward ±8°, the flanking backs ±16° (pack-opening.png). */
export function slotRoll(slotX: number, centreX: number, slot: number): number {
  if (slot === 0 || Math.abs(slotX - centreX) < 1e-3) return 0;
  const lean = slot >= 3 ? 0.28 : 0.14;
  return slotX < centreX ? lean : -lean;
}

/** Yaw (rad) of a slot anchor's quaternion (yaw-only by contract). */
export const yawOf = (q: Quaternion): number => 2 * Math.atan2(q.y, q.w);

export function setVisible(o: Object3D | null, visible: boolean): void {
  if (o) o.visible = visible;
}

export function placeAt(o: Object3D, x: number, y: number, z: number, sx: number, sy = sx): void {
  o.position.set(x, y, z);
  o.scale.set(sx, sy, 1);
}

/** Additive glow colour × strength (glowMaterial / pillar `uColor`). */
export function setStrength(material: ShaderMaterial, base: Color, strength: number): void {
  (material.uniforms.uColor.value as Color).copy(base).multiplyScalar(strength);
}

/** Vertical light pillar: soft across, long fade upward, bright foot. UV.y runs up. */
export function pillarMaterial(color: string, uniforms: BackdropUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uTime: uniforms.uTime, uMotion: uniforms.uMotion },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uMotion;
      varying vec2 vUv;
      void main() {
        float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float core = pow(across, 2.6);
        float up = smoothstep(0.0, 0.08, vUv.y) * pow(1.0 - vUv.y, 1.4);
        float flicker = 0.85 + 0.15 * sin(vUv.y * 22.0 - uTime * uMotion * 3.0);
        gl_FragColor = vec4(uColor * core * up * flicker, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
}

/** `count` sparkles rising through a cylinder (positions computed in the shader from a seed). */
export function sparkleGeometry(count: number): BufferGeometry {
  const g = new BufferGeometry();
  const seeds = new Float32Array(count * 3);
  let s = 1337;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = rnd();
    seeds[i * 3 + 1] = rnd();
    seeds[i * 3 + 2] = rnd();
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('seed', new BufferAttribute(seeds, 3));
  return g;
}

export function sparkleMaterial(color: string, uniforms: BackdropUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uTime: uniforms.uTime, uMotion: uniforms.uMotion, uStrength: { value: 0 }, uSize: { value: 70 }, uRadius: { value: 1.6 }, uHeight: { value: 5 } },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uTime; uniform float uMotion; uniform float uSize; uniform float uRadius; uniform float uHeight;
      varying float vFade;
      void main() {
        float t = uTime * mix(0.25, 1.0, uMotion);
        float life = fract(seed.x + t * (0.25 + seed.y * 0.35));
        float a = seed.z * 6.2831 + t * (0.4 + seed.x);
        float r = uRadius * (0.35 + 0.65 * seed.y);
        vec3 p = vec3(cos(a) * r, life * uHeight - 1.2, sin(a) * r * 0.5);
        vFade = sin(3.14159 * life);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * (0.4 + 0.6 * seed.z) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength;
      varying float vFade;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        float star = max(0.0, 1.0 - d) + 0.6 * max(0.0, 1.0 - abs(c.x) * 14.0) * max(0.0, 1.0 - abs(c.y) * 2.2) + 0.6 * max(0.0, 1.0 - abs(c.y) * 14.0) * max(0.0, 1.0 - abs(c.x) * 2.2);
        gl_FragColor = vec4(uColor * star * vFade * uStrength, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
}

export function setSparkles(material: ShaderMaterial, strength: number): void {
  material.uniforms.uStrength.value = strength;
}

/** Writes the camera push (PackStage `push` ref). */
export function setPush(ref: { current: number }, value: number): void {
  ref.current = value;
}

export function setCursor(el: HTMLElement, cursor: string): void {
  el.style.cursor = cursor;
}
