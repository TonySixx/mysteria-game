import { addAfterEffect, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { notifyAnchorFrame, setAnchorView } from './projector';

/**
 * Registers the canvas' live camera and CSS size with the anchor projector and notifies
 * `onAnchorFrame` listeners after every rendered frame. Mounted once by `CanvasHost`.
 */
export function AnchorView() {
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);

  useEffect(() => {
    setAnchorView(camera, width, height);
    return () => setAnchorView(null);
  }, [camera, width, height]);

  useEffect(() => addAfterEffect(() => notifyAnchorFrame()), []);
  return null;
}
