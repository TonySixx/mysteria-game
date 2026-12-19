import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CardTile, CardTileSkeleton } from './CardTile';
import { cardTileLabel, type CardTileCard } from './cardTileModel';

const FIREBALL: CardTileCard = { id: 7, name: 'Fireball', type: 'spell', rarity: 'rare', manaCost: 4, attack: null, health: null, effect: 'Deal 6 damage', image: 'fireball' };
const WISP: CardTileCard = { name: 'Arcane Wisp', type: 'unit', rarity: 'common', manaCost: 1, attack: 1, health: 2, effect: 'Taunt.', image: 'arcane-wisp' };

describe('CardTile', () => {
  it('names the card, its stats and its state for screen readers', () => {
    expect(cardTileLabel(WISP, { owned: 2, inDeck: 1 })).toBe('Arcane Wisp, Common minion, cost 1, 1 attack, 2 health. Taunt. 2 copies owned. 1 in deck.');
    expect(cardTileLabel(FIREBALL, { notOwned: true, atLimit: true, isNew: true })).toBe('Fireball, Rare spell, cost 4. Deal 6 damage. Not owned. Copy limit reached. New.');
    render(<CardTile size="grid" card={WISP} owned={1} />);
    expect(screen.getByRole('img', { name: /Arcane Wisp, Common minion, cost 1, 1 attack, 2 health\. Taunt\. 1 copy owned\./ })).toBeTruthy();
  });

  it('as a button: clicks, forwards the ref, and is inert when disabled', async () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLElement>();
    const { rerender } = render(<CardTile ref={ref} size="grid" card={FIREBALL} as="button" onClick={onClick} data-card-id={7} />);
    const button = screen.getByRole('button', { name: /Fireball/ });
    expect(ref.current).toBe(button);
    expect(button.getAttribute('data-card-id')).toBe('7');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<CardTile ref={ref} size="grid" card={FIREBALL} as="button" onClick={onClick} disabled />);
    await userEvent.click(screen.getByRole('button', { name: /Fireball/ }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('shows stats only on units, and the video only while playVideo is on', () => {
    const { container, rerender } = render(<CardTile size="inspect" card={FIREBALL} artUrl="/a.webp" videoUrl="/v.mp4" />);
    expect(container.querySelector('video')).toBeNull();
    expect(container.textContent).not.toMatch(/\d.*\d.*\d/);
    rerender(<CardTile size="inspect" card={FIREBALL} artUrl="/a.webp" videoUrl="/v.mp4" playVideo />);
    const video = container.querySelector('video');
    expect(video?.getAttribute('src')).toBe('/v.mp4');
    expect(video?.getAttribute('poster')).toBe('/a.webp');
    expect(video?.muted).toBe(true);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('loading')).toBe('lazy');
  });

  it('keeps row controls reachable (group role) and shows ★ for a legendary single', () => {
    const legend = { ...WISP, name: 'Sacred Dragon', rarity: 'legendary' as const };
    render(<CardTile size="row" card={legend} inDeck={1} trailing={<button type="button">Remove</button>} />);
    expect(screen.getByRole('group', { name: /Sacred Dragon/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(screen.getByText('★')).toBeTruthy();
  });

  it('skeleton is hidden from assistive tech', () => {
    const { container } = render(<CardTileSkeleton size="grid" />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});
