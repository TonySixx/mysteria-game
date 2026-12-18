/**
 * Responsive camera framing (ARCHITECTURE.md §6.4). Pure math so it is unit tested:
 * the board (plus side props in landscape) must be fully visible at any aspect ratio,
 * with a fixed tilt. Portrait uses its own profile: steeper tilt, props move to the HUD.
 */
import { BOARD, HERO, PROPS, TOKEN } from '../layout/dimensions';

export type FramingProfile = 'landscape' | 'portrait';

export interface Framing {
  profile: FramingProfile;
  /** Vertical field of view, degrees. */
  fov: number;
  position: [number, number, number];
  target: [number, number, number];
}

interface ProfileSpec {
  fov: number;
  /** Camera elevation above the table plane, degrees (90 = top-down). */
  elevation: number;
  /** Half extents that must stay visible. */
  halfWidth: number;
  halfDepth: number;
  /** Room at the bottom of the screen for the hand, as a fraction of the view height. */
  handReserve: number;
  targetZ: number;
}

const PROFILES: Record<FramingProfile, ProfileSpec> = {
  landscape: {
    fov: 34,
    elevation: 55,
    halfWidth: PROPS.endTurnX + 1.2,
    halfDepth: HERO.z + HERO.diameter / 2 + 0.3,
    handReserve: 0.16,
    targetZ: 0.45,
  },
  portrait: {
    fov: 50,
    elevation: 66,
    halfWidth: (BOARD.slotPitch * (BOARD.maxUnits - 1)) / 2 + TOKEN.diameter / 2 + 0.2,
    halfDepth: HERO.z + HERO.diameter / 2 + 0.2,
    handReserve: 0.22,
    targetZ: 0.7,
  },
};

const deg = (d: number) => (d * Math.PI) / 180;

/** Aspect = width / height of the canvas. */
export function computeFraming(aspect: number): Framing {
  const profile: FramingProfile = aspect < 0.9 ? 'portrait' : 'landscape';
  const p = PROFILES[profile];
  const halfV = deg(p.fov) / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);
  const elev = deg(p.elevation);
  // Width: the nearest board edge is closest to the camera, so fit the far edge conservatively
  // by using the camera-to-target distance (slight extra margin at the near edge is fine).
  const distW = p.halfWidth / Math.tan(halfH) + p.halfDepth * Math.cos(elev);
  // Depth: the table depth foreshortened by the tilt, plus the hand reserve at the bottom.
  const projectedDepth = p.halfDepth * Math.sin(elev);
  const distD = (projectedDepth / Math.tan(halfV)) * (1 + p.handReserve) + p.halfDepth * Math.cos(elev) * 0.5;
  const distance = Math.max(distW, distD);
  const target: [number, number, number] = [0, 0, p.targetZ];
  const position: [number, number, number] = [0, Math.sin(elev) * distance, p.targetZ + Math.cos(elev) * distance];
  return { profile, fov: p.fov, position, target };
}
