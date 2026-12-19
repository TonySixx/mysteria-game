/**
 * BoardInput driven by real DOM events (review M8): a real MatchController + interaction
 * machine behind a recording `input`, proxy colliders in a plain three.js scene and a fixed
 * camera. Covers the review findings H1 (touch tap/release aims where the finger is), H2 (keys
 * from focused controls or with modifiers), H3 (pick priority), M1 (End Turn from every mode),
 * M2 (right button during a left drag) and M3 (blur / hidden / lost capture).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry, Mesh, PerspectiveCamera, Vector3, type Object3D } from 'three';
import type { Unsubscribe } from '../../../core/emitter';
import { heroRef, unitRef } from '../../../domain/entities';
import type { Intent } from '../../../domain/intents';
import { unitFromCard } from '../../../domain/reducer';
import { createPlayer, createSnapshot, type GameSnapshot } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { devUnit } from '../../../dev/scripts/scriptBuilder';
import type { InteractionInput } from '../../../match/interaction/machine';
import { MatchController } from '../../../match/MatchController';
import type { GameConnection, MatchMessage } from '../../../net/GameConnection';
import { clearAnchors, registerAnchor } from '../../anchors/anchors';
import { createBoardUi, type BoardUi } from '../boardUi';
import { attachBoardInput } from './boardInputCore';
import { TOUCH_AIM_OFFSET_PX } from './gesture';
import { ProxyRegistry, type ProxyTarget } from './proxies';

class TestConnection implements GameConnection {
  readonly sent: Intent[] = [];
  private listeners = new Set<(m: MatchMessage) => void>();
  subscribe(listener: (m: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  send(intent: Intent): void {
    this.sent.push(intent);
  }
  requestResync(): void {}
  close(): void {
    this.listeners.clear();
  }
  emit(m: MatchMessage): void {
    for (const l of [...this.listeners]) l(m);
  }
}

const W = 1000;
const H = 600;
const knight = devUnit('Knight', 'knight', 3, 3);
const foes = [devUnit('Imp A', 'imp', 1, 2), devUnit('Imp B', 'imp', 1, 2), devUnit('Imp C', 'imp', 1, 2)];

function snapshot(active: Side): GameSnapshot {
  return createSnapshot({
    gameId: 'board-input',
    activeSide: active,
    players: {
      self: createPlayer('self', { mana: 5, maxMana: 5, board: [unitFromCard(knight)] }),
      opponent: createPlayer('opponent', { board: foes.map((f) => unitFromCard(f)) }),
    },
  });
}

interface Rig {
  el: HTMLDivElement;
  camera: PerspectiveCamera;
  connection: TestConnection;
  controller: MatchController;
  inputs: InteractionInput[];
  ui: BoardUi;
  registry: ProxyRegistry;
  detach: () => void;
  /** Client px of a world point. */
  screen: (x: number, y: number, z: number) => { x: number; y: number };
  proxy: (target: ProxyTarget, mesh: Mesh, anchor?: string) => Object3D;
  mode: () => string;
}

let rig: Rig;

function setup(active: Side = 'self'): Rig {
  const el = document.createElement('div');
  document.body.appendChild(el);
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const camera = new PerspectiveCamera(40, W / H, 0.1, 100);
  camera.position.set(0, 12, 9);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const connection = new TestConnection();
  const controller = new MatchController({ connection, now: () => 0, fallbackTicker: false });
  connection.emit({ type: 'snapshot', snapshot: snapshot(active), reason: 'join' });
  const inputs: InteractionInput[] = [];
  const recording = {
    store: controller.store,
    input: (i: InteractionInput) => {
      inputs.push(i);
      controller.input(i);
    },
    setInspect: controller.setInspect.bind(controller),
  };
  const ui = createBoardUi();
  const registry = new ProxyRegistry();
  const detach = attachBoardInput({ el, controller: recording, ui, registry, camera: () => camera });
  const v = new Vector3();
  const screen = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
  };
  const proxy = (target: ProxyTarget, mesh: Mesh, anchor?: string) => {
    mesh.updateMatrixWorld(true);
    registry.register(mesh, target);
    if (anchor) registerAnchor(anchor, mesh);
    return mesh;
  };
  return { el, camera, connection, controller, inputs, ui, registry, detach, screen, proxy, mode: () => controller.store.getState().interaction.mode };
}

