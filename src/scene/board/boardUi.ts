/**
 * Local, presentation-only UI state of the battlefield (hover, drag, inspect). Game rules and
 * intents stay in the interaction machine (WP-MATCH); this store only remembers what the
 * pointer is doing so 3D pieces can react. One store per MatchController.
 *
 * Reactive fields (zustand) change at gesture granularity; per-frame pointer data lives in the
 * mutable `PointerState` (read in useFrame, never causes React renders).
 */
import { Vector2, Vector3 } from 'three';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { Emitter } from '../../core/emitter';
import { MeshBatcher } from './batch/meshBatcher';
import { TokenDecals } from './tokens/tokenDecals';
import type { EntityRef, TargetRef } from '../../domain/entities';
import type { InstanceId, Side } from '../../domain/types';
import type { InspectTarget as MatchInspectTarget } from '../../match/interaction/machine';
import type { MatchController } from '../../match/MatchController';

/** Anything on the board the player can inspect (hover 350 ms / long-press / right-click pin). */
export type InspectTarget =
  | { kind: 'hand'; id: InstanceId }
  | { kind: 'unit'; side: Side; id: InstanceId }
  | { kind: 'hero'; side: Side }
  | { kind: 'heroPower'; side: Side }
  | { kind: 'secret'; side: Side; index: number };

export interface BoardUiState {
  /** Hand card under the (mouse) pointer, or the card held by a touch. */
  hoveredHand: InstanceId | null;
  /** Board entity under the pointer (hover glow). Key = proxyKey() of its collider. */
  hoveredKey: string | null;
  inspect: { target: InspectTarget; pinned: boolean; at: number } | null;
  /** The held card/unit/power has moved beyond the drag threshold. */
  dragging: boolean;
  /** Last pointer kind, for touch affordances (aim offset, Cancel). */
  pointerType: 'mouse' | 'touch' | 'pen';
  /** End Turn crystal is being pressed. */
  endTurnPressed: boolean;
  /**
   * Own-row slot kept open after a unit play was accepted, until its summon lands (the intent
   * resolves when the server's batch arrives, the token appears a beat later).
   */
  reservedGap: number | null;
}

export interface PointerState {
  /** Pointer is inside the canvas. */
  inside: boolean;
  /** Normalised device coordinates (−1…1). */
  ndc: Vector2;
  /** Pointer ray on the board plane y = 0. */
  board: Vector3;
  boardValid: boolean;
  /** Pointer ray on the drag plane (dragged cards), world space. */
  drag: Vector3;
  /** Aim point: snapped target anchor or board point (touch: offset above the finger). */
  aim: Vector3;
  /** Valid target the aim snapped to. */
  aimTarget: TargetRef | null;
  /** Above the hand line (cards released here are played). */
  aboveHand: boolean;
}

export interface BoardUi {
  store: StoreApi<BoardUiState>;
  pointer: PointerState;
  /** Hand cards that just entered from somewhere (consumed by the card on mount). */
  entries: Map<InstanceId, 'deck' | 'other'>;
  /** Units that are entering with a summon cue (consumed by the token on mount). */
  summons: Map<InstanceId, { legendary: boolean; rate: number }>;
  /** Persistent overlay changes the VFX runtime times (`VfxHost.overlay`: shield pops, ice shatters…). */
  overlays: Emitter<{ overlay: OverlayEvent }>;
  /** Instanced draws of the pieces' shared model parts (see MeshBatcher). */
  batcher: MeshBatcher;
  /** Rune circles, halos and blob shadows of every token, two instanced draws. */
  decals: TokenDecals;
}

/** One `VfxHost.overlay` call, forwarded to the overlay meshes of the board. */
export interface OverlayEvent {
  target: EntityRef;
  overlay: 'divineShield' | 'frostShell' | 'taunt' | 'stealth' | 'silence';
  action: 'gain' | 'hit' | 'pop';
}

const byController = new WeakMap<MatchController, BoardUi>();

export function createBoardUi(): BoardUi {
  return {
    store: createStore<BoardUiState>(() => ({
      hoveredHand: null,
      hoveredKey: null,
      inspect: null,
      dragging: false,
      pointerType: 'mouse',
      endTurnPressed: false,
      reservedGap: null,
    })),
    pointer: {
      inside: false,
      ndc: new Vector2(0, -2),
      board: new Vector3(),
      boardValid: false,
      drag: new Vector3(),
      aim: new Vector3(),
      aimTarget: null,
      aboveHand: false,
    },
    entries: new Map(),
    summons: new Map(),
    overlays: new Emitter(),
    batcher: new MeshBatcher(),
    decals: new TokenDecals(),
  };
}

export function boardUiFor(controller: MatchController): BoardUi {
  let ui = byController.get(controller);
  if (!ui) {
    ui = createBoardUi();
    byController.set(controller, ui);
  }
  return ui;
}

export function inspectKey(t: InspectTarget): string {
  switch (t.kind) {
    case 'hand':
      return `card:${t.id}`;
    case 'unit':
      return `unit:${t.id}`;
    case 'hero':
      return `hero:${t.side}`;
    case 'heroPower':
      return `heroPower:${t.side}`;
    case 'secret':
      return `secret:${t.side}:${t.index}`;
  }
}

/** The match store's inspect target (the HUD draws the large card). */
export function toMatchInspect(t: InspectTarget): MatchInspectTarget {
  switch (t.kind) {
    case 'hand':
      return { kind: 'hand', id: t.id };
    case 'unit':
      return { kind: 'unit', id: t.id };
    case 'hero':
      return { kind: 'hero', side: t.side };
    case 'heroPower':
      return { kind: 'heroPower', side: t.side };
    case 'secret':
      return { kind: 'secret', side: t.side, index: t.index };
  }
}
