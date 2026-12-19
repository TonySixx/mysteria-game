import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useMatch } from '../../../match/react/matchContext';
import { useBoardUi, useProxies } from '../hooks';
import { attachBoardInput } from './boardInputCore';

/**
 * Pointer, touch and keyboard → `controller.input` (ARCHITECTURE §5). The listeners live in
 * `attachBoardInput` (framework-free, covered by DOM-event tests); this mounts them on the
 * R3F canvas for the lifetime of the match scene.
 */
export function BoardInput() {
  const controller = useMatch();
  const ui = useBoardUi();
  const registry = useProxies();
  const gl = useThree((s) => s.gl);
  const getThree = useThree((s) => s.get);

  useEffect(
    () => attachBoardInput({ el: gl.domElement, controller, ui, registry, camera: () => getThree().camera }),
    [controller, ui, registry, gl, getThree],
  );

  return null;
}
