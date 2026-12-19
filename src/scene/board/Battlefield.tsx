import { entityKey, type TargetRef } from '../../domain/entities';
import { canUnitAttack, canUseHeroPower, isMyTurn } from '../../domain/rules/targets';
import type { GameSnapshot } from '../../domain/snapshot';
import { SIDES, type Side } from '../../domain/types';
import { highlightedTargets, type InteractionState } from '../../match/interaction/machine';
import { useMatchState } from '../../match/react/matchContext';
import { useSettings } from '../../settings/settingsStore';
import { rowWithGap } from '../layout/boardLayout';
import type { TargetMark } from './aim/TargetRing';
import { HeroMedallion } from './hero/HeroMedallion';
import { HeroPowerButton } from './hero/HeroPowerButton';
import { SecretStack } from './hero/SecretStack';
import { useBoardUiState } from './hooks';
import { LeyLines } from './ley/LeyLines';
import { DeckPile } from './props/DeckPile';
import { EndTurnCrystal } from './props/EndTurnCrystal';
import { Token } from './tokens/Token';

/** Own-row gap while a unit card is dragged over the board, held while its play is pending. */
export function ownRowGap(interaction: InteractionState, reserved: number | null): number | null {
  if (interaction.mode === 'card' && interaction.isUnit && interaction.slot !== null && interaction.overBoard) return interaction.slot;
  if (interaction.mode === 'pending' && interaction.intent.type === 'playCard' && interaction.intent.position !== undefined) return interaction.intent.position;
  return reserved;
}

export interface TargetView {
  valid: Set<string>;
  hot: string | null;
  aiming: boolean;
}

export function targetView(interaction: InteractionState): TargetView {
  const targets: TargetRef[] = highlightedTargets(interaction);
  const aiming = interaction.mode === 'attack' || interaction.mode === 'heroPower' || (interaction.mode === 'card' && interaction.requiresTarget);
  const hot = 'hoverTarget' in interaction && interaction.hoverTarget ? entityKey(interaction.hoverTarget) : null;
  return { valid: new Set(targets.map(entityKey)), hot, aiming };
}

function markOf(view: TargetView, key: string): TargetMark {
  if (!view.valid.has(key)) return 'none';
  return view.hot === key ? 'hot' : 'valid';
}

/**
 * The persistent battlefield: both rows of tokens (with the drag gap), heroes, hero powers,
 * secrets, ley-lines and the side props, all derived from the PRESENTED snapshot plus the
 * interaction state. Pieces animate themselves from cues.
 */
export function Battlefield() {
  const presented = useMatchState((s) => s.presented);
  const interaction = useMatchState((s) => s.interaction);
  const locked = useMatchState((s) => s.status.inputLocked);
  const hoveredKey = useBoardUiState((s) => s.hoveredKey);
  const reservedGap = useBoardUiState((s) => s.reservedGap);
  const colorBlind = useSettings((s) => s.colorBlind);
  const view = targetView(interaction);
  const myTurn = isMyTurn(presented) && !locked;
  const idleish = interaction.mode === 'idle' || interaction.mode === 'attack';

  return (
    <group>
      {SIDES.map((side) => (
        <SideRow
          key={side}
          side={side}
          snapshot={presented}
          gap={side === 'self' ? ownRowGap(interaction, reservedGap) : null}
          view={view}
          attackerId={interaction.mode === 'attack' ? interaction.attackerId : null}
          canAct={myTurn && idleish}
          hoveredKey={hoveredKey}
          colorBlind={colorBlind}
        />
      ))}
      {SIDES.map((side) => {
        const player = presented.players[side];
        const key = `hero:${side}`;
        return (
          <group key={side}>
            <HeroMedallion
              side={side}
              hero={player.hero}
              mark={markOf(view, key)}
              dimmed={view.aiming && !view.valid.has(key)}
              hovered={hoveredKey === key}
              colorBlind={colorBlind}
            />
            <HeroPowerButton
              side={side}
              hero={player.hero}
              usable={side === 'self' && myTurn && (interaction.mode === 'idle' || interaction.mode === 'heroPower') && canUseHeroPower(presented)}
              active={side === 'self' && interaction.mode === 'heroPower'}
              hovered={hoveredKey === `heroPower:${side}`}
              colorBlind={colorBlind}
            />
            <SecretStack side={side} secrets={player.secrets} hoveredKey={hoveredKey} colorBlind={colorBlind} />
            <DeckPile side={side} count={player.deckSize} cardBack={player.cardBack} />
          </group>
        );
      })}
      <LeyLines snapshot={presented} colorBlind={colorBlind} />
      <EndTurnCrystal />
    </group>
  );
}

function SideRow({
  side,
  snapshot,
  gap,
  view,
  attackerId,
  canAct,
  hoveredKey,
  colorBlind,
}: {
  side: Side;
  snapshot: GameSnapshot;
  gap: number | null;
  view: TargetView;
  attackerId: string | null;
  canAct: boolean;
  hoveredKey: string | null;
  colorBlind: boolean;
}) {
  const board = snapshot.players[side].board;
  const positions = rowWithGap(side, board.length, gap !== null ? Math.min(gap, board.length) : null);
  return (
    <>
      {board.map((unit, i) => {
        const key = `unit:${unit.instanceId}`;
        const [x, , z] = positions[i];
        return (
          <Token
            key={unit.instanceId}
            unit={unit}
            side={side}
            x={x}
            z={z}
            mark={markOf(view, key)}
            dimmed={view.aiming && !view.valid.has(key) && unit.instanceId !== attackerId}
            canAttack={side === 'self' && canAct && canUnitAttack(unit, snapshot)}
            selected={unit.instanceId === attackerId}
            hovered={hoveredKey === `unit:${side}:${unit.instanceId}`}
            colorBlind={colorBlind}
          />
        );
      })}
    </>
  );
}
