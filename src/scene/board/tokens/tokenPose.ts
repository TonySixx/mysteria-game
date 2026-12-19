import { TOKEN } from '../../layout/dimensions';

/**
 * How a token seal stands over its slot (shared by Token, ley-lines and aiming):
 * it leans back toward the camera so its face reads as a circle (reference), is lifted so the
 * near edge stays above the board, and sits forward by the amount that keeps its face centre on
 * the layout's row line on screen (camera tilt 50°: a rise of h looks like moving away by
 * ≈ 0.84·h). The rune circle sits a little further forward so its front arc shows under the seal.
 */
/**
 * Tilt of tokens and hero medallions toward the camera (orchestrator decision: 35° until WP-RENDER
 * publishes the angle measured from the reference in dimensions.ts — then swap this one line).
 */
export const PIECE_TILT = (35 * Math.PI) / 180;
export const TOKEN_TILT = PIECE_TILT;
export const TOKEN_LIFT = (TOKEN.diameter / 2) * Math.sin(TOKEN_TILT) + 0.03;
export const TOKEN_FORWARD = TOKEN_LIFT * 0.84;
export const RING_FORWARD = TOKEN_FORWARD + 0.12;
