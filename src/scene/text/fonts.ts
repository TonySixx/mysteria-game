/**
 * Fonts for IN-CANVAS text (troika SDF via drei <Text>). Always self-hosted: troika's default
 * font and its unicode fallback live on third-party CDNs, which 2.0 must never contact
 * (privacy policy, CSP). HTML text uses CSS @font-face from `src/ui` (WP-UI).
 *
 * Lilita One (OFL) only has Latin glyphs without Czech diacritics: use it for numbers and
 * fixed English labels, never for user-generated text (usernames, chat stay in HTML).
 * Nunito (OFL, static WOFFs vendored by WP-UI) is the card face: names and rules text.
 * Cinzel (OFL) is the display face (END TURN and other engraved labels); it has Czech glyphs.
 *
 * troika reads TTF / OTF / WOFF, not WOFF2: canvas fonts are static WOFF instances.
 * `Cinzel-Bold.woff` is the vendored variable `Cinzel-wght.woff2` instanced at wght 700
 * (fontTools `varLib.instancer`, overlaps removed for clean SDFs), same OFL licence
 * (cinzel/OFL.txt, no Reserved Font Name).
 */
import cinzelBoldUrl from '../../assets/fonts/cinzel/Cinzel-Bold.woff?url';
import lilitaOneUrl from '../../assets/fonts/lilita-one/LilitaOne-Regular.ttf?url';
import nunitoExtraBoldUrl from '../../assets/fonts/nunito/Nunito-ExtraBold.woff?url';
import nunitoSemiBoldUrl from '../../assets/fonts/nunito/Nunito-SemiBold.woff?url';

export const FONTS = {
  /** Stats, damage numbers, mana, END TURN. */
  numbers: lilitaOneUrl,
  /** Card names and short labels: Nunito ExtraBold. */
  body: nunitoExtraBoldUrl,
  /** Rules text on cards: Nunito SemiBold. */
  rules: nunitoSemiBoldUrl,
  /** Engraved display labels (END TURN), as in the reference: Cinzel Bold. */
  display: cinzelBoldUrl,
} as const;

/**
 * Same-origin path for troika's unicode fallback data, so a missing glyph never triggers a CDN
 * request. Nothing is served there yet: such glyphs simply do not render (WP-UI may vendor
 * unicode-font-resolver data under public/fonts/unicode/ if ever needed).
 */
export const UNICODE_FONTS_URL = '/fonts/unicode/';
