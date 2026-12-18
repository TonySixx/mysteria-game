import { Text } from '@react-three/drei';
import type { ComponentProps } from 'react';
import { FONTS, UNICODE_FONTS_URL } from './fonts';

type TextProps = ComponentProps<typeof Text>;

export interface GameTextProps extends Omit<TextProps, 'font'> {
  font?: keyof typeof FONTS;
}

/** In-canvas text with the self-hosted font and the outline style of the style bible. */
export function GameText({ font = 'numbers', outlineWidth = '8%', outlineColor = '#1A1240', ...props }: GameTextProps) {
  // `unicodeFontsURL` exists on troika's Text mesh but not in drei's prop types.
  const local = { unicodeFontsURL: UNICODE_FONTS_URL } as Record<string, unknown>;
  return <Text font={FONTS[font]} outlineWidth={outlineWidth} outlineColor={outlineColor} anchorX="center" anchorY="middle" {...local} {...props} />;
}
