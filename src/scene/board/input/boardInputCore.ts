/**
 * Pointer, touch and keyboard → `controller.input` (ARCHITECTURE §5), framework-free so it can
 * be driven by DOM events in tests (BoardInput.test.ts). Listens on the canvas element itself
 * (pointer capture keeps drags alive outside it), raycasts only the proxy colliders on layer 1
 * and translates gestures into interaction-machine inputs. Presentation bits (hover, inspect,
 * drag flag, pointer rays) go to the board UI store.
 */
import { Plane, Raycaster, Vector2, Vector3, type Camera } from 'three';
import { entityKey, sameEntity, type TargetRef } from '../../../domain/entities';
import { fullInteraction, type InteractionState, type Pointable } from '../../../match/interaction/machine';
import type { MatchController } from '../../../match/MatchController';
import { selectHighlights, selectInputLocked, selectIsMyTurn } from '../../../match/selectors';
import { anchorPosition } from '../../anchors/anchors';
import { insertionIndex } from '../../layout/boardLayout';
import { BOARD } from '../../layout/dimensions';
import { isAiming } from '../boardView';
import { inspectKey, toMatchInspect, type BoardUi, type InspectTarget } from '../boardUi';
import {
  aimPointPx,
  HAND_LINE_NDC,
  HAND_INSPECT_MS,
  HOVER_INSPECT_MS,
  ignoreBoardKey,
  LONG_PRESS_MS,
  movedBeyond,
  nearestTarget,
  pickPriority,
  snapRadius,
  toInspectTarget,
  toPointable,
  type PointerKind,
  type ScreenTarget,
} from './gesture';
import { PROXY_LAYER, proxyKey, type ProxyRegistry, type ProxyTarget } from './proxies';

/** Height of the plane dragged cards travel on (ARCHITECTURE §6.3). */
export const DRAG_PLANE_Y = 1.2;

export interface BoardInputDeps {
  /** The canvas (or any element standing in for it). */
  el: HTMLElement;
  controller: Pick<MatchController, 'store' | 'input' | 'setInspect'>;
  ui: BoardUi;
  registry: ProxyRegistry;
  camera: () => Camera;
  /** Window for keys, blur and visibility (tests pass jsdom's). */
  win?: Window;
}

interface Gesture {
  id: number;
  kind: PointerKind;
  downX: number;
  downY: number;
  dragging: boolean;
  pressed: ProxyTarget | null;
  /** The machine was already armed when this press began (tap-tap second tap). */
  deferred: boolean;
  /** This press started an action in the machine (card / attack / power). */
  started: boolean;
  longTimer: ReturnType<typeof setTimeout> | null;
  longFired: boolean;
  hurry: boolean;
  /**
   * Touch on a hand card: nothing is sent until the finger drags (then the card is pressed and
   * follows); a tap opens the card in the inspect view instead (no hover on touch).
   */
  handTouch: string | null;
  /** The press landed on the hand card that was already open (pinned): a tap closes it. */
  wasOpen: boolean;
}

const AIMING_MODES = new Set<InteractionState['mode']>(['card', 'attack', 'heroPower']);

/** A unit card choosing its insertion slot (phase `place`). */
function placingUnit(s: InteractionState): boolean {
  const i = fullInteraction(s);
  return i.mode === 'card' && i.cardType === 'unit' && i.phase === 'place';
}

