import type { CardFace } from '../../domain/cards';
import { isHiddenCard } from '../../domain/cards';
import type { GameSnapshot, UnitState } from '../../domain/snapshot';
import type { InspectTarget } from '../../match/interaction/machine';
import type { CardTileCard } from '../../ui';
import { HERO_CLASS, INSPECT_TEXT, plainName } from '../text';

/** What the inspect panel shows: a large card, or a short info card for heroes, powers, hidden secrets. */
export type InspectView =
  | { kind: 'card'; card: CardTileCard; chips: string[] }
  | { kind: 'info'; title: string; subtitle: string; lines: string[]; chips: string[] };

/**
 * Where the panel sits: beside the piece, towards the middle of the screen; a hand card's rules
 * flush right of the lifted card, or left of it when the screen ends first.
 */
export interface InspectPlace {
  key: string;
  hand: boolean;
}

function cardOf(face: CardFace, live?: Pick<UnitState, 'attack' | 'health'>): CardTileCard {
  return {
    name: face.name,
    type: face.type,
    rarity: face.rarity,
    manaCost: face.manaCost,
    attack: live?.attack ?? face.attack ?? null,
    health: live?.health ?? face.health ?? null,
    effect: face.effect,
    image: face.image,
  };
}

/** Keywords and rules a unit has right now, in words (never colour alone). */
export function unitChips(unit: UnitState): string[] {
  const t = INSPECT_TEXT;
  const chips: string[] = [];
  if (unit.taunt) chips.push(t.taunt);
  if (unit.divineShield) chips.push(t.divineShield);
  if (unit.frozen) chips.push(t.frozen);
  if (unit.sleeping) chips.push(t.sleeping);
  if (unit.flags.cursed) chips.push(t.cursed);
  if (unit.flags.blind) chips.push(t.blind);
  if (unit.flags.attackTwice) chips.push(t.attackTwice);
  if (unit.flags.cannotAttack) chips.push(t.cannotAttack);
  if (unit.flags.returnsInTurns) chips.push(t.returnsIn(unit.flags.returnsInTurns));
  return chips;
}

function findUnit(s: GameSnapshot, id: string): UnitState | undefined {
  return s.players.self.board.find((u) => u.instanceId === id) ?? s.players.opponent.board.find((u) => u.instanceId === id);
}

/**
 * A hand card's rules beside the lifted card: the showcase face has art, name and stats but no rules
 * plate, so this adds the words (nothing when the card has none).
 */
function handRules(card: CardFace): InspectView | null {
  const effect = card.effect?.trim() ?? '';
  if (!effect) return null;
  const t = INSPECT_TEXT;
  const stats = card.type === 'unit' && card.attack != null && card.health != null ? [t.stats(card.attack, card.health)] : [];
  return { kind: 'info', title: card.name, subtitle: [t.cardType[card.type] ?? card.type, t.mana(card.manaCost), ...stats].join(' \u00b7 '), lines: [effect], chips: [] };
}

/** Extra words for a hero card: the plate's sub-line (rank, AI difficulty), which phones leave out. */
export type HeroDetail = (side: 'self' | 'opponent') => string | null;

export function inspectView(target: InspectTarget, s: GameSnapshot, heroDetail?: HeroDetail): InspectView | null {
  switch (target.kind) {
    case 'hand': {
      const card = s.players.self.hand.find((c) => c.instanceId === target.id);
      return card && !isHiddenCard(card) ? handRules(card) : null;
    }
    case 'unit': {
      const unit = findUnit(s, target.id);
      return unit ? { kind: 'card', card: cardOf(unit.card, unit), chips: unitChips(unit) } : null;
    }
    case 'hero': {
      const p = s.players[target.side];
      const a = p.hero.ability;
      return {
        kind: 'info',
        title: target.side === 'opponent' ? plainName(p.username, s.isAIGame) : p.username,
        subtitle: [HERO_CLASS[p.hero.image] ?? INSPECT_TEXT.hero, heroDetail?.(target.side)].filter(Boolean).join(' \u00b7 '),
        lines: [INSPECT_TEXT.health(p.hero.health, p.hero.maxHealth), `${a.name} (${INSPECT_TEXT.mana(a.cost)}): ${a.description}`],
        chips: [],
      };
    }
    case 'heroPower': {
      const a = s.players[target.side].hero.ability;
      return {
        kind: 'info',
        title: a.name,
        subtitle: `${INSPECT_TEXT.heroPower} \u00b7 ${INSPECT_TEXT.mana(a.cost)}`,
        lines: [a.description],
        chips: a.usedThisTurn ? [INSPECT_TEXT.used] : [],
      };
    }
    case 'secret': {
      const secret = s.players[target.side].secrets[target.index];
      if (!secret) return null;
      if (secret.card) return { kind: 'card', card: cardOf(secret.card), chips: [] };
      return { kind: 'info', title: INSPECT_TEXT.secret, subtitle: INSPECT_TEXT.secretOwner, lines: [INSPECT_TEXT.secretHidden], chips: [] };
    }
  }
}

/** The board anchor of an inspect target (`entityKey` naming, `card:<id>` for hand cards). */
export function inspectPlace(target: InspectTarget): InspectPlace {
  switch (target.kind) {
    case 'hand':
      // Right edge of the lifted card (WP-BOARD); the box sits flush against it.
      return { key: `card:${target.id}:right`, hand: true };
    case 'unit':
      return { key: `unit:${target.id}`, hand: false };
    case 'hero':
      return { key: `hero:${target.side}`, hand: false };
    case 'heroPower':
      return { key: `heroPower:${target.side}`, hand: false };
    case 'secret':
      return { key: `secret:${target.side}:${target.index}`, hand: false };
  }
}
