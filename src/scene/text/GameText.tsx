import { Text } from '@react-three/drei';
import type { ComponentProps } from 'react';
import { FONTS, UNICODE_FONTS_URL } from './fonts';
import { TEXT_PRESETS, type TextPreset } from './presets';

type TextProps = ComponentProps<typeof Text>;

export interface GameTextProps extends Omit<TextProps, 'font'> {
  font?: keyof typeof FONTS;
  preset?: TextPreset;
  /** troika SDF glyph resolution (px; power of two). Presets use 128. */
  sdfGlyphSize?: number;
}

/** In-canvas text with the self-hosted font and the outline style of the style bible. */
export function GameText({ preset, ...props }: GameTextProps) {
  const base = preset ? TEXT_PRESETS[preset] : undefined;
  const { font = base?.font ?? 'numbers', outlineWidth = base?.outlineWidth ?? '8%', outlineColor = base?.outlineColor ?? '#1A1240', color = base?.color, sdfGlyphSize = base?.sdfGlyphSize, ...rest } = props;
  // `unicodeFontsURL` and `sdfGlyphSize` exist on troika's Text mesh but not in drei's prop types.
  const local = { unicodeFontsURL: UNICODE_FONTS_URL, ...(sdfGlyphSize ? { sdfGlyphSize } : {}) } as Record<string, unknown>;
  return <Text font={FONTS[font]} outlineWidth={outlineWidth} outlineColor={outlineColor} color={color} anchorX="center" anchorY="middle" {...local} {...rest} />;
}
