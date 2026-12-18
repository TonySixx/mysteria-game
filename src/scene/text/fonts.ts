/**
 * Fonts for IN-CANVAS text (troika SDF via drei <Text>). Always self-hosted: troika's default
 * font and its unicode fallback live on third-party CDNs, which 2.0 must never contact
 * (privacy policy, CSP). HTML text uses CSS @font-face from `src/ui` (WP-UI).
 *
 * Lilita One (OFL) only has Latin glyphs without Czech diacritics: use it for numbers and
 * fixed English labels, never for user-generated text (usernames, chat stay in HTML).
 * WP-UI adds Nunito (card text) and Cinzel Decorative here.
 */
import lilitaOneUrl from '../../assets/fonts/lilita-one/LilitaOne-Regular.ttf?url';

export const FONTS = {
  /** Stats, damage numbers, mana, END TURN. */
  numbers: lilitaOneUrl,
  /** Card names and rules text — Lilita until WP-UI vendors Nunito. */
  body: lilitaOneUrl,
} as const;

/**
 * Same-origin path for troika's unicode fallback data, so a missing glyph never triggers a CDN
 * request. Nothing is served there yet: such glyphs simply do not render (WP-UI may vendor
 * unicode-font-resolver data under public/fonts/unicode/ if ever needed).
 */
export const UNICODE_FONTS_URL = '/fonts/unicode/';
