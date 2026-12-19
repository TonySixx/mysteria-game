/**
 * Contract between the pack-opening screen (DOM, state machine, sounds) and the 3D scene. The
 * scene only animates: it gets the phase and what the player asked to see, and reports when an
 * animation has finished and which sound cue is due. Screens import these as types only.
 */
import type { CardType, Rarity } from '../../domain/types';

export type ScenePackVariant = 'basic' | 'premium';

export type ScenePhase = 'sealed' | 'tearing' | 'opening' | 'revealing' | 'backDrop' | 'summary';

/** A card on the stage, in slot order (slot 0 = centre = best card). */
export interface SceneCard {
  id: number;
  name: string;
  type: CardType;
  rarity: Rarity;
  manaCost: number;
  attack: number | null;
  health: number | null;
  /** Art key for the art cache. */
  art: string;
  isNew: boolean;
  /** Copies owned after the purchase. */
  owned: number;
}

export interface SceneCardBack {
  slug: string;
  name: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
}

/** Sounds the scene asks the screen to play (ids of src/audio/soundIds.ts). */
export type SceneCue =
  | 'pack.pickup'
  | 'pack.charge'
  | 'pack.tear'
  | 'pack.burst'
  | 'pack.flip'
  | 'pack.reveal.common'
  | 'pack.reveal.uncommon'
  | 'pack.reveal.rare'
  | 'pack.reveal.epic'
  | 'pack.reveal.legendary'
  | 'meta.cardBack.unlockEpic'
  | 'meta.cardBack.unlock';

export type SceneMilestone =
  /** The cards reached their slots: flipping can start. */
  | { type: 'settled' }
  /** The face of card `index` is now visible (legendary: the big moment starts). */
  | { type: 'faceShown'; index: number }
  /** Every card is face-up and its flip has finished. */
  | { type: 'flipsDone' }
  /** The card-back drop has been presented. */
  | { type: 'backShown' }
  | { type: 'backDone' };

export interface PackOpeningSceneProps {
  variant: ScenePackVariant;
  cards: readonly SceneCard[];
  /** Card back shown on the backs of the cards (the player's equipped one). */
  cardBackSlug: string;
  /** Card back dropped by this pack (its own reveal after the cards), else null. */
  drop: SceneCardBack | null;
  phase: ScenePhase;
  /** Drag progress across the seal 0..1 while `tearing`. */
  tear: number;
  /** Per card (slot order): face asked for. */
  revealed: readonly boolean[];
  /** Jump to the end pose without animation (skip, re-entry). */
  skipped: boolean;
  /** Keyboard focus ring on this card (slot index), or null. */
  focus: number | null;
  /** Fades instead of flights, no flashes or shake. */
  reducedMotion: boolean;
  /** Animation speed multiplier (settings: 1 / 1.5 / 2). */
  speed: number;

  /** Pointer on the pack: drag progress (0 = released early) and the tear itself. */
  onTear: (amount: number) => void;
  onOpen: () => void;
  onFlip: (index: number) => void;
  onHover?: (index: number | null) => void;
  onCue: (cue: SceneCue) => void;
  onMilestone: (milestone: SceneMilestone) => void;
  /** The stage and first frame are ready. */
  onReady?: () => void;

  /**
   * Dev/screenshots: a fixed timeline instead of live input. `actions` are stamped on the scene
   * clock (s); `time` pins the clock (null = run).
   */
  script?: { actions: readonly SceneScriptAction[]; time: number | null } | null;
}

export type SceneScriptAction =
  | { at: number; kind: 'open' }
  | { at: number; kind: 'flip'; index: number }
  | { at: number; kind: 'revealAll' }
  | { at: number; kind: 'back' }
  | { at: number; kind: 'skip' };
