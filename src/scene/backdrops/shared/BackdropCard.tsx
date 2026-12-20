import { useEffect } from 'react';
import type { Material } from 'three';
import type { CardType, Rarity } from '../../../domain/types';
import { useModel } from '../../assets/useModel';
import type { CardBackRef } from '../../cardBacks/catalog';
import type { CardBackTextureSize } from '../../cardBacks/types';
import { useCardBackMaterial } from '../../cardBacks/useCardBackMaterial';
import { setArtTexture } from '../../materials/artMaterial';
import { GameText } from '../../text/GameText';
import type { ArtSize } from '../../textures/cardArtCache';
import { useCardArt } from '../../textures/useCardArt';
import { fitRibbonName, setBackMaterial } from './backdropRuntime';
import { cardModelId } from './cardLook';

export interface BackdropCardFace {
  rarity: Rarity;
  type: CardType;
  /** Card art key (`useCardArt`); null shows an empty art window. */
  art: string | null;
  name?: string;
  mana?: number;
  attack?: number;
  health?: number;
}

export interface BackdropCardProps {
  face: BackdropCardFace;
  /** Card back to show (the player's equipped back; slug, id or `{ id, slug }`); default Sanctum Seal. */
  cardBack?: CardBackRef;
  /** Explicit back material instead (not disposed here); wins over `cardBack`. */
  back?: Material;
  /** Card-back texture size (1024 for close-ups such as the pack reveal). */
  backSize?: CardBackTextureSize;
  /** Art texture size (ARCHITECTURE §6.9: the pack reveal uses 1024 on medium/high). */
  artSize?: ArtSize;
}

type Vec3 = [number, number, number];
const TEXT_Z = 0.035;
// Sit just below the crown of the curved gold band.
const NAME_DROP = 0.018;

/**
 * The shared 3D card (`pieces.card.<rarity>.<type>`, 1.5 × 2.1 m body, pivot centre, front +Z,
 * top +Y) with the game's slot materials (`useModel`), its art, name and stats, and a card back
 * on the −Z face. Used by the menu's floating cards and the pack reveal.
 */
export function BackdropCard({ face, cardBack, back, backSize = 512, artSize = 512 }: BackdropCardProps) {
  const model = useModel(cardModelId(face.rarity, face.type), { rarity: face.rarity, artShape: 'roundRect' });
  const equipped = useCardBackMaterial(cardBack, { size: backSize });
  const backMaterial = back ?? equipped;
  const art = useCardArt(face.art, artSize);
  const scene = model.scene;
  const artMeshes = model.art;
  useEffect(() => setBackMaterial(scene, backMaterial), [scene, backMaterial]);
  useEffect(() => {
    for (const mesh of artMeshes) setArtTexture(mesh.material, art);
  }, [artMeshes, art]);

  const at = (name: string): Vec3 | null => {
    const a = model.anchors[name];
    return a ? [a.position.x, a.position.y, a.position.z + TEXT_Z] : null;
  };
  const name = at('name');
  const mana = at('manaGem');
  const attack = at('attackGem');
  const health = at('healthGem');
  return (
    <group>
      <primitive object={scene} />
      {face.name && name && (
        <GameText font="body" position={[name[0], name[1] - NAME_DROP, name[2]]} fontSize={0.15} color="#3B2410" outlineWidth={0} whiteSpace="nowrap" textAlign="center" onSync={fitRibbonName}>
          {face.name.trim().replace(/\s+/g, ' ')}
        </GameText>
      )}
      {face.mana !== undefined && mana && (
        <GameText position={mana} fontSize={0.3} color="#FFFFFF" outlineColor="#0B2A55">
          {String(face.mana)}
        </GameText>
      )}
      {face.attack !== undefined && attack && (
        <GameText position={attack} fontSize={0.28} color="#FFFFFF" outlineColor="#5A2E05">
          {String(face.attack)}
        </GameText>
      )}
      {face.health !== undefined && health && (
        <GameText position={health} fontSize={0.28} color="#FFFFFF" outlineColor="#4A0A18">
          {String(face.health)}
        </GameText>
      )}
    </group>
  );
}
