/**
 * Scenes of the render lab (`?v2=1&dev=render`): the slot material gallery and a battlefield
 * test scene built from primitives with the runtime materials (stone slab, gold inlay, ley
 * lines, rune rings, tokens with real card art, crystals, End Turn, decks) at the match camera.
 */
import { Billboard } from '@react-three/drei';
import { Suspense, useEffect, useMemo, type ReactNode } from 'react';
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Mesh,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { Rarity, Side } from '../../domain/types';
import { useModel } from '../../scene/assets/useModel';
import { deckPosition, endTurnPosition, heroPosition, heroPowerPosition, pieceTilt, rowScale, unitPosition } from '../../scene/layout/boardLayout';
import { BOARD, CARD, HERO, PROPS, TOKEN } from '../../scene/layout/dimensions';
import { createArtMaterial, setArtFocus, setArtTexture, type ArtMaterial } from '../../scene/materials/artMaterial';
import { getCardArtFocus } from '../../lib/cardArtFocus';
import { attachOutline } from '../../scene/materials/outline';
import { endTurnCrystalMaterial, materialForSlot, type EndTurnCrystalState } from '../../scene/materials/slotMaterials';
import { SLOT_SPECS, type SlotName } from '../../scene/materials/slots';
import { GameText } from '../../scene/text/GameText';
import { useCardArt } from '../../scene/textures/useCardArt';

const geo = {
  sphere: new SphereGeometry(0.42, 48, 32),
  gem: new OctahedronGeometry(0.36, 0),
  ico: new IcosahedronGeometry(0.38, 0),
  crystal: new CylinderGeometry(0.06, 0.3, 1.2, 6),
  strip: new PlaneGeometry(1.6, 0.25, 32, 1),
  disc: new CylinderGeometry(0.42, 0.42, 0.14, 48),
  card: new BoxGeometry(0.6, 0.02, 0.84),
  glow: new PlaneGeometry(1.1, 1.1),
  artDisc: new CircleGeometry(0.42, 64),
};

/** A mesh with an optional outline hull in the slot's outline colour. */
function Part({
  geometry,
  material,
  outline,
  position,
  rotation,
  scale,
}: {
  geometry: BufferGeometry;
  material: Material;
  outline?: string | null;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
}) {
  const mesh = useMemo(() => {
    const m = new Mesh(geometry, material);
    if (outline) attachOutline(m, outline);
    return m;
  }, [geometry, material, outline]);
  return <primitive object={mesh} position={position} rotation={rotation} scale={scale} />;
}

function Label({ children, position }: { children: ReactNode; position: [number, number, number] }) {
  return (
    <Billboard position={position}>
      <GameText font="body" fontSize={0.17} color="#F3F0FF" outlineWidth="12%">
        {children}
      </GameText>
    </Billboard>
  );
}

interface Swatch {
  slot: SlotName;
  label?: string;
  side?: Side;
  rarity?: Rarity;
  shape?: keyof typeof geo;
}

const ROWS: Swatch[][] = [
  [
    { slot: 'M_Stone' },
    { slot: 'M_Rock' },
    { slot: 'M_Enamel' },
    { slot: 'M_Parchment' },
    { slot: 'M_Leather' },
    { slot: 'M_Cloth' },
    { slot: 'M_Toon' },
    { slot: 'M_Unlit' },
  ],
  [
    { slot: 'M_Frame', label: 'Frame', shape: 'disc' },
    { slot: 'M_Frame', label: 'Frame common', rarity: 'common', shape: 'disc' },
    { slot: 'M_Frame', label: 'Frame rare', rarity: 'rare', shape: 'disc' },
    { slot: 'M_Frame', label: 'Frame epic', rarity: 'epic', shape: 'disc' },
    {
      slot: 'M_Frame',
      label: 'Frame legend.',
      rarity: 'legendary',
      shape: 'disc',
      side: 'self',
    },
    { slot: 'M_Gold' },
    { slot: 'M_Silver' },
    { slot: 'M_Metal' },
  ],
  [
    { slot: 'M_Gem_Attack', shape: 'gem' },
    { slot: 'M_Gem_Health', shape: 'gem' },
    { slot: 'M_Gem_Mana', shape: 'gem' },
    { slot: 'M_Gem_Rarity', label: 'Gem epic', rarity: 'epic', shape: 'ico' },
    { slot: 'M_Crystal_Teal', shape: 'crystal' },
    { slot: 'M_Crystal_Magenta', shape: 'crystal' },
    { slot: 'M_Crystal_Gold', shape: 'crystal' },
    { slot: 'M_Crystal_Self', shape: 'crystal' },
  ],
  [
    { slot: 'M_Emissive_Teal' },
    { slot: 'M_Emissive_Magenta' },
    { slot: 'M_Emissive_Gold' },
    { slot: 'M_Emissive_Opponent' },
    { slot: 'M_Ley_Self', shape: 'strip' },
    { slot: 'M_Ley_Opponent', shape: 'strip' },
    { slot: 'M_Glass' },
    { slot: 'M_Holo' },
  ],
  [
    { slot: 'M_Glow', shape: 'glow' },
    { slot: 'M_Shadow', shape: 'glow' },
    { slot: 'M_CardBack', shape: 'card' },
    { slot: 'M_Art', shape: 'artDisc' },
  ],
];

