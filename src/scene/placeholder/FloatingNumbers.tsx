import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { Group, Vector3 } from 'three';
import { useMatch } from '../../match/react/matchContext';
import type { CueMap } from '../../match/cues';
import { anchorPosition } from '../anchors/anchors';
import { GameText } from '../text/GameText';

interface FloatItem {
  id: number;
  value: number;
  kind: CueMap['number.float']['kind'];
  position: Vector3;
}

const COLORS: Record<FloatItem['kind'], string> = { damage: '#E2324E', heal: '#6CF79A', buff: '#F2C14E', mana: '#57D4FF' };
const LIFE = 1.2;

/** Comic damage / heal numbers popping over their target (cue `number.float`). */
export function FloatingNumbers() {
  const controller = useMatch();
  const [items, setItems] = useState<FloatItem[]>([]);
  const nextId = useRef(0);

  useEffect(
    () =>
      controller.cues.on('number.float', (p) => {
        const position = new Vector3();
        if (!anchorPosition(p.target, position)) return;
        nextId.current += 1;
        const id = nextId.current;
        setItems((all) => [...all, { id, value: p.value, kind: p.kind, position }]);
      }),
    [controller],
  );

  return (
    <>
      {items.map((item) => (
        <FloatingNumber key={item.id} item={item} onDone={() => setItems((all) => all.filter((x) => x.id !== item.id))} />
      ))}
    </>
  );
}

function FloatingNumber({ item, onDone }: { item: FloatItem; onDone: () => void }) {
  const controller = useMatch();
  const group = useRef<Group>(null);
  const age = useRef(0);
  const finished = useRef(false);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    age.current += controller.clock.realDelta;
    const k = age.current / LIFE;
    const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.7 : 1.3 - Math.min(0.3, (k - 0.15) * 0.6);
    g.position.set(item.position.x, item.position.y + 1.2 + k * 1.1, item.position.z);
    g.scale.setScalar(pop);
    g.quaternion.copy(camera.quaternion);
    if (k >= 1 && !finished.current) {
      finished.current = true;
      onDone();
    }
  });
  const sign = item.kind === 'damage' ? '−' : '+';
  return (
    <group ref={group}>
      <GameText fontSize={0.9} color={COLORS[item.kind]} outlineWidth="10%">
        {`${sign}${Math.abs(item.value)}`}
      </GameText>
    </group>
  );
}
