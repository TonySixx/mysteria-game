import { createElement, type ReactElement } from 'react';
import type { CardBackRef } from '../catalog';
import { getCardBack } from '../registry';
import type { CardBackTextureSize } from '../types';
import { CardBackPreview, type CardBackPreviewProps } from './CardBackPreview';

/** `<CardBackPreview>` for a back, for menus that build lists imperatively. */
export function renderCardBackPreview(slug: CardBackRef, props: Omit<CardBackPreviewProps, 'slug'> = {}): ReactElement {
  return createElement(CardBackPreview, { ...props, slug, key: getCardBack(slug).slug });
}

/** URL of the static painting (e.g. for an `<img>` in a toast or a rewards list). */
export function cardBackPreviewUrl(slug: CardBackRef, size: CardBackTextureSize = 512): string {
  return getCardBack(slug).textures.albedo[size];
}
