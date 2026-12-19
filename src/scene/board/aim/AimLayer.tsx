import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Vector3 } from 'three';
import { entityKey } from '../../../domain/entities';
import { selectAimArrow, selectHighlights, type AimArrow } from '../../../match/selectors';
import { useMatch } from '../../../match/react/matchContext';
import { useQuality } from '../../../quality/qualityStore';
import { useSettings } from '../../../settings/settingsStore';
import { COLOR_BLIND } from '../../../ui/tokens';
import { AimRibbon } from '../../../vfx/runtime/aim/AimRibbon';
import { vfxTextures } from '../../../vfx/runtime/textures/vfxTextures';
import { anchorPosition } from '../../anchors/anchors';
import { slotX, rowZ } from '../../layout/boardLayout';
import { useBoardUi } from '../hooks';
import { AIM_COLORS, AIM_DRAW_S, aimTone } from './aimTone';

const SOURCE_LIFT = 0.35;

/** Where the ribbon starts: the attacker, the own hero, the dropped unit's slot or the held card. */
function sourcePoint(arrow: AimArrow, ownCount: number, out: Vector3): boolean {
  const from = arrow.from;
  if (from.kind === 'slot') {
    out.set(slotX(from.position, ownCount + 1, 'self'), 0, rowZ('self'));
  } else if (from.kind === 'hand') {
    if (!anchorPosition(`card:${from.id}`, out) && !anchorPosition('hero:self', out)) return false;
  } else if (!anchorPosition(entityKey(from), out)) {
    return false;
  }
  out.y = Math.max(out.y, 0) + SOURCE_LIFT;
  return true;
}

/**
 * The player's live aim (attack, targeted spell, battlecry, hero power): the effect runtime's
 * arced rune ribbon (`AimRibbon`), so aiming and the resolving effect look the same
 * (battlefield.png). Follows the pointer, snaps onto the hot target; teal for friendly, magenta-red
 * over an enemy, grey over nothing valid.
 */
export function AimLayer() {
  const controller = useMatch();
  const ui = useBoardUi();
  const low = useQuality((s) => s.tier === 'low');
  const colorBlind = useSettings((s) => s.colorBlind);
  const scene = useThree((s) => s.scene);
  const ribbonRef = useRef<AimRibbon | null>(null);
  const state = useRef({ drawn: 0, active: false, color: new Color(AIM_COLORS.friendly), target: new Color() });
  const tmp = useMemo(() => ({ from: new Vector3() }), []);

  useEffect(() => {
    const ribbon = new AimRibbon(vfxTextures(low).sprites, AIM_COLORS.friendly);
    ribbon.mesh.visible = false;
    scene.add(ribbon.mesh);
    ribbonRef.current = ribbon;
    return () => {
      ribbonRef.current = null;
      ribbon.mesh.removeFromParent();
      ribbon.dispose();
    };
  }, [scene, low]);

  useFrame(() => {
    const ribbon = ribbonRef.current;
    if (!ribbon) return;
    const st = controller.store.getState();
    const arrow = selectAimArrow(st);
    const s = state.current;
    const mesh = ribbon.mesh;
    if (!arrow || !sourcePoint(arrow, st.presented.players.self.board.length, tmp.from)) {
      mesh.visible = false;
      s.active = false;
      return;
    }
    const real = controller.clock.realDelta;
    if (!s.active) {
      s.active = true;
      s.drawn = 0;
    }
    s.drawn = Math.min(1, s.drawn + real / AIM_DRAW_S);
    ribbon.setPath(tmp.from, ui.pointer.aim);
    ribbon.setDraw(s.drawn, 0);
    ribbon.update(real);
    const tone = aimTone(arrow, selectHighlights(st).tone ?? null);
    const hex = colorBlind ? (tone === 'enemy' ? COLOR_BLIND.invalid : tone === 'friendly' ? COLOR_BLIND.valid : AIM_COLORS.none) : AIM_COLORS[tone];
    s.target.set(hex);
    s.color.lerp(s.target, Math.min(1, real * 14));
    ribbon.setColor(s.color);
    ribbon.u.uOpacity.value = tone === 'none' ? 0.6 : 1;
    mesh.visible = true;
  });

  return null;
}