/** Attaches the board's input listeners; returns the detach function. */
export function attachBoardInput({ el, controller, ui, registry, camera, win = window }: BoardInputDeps): () => void {
  const doc = el.ownerDocument;
  const raycaster = new Raycaster();
  raycaster.layers.set(PROXY_LAYER);
  const boardPlane = new Plane(new Vector3(0, 1, 0), 0);
  const dragPlane = new Plane(new Vector3(0, 1, 0), -DRAG_PLANE_Y);
  const ndc = new Vector2();
  const tmp = new Vector3();
  const pointer = ui.pointer;
  const store = ui.store;
  let gesture: Gesture | null = null;
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverInspect: string | null = null;
  let lastMoveKey = '';
  let spaceHurry = false;
  let lastPx = { x: 0, y: 0 };

  const state = () => controller.store.getState();
  const interaction = () => state().interaction;
  /** Valid targets of what is held (authoritative, WP-MATCH selector). */
  const targetsOf = (): readonly TargetRef[] => selectHighlights(state()).valid;

  const toNdc = (x: number, y: number, out: Vector2) => {
    const r = el.getBoundingClientRect();
    out.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    return out;
  };
  const localPx = (clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top, w: r.width, h: r.height };
  };

  /** Proxy under a client point: the highest pick priority wins, then the nearest (review H3). */
  const pickAt = (clientX: number, clientY: number): ProxyTarget | null => {
    raycaster.setFromCamera(toNdc(clientX, clientY, ndc), camera());
    const hits = raycaster.intersectObjects(registry.objects, false);
    let best: ProxyTarget | null = null;
    let bestRank = Infinity;
    for (const hit of hits) {
      const t = registry.targetOf(hit.object);
      if (!t) continue;
      const rank = pickPriority(t);
      if (rank < bestRank) {
        best = t;
        bestRank = rank;
      }
    }
    return best;
  };

  /** Updates the mutable pointer rays from a client position. */
  const track = (clientX: number, clientY: number) => {
    raycaster.setFromCamera(toNdc(clientX, clientY, pointer.ndc), camera());
    pointer.boardValid = raycaster.ray.intersectPlane(boardPlane, pointer.board) !== null;
    raycaster.ray.intersectPlane(dragPlane, pointer.drag);
    pointer.aboveHand = pointer.ndc.y > HAND_LINE_NDC;
    pointer.inside = true;
  };

  const screenTargets = (targets: readonly TargetRef[]): ScreenTarget[] => {
    const { w, h } = localPx(0, 0);
    const cam = camera();
    const out: ScreenTarget[] = [];
    for (const ref of targets) {
      if (!anchorPosition(entityKey(ref), tmp)) continue;
      tmp.y += 0.2;
      tmp.project(cam);
      out.push({ ref, x: ((tmp.x + 1) / 2) * w, y: ((1 - tmp.y) / 2) * h });
    }
    return out;
  };

  /** Pointable and the valid target it is (if any) at a client point. */
  const validAt = (clientX: number, clientY: number, targets: readonly TargetRef[]) => {
    const direct = toPointable(pickAt(clientX, clientY));
    const valid = direct && direct.kind !== 'hand' ? (targets.find((t) => sameEntity(t, direct)) ?? null) : null;
    return { direct, valid };
  };

  /**
   * Aim point → pointer.aim / aimTarget, returns the machine's `over`. A valid target right
   * under the pointer always wins; only a touch DRAG aims above the finger (review H1).
   */
  const resolveAim = (clientX: number, clientY: number, kind: PointerKind, dragging: boolean): Pointable | null => {
    const targets = targetsOf();
    const p = localPx(clientX, clientY);
    const r = el.getBoundingClientRect();
    const under = validAt(clientX, clientY, targets);
    const aim = under.valid ? { x: p.x, y: p.y } : aimPointPx(kind, p.x, p.y, dragging);
    const at = under.valid ? under : validAt(aim.x + r.left, aim.y + r.top, targets);
    let snapped: TargetRef | null = at.valid;
    if (!snapped) snapped = nearestTarget(screenTargets(targets), aim.x, aim.y, snapRadius(kind));
    pointer.aimTarget = snapped;
    if (snapped && anchorPosition(entityKey(snapped), pointer.aim)) {
      pointer.aim.y = Math.max(pointer.aim.y, 0) + 0.25;
    } else {
      raycaster.setFromCamera(toNdc(aim.x + r.left, aim.y + r.top, ndc), camera());
      if (!raycaster.ray.intersectPlane(boardPlane, pointer.aim)) pointer.aim.copy(pointer.board);
      pointer.aim.y = 0.25;
    }
    return snapped ?? at.direct;
  };

  const overTable = () =>
    pointer.aboveHand && pointer.boardValid && Math.abs(pointer.board.x) < BOARD.halfWidth + 1.4 && pointer.board.z > -BOARD.halfDepth - 0.8 && pointer.board.z < BOARD.halfDepth;

  const slotNow = (s: InteractionState): number | null => {
    if (!placingUnit(s) || !overTable()) return null;
    return insertionIndex(pointer.board.x, state().presented.players.self.board.length, 'self');
  };

  /** Feeds `move` to the machine when what is under the pointer changed. */
  const feedMove = (clientX: number, clientY: number, kind: PointerKind) => {
    const s = interaction();
    if (!AIMING_MODES.has(s.mode)) return;
    const over = isAiming(s) ? resolveAim(clientX, clientY, kind, gesture?.dragging ?? false) : toPointable(pickAt(clientX, clientY));
    if (!isAiming(s)) pointer.aimTarget = null;
    const overBoard = overTable();
    const slot = slotNow(s);
    const key = `${overBoard}|${slot}|${over ? `${over.kind}:${'id' in over ? over.id : over.side}` : '-'}`;
    if (key === lastMoveKey) return;
    lastMoveKey = key;
    controller.input({ type: 'move', overBoard, slot, over });
  };

  const releaseArgs = (clientX: number, clientY: number, kind: PointerKind, dragging: boolean) => {
    const s = interaction();
    const over = isAiming(s) ? resolveAim(clientX, clientY, kind, dragging) : toPointable(pickAt(clientX, clientY));
    return { overBoard: overTable(), slot: slotNow(s), over };
  };

  const setInspect = (target: InspectTarget | null, pinned: boolean) => {
    store.setState({ inspect: target ? { target, pinned, at: performance.now() } : null });
    // The large card itself is the HUD's (store `inspect`, WP-MATCH input).
    controller.setInspect(target ? toMatchInspect(target) : null);
  };

  const clearHoverTimer = () => {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
  };

  /** Mouse hover: hand card rise, board entity glow, delayed inspect. */
  const hover = (target: ProxyTarget | null) => {
    const hand = target?.kind === 'hand' ? target.id : null;
    const key = target ? proxyKey(target) : null;
    const cur = store.getState();
    if (cur.hoveredHand !== hand || cur.hoveredKey !== key) store.setState({ hoveredHand: hand, hoveredKey: key });
    const insp = toInspectTarget(target);
    const inspKey = insp ? inspectKey(insp) : null;
    if (inspKey === hoverInspect) return;
    hoverInspect = inspKey;
    clearHoverTimer();
    const pinned = cur.inspect?.pinned ?? false;
    if (!pinned && cur.inspect) setInspect(null, false);
    if (insp && inspKey && !pinned) {
      const hand = insp.kind === 'hand';
      hoverTimer = setTimeout(() => {
        const mode = interaction().mode;
        if (AIMING_MODES.has(mode) && store.getState().dragging) return;
        // A hand card reads only while it rests lifted (idle): armed or dragged, it is in play.
        if (hand && (mode !== 'idle' || store.getState().hoveredHand !== insp.id)) return;
        setInspect(insp, false);
      }, hand ? HAND_INSPECT_MS : HOVER_INSPECT_MS);
    }
  };

  const endGesture = () => {
    const g = gesture;
    if (!g) return;
    // Cleared first: releasing the capture fires `lostpointercapture`, which must not cancel.
    gesture = null;
    if (g.longTimer) clearTimeout(g.longTimer);
    if (g.hurry) controller.input({ type: 'hurry', on: false });
    try {
      el.releasePointerCapture(g.id);
    } catch {
      /* capture already gone */
    }
    lastMoveKey = '';
    store.setState({ dragging: false, endTurnPressed: false });
  };

  const cancelAction = () => {
    if (AIMING_MODES.has(interaction().mode)) controller.input({ type: 'cancel' });
    pointer.aimTarget = null;
  };

  /** Focus or the pointer went away mid-gesture (review M3): drop what is held, stop hurrying. */
  const abandon = () => {
    if (gesture) {
      cancelAction();
      endGesture();
    }
    if (spaceHurry) {
      spaceHurry = false;
      controller.input({ type: 'hurry', on: false });
    }
  };

  /** End Turn from every mode (ARCH §5 A7); the machine drops what is held or says why not. */
  const endTurn = () => controller.input({ type: 'endTurn' });

  const onPointerDown = (e: PointerEvent) => {
    const kind = (e.pointerType || 'mouse') as PointerKind;
    if (store.getState().pointerType !== kind) store.setState({ pointerType: kind });
    track(e.clientX, e.clientY);
    // A second finger cancels the gesture (no pinch in a match).
    if (gesture && gesture.id !== e.pointerId) {
      cancelAction();
      endGesture();
      return;
    }
    const hit = pickAt(e.clientX, e.clientY);
    if (e.button === 2) {
      e.preventDefault();
      if (AIMING_MODES.has(interaction().mode)) {
        cancelAction();
        return;
      }
      const insp = toInspectTarget(hit);
      const cur = store.getState().inspect;
      if (insp && !(cur?.pinned && inspectKey(cur.target) === inspectKey(insp))) setInspect(insp, true);
      else setInspect(null, false);
      return;
    }
    if (e.button !== 0) return;
    clearHoverTimer();
    const open = store.getState().inspect;
    const pressedInspect = toInspectTarget(hit);
    const reopened = !!open?.pinned && !!pressedInspect && inspectKey(pressedInspect) === inspectKey(open.target);
    if (open && !reopened) setInspect(null, false);
    // Touch: a card left lifted by a tap drops when the next touch lands elsewhere.
    if (kind === 'touch' && hit?.kind !== 'hand' && store.getState().hoveredHand) store.setState({ hoveredHand: null, hoveredKey: null });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events */
    }
    const before = interaction();
    const armed = AIMING_MODES.has(before.mode);
    gesture = {
      id: e.pointerId,
      kind,
      downX: e.clientX,
      downY: e.clientY,
      dragging: false,
      pressed: hit,
      deferred: false,
      started: false,
      longTimer: null,
      longFired: false,
      hurry: false,
      handTouch: kind === 'touch' && hit?.kind === 'hand' ? hit.id : null,
      wasOpen: reopened,
    };
    const g = gesture;
    if (hit?.kind === 'cancel') {
      cancelAction();
      return;
    }
    if (hit?.kind === 'endTurn') {
      store.setState({ endTurnPressed: true });
      return;
    }
    if (g.handTouch) {
      // Touch on a hand card: lift it now, press it in the machine once it drags.
    } else if (armed) {
      // Tap-tap: the machine is waiting for the second tap.
      if (hit?.kind === 'hand') controller.input({ type: 'pressHandCard', cardId: hit.id });
      else if (hit?.kind === 'unit' && hit.side === 'self' && before.mode === 'attack') controller.input({ type: 'pressUnit', id: hit.id, side: 'self' });
      else if (hit?.kind === 'heroPower' && hit.side === 'self' && before.mode === 'heroPower') controller.input({ type: 'pressHeroPower' });
      else g.deferred = true;
      g.started = AIMING_MODES.has(interaction().mode) && !g.deferred;
    } else if (before.mode === 'idle') {
      if (hit?.kind === 'hand') controller.input({ type: 'pressHandCard', cardId: hit.id });
      else if (hit?.kind === 'unit' && hit.side === 'self') controller.input({ type: 'pressUnit', id: hit.id, side: 'self' });
      else if (hit?.kind === 'heroPower' && hit.side === 'self') controller.input({ type: 'pressHeroPower' });
      g.started = AIMING_MODES.has(interaction().mode);
      // Press-and-hold the table during the opponent's turn (or a show) hurries it.
      if (!hit && (!selectIsMyTurn(state()) || selectInputLocked(state()))) {
        g.hurry = true;
        controller.input({ type: 'hurry', on: true });
      }
    }
    if (g.started) feedMove(e.clientX, e.clientY, kind);
    if (kind === 'touch' && hit?.kind === 'hand') {
      // Press = lift, and the HUD's rules box shows beside the lifted card at once.
      store.setState({ hoveredHand: hit.id, hoveredKey: proxyKey(hit) });
      if (!reopened) setInspect({ kind: 'hand', id: hit.id }, false);
    }
    // Long-press inspects (touch; also pen). It never starts an action. (Hand cards read on press.)
    const insp = toInspectTarget(hit);
    if (insp && kind !== 'mouse' && !g.handTouch) {
      g.longTimer = setTimeout(() => {
        if (!gesture || gesture !== g || g.dragging) return;
        g.longFired = true;
        if (g.started) controller.input({ type: 'cancel' });
        setInspect(insp, true);
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const kind = (e.pointerType || 'mouse') as PointerKind;
    lastPx = { x: e.clientX, y: e.clientY };
    track(e.clientX, e.clientY);
    const g = gesture;
    if (g && g.id === e.pointerId) {
      // The right button joined a held left drag (chorded buttons only fire pointermove): cancel (review M2).
      if (kind === 'mouse' && e.buttons & 2) {
        cancelAction();
        endGesture();
        return;
      }
      if (!g.dragging && movedBeyond(kind, e.clientX - g.downX, e.clientY - g.downY)) {
        g.dragging = true;
        if (g.longTimer) clearTimeout(g.longTimer);
        g.longTimer = null;
        store.setState({ dragging: true });
        if (g.handTouch) {
          // Dragged out: it is being played, not read.
          if (store.getState().inspect?.target.kind === 'hand') setInspect(null, false);
          controller.input({ type: 'pressHandCard', cardId: g.handTouch });
          g.started = AIMING_MODES.has(interaction().mode);
        }
      }
      if (g.pressed?.kind === 'endTurn') {
        const still = pickAt(e.clientX, e.clientY)?.kind === 'endTurn';
        if (store.getState().endTurnPressed !== still) store.setState({ endTurnPressed: still });
      }
      feedMove(e.clientX, e.clientY, kind);
      return;
    }
    if (gesture) return;
    // Free movement: armed modes still aim; the mouse hovers.
    if (AIMING_MODES.has(interaction().mode)) feedMove(e.clientX, e.clientY, kind);
    if (kind === 'mouse') hover(pickAt(e.clientX, e.clientY));
  };

  const onPointerUp = (e: PointerEvent) => {
    const g = gesture;
    if (!g || g.id !== e.pointerId) return;
    const kind = g.kind;
    track(e.clientX, e.clientY);
    if (g.longFired) {
      endGesture();
      return;
    }
    if (g.pressed?.kind === 'endTurn') {
      if (pickAt(e.clientX, e.clientY)?.kind === 'endTurn') endTurn();
      endGesture();
      return;
    }
    if (g.handTouch && !g.dragging) {
      // A tap on a hand card reads it: it stays lifted with the rules box (pinned) until the next
      // touch elsewhere; a second tap on it puts it back. Whatever was armed is dropped.
      cancelAction();
      if (g.wasOpen) {
        store.setState({ hoveredHand: null, hoveredKey: null });
        setInspect(null, false);
      } else {
        store.setState({ hoveredHand: g.handTouch, hoveredKey: proxyKey({ kind: 'hand', id: g.handTouch }) });
        setInspect({ kind: 'hand', id: g.handTouch }, true);
      }
      endGesture();
      return;
    }
    const s = interaction();
    if (AIMING_MODES.has(s.mode)) {
      const args = releaseArgs(e.clientX, e.clientY, kind, g.dragging);
      if (g.deferred && !g.dragging) controller.input({ type: 'tap', ...args });
      else if (g.started || g.deferred) controller.input({ type: 'release', ...args, dragged: g.dragging });
    }
    if (kind === 'touch' && interaction().mode === 'idle') store.setState({ hoveredHand: null, hoveredKey: null });
    endGesture();
    if (kind === 'mouse') hover(pickAt(e.clientX, e.clientY));
    if (interaction().mode !== 'idle') feedMove(e.clientX, e.clientY, kind);
    else pointer.aimTarget = null;
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!gesture || gesture.id !== e.pointerId) return;
    cancelAction();
    endGesture();
  };

  const onLostCapture = (e: PointerEvent) => {
    if (gesture && gesture.id === e.pointerId) abandon();
  };

  const onPointerLeave = () => {
    if (gesture) return;
    pointer.inside = false;
    hover(null);
  };

  const onContextMenu = (e: Event) => {
    e.preventDefault();
    // Right-click while a left drag is held (some platforms send no chorded pointermove).
    if (gesture && gesture.kind === 'mouse') {
      cancelAction();
      endGesture();
    }
  };

  /** The machine's hot target → the arrow's aim point (keyboard picks). */
  const aimAtHot = () => {
    const hot = selectHighlights(state()).hot;
    pointer.aimTarget = hot;
    if (hot && anchorPosition(entityKey(hot), pointer.aim)) pointer.aim.y += 0.25;
  };

  /** Keyboard aiming (accessibility): Tab/arrows cycle valid targets (WP-MATCH `cycleTarget`). */
  const cycleTarget = (dir: 1 | -1) => {
    lastMoveKey = '';
    controller.input({ type: 'cycleTarget', direction: dir });
    aimAtHot();
  };

  // Bubble phase on window: the HUD stops propagation for its focused buttons and dialogs;
  // anything already handled, typed into a control or pressed with a modifier is ignored (H2).
  const onKeyDown = (e: KeyboardEvent) => {
    if (ignoreBoardKey(e, el)) return;
    const s = interaction();
    switch (e.key) {
      case 'Escape':
        if (AIMING_MODES.has(s.mode)) cancelAction();
        else if (store.getState().inspect) setInspect(null, false);
        else return;
        break;
      case 'Tab':
      case 'ArrowRight':
      case 'ArrowLeft':
        if (!isAiming(s)) return;
        cycleTarget(e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
        break;
      case 'Enter':
        if (!AIMING_MODES.has(s.mode)) return;
        controller.input({ type: 'confirm' });
        break;
      case 'e':
      case 'E':
        if (!e.repeat) endTurn();
        break;
      case ' ':
        if (e.repeat) break;
        // Space ends my turn (any mode; queued behind a show); on the opponent's turn it hurries.
        if (selectIsMyTurn(state())) {
          endTurn();
        } else if (!spaceHurry) {
          spaceHurry = true;
          controller.input({ type: 'hurry', on: true });
        }
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' && spaceHurry) {
      spaceHurry = false;
      controller.input({ type: 'hurry', on: false });
    }
  };

  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') abandon();
  };

  // Cancel aiming when the turn ends under us or the store resets the machine.
  const unsubscribe = controller.store.subscribe((next, prev) => {
    if (next.interaction.mode === 'idle' && prev.interaction.mode !== 'idle') {
      pointer.aimTarget = null;
      lastMoveKey = '';
    }
    if (next.interaction !== prev.interaction && AIMING_MODES.has(next.interaction.mode) && !AIMING_MODES.has(prev.interaction.mode) && !gesture) {
      // Armed via keyboard/HUD: aim from the last known pointer.
      feedMove(lastPx.x, lastPx.y, store.getState().pointerType);
    }
  });

  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerCancel);
  el.addEventListener('lostpointercapture', onLostCapture);
  el.addEventListener('pointerleave', onPointerLeave);
  el.addEventListener('contextmenu', onContextMenu);
  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', abandon);
  doc.addEventListener('visibilitychange', onVisibility);
  const previousTouchAction = el.style.getPropertyValue('touch-action');
  el.style.setProperty('touch-action', 'none');
  return () => {
    el.removeEventListener('pointerdown', onPointerDown);
    el.removeEventListener('pointermove', onPointerMove);
    el.removeEventListener('pointerup', onPointerUp);
    el.removeEventListener('pointercancel', onPointerCancel);
    el.removeEventListener('lostpointercapture', onLostCapture);
    el.removeEventListener('pointerleave', onPointerLeave);
    el.removeEventListener('contextmenu', onContextMenu);
    win.removeEventListener('keydown', onKeyDown);
    win.removeEventListener('keyup', onKeyUp);
    win.removeEventListener('blur', abandon);
    doc.removeEventListener('visibilitychange', onVisibility);
    el.style.setProperty('touch-action', previousTouchAction);
    unsubscribe();
    clearHoverTimer();
    if (gesture?.longTimer) clearTimeout(gesture.longTimer);
    if (spaceHurry || gesture?.hurry) controller.input({ type: 'hurry', on: false });
  };
}
