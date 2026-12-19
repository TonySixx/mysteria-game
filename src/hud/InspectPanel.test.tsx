import { act, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CardFace } from '../domain/cards';
import { createHero, createPlayer, type UnitState } from '../domain/snapshot';
import { renderHud, snapshot } from './__fixtures__/harness';

const golemFace: CardFace = { instanceId: 'u1', name: 'Earth Golem', type: 'unit', rarity: 'rare', manaCost: 4, effect: 'Taunt.', image: 'earthGolem', attack: 3, health: 6 };
const golem: UnitState = { instanceId: 'u1', card: golemFace, attack: 5, health: 2, maxHealth: 6, taunt: true, divineShield: false, frozen: true, sleeping: false, attacksMade: 0, flags: { returnsInTurns: 1 } };
const trapFace: CardFace = { instanceId: 's1', name: 'Mirror Trap', type: 'secret', rarity: 'epic', manaCost: 3, effect: 'Counter the next spell.', image: 'mirrorTrap' };
const boltFace: CardFace = { instanceId: 'h1', name: 'Frostbolt', type: 'spell', rarity: 'common', manaCost: 2, effect: 'Deal 3 damage and freeze.', image: 'frostbolt' };
const wolfFace: CardFace = { instanceId: 'h2', name: 'Wolf', type: 'unit', rarity: 'common', manaCost: 1, effect: '', image: 'wolf', attack: 1, health: 1 };

function game() {
  return snapshot({
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ image: 'mage' }), board: [golem], secrets: [{ instanceId: 's1', card: trapFace }], hand: [boltFace, wolfFace] }),
      opponent: createPlayer('opponent', {
        username: 'Thorne',
        hero: createHero({ image: 'frostmage', health: 18, ability: { name: 'Frostbite', description: 'Freeze an enemy minion.', cost: 2, usedThisTurn: true } }),
        secrets: [{ instanceId: null, card: null }],
      }),
    },
  });
}

describe('inspect panel', () => {
  it('shows a unit as its card with live stats and its rules in words', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'unit', id: 'u1' }));
    const panel = screen.getByTestId('inspect-panel');
    expect(within(panel).getByText('Earth Golem')).toBeInTheDocument();
    for (const chip of ['Taunt', 'Frozen', 'Returns in 1 turn']) expect(within(panel).getByText(chip)).toBeInTheDocument();
    expect(panel.textContent).toContain('5');
  });

  it('adds a hand card’s rules beside the lifted card, and nothing for a card without rules', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'hand', id: 'h1' }));
    const panel = screen.getByTestId('inspect-panel');
    expect(panel).toHaveAttribute('data-hand');
    expect(within(panel).getByText('Frostbolt')).toBeInTheDocument();
    expect(within(panel).getByText('Spell · 2 mana')).toBeInTheDocument();
    expect(within(panel).getByText('Deal 3 damage and freeze.')).toBeInTheDocument();
    act(() => hud.controller.setInspect({ kind: 'hand', id: 'h2' }));
    expect(screen.queryByTestId('inspect-panel')).toBeNull();
  });

  it('shows the hero power with its cost and whether it was used', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'heroPower', side: 'opponent' }));
    const panel = screen.getByTestId('inspect-panel');
    expect(within(panel).getByText('Frostbite')).toBeInTheDocument();
    expect(within(panel).getByText('Hero power · 2 mana')).toBeInTheDocument();
    expect(within(panel).getByText('Used this turn')).toBeInTheDocument();
  });

  it('keeps an opponent secret hidden and shows an own secret', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'secret', side: 'opponent', index: 0 }));
    expect(screen.getByTestId('inspect-panel')).toHaveTextContent('Hidden until it is triggered.');
    act(() => hud.controller.setInspect({ kind: 'secret', side: 'self', index: 0 }));
    expect(within(screen.getByTestId('inspect-panel')).getByText('Mirror Trap')).toBeInTheDocument();
  });

  it('closes on Esc and on a press off the board', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'hero', side: 'opponent' }));
    expect(screen.getByTestId('inspect-panel')).toHaveTextContent('Frost Mage');
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.queryByTestId('inspect-panel')).toBeNull();
    act(() => hud.controller.setInspect({ kind: 'hero', side: 'self' }));
    act(() => {
      fireEvent.pointerDown(document.body);
    });
    expect(hud.controller.store.getState().inspect).toBeNull();
  });

  it('shows nothing for a piece that is gone', () => {
    const hud = renderHud({ snapshot: game() });
    act(() => hud.controller.setInspect({ kind: 'unit', id: 'gone' }));
    expect(screen.queryByTestId('inspect-panel')).toBeNull();
  });
});