const disc = (x: number, z: number, r = 0.5) => {
  const m = new Mesh(new CylinderGeometry(r, r, 0.3, 16));
  m.position.set(x, 0.15, z);
  return m;
};

/** The board of the tests: own knight, three enemy units, the enemy hero just 60 px above the centre one. */
function layout(r: Rig) {
  r.proxy({ kind: 'unit', side: 'self', id: knight.instanceId }, disc(0, 2.5), `unit:${knight.instanceId}`);
  foes.forEach((f, i) => r.proxy({ kind: 'unit', side: 'opponent', id: f.instanceId }, disc((i - 1) * 2.2, -1), `unit:${f.instanceId}`));
  // Where a touch tap on the centre unit used to aim (60 px above the finger): put the hero there.
  const centre = r.screen(0, 0.3, -1);
  const above = new Vector3(((centre.x / W) * 2 - 1), -(((centre.y - TOUCH_AIM_OFFSET_PX) / H) * 2 - 1), 0.5).unproject(r.camera);
  const dir = above.sub(r.camera.position).normalize();
  const t = -r.camera.position.y / dir.y;
  const heroAt = r.camera.position.clone().addScaledVector(dir, t);
  r.proxy({ kind: 'hero', side: 'opponent' }, disc(heroAt.x, heroAt.z, 0.5), 'hero:opponent');
  return { heroZ: heroAt.z };
}

function ptr(type: string, at: { x: number; y: number }, opts: { id?: number; kind?: string; button?: number; buttons?: number } = {}) {
  const e = new MouseEvent(type, { clientX: at.x, clientY: at.y, button: opts.button ?? 0, buttons: opts.buttons ?? (type === 'pointerup' ? 0 : 1), bubbles: true, cancelable: true });
  Object.defineProperty(e, 'pointerId', { value: opts.id ?? 1 });
  Object.defineProperty(e, 'pointerType', { value: opts.kind ?? 'mouse' });
  return e;
}

const tap = (r: Rig, at: { x: number; y: number }, kind = 'touch') => {
  r.el.dispatchEvent(ptr('pointerdown', at, { kind }));
  r.el.dispatchEvent(ptr('pointerup', at, { kind }));
};

const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

const sentTypes = (r: Rig) => r.connection.sent.map((i) => i.type);

beforeEach(() => {
  rig = setup();
});

afterEach(() => {
  rig.detach();
  rig.controller.dispose();
  rig.el.remove();
  clearAnchors();
  document.body.replaceChildren();
});

describe('BoardInput: touch aiming (review H1)', () => {
  it('a tap-tap on the centre enemy unit attacks that unit, not the hero above it', () => {
    layout(rig);
    tap(rig, rig.screen(0, 0.3, 2.5));
    expect(rig.mode()).toBe('attack');
    tap(rig, rig.screen(0, 0.3, -1));
    const attack = rig.connection.sent.at(-1);
    expect(attack).toMatchObject({ type: 'attack', attackerId: knight.instanceId, target: unitRef('opponent', foes[1].instanceId) });
  });

  it('a touch drag released with the finger on a unit attacks that unit', () => {
    layout(rig);
    const from = rig.screen(0, 0.3, 2.5);
    const to = rig.screen(0, 0.3, -1);
    rig.el.dispatchEvent(ptr('pointerdown', from, { kind: 'touch' }));
    rig.el.dispatchEvent(ptr('pointermove', { x: from.x, y: from.y - 40 }, { kind: 'touch' }));
    rig.el.dispatchEvent(ptr('pointermove', to, { kind: 'touch' }));
    rig.el.dispatchEvent(ptr('pointerup', to, { kind: 'touch' }));
    expect(rig.connection.sent.at(-1)).toMatchObject({ type: 'attack', target: unitRef('opponent', foes[1].instanceId) });
  });

  it('a touch drag over empty board still aims above the finger', () => {
    const { heroZ } = layout(rig);
    const from = rig.screen(0, 0.3, 2.5);
    // Finger 60 px below the hero on empty board, between the left and centre units.
    const hero = rig.screen(0, 0.3, heroZ);
    const finger = { x: hero.x + 1, y: hero.y + TOUCH_AIM_OFFSET_PX };
    rig.registry.objects.length = 0; // re-register without the centre unit under that point
    rig.proxy({ kind: 'unit', side: 'self', id: knight.instanceId }, disc(0, 2.5));
    rig.proxy({ kind: 'hero', side: 'opponent' }, disc(0, heroZ));
    rig.el.dispatchEvent(ptr('pointerdown', from, { kind: 'touch' }));
    rig.el.dispatchEvent(ptr('pointermove', { x: from.x, y: from.y - 40 }, { kind: 'touch' }));
    rig.el.dispatchEvent(ptr('pointerup', finger, { kind: 'touch' }));
    expect(rig.connection.sent.at(-1)).toMatchObject({ type: 'attack', target: heroRef('opponent') });
  });

  it('a mouse never aims above the pointer', () => {
    layout(rig);
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    tap(rig, rig.screen(0, 0.3, -1), 'mouse');
    expect(rig.connection.sent.at(-1)).toMatchObject({ type: 'attack', target: unitRef('opponent', foes[1].instanceId) });
  });
});

