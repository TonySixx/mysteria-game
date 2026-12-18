/**
 * Domain intents → wire commands. COMPLETE WHEN mysteria-server/docs/PROTOCOL.md LANDS
 * (target fields for chosen spell/hero-power targets are the PARITY §3.6.5 proposal).
 *
 * The server still addresses cards and units by array index, so mapping needs the
 * snapshot the player was looking at; instanceIds make that lookup unambiguous.
 */
import type { TargetRef } from '../../domain/entities';
import type { Intent } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { WireClientMessageName, WireClientMessages, WireTarget } from './wire';

export type WireCommand = {
  [K in WireClientMessageName]: { name: K; payload: WireClientMessages[K] };
}[WireClientMessageName];

function wireTarget(target: TargetRef | undefined | null): WireTarget | null {
  if (!target) return null;
  return target.kind === 'hero' ? { kind: 'hero', owner: target.side } : { kind: 'unit', owner: target.side, instanceId: target.id };
}

/** Null when the intent no longer matches the snapshot (card/unit gone): drop it, the UI bounces back. */
export function intentToWire(intent: Intent, snapshot: GameSnapshot): WireCommand | null {
  const me = snapshot.players.self;
  switch (intent.type) {
    case 'playCard': {
      const byId = me.hand.findIndex((c) => c.instanceId === intent.cardId);
      const cardIndex = byId !== -1 ? byId : intent.handIndex;
      if (cardIndex < 0 || cardIndex >= me.hand.length) return null;
      return {
        name: 'playCard',
        payload: { cardIndex, destinationIndex: intent.position ?? null, ...(intent.target ? { target: wireTarget(intent.target) } : {}) },
      };
    }
    case 'attack': {
      const attackerIndex = me.board.findIndex((u) => u.instanceId === intent.attackerId);
      if (attackerIndex === -1) return null;
      if (intent.target.kind === 'hero') return { name: 'attack', payload: { attackerIndex, targetIndex: null, isHeroTarget: true } };
      const targetId = intent.target.id;
      const targetIndex = snapshot.players[intent.target.side].board.findIndex((u) => u.instanceId === targetId);
      if (targetIndex === -1) return null;
      return { name: 'attack', payload: { attackerIndex, targetIndex, isHeroTarget: false } };
    }
    case 'heroPower':
      return { name: 'useHeroAbility', payload: intent.target ? { target: wireTarget(intent.target) } : undefined };
    case 'endTurn':
      return { name: 'endTurn', payload: undefined };
    case 'surrender':
      return { name: 'surrender', payload: undefined };
    case 'chat':
      return { name: 'chatMessage', payload: { message: intent.text } };
    case 'emote':
      return { name: 'emote', payload: { emote: intent.emote } };
  }
}
