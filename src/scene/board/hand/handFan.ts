/**
 * The hands as the reference draws them (battlefield.png): the own hand a shallow fan of upright
 * cards at the bottom, left of centre so the mana bar fits at the right, its lower part cut by the
 * screen edge; the opponent's hand a row of card backs hanging from the top edge.
 *
 * Pure layout in VIEW units: 1 = the visible height of the view, origin at the screen centre,
 * x right, y up. The rig converts to world units on its camera-space plane. Unit tested.
 */

/** Card model (pieces.card.hand.*) width / height. */
export const CARD_ASPECT = 1.5 / 1.974;
/** Camera → hand plane distance (world units), in front of the mana bar (4). */
export const HAND_DISTANCE = 3.5;

export interface FanSpec {
  /** Resting card height. */
  cardH: number;
  /** Screen y (0 top … 1 bottom) of the centre card's top edge at rest. */
  restTop: number;
  /** Fan centre, fraction of the width. */
  centerX: number;
  /** Resting cards stay between these fractions of the width (right: clear of the mana bar). */
  leftLimit: number;
  rightLimit: number;
  /** Lifted (hovered / pressed) card height. */
  liftH: number;
  /** A played card shown at the reveal spot (cue `card.play`): name and cost readable. */
  revealH: number;
  /** Roll per card away from the centre (radians) and the most any card rolls. */
  rollStep: number;
  maxRoll: number;
  /** How far the outer cards sink (view units per card², scaled with the pitch). */
  arc: number;
}

/** 16:9 desktop, measured on battlefield.png: 4 cards centred at 41 % of the width, tops at 84.5 %. */
export const FAN_LANDSCAPE: FanSpec = {
  cardH: 0.26,
  restTop: 0.845,
  centerX: 0.415,
  leftLimit: 0.17,
  rightLimit: 0.63,
  liftH: 0.47,
  revealH: 0.4,
  rollStep: 0.07,
  maxRoll: 0.2,
  arc: 0.011,
};

/** Phone landscape (short viewport): bigger cards for thumbs, the mana bar at x ≈ 70–96 %. */
export const FAN_PHONE: FanSpec = {
  cardH: 0.3,
  restTop: 0.85,
  centerX: 0.4,
  leftLimit: 0.1,
  rightLimit: 0.68,
  liftH: 0.6,
  revealH: 0.56,
  rollStep: 0.07,
  maxRoll: 0.2,
  arc: 0.011,
};

/** Portrait phones: the whole width. */
export const FAN_PORTRAIT: FanSpec = {
  cardH: 0.15,
  restTop: 0.875,
  centerX: 0.5,
  leftLimit: 0.03,
  rightLimit: 0.97,
  liftH: 0.34,
  revealH: 0.3,
  rollStep: 0.06,
  maxRoll: 0.22,
  arc: 0.004,
};

export function fanSpecFor(widthPx: number, heightPx: number): FanSpec {
  if (widthPx / Math.max(1, heightPx) < 0.9) return FAN_PORTRAIT;
  return heightPx < 560 ? FAN_PHONE : FAN_LANDSCAPE;
}

export interface CardPose {
  x: number;
  y: number;
  /** Roll about the view axis, radians (positive = top leans left). */
  roll: number;
  /** Card height in view units. */
  h: number;
  /**
   * Depth toward the camera in WORLD units from the hand plane: right cards over left ones, the
   * lifted card in front. The rig scales each card by its depth so the screen size stays exact.
   */
  z: number;
}

/** The pointer's hit column of a resting card: what of it is visible, down to the screen edge. */
export interface HitRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** The hand model's frame below its centre, in body heights (trim −1.13 on a 1.974 body). */
const FRAME_BELOW = 1.13 / 1.974;

/** Depth step between neighbours: more than a card's thickness plus its dim / glow plate. */
export const LAYER = 0.03;
const LIFT_LAYER = 0.5;

interface Row {
  pitch: number;
  centre: number;
  natural: number;
}

function row(count: number, aspect: number, spec: FanSpec): Row {
  const cardW = spec.cardH * CARD_ASPECT;
  const natural = cardW * 0.94;
  const left = (spec.leftLimit - 0.5) * aspect;
  const right = (spec.rightLimit - 0.5) * aspect;
  const pitch = count > 1 ? Math.max(0, Math.min(natural, (right - left - cardW) / (count - 1))) : 0;
  // Centred at `centerX` while it fits; a long hand slides over so it fills [left, right].
  const half = (cardW + Math.max(0, count - 1) * pitch) / 2;
  const centre = Math.max(left + half, Math.min(right - half, (spec.centerX - 0.5) * aspect));
  return { pitch, centre, natural };
}

/**
 * The resting fan stays left of the own mana bar (`barLeft`: its plate's left edge, fraction of the
 * width), with room for the outer card's roll.
 */
export function fitFanToBar(spec: FanSpec, barLeft: number): FanSpec {
  const limit = barLeft - 0.024;
  return limit < spec.rightLimit ? { ...spec, rightLimit: limit } : spec;
}

/**
 * Reveal spot of a played card (cue `card.play`): the opponent's at the left of the table, big
 * enough to read; my own (played without a drag) above the hand. Faces the camera, in front.
 */
export function revealPose(aspect: number, side: 'self' | 'opponent', spec: FanSpec, out: CardPose = { x: 0, y: 0, roll: 0, h: 0, z: 0 }): CardPose {
  const h = spec.revealH;
  const halfW = (h * CARD_ASPECT) / 2;
  out.x = side === 'opponent' ? -aspect / 2 + halfW + 0.03 : (spec.centerX - 0.5) * aspect;
  out.y = side === 'opponent' ? 0.04 : -0.5 + (1 - spec.restTop) + h * 0.62;
  out.roll = 0;
  out.h = h;
  out.z = 0.8;
  return out;
}