describe('BoardInput: keys (review H2, M1)', () => {
  it('E ends the turn from the page body', () => {
    const e = key(document.body, 'e');
    expect(sentTypes(rig)).toEqual(['endTurn']);
    expect(e.defaultPrevented).toBe(true);
  });

  it('ignores Ctrl/Alt/Meta+E', () => {
    key(document.body, 'e', { ctrlKey: true });
    key(document.body, 'E', { altKey: true });
    key(document.body, 'e', { metaKey: true });
    expect(sentTypes(rig)).toEqual([]);
  });

  it('leaves Space/E on a focused button, link or field to that control', () => {
    const button = document.createElement('button');
    const link = document.createElement('a');
    link.href = '#x';
    const field = document.createElement('input');
    const custom = document.createElement('div');
    custom.tabIndex = 0;
    document.body.append(button, link, field, custom);
    for (const target of [button, link, field, custom]) {
      const space = key(target, ' ');
      expect(space.defaultPrevented).toBe(false);
      key(target, 'e');
    }
    expect(sentTypes(rig)).toEqual([]);
  });

  it('Space on the canvas ends my turn', () => {
    key(rig.el, ' ');
    expect(sentTypes(rig)).toEqual(['endTurn']);
  });

  it('E ends the turn with an attacker armed (the machine drops it)', () => {
    layout(rig);
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    expect(rig.mode()).toBe('attack');
    key(document.body, 'E');
    expect(sentTypes(rig)).toEqual(['endTurn']);
  });

  it('a click on the End Turn crystal ends the turn with an attacker armed', () => {
    layout(rig);
    const crystal = new Mesh(new BoxGeometry(1, 0.4, 1));
    crystal.position.set(4.5, 0.2, 0);
    rig.proxy({ kind: 'endTurn' }, crystal);
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    tap(rig, rig.screen(4.5, 0.4, 0), 'mouse');
    expect(sentTypes(rig)).toEqual(['endTurn']);
  });

  it('E on the opponent turn is forwarded (the machine answers with blocked feedback)', () => {
    rig.detach();
    rig.controller.dispose();
    rig = setup('opponent');
    key(document.body, 'e');
    expect(rig.inputs.map((i) => i.type)).toEqual(['endTurn']);
    expect(rig.connection.sent).toEqual([]);
    expect(rig.controller.store.getState().feedback).toMatchObject({ kind: 'blocked', reason: 'notYourTurn' });
  });

  it('Space hurries on the opponent turn and releases on key up', () => {
    rig.detach();
    rig.controller.dispose();
    rig = setup('opponent');
    key(document.body, ' ');
    key(document.body, ' ', { repeat: true });
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
    expect(rig.inputs).toEqual([
      { type: 'hurry', on: true },
      { type: 'hurry', on: false },
    ]);
  });
});

describe('BoardInput: pick priority (review H3)', () => {
  it('a unit under a prop collider is still the unit', () => {
    layout(rig);
    // A deck and End Turn box both covering the own knight, nearer to the camera.
    const deck = new Mesh(new BoxGeometry(1.4, 1.2, 1.4));
    deck.position.set(0, 0.6, 2.9);
    const crystal = new Mesh(new BoxGeometry(1.4, 1.2, 1.4));
    crystal.position.set(0.2, 0.6, 3.0);
    rig.proxy({ kind: 'deck', side: 'self' }, deck);
    rig.proxy({ kind: 'endTurn' }, crystal);
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    expect(rig.mode()).toBe('attack');
    expect(sentTypes(rig)).toEqual([]);
  });
});