const FLAT: Partial<Record<keyof typeof geo, true>> = {
  strip: true,
  glow: true,
  artDisc: true,
};

function ArtSwatch({ position }: { position: [number, number, number] }) {
  const texture = useCardArt('fire-dragon', 512);
  const material = useMemo(() => createArtMaterial({ shape: 'circle' }), []);
  useEffect(() => setArtTexture(material, texture), [material, texture]);
  useEffect(() => () => material.dispose(), [material]);
  return <Part geometry={geo.artDisc} material={material} position={position} rotation={[-Math.PI / 2, 0, 0]} />;
}

/** Every slot on a primitive, under the match stage lights, with outlines where slots allow. */
export function MaterialGallery() {
  const pitch = 1.55;
  return (
    <group position={[0, 0, -3.2]}>
      {ROWS.map((row, r) =>
        row.map((s, i) => {
          const x = (i - (row.length - 1) / 2) * pitch;
          const z = r * 1.65;
          const shape = s.shape ?? 'sphere';
          const flat = FLAT[shape];
          const y = flat ? 0.02 : shape === 'crystal' ? 0.6 : shape === 'card' ? 0.05 : 0.45;
          const pos: [number, number, number] = [x, y, z];
          const label = s.label ?? s.slot.replace('M_', '');
          if (s.slot === 'M_Art')
            return (
              <group key={`${r}:${i}`}>
                <Suspense fallback={null}>
                  <ArtSwatch position={pos} />
                </Suspense>
                <Label position={[x, 0.05, z + 0.68]}>{label}</Label>
              </group>
            );
          const material = materialForSlot(s.slot, {
            side: s.side,
            rarity: s.rarity,
            color: null,
          });
          const outline = !flat && SLOT_SPECS[s.slot].family !== 'glass' ? SLOT_SPECS[s.slot].outline : null;
          return (
            <group key={`${r}:${i}`}>
              <Part geometry={geo[shape]} material={material} outline={outline} position={pos} rotation={flat ? [-Math.PI / 2, 0, 0] : undefined} />
              <Label position={[x, 0.05, z + 0.68]}>{label}</Label>
            </group>
          );
        }),
      )}
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Battlefield test scene
// ---------------------------------------------------------------------------------------------

const TOKEN_R = TOKEN.diameter / 2;
const tokenGeo = {
  frame: new CylinderGeometry(TOKEN_R, TOKEN_R * 1.04, TOKEN.height, 64),
  art: new CircleGeometry(TOKEN_R * 0.82, 64),
  gem: new OctahedronGeometry(0.22, 0),
  rune: new RingGeometry(TOKEN.ringDiameter / 2 - 0.08, TOKEN.ringDiameter / 2, 64),
};

function Token({ side, index, count, art, rarity }: { side: Side; index: number; count: number; art: string; rarity: Rarity }) {
  const [x, , z] = unitPosition(side, index, count);
  const texture = useCardArt(art, 512);
  const artMaterial = useMemo<ArtMaterial>(() => createArtMaterial({ shape: 'circle' }), []);
  useEffect(() => setArtTexture(artMaterial, texture), [artMaterial, texture]);
  useEffect(() => () => artMaterial.dispose(), [artMaterial]);
  const frame = materialForSlot('M_Frame', { side, rarity });
  const tilt = pieceTilt('token', side);
  return (
    <group position={[x, 0, z]} scale={rowScale(count)}>
      <Part
        geometry={tokenGeo.rune}
        material={materialForSlot(side === 'self' ? 'M_Emissive_Self' : 'M_Emissive_Opponent', { extras: { intensity: 1.8 } })}
        position={[0, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      />
      <group position-y={tilt.lift} rotation-x={tilt.angle}>
        <Part geometry={tokenGeo.frame} material={frame} outline={SLOT_SPECS.M_Frame.outline} position={[0, TOKEN.height / 2, 0]} />
        <Part geometry={tokenGeo.art} material={artMaterial} position={[0, TOKEN.height + 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        <Part
          geometry={tokenGeo.gem}
          material={materialForSlot('M_Gem_Attack')}
          outline={SLOT_SPECS.M_Gem_Attack.outline}
          position={[-TOKEN_R * 0.7, TOKEN.height + 0.12, TOKEN_R * 0.62]}
          scale={[1, 0.6, 1]}
        />
        <Part
          geometry={tokenGeo.gem}
          material={materialForSlot('M_Gem_Health')}
          outline={SLOT_SPECS.M_Gem_Health.outline}
          position={[TOKEN_R * 0.7, TOKEN.height + 0.12, TOKEN_R * 0.62]}
          scale={[1, 0.6, 1]}
        />
      </group>
    </group>
  );
}

const HERO_R = HERO.diameter / 2;
const heroGeo = {
  frame: new CylinderGeometry(HERO_R, HERO_R * 1.05, HERO.height, 72),
  art: new CircleGeometry(HERO_R * 0.8, 72),
  ring: new TorusGeometry(HERO_R + 0.25, 0.05, 12, 96),
  power: new CylinderGeometry(HERO.powerDiameter / 2, HERO.powerDiameter / 2, 0.22, 6),
};

function Hero({ side, art }: { side: Side; art: string }) {
  const [x, , z] = heroPosition(side);
  const [px, , pz] = heroPowerPosition(side);
  const texture = useCardArt(art, 512);
  const artMaterial = useMemo(() => createArtMaterial({ shape: 'circle' }), []);
  useEffect(() => setArtTexture(artMaterial, texture), [artMaterial, texture]);
  useEffect(() => () => artMaterial.dispose(), [artMaterial]);
  const tilt = pieceTilt('hero', side);
  return (
    <>
      <group position={[x, 0, z]}>
        <Part geometry={heroGeo.ring} material={materialForSlot('M_Gold')} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        <group position-y={tilt.lift} rotation-x={tilt.angle}>
          <Part
            geometry={heroGeo.frame}
            material={materialForSlot('M_Frame', { side, rarity: 'legendary' })}
            outline={SLOT_SPECS.M_Frame.outline}
            position={[0, HERO.height / 2, 0]}
          />
          <Part geometry={heroGeo.art} material={artMaterial} position={[0, HERO.height + 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        </group>
      </group>
      <Part
        geometry={heroGeo.power}
        material={materialForSlot(side === 'self' ? 'M_Crystal_Amber' : 'M_Crystal_Violet')}
        outline={SLOT_SPECS.M_Crystal_Amber.outline}
        position={[px, 0.11, pz]}
      />
    </>
  );
}

const slab = new BoxGeometry(BOARD.halfWidth * 2 + 2.2, 0.4, BOARD.halfDepth * 2 + 1.2);
const seam = new PlaneGeometry(BOARD.halfWidth * 2 + 1.4, 0.09, 64, 1);
const inlay = new BoxGeometry(BOARD.halfWidth * 2 + 1.0, 0.04, 0.07);
const spire = new CylinderGeometry(0.05, 0.42, 2.4, 6);
const endTurn = new CylinderGeometry(PROPS.endTurnWidth / 2, PROPS.endTurnWidth / 2, 0.22, 6);
const endTurnTop = new CylinderGeometry(PROPS.endTurnWidth / 2 - 0.16, PROPS.endTurnWidth / 2 - 0.12, 0.08, 6);
const deck = new BoxGeometry(CARD.width * PROPS.deckScale, 0.32, CARD.height * PROPS.deckScale);

function SandboxGem() {
  const model = useModel('sandbox.gem');
  return <primitive object={model.scene} position={[-4.4, 0, 3.4]} scale={1.2} />;
}

/** Battlefield stand-in at the match camera (compare with references/C/battlefield.png). */
export function BattlefieldTest() {
  const stone = materialForSlot('M_Stone');
  const gold = materialForSlot('M_Gold');
  return (
    <group>
      <Part geometry={slab} material={stone} outline={SLOT_SPECS.M_Stone.outline} position={[0, -0.2, 0]} />
      <Part geometry={seam} material={materialForSlot('M_Ley_Opponent')} position={[0, 0.006, -0.05]} rotation={[-Math.PI / 2, 0, 0]} />
      <Part geometry={seam} material={materialForSlot('M_Ley_Self')} position={[0, 0.006, 0.05]} rotation={[-Math.PI / 2, 0, 0]} />
      {[-1, 1].map((s) => (
        <Part key={s} geometry={inlay} material={gold} position={[0, 0.02, s * (BOARD.halfDepth + 0.25)]} />
      ))}
      {[
        [-1, -1],
        [1, -1],
      ].map(([sx, sz]) => (
        <Part
          key={`${sx}`}
          geometry={spire}
          material={materialForSlot('M_Crystal_Teal')}
          outline={SLOT_SPECS.M_Crystal_Teal.outline}
          position={[sx * (BOARD.halfWidth + 0.6), 1.2, sz * (BOARD.halfDepth + 0.2)]}
        />
      ))}
      {['fire-dragon', 'phoenix', 'earth-golem', 'water-elemental'].map((art, i) => (
        <Suspense key={art} fallback={null}>
          <Token side="self" index={i} count={4} art={art} rarity={(['epic', 'legendary', 'common', 'rare'] as const)[i]} />
        </Suspense>
      ))}
      {['lava-golem', 'fire-elemental', 'frost-knight', 'blood-knight', 'mana-golem'].map((art, i) => (
        <Suspense key={art} fallback={null}>
          <Token side="opponent" index={i} count={5} art={art} rarity={(['rare', 'common', 'epic', 'common', 'legendary'] as const)[i]} />
        </Suspense>
      ))}
      <Hero side="self" art="fire-mage-hero" />
      <Hero side="opponent" art="seer-hero" />
      <group position={endTurnPosition()}>
        <Part geometry={endTurn} material={gold} outline={SLOT_SPECS.M_Gold.outline} position={[0, 0.11, 0]} />
        <Part
          geometry={endTurnTop}
          material={materialForSlot('M_Emissive_Teal', {
            extras: { intensity: 1.6, pulse: 0.25 },
          })}
          position={[0, 0.26, 0]}
        />
      </group>
      {(['self', 'opponent'] as const).map((side) => (
        <Part
          key={side}
          geometry={deck}
          material={materialForSlot('M_CardBack')}
          outline={SLOT_SPECS.M_CardBack.outline}
          position={[deckPosition(side)[0], 0.16, deckPosition(side)[2]]}
        />
      ))}
      <Suspense fallback={null}>
        <SandboxGem />
      </Suspense>
    </group>
  );
}

// ---------------------------------------------------------------------------------------------
// Real piece models (WP-ASSET-PIECES GLBs) through useModel, at the match camera
// ---------------------------------------------------------------------------------------------

function ModelToken({ side, index, count, art, rarity }: { side: Side; index: number; count: number; art: string; rarity: Rarity }) {
  const [x, , z] = unitPosition(side, index, count);
  const model = useModel(`pieces.token.${rarity}`, { side, rarity });
  const texture = useCardArt(art, 512);
  useEffect(() => {
    for (const mesh of model.art) {
      setArtTexture(mesh.material, texture);
      setArtFocus(mesh.material, getCardArtFocus(art));
    }
  }, [model, texture, art]);
  const tilt = pieceTilt('token', side);
  return (
    <group position={[x, 0, z]} scale={rowScale(count)}>
      <Part
        geometry={tokenGeo.rune}
        material={materialForSlot(side === 'self' ? 'M_Emissive_Self' : 'M_Emissive_Opponent', { extras: { intensity: 1.8 } })}
        position={[0, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      />
      <group position-y={tilt.lift} rotation-x={tilt.angle}>
        <primitive object={model.scene} />
      </group>
    </group>
  );
}

function ModelHero({ side, art }: { side: Side; art: string }) {
  const [x, , z] = heroPosition(side);
  const [px, , pz] = heroPowerPosition(side);
  const model = useModel('pieces.hero', { side });
  const power = useModel(side === 'self' ? 'pieces.heroPower.self' : 'pieces.heroPower.opponent', { side });
  const texture = useCardArt(art, 512);
  useEffect(() => {
    for (const mesh of model.art) {
      setArtTexture(mesh.material, texture);
      setArtFocus(mesh.material, getCardArtFocus(art));
    }
  }, [model, texture, art]);
  const tilt = pieceTilt('hero', side);
  return (
    <>
      {/* shown at the layout size whatever size the GLB was built at */}
      <group position={[x, tilt.lift, z]} rotation-x={tilt.angle} scale={HERO.diameter / builtDiameter(model.scene)}>
        <primitive object={model.scene} />
      </group>
      <group position={[px, 0, pz]}>
        <primitive object={power.scene} />
      </group>
    </>
  );
}

/** Diameter the hero GLB's medallion frame was built at (the layout size may differ). */
function builtDiameter(root: Object3D): number {
  const frame = root.getObjectByName('hero__frame');
  if (!(frame instanceof Mesh)) return HERO.diameter;
  frame.geometry.computeBoundingBox();
  const bb = frame.geometry.boundingBox;
  return bb ? (bb.max.x - bb.min.x) * frame.scale.x : HERO.diameter;
}

const OPP_ART = ['blood-knight', 'earth-golem', 'frost-giant', 'shadow-assassin', 'water-elemental', 'ancient-colossus', 'chaos-lord'];
const SELF_ART = ['fire-dragon', 'angel-guardian', 'phoenix', 'freezing-dragon', 'light-champion', 'battle-mage', 'crystal-guardian'];
const RARITIES = ['epic', 'common', 'rare', 'legendary', 'uncommon'] as const;

function rowCount(name: string, fallback: number): number {
  const raw = new URLSearchParams(window.location.search).get(name);
  const n = raw === null ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= BOARD.maxUnits ? n : fallback;
}

/**
 * The reference composition with the real token / hero / hero-power GLBs. `&self=N&opp=N` sets
 * the row sizes (default 4 / 5 as in battlefield.png; 7 / 7 for the crowded layout).
 */
const END_TURN_STATES: readonly EndTurnCrystalState[] = ['ready', 'hover', 'waiting'];

function endTurnState(): EndTurnCrystalState {
  const value = new URLSearchParams(window.location.search).get('endturn');
  return END_TURN_STATES.find((s) => s === value) ?? 'ready';
}

function swapMaterial(mesh: Object3D | undefined, material: Material): void {
  if (mesh instanceof Mesh) mesh.material = material;
}

/** The End Turn GLB with its crystal in `&endturn=ready|hover|waiting` (`endTurnCrystalMaterial`). */
function ModelEndTurn({ state }: { state: EndTurnCrystalState }) {
  const model = useModel('pieces.endTurn');
  const crystal = model.nodes['end-turn__crystal'];
  useEffect(() => swapMaterial(crystal, endTurnCrystalMaterial(state)), [crystal, state]);
  const label = model.anchors.label?.position;
  return (
    <group scale={PROPS.endTurnWidth / 1.5}>
      <primitive object={model.scene} />
      <GameText preset="label" position={[0, Math.max(label?.y ?? 0.18, 0.18) + 0.12, label?.z ?? 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.27} lineHeight={0.95} textAlign="center">
        {state === 'waiting' ? 'ENEMY\nTURN' : 'END\nTURN'}
      </GameText>
    </group>
  );
}

export function GameModels() {
  const stone = materialForSlot('M_Stone');
  const oppCount = rowCount('opp', 5);
  const selfCount = rowCount('self', 4);
  return (
    <group>
      <Part geometry={slab} material={stone} position={[0, -0.2, 0]} />
      <Part geometry={seam} material={materialForSlot('M_Ley_Opponent')} position={[0, 0.006, -0.05]} rotation={[-Math.PI / 2, 0, 0]} />
      <Part geometry={seam} material={materialForSlot('M_Ley_Self')} position={[0, 0.006, 0.05]} rotation={[-Math.PI / 2, 0, 0]} />
      <Suspense fallback={null}>
        {OPP_ART.slice(0, oppCount).map((art, i) => (
          <ModelToken key={art} side="opponent" index={i} count={oppCount} art={art} rarity={RARITIES[i % RARITIES.length]} />
        ))}
        {SELF_ART.slice(0, selfCount).map((art, i) => (
          <ModelToken key={art} side="self" index={i} count={selfCount} art={art} rarity={RARITIES[(i + 3) % RARITIES.length]} />
        ))}
        <ModelHero side="self" art="fire-mage-hero" />
        <ModelHero side="opponent" art="seer-hero" />
      </Suspense>
      <group position={endTurnPosition()}>
        <Suspense fallback={null}>
          <ModelEndTurn state={endTurnState()} />
        </Suspense>
      </group>
      {(['self', 'opponent'] as const).map((side) => (
        <Part
          key={side}
          geometry={deck}
          material={materialForSlot('M_CardBack')}
          outline={SLOT_SPECS.M_CardBack.outline}
          position={[deckPosition(side)[0], 0.16, deckPosition(side)[2]]}
        />
      ))}
    </group>
  );
}

type TextVariant = { name: string; props: Record<string, unknown> };

/** Text styles under review (`&view=text`): the current board settings and candidate presets. */
const TEXT_VARIANTS: readonly TextVariant[] = [
  { name: 'now', props: { outlineWidth: '11%', outlineColor: '#1A1240' } },
  { name: 'sdf128 thin', props: { sdfGlyphSize: 128, outlineWidth: '6%', outlineColor: '#2A1206' } },
  { name: 'preset stat', props: { preset: 'stat' } },
];

const LABEL_VARIANTS: readonly TextVariant[] = [
  { name: 'now', props: { outlineWidth: '9%', outlineColor: '#0B3A46' } },
  { name: 'sdf128 thin', props: { sdfGlyphSize: 128, outlineWidth: '4%', outlineColor: '#06303A' } },
  { name: 'preset label', props: { preset: 'label' } },
];

const discGeometry = new CircleGeometry(0.34, 8);

/**
 * `&view=text`: stat digits and the End Turn label in each style under review, one row per style
 * (top: now), facing the camera at board scale, on gem-coloured discs.
 */
export function TextLab() {
  const attack = materialForSlot('M_Gem_Attack');
  const health = materialForSlot('M_Gem_Health');
  return (
    <group>
      <Part geometry={slab} material={materialForSlot('M_Stone')} position={[0, -0.2, 0]} />
      {TEXT_VARIANTS.map((v, row) => {
        const z = -1.6 + row * 2.1;
        return (
          <group key={v.name}>
            {[
              { x: -4.6, value: '8', size: 0.34, mat: attack },
              { x: -3.6, value: '12', size: 0.3, mat: health },
              { x: -2.2, value: '27', size: 0.46, mat: health },
            ].map((s) => (
              <Billboard key={s.value} position={[s.x, 0.4, z]}>
                <mesh geometry={discGeometry} material={s.mat} scale={s.size / 0.3} />
                <GameText position={[0, 0, 0.02]} fontSize={s.size} color="#FFFFFF" {...v.props}>
                  {s.value}
                </GameText>
              </Billboard>
            ))}
            <group position={[0.6, 0.3, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh geometry={discGeometry} material={endTurnCrystalMaterial('ready')} scale={[3.2, 2.2, 1]} />
              <GameText font="display" position={[0, 0, 0.02]} fontSize={0.27} lineHeight={0.95} textAlign="center" color="#FFFFFF" {...LABEL_VARIANTS[row].props}>
                {'END\nTURN'}
              </GameText>
            </group>
            <Billboard position={[3.6, 0.5, z]}>
              <GameText font="body" fontSize={0.22} color="#F3F0FF" outlineWidth={0}>
                {v.name}
              </GameText>
            </Billboard>
          </group>
        );
      })}
    </group>
  );
}
