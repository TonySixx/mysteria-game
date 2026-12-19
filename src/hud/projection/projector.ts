/**
 * Screen positions of board anchors for the DOM HUD (ARCHITECTURE §6.11).
 *
 * The HUD may not touch three.js objects, so it asks an `AnchorProjector` where an anchor
 * (`hero:self`, `unit:<id>`, `prop:endTurn`…) is on screen. The match screen and the dev gallery pass
 * WP-RENDER's `scene/anchors/projector` (`projectAnchor` + `onAnchorFrame`: the live camera);
 * tests pass fixed points.
 */

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface AnchorProjector {
  /**
   * Writes the CSS-pixel position (relative to the viewport) of `key` lifted `lift` world units
   * above it into `out`. False when the anchor is unknown or behind the camera.
   */
  project(key: string, out: ScreenPoint, lift?: number): boolean;
  /**
   * Calls back after every rendered frame (camera moved, shake, focus), so tracked elements
   * follow the picture exactly; without it the tracker runs its own animation-frame loop.
   */
  onFrame?: (callback: () => void) => () => void;
}
