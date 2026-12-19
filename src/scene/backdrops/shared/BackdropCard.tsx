import { useEffect, useMemo } from 'react';
import { Mesh, Vector3, type Material, type MeshBasicMaterial } from 'three';
import type { CardType, Rarity } from '../../../domain/types';
import { useModel } from '../../assets/useModel';
import { GameText } from '../../text/GameText';
import type { ArtSize } from '../../textures/cardArtCache';
import { useCardArt } from '../../textures/useCardArt';
import { applyBackdropMaterials, type BackdropUniforms } from './backdropMaterials';
import { setMaterialMap } from './backdropRuntime';
import { cardModelId, cardOutlineMaterial, cardSlotMaterial } from './cardLook';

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

const OUTLINE_SUFFIX = '__outline';

function anchorOf(root: { getObjectByName(n: string): { position: Vector3 } | undefined }, name: string): [number, number, number] | null {
  const a = root.getObjectByName(`anchor__${name}`);
  return a ? [a.position.x, a.position.y, a.position.z] : null;
}

/**
 * The shared 3D card (`pieces.card.<rarity>.<type>`, 1.5 × 2.1 m, pivot centre, front +Z) with
 * the backdrop card look, its art and optional name / stats. The back face is the card back.
 */
export interface BackdropCardProps {
  face: BackdropCardFace;
  uniforms: BackdropUniforms;
  /** Material of the card back (e.g. the player's equipped back, `useCardBackMaterial`); not disposed here. Default: placeholder sigil. */
  back?: Material;
  /** Art texture size (ARCHITECTURE §6.9: the pack reveal uses 1024 on medium/high). */
  artSize?: ArtSize;
}

export function BackdropCard({ face, uniforms, back, artSize = 512 }: BackdropCardProps) {
  const gltf = useModel(cardModelId(face.rarity, face.type));
  const art = useCardArt(face.art, artSize);
  const { scene, materials, artMaterial, anchors } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const outline = cardOutlineMaterial();
    root.traverse((o) => {
      if (o instanceof Mesh && o.name.endsWith(OUTLINE_SUFFIX)) o.material = outline;
    });
    const made = applyBackdropMaterials(root, (slot, original) => (original === outline ? null : slot === 'M_CardBack' && back ? back : cardSlotMaterial(slot, original, face.rarity, uniforms)));
    let artMat: MeshBasicMaterial | null = null;
    root.traverse((o) => {
      if (o instanceof Mesh && o.name.endsWith('__art')) artMat = o.material as MeshBasicMaterial;
    });
    return {
      scene: root,
      materials: made.filter((m) => m !== outline && m !== back),
      artMaterial: artMat as MeshBasicMaterial | null,
      anchors: {
        name: anchorOf(root, 'name'),
        mana: anchorOf(root, 'manaGem'),
        attack: anchorOf(root, 'attackGem'),
        health: anchorOf(root, 'healthGem'),
      },
    };
  }, [gltf, uniforms, face.rarity, back]);
  useEffect(() => () => materials.forEach((m: Material) => m.dispose()), [materials]);
  useEffect(() => {
    if (artMaterial) setMaterialMap(artMaterial, art, '#2a1d4a');
  }, [art, artMaterial]);

  const z = 0.035;
  return (
    <group>
      <primitive object={scene} />
      {face.name && anchors.name && (
        <GameText font="body" position={[anchors.name[0], anchors.name[1], anchors.name[2] + z]} fontSize={0.15} color="#3B2410" outlineWidth={0} maxWidth={1.2}>
          {face.name}
        </GameText>
      )}
      {face.mana !== undefined && anchors.mana && (
        <GameText position={[anchors.mana[0], anchors.mana[1], anchors.mana[2] + z]} fontSize={0.3} color="#FFFFFF" outlineColor="#0B2A55">
          {String(face.mana)}
        </GameText>
      )}
      {face.attack !== undefined && anchors.attack && (
        <GameText position={[anchors.attack[0], anchors.attack[1], anchors.attack[2] + z]} fontSize={0.28} color="#FFFFFF" outlineColor="#5A2E05">
          {String(face.attack)}
        </GameText>
      )}
      {face.health !== undefined && anchors.health && (
        <GameText position={[anchors.health[0], anchors.health[1], anchors.health[2] + z]} fontSize={0.28} color="#FFFFFF" outlineColor="#4A0A18">
          {String(face.health)}
        </GameText>
      )}
    </group>
  );
}