/** Resting fan of `count` cards; `focus` lifts one card (full face, upright) and spreads its neighbours. */
export function fanPoses(count: number, aspect: number, spec: FanSpec, focus: number | null = null): CardPose[] {
  const { pitch, centre, natural } = row(count, aspect, spec);
  const cardW = spec.cardH * CARD_ASPECT;
  const roll = count > 1 ? Math.min(spec.rollStep, spec.maxRoll / ((count - 1) / 2)) : 0;
  const squeeze = natural > 0 ? pitch / natural : 1;
  const topY = 0.5 - spec.restTop;
  const out: CardPose[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i - (count - 1) / 2;
    let x = centre + t * pitch;
    if (focus !== null && focus !== i) x += Math.sign(i - focus) * cardW * 0.32 * Math.max(0, 1 - (Math.abs(i - focus) - 1) * 0.35);
    const sink = spec.arc * (t * squeeze) ** 2;
    out.push({
      x,
      y: topY - spec.cardH / 2 - sink,
      roll: -t * roll,
      h: spec.cardH,
      z: i * LAYER,
    });
  }
  if (focus !== null && focus >= 0 && focus < count) out[focus] = liftPose(out[focus].x, aspect, spec, count);
  return out;
}

/** The lifted card: upright, full face, its bottom just above the screen edge, kept on screen. */
export function liftPose(x: number, aspect: number, spec: FanSpec, count: number): CardPose {
  const h = spec.liftH;
  const halfW = (h * CARD_ASPECT) / 2;
  const limit = aspect / 2 - halfW - 0.01;
  return {
    x: Math.max(-limit, Math.min(limit, x)),
    // The painted frame reaches 1.13 below the centre of the 1.974 body: the whole card shows.
    y: -0.5 + 0.008 + h * FRAME_BELOW,
    roll: 0,
    h,
    z: count * LAYER + LIFT_LAYER,
  };
}

/**
 * Pointer columns of the resting cards (no overlap): each card owns the strip from its left edge
 * to its right neighbour's, the last card its whole width, from the screen bottom to its top
 * (a little higher while it is lifted, so the lift itself never makes it drop).
 */
export function handHitRects(count: number, aspect: number, spec: FanSpec, focus: number | null = null): HitRect[] {
  const rest = fanPoses(count, aspect, spec, null);
  const cardW = spec.cardH * CARD_ASPECT;
  return rest.map((p, i) => {
    const left = p.x - cardW / 2;
    const right = i < count - 1 ? rest[i + 1].x - cardW / 2 : p.x + cardW / 2;
    // The lifted card itself is no target: moving up out of the resting strip lets it drop (HS feel).
    const top = p.y + p.h / 2 + (i === focus ? 0.04 : 0);
    return { left, right: Math.max(right, left + 0.01), bottom: -0.5, top };
  });
}

/** Where a targeted spell waits while it aims: above the hand, the ribbon leaves from it. */
export function castPose(aspect: number, spec: FanSpec): CardPose {
  const h = spec.cardH * 1.05;
  return {
    x: (spec.centerX - 0.5) * aspect - h * CARD_ASPECT * 0.9,
    y: 0.5 - spec.restTop + h * 0.2,
    roll: 0.06,
    h,
    z: 0.6,
  };
}

/** Opponent's hand: backs hanging from the top edge (battlefield.png: ~6 % of the height shows). */
export interface BackSpec {
  cardH: number;
  /** Visible part, view units. */
  shown: number;
  centerX: number;
  maxSpan: number;
}

export const BACKS_LANDSCAPE: BackSpec = {
  cardH: 0.125,
  shown: 0.062,
  centerX: 0.505,
  maxSpan: 0.3,
};
export const BACKS_PHONE: BackSpec = {
  cardH: 0.15,
  shown: 0.07,
  centerX: 0.5,
  maxSpan: 0.34,
};
export const BACKS_PORTRAIT: BackSpec = {
  cardH: 0.085,
  shown: 0.04,
  centerX: 0.5,
  maxSpan: 0.9,
};

export function backSpecFor(widthPx: number, heightPx: number): BackSpec {
  if (widthPx / Math.max(1, heightPx) < 0.9) return BACKS_PORTRAIT;
  return heightPx < 560 ? BACKS_PHONE : BACKS_LANDSCAPE;
}

export function backPoses(count: number, aspect: number, spec: BackSpec): CardPose[] {
  const cardW = spec.cardH * CARD_ASPECT;
  const natural = cardW * 0.97;
  const span = spec.maxSpan * aspect;
  const pitch = count > 1 ? Math.min(natural, (span - cardW) / (count - 1)) : 0;
  const centre = (spec.centerX - 0.5) * aspect;
  const out: CardPose[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i - (count - 1) / 2;
    out.push({
      x: centre + t * pitch,
      y: 0.5 - spec.shown + spec.cardH / 2 + Math.abs(t) * 0.002,
      roll: t * 0.012,
      h: spec.cardH,
      z: i * LAYER,
    });
  }
  return out;
}

/** Pointer NDC → view units. */
export function ndcToView(ndcX: number, ndcY: number, aspect: number): { x: number; y: number } {
  return { x: (ndcX * aspect) / 2, y: ndcY / 2 };
}