describe('BoardInput: cancel paths (review M2, M3)', () => {
  const armDrag = () => {
    layout(rig);
    const from = rig.screen(0, 0.3, 2.5);
    rig.el.dispatchEvent(ptr('pointerdown', from));
    rig.el.dispatchEvent(ptr('pointermove', { x: from.x, y: from.y - 60 }));
    expect(rig.mode()).toBe('attack');
    expect(rig.ui.store.getState().dragging).toBe(true);
  };

  it('the right button joining a left drag cancels; the later release does nothing', () => {
    armDrag();
    const target = rig.screen(0, 0.3, -1);
    rig.el.dispatchEvent(ptr('pointermove', target, { buttons: 3 }));
    expect(rig.mode()).toBe('idle');
    rig.el.dispatchEvent(ptr('pointerup', target));
    expect(sentTypes(rig)).toEqual([]);
    expect(rig.ui.store.getState().dragging).toBe(false);
  });

  it('a context menu during a left drag cancels', () => {
    armDrag();
    rig.el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(rig.mode()).toBe('idle');
  });

  it('a right-click while armed cancels; idle, it pins the inspect view', () => {
    layout(rig);
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    expect(rig.mode()).toBe('attack');
    rig.el.dispatchEvent(ptr('pointerdown', rig.screen(0, 0.3, -1), { button: 2, buttons: 2 }));
    expect(rig.mode()).toBe('idle');
    rig.el.dispatchEvent(ptr('pointerdown', rig.screen(0, 0.3, -1), { button: 2, buttons: 2 }));
    expect(rig.ui.store.getState().inspect).toMatchObject({ pinned: true, target: { kind: 'unit', id: foes[1].instanceId } });
    expect(rig.controller.store.getState().inspect).toMatchObject({ kind: 'unit', id: foes[1].instanceId });
  });

  it('window blur mid-drag cancels and ends the gesture', () => {
    armDrag();
    window.dispatchEvent(new Event('blur'));
    expect(rig.mode()).toBe('idle');
    expect(rig.ui.store.getState().dragging).toBe(false);
    rig.el.dispatchEvent(ptr('pointerup', rig.screen(0, 0.3, -1)));
    expect(sentTypes(rig)).toEqual([]);
  });

  it('losing pointer capture mid-drag cancels', () => {
    armDrag();
    rig.el.dispatchEvent(ptr('lostpointercapture', { x: 0, y: 0 }));
    expect(rig.mode()).toBe('idle');
  });

  it('a hidden page cancels and stops a held Space hurry', () => {
    rig.detach();
    rig.controller.dispose();
    rig = setup('opponent');
    key(document.body, ' ');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    expect(rig.inputs).toEqual([
      { type: 'hurry', on: true },
      { type: 'hurry', on: false },
    ]);
  });

  it('blur releases a held Space hurry', () => {
    rig.detach();
    rig.controller.dispose();
    rig = setup('opponent');
    key(document.body, ' ');
    window.dispatchEvent(new Event('blur'));
    expect(rig.inputs.at(-1)).toEqual({ type: 'hurry', on: false });
  });

  it('a second finger cancels the gesture', () => {
    layout(rig);
    const from = rig.screen(0, 0.3, 2.5);
    rig.el.dispatchEvent(ptr('pointerdown', from, { kind: 'touch', id: 1 }));
    expect(rig.mode()).toBe('attack');
    rig.el.dispatchEvent(ptr('pointerdown', { x: 10, y: 10 }, { kind: 'touch', id: 2 }));
    expect(rig.mode()).toBe('idle');
  });

  it('detaching removes every listener', () => {
    layout(rig);
    rig.detach();
    rig.detach = () => undefined;
    tap(rig, rig.screen(0, 0.3, 2.5), 'mouse');
    key(document.body, 'e');
    window.dispatchEvent(new Event('blur'));
    expect(rig.inputs).toEqual([]);
  });
});
