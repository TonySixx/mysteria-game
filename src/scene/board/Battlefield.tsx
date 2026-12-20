import { useFrame } from '@react-three/fiber';
import type { GameSnapshot } from '../../domain/snapshot';
import { SIDES, type Side } from '../../domain/types';
import { useMatchState } from '../../match/react/matchContext';
import { selectHeroPowerUsable, selectHighlights, selectReadyAttackers } from '../../match/selectors';
import { useSettings } from '../../settings/settingsStore';
import { rowScale, rowWithGap } from '../layout/boardLayout';
import { friendlyRing, markOf, ownRowGap, targetView, type TargetView } from './boardView';
import { HeroMedallion } from './hero/HeroMedallion';
import { HeroPowerButton } from './hero/HeroPowerButton';
import { SecretStack } from './hero/SecretStack';
import { useHeroDefeat } from './hero/useHeroDefeat';
import { useBoardUi, useBoardUiState } from './hooks';
import { LeyLines } from './ley/LeyLines';
import { DeckPile } from './props/DeckPile';
import { EndTurnCrystal } from './props/EndTurnCrystal';
import { Token } from './tokens/Token';

const NONE: readonly string[] = [];

/**
 * The persistent battlefield: both rows of tokens (with the drag gap), heroes, hero powers,
 * secrets, ley-lines and the side props, all derived from the PRESENTED snapshot plus the
 * interaction state. Pieces animate themselves from cues.
 */
export function Battlefield() {
  const presented = useMatchState((s) => s.presented);
  const self = useHeroDefeat('self', presented);
  const opponent = useHeroDefeat('opponent', presented);
  const interaction = useMatchState((s) => s.interaction);
  const highlights = useMatchState(selectHighlights);
  const ready = useMatchState(selectReadyAttackers);
  const powerUsable = useMatchState(selectHeroPowerUsable);
  const hoveredKey = useBoardUiState((s) => s.hoveredKey);
  const reservedGap = useBoardUiState((s) => s.reservedGap);
  const colorBlind = useSettings((s) => s.colorBlind);
  const view = targetView(highlights, interaction);
  const ui = useBoardUi();
  // Readiness comes from the AUTHORITATIVE snapshot (selectors); glows show while nothing else is held.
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
          ready={idleish ? ready : NONE}
          hoveredKey={hoveredKey}
          colorBlind={colorBlind}
        />
      ))}
      {SIDES.map((side) => {
        const player = presented.players[side];
        const defeat = side === 'self' ? self : opponent;
        const key = `hero:${side}`;
        return (
          <group key={side}>
            <HeroMedallion
              broken={defeat.broken}
              effect={defeat.effect}
              side={side}
              hero={player.hero}
              mark={markOf(view, key)}
              friendlyRing={friendlyRing(view, side)}
              dimmed={view.aiming && !view.valid.has(key)}
              hovered={hoveredKey === key}
              colorBlind={colorBlind}
            />
            {!defeat.broken && <HeroPowerButton
              side={side}
              hero={player.hero}
              usable={side === 'self' && powerUsable && (interaction.mode === 'idle' || interaction.mode === 'heroPower')}
              active={side === 'self' && interaction.mode === 'heroPower'}
              hovered={hoveredKey === `heroPower:${side}`}
              colorBlind={colorBlind}
            />}
            <SecretStack side={side} secrets={player.secrets} hoveredKey={hoveredKey} colorBlind={colorBlind} />
            <DeckPile side={side} count={player.deckSize} cardBack={player.cardBack} />
          </group>
        );
      })}
      <primitive object={ui.batcher.root} />
      <primitive object={ui.decals.root} />
      <DecalClock />
      <LeyLines snapshot={presented} colorBlind={colorBlind} fallen={{ self: self.broken, opponent: opponent.broken }} />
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
  ready,
  hoveredKey,
  colorBlind,
}: {
  side: Side;
  snapshot: GameSnapshot;
  gap: number | null;
  view: TargetView;
  attackerId: string | null;
  ready: readonly string[];
  hoveredKey: string | null;
  colorBlind: boolean;
}) {
  const board = snapshot.players[side].board;
  const positions = rowWithGap(side, board.length, gap !== null ? Math.min(gap, board.length) : null);
  const scale = rowScale(board.length + (gap !== null ? 1 : 0));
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
            scale={scale}
            mark={markOf(view, key)}
            friendlyRing={friendlyRing(view, side)}
            dimmed={view.aiming && !view.valid.has(key) && unit.instanceId !== attackerId}
            canAttack={side === 'self' && ready.includes(unit.instanceId)}
            selected={unit.instanceId === attackerId}
            hovered={hoveredKey === `unit:${side}:${unit.instanceId}`}
            colorBlind={colorBlind}
          />
        );
      })}
    </>
  );
}

/** Drives the decals' shared shader time (rune spin, pulses). */
function DecalClock() {
  const ui = useBoardUi();
  useFrame((state) => ui.decals.setTime(state.clock.elapsedTime));
  return null;
}
